// Accesso con PIN: PIN salvati solo come hash (scrypt con sale), sessioni dei dispositivi (token casuale nel cookie,
// nel database solo il suo SHA-256), blocco dopo troppi errori. Regole pure in engine/pin.js.
// Il PIN in chiaro non va mai nel database, nei log o nel registro.
const crypto = require('crypto');
const { db, tx, addLog } = require('./db');
const regole = require('./engine/pin');
const { nonValido, nonAutorizzato, conflitto, bloccato, nonTrovato } = require('./errori');

const COOKIE = 'sessione';
const SESSIONE_MS = 30 * 86400e3;   // un dispositivo resta collegato 30 giorni
const TUTTI = '*';                  // riga di `tentativi` col tetto per tutti gli indirizzi
const OSPITE_MAX_MS = 366 * 86400e3; // un PIN ospite scade al più entro un anno
const NOME_MAX = 40;
// scrypt (node:crypto, nessuna dipendenza): lento apposta, rende costoso provare i 100 milioni di PIN anche a chi copiasse il DB.
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const hash = (pin, sale) => new Promise((ok, ko) => crypto.scrypt(pin, sale, 64, SCRYPT, (e, k) => (e ? ko(e) : ok(k))));
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

const q = {
  principale: db.prepare("SELECT id, hash, sale FROM pin WHERE tipo = 'principale' AND revocato_il IS NULL"),
  validi: db.prepare('SELECT id, tipo, nome, hash, sale FROM pin WHERE revocato_il IS NULL AND (scade_il IS NULL OR scade_il > ?)'),
  creaPin: db.prepare('INSERT INTO pin (tipo, nome, hash, sale, scade_il, creato_il) VALUES (?, ?, ?, ?, ?, ?)'),
  creaSessione: db.prepare('INSERT INTO sessioni (pin_id, hash_token, dispositivo, creata_il, ultimo_accesso, scade_il) VALUES (?, ?, ?, ?, ?, ?)'),
  sessione: db.prepare(`SELECT s.id, s.pin_id, s.dispositivo, s.scade_il, s.ultimo_accesso, p.tipo, p.scade_il AS pin_scade FROM sessioni s JOIN pin p ON p.id = s.pin_id
    WHERE s.hash_token = ? AND s.scade_il > ? AND p.revocato_il IS NULL AND (p.scade_il IS NULL OR p.scade_il > ?)`),
  tocca: db.prepare('UPDATE sessioni SET ultimo_accesso = ? WHERE id = ?'),
  chiudi: db.prepare('DELETE FROM sessioni WHERE id = ?'),
  tentativi: db.prepare('SELECT errori, ultimo, bloccato_fino FROM tentativi WHERE indirizzo = ?'),
  segna: db.prepare(`INSERT INTO tentativi (indirizzo, errori, ultimo, bloccato_fino) VALUES (?, ?, ?, ?)
    ON CONFLICT(indirizzo) DO UPDATE SET errori = excluded.errori, ultimo = excluded.ultimo, bloccato_fino = excluded.bloccato_fino`),
  azzera: db.prepare('DELETE FROM tentativi WHERE indirizzo = ?'),
  scala: db.prepare('UPDATE tentativi SET errori = MAX(errori - 1, 0) WHERE indirizzo = ? AND bloccato_fino = 0'),
  potaSessioni: db.prepare(`DELETE FROM sessioni WHERE scade_il < ?1 OR pin_id NOT IN
    (SELECT id FROM pin WHERE revocato_il IS NULL AND (scade_il IS NULL OR scade_il > ?1))`),
  dispositivi: db.prepare('SELECT id, dispositivo, ultimo_accesso, scade_il FROM sessioni WHERE pin_id = ? AND scade_il > ? ORDER BY ultimo_accesso DESC'),
  altre: db.prepare('SELECT dispositivo FROM sessioni WHERE pin_id = ? AND id != ? AND scade_il > ?'),
  chiudiAltre: db.prepare('DELETE FROM sessioni WHERE pin_id = ? AND id != ?'),
  chiudiPin: db.prepare('DELETE FROM sessioni WHERE pin_id = ?'),
  nuovoHash: db.prepare('UPDATE pin SET hash = ?, sale = ? WHERE id = ?'),
  ospiti: db.prepare(`SELECT p.id, p.nome, p.scade_il, p.creato_il, p.revocato_il,
    (SELECT COUNT(*) FROM sessioni s WHERE s.pin_id = p.id AND s.scade_il > ?) AS dispositivi FROM pin p WHERE p.tipo = 'ospite' ORDER BY p.creato_il DESC`),
  ospite: db.prepare("SELECT id, nome, revocato_il FROM pin WHERE id = ? AND tipo = 'ospite'"),
  revoca: db.prepare('UPDATE pin SET revocato_il = ? WHERE id = ?'),
  eliminaPin: db.prepare('DELETE FROM pin WHERE id = ?'),
  potaTentativi: db.prepare('DELETE FROM tentativi WHERE ultimo < ? AND bloccato_fino < ?'),
  togliPrincipale: db.prepare("DELETE FROM pin WHERE tipo = 'principale'"),
  togliSessioni: db.prepare('DELETE FROM sessioni'),
  togliTentativi: db.prepare('DELETE FROM tentativi'),
};

const haPrincipale = () => !!q.principale.get();

function apriSessione(pinId, dispositivo) {
  const token = crypto.randomBytes(32).toString('base64url'), ora = Date.now(), scade = ora + SESSIONE_MS;
  q.creaSessione.run(pinId, sha(token), dispositivo, ora, ora, scade);
  return { token, scade };
}

// Sessione valida del token (o null). L'ultimo accesso si aggiorna al più una volta al minuto: niente scritture a ogni poll.
function sessione(token) {
  if (!token) return null;
  const ora = Date.now(), s = q.sessione.get(sha(token), ora, ora);
  if (s && ora - s.ultimo_accesso > 60e3) q.tocca.run(ora, s.id);
  return s || null;
}

// Primo PIN: solo se non c'è ancora un PIN principale (prima installazione o dopo `npm run reset-pin`).
async function primo(pin, dispositivo) {
  if (!regole.formato(pin)) throw nonValido(`Il PIN deve avere ${regole.CIFRE} cifre`);
  if (regole.semplice(pin)) throw nonValido('PIN troppo semplice: evita cifre tutte uguali o in sequenza, come 12345678 o 00000000', { semplice: true });
  if (haPrincipale()) throw conflitto('Il PIN è già stato creato: inseriscilo per entrare');
  await giaUsato(pin);   // dopo un reset possono restare PIN ospiti: il principale deve essere diverso
  const sale = crypto.randomBytes(16), h = await hash(pin, sale);
  return tx(() => {   // un'altra richiesta può averlo creato durante l'hash: si ricontrolla dentro la transazione
    if (haPrincipale()) throw conflitto('Il PIN è già stato creato: inseriscilo per entrare');
    const id = Number(q.creaPin.run('principale', 'PIN principale', h.toString('hex'), sale.toString('hex'), null, Date.now()).lastInsertRowid);
    addLog('accesso', 'PIN principale creato');
    return apriSessione(id, dispositivo);
  });
}

// PIN valido tra il principale e gli ospiti attivi, confrontato a tempo costante.
async function trova(pin) {
  for (const p of q.validi.all(Date.now())) {
    if (await confronta(pin, p)) return p;
  }
  return null;
}

const bloccatoPer = (fino) => bloccato(`Troppi tentativi: riprova tra ${Math.ceil((fino - Date.now()) / 60e3)} min`, { bloccatoFino: fino });
const confronta = async (pin, p) => { const atteso = Buffer.from(p.hash, 'hex'), h = await hash(pin, Buffer.from(p.sale, 'hex')); return h.length === atteso.length && crypto.timingSafeEqual(h, atteso); };

// Verifica di un PIN con il conteggio degli errori (per indirizzo e per tutti): si conta prima, poi si confronta.
// `cerca(pin)` torna il PIN trovato o null. Se manca: 401 con i tentativi rimasti, o 429 se si è arrivati al blocco.
async function verificaContando(pin, indirizzo, cerca) {
  const ora = Date.now();
  const a = regole.conta(q.tentativi.get(indirizzo), ora, regole.MAX_ERRORI), g = regole.conta(q.tentativi.get(TUTTI), ora, regole.MAX_ERRORI_TUTTI);
  if (a.bloccatoFino || g.bloccatoFino) throw bloccatoPer(Math.max(a.bloccatoFino || 0, g.bloccatoFino || 0));
  tx(() => { for (const [k, r] of [[indirizzo, a.riga], [TUTTI, g.riga]]) q.segna.run(k, r.errori, r.ultimo, r.bloccato_fino); });
  const p = regole.formato(pin) ? await cerca(pin) : null;
  if (p) {   // PIN giusto: il tentativo non era un errore, si toglie anche dal conteggio di tutti gli indirizzi
    tx(() => { q.azzera.run(indirizzo); q.scala.run(TUTTI); });
    return p;
  }
  const restano = Math.min(a.restano, g.restano);
  if (restano <= 0) {
    addLog('avviso', 'Accesso bloccato per 15 minuti: troppi PIN errati');
    throw bloccatoPer(Math.max(a.riga.bloccato_fino, g.riga.bloccato_fino));
  }
  addLog('accesso-errore', `PIN errato · ${restano === 1 ? 'resta 1 tentativo' : `restano ${restano} tentativi`}`);
  throw nonAutorizzato('PIN errato', { restano });
}

async function entra(pin, indirizzo, dispositivo) {
  if (!haPrincipale()) throw conflitto('Crea prima il PIN', { primo: true });
  const p = await verificaContando(pin, indirizzo, trova);
  addLog('accesso', p.tipo === 'ospite' ? `Ospite «${p.nome}» collegato · ${dispositivo}` : `Nuovo dispositivo collegato · ${dispositivo}`);
  return apriSessione(p.id, dispositivo);
}

// Stato per la schermata PIN: c'è da creare il primo PIN? questo dispositivo è collegato? c'è un blocco in corso?
function stato(token, indirizzo) {
  const s = sessione(token), ora = Date.now();
  const fino = Math.max(...[indirizzo, TUTTI].map(k => q.tentativi.get(k)?.bloccato_fino || 0));
  return { primo: !haPrincipale(), collegato: !!s, tipo: s?.tipo || null, scade: s ? Math.min(s.scade_il, s.pin_scade ?? Infinity) : null,   // l'ospite resta collegato al massimo fino alla scadenza del suo PIN
     dispositivo: s?.dispositivo || null, bloccatoFino: fino > ora ? fino : null };
}

const esci = (token) => { const s = sessione(token); if (s) q.chiudi.run(s.id); };

// ---- gestione (solo dal PIN principale: il controllo è in server.js)
const regoleNuovo = (pin) => {
  if (!regole.formato(pin)) throw nonValido(`Il PIN deve avere ${regole.CIFRE} cifre`);
  if (regole.semplice(pin)) throw nonValido('PIN troppo semplice: evita cifre tutte uguali o in sequenza, come 12345678 o 00000000', { semplice: true });
};
const giaUsato = async (pin) => { if (await trova(pin)) throw conflitto('Questo PIN è già usato: scegline un altro', { usato: true }); };
const dispositiviTxt = (n) => (n === 1 ? '1 dispositivo scollegato' : `${n} dispositivi scollegati`);

// Pagina Accesso: questo dispositivo, gli altri collegati con il PIN principale, il riepilogo degli ospiti.
function riepilogo(s) {
  const ora = Date.now(), osp = q.ospiti.all(ora);
  return {
    questo: { dispositivo: s.dispositivo, scade: s.scade_il },
    dispositivi: q.dispositivi.all(s.pin_id, ora).map(d => ({ id: d.id, dispositivo: d.dispositivo, ultimo: d.ultimo_accesso, questo: d.id === s.id })),
    ospiti: { attivi: osp.filter(o => !o.revocato_il && o.scade_il > ora).length, scaduti: osp.filter(o => o.revocato_il || o.scade_il <= ora).length },
  };
}

// Cambio del PIN principale: serve quello attuale (con il conteggio degli errori). Gli altri dispositivi vengono scollegati.
async function cambia(s, indirizzo, attuale, nuovo) {
  regoleNuovo(nuovo);
  const pr = q.principale.get();
  await verificaContando(attuale, indirizzo, async (pin) => (await confronta(pin, pr) ? pr : null));
  if (nuovo === attuale) throw nonValido('Il nuovo PIN è uguale a quello attuale');
  await giaUsato(nuovo);   // non può coincidere con un PIN ospite attivo
  const sale = crypto.randomBytes(16), h = await hash(nuovo, sale);
  return tx(() => {
    q.nuovoHash.run(h.toString('hex'), sale.toString('hex'), pr.id);
    const n = Number(q.chiudiAltre.run(pr.id, s.id).changes);
    addLog('accesso', `PIN cambiato · ${dispositiviTxt(n)}`);
    return { scollegati: n };
  });
}

// Scollega gli altri dispositivi del PIN principale: il PIN non cambia, questo resta collegato.
function scollegaAltri(s) {
  const n = Number(q.chiudiAltre.run(s.pin_id, s.id).changes);
  if (n) addLog('accesso', `Altri dispositivi scollegati · ${dispositiviTxt(n)}`);
  return { scollegati: n };
}

// PIN ospiti: stato calcolato (attivo, scaduto, revocato) e dispositivi collegati.
function ospiti() {
  const ora = Date.now();
  return q.ospiti.all(ora).map(o => ({ id: o.id, nome: o.nome, scade: o.scade_il, creato: o.creato_il, revocato: o.revocato_il,
    stato: o.revocato_il ? 'revocato' : o.scade_il <= ora ? 'scaduto' : 'attivo', dispositivi: o.revocato_il || o.scade_il <= ora ? 0 : o.dispositivi }));
}

async function creaOspite(b) {
  const nome = typeof b?.nome === 'string' ? b.nome.trim() : '', pin = typeof b?.pin === 'string' ? b.pin : '', scade = Number(b?.scade), ora = Date.now();
  if (!nome || nome.length > NOME_MAX) throw nonValido(`Dai un nome al PIN ospite (al massimo ${NOME_MAX} caratteri)`);
  if (!Number.isFinite(scade) || scade <= ora || scade > ora + OSPITE_MAX_MS) throw nonValido('Scegli una scadenza nel futuro, entro un anno');
  regoleNuovo(pin);
  await giaUsato(pin);     // diverso dal PIN principale e dagli altri ospiti attivi
  const sale = crypto.randomBytes(16), h = await hash(pin, sale);
  const id = Number(q.creaPin.run('ospite', nome, h.toString('hex'), sale.toString('hex'), Math.round(scade), ora).lastInsertRowid);
  addLog('accesso', `PIN ospite «${nome}» creato`);
  return { id };
}

const ospiteDa = (id) => { const o = q.ospite.get(Number(id)); if (!o) throw nonTrovato('PIN ospite non trovato: forse è già stato eliminato'); return o; };
// Revoca: il PIN non vale più e i dispositivi dell'ospite vengono scollegati subito. Resta nell'elenco finché non lo si elimina.
function revocaOspite(id) {
  const o = ospiteDa(id);
  tx(() => { if (!o.revocato_il) q.revoca.run(Date.now(), o.id); q.chiudiPin.run(o.id); });
  addLog('accesso', `PIN ospite «${o.nome}» revocato`);
}
function eliminaOspite(id) {
  const o = ospiteDa(id);
  tx(() => { q.chiudiPin.run(o.id); q.eliminaPin.run(o.id); });
  addLog('accesso', `PIN ospite «${o.nome}» eliminato`);
}

// Sessioni scadute (o di un PIN ospite scaduto o revocato) e tentativi vecchi (oltre un giorno, senza blocco in corso):
// si tolgono con la potatura del server.
function pota(ora = Date.now()) {
  return { sessioni: Number(q.potaSessioni.run(ora).changes), tentativi: Number(q.potaTentativi.run(ora - 86400e3, ora).changes) };
}

// Reset dal server (npm run reset-pin): via il PIN principale, tutte le sessioni e i blocchi. L'app chiederà un PIN nuovo.
function reset() {
  tx(() => { q.togliPrincipale.run(); q.togliSessioni.run(); q.togliTentativi.run(); });
  addLog('accesso', 'PIN principale reimpostato dal server: tutti i dispositivi scollegati');
}

module.exports = { COOKIE, SESSIONE_MS, sessione, primo, entra, stato, esci, pota, reset, haPrincipale,
  riepilogo, cambia, scollegaAltri, ospiti, creaOspite, revocaOspite, eliminaOspite };
