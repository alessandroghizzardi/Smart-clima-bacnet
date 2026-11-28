// Accesso con PIN: PIN salvati solo come hash (scrypt con sale), sessioni dei dispositivi (token casuale nel cookie,
// nel database solo il suo SHA-256), blocco dopo troppi errori. Regole pure in engine/pin.js.
// Il PIN in chiaro non va mai nel database, nei log o nel registro.
const crypto = require('crypto');
const { db, tx, addLog } = require('./db');
const regole = require('./engine/pin');
const { nonValido, nonAutorizzato, conflitto, bloccato } = require('./errori');

const COOKIE = 'sessione';
const SESSIONE_MS = 30 * 86400e3;   // un dispositivo resta collegato 30 giorni
const TUTTI = '*';                  // riga di `tentativi` col tetto per tutti gli indirizzi
// scrypt (node:crypto, nessuna dipendenza): lento apposta, rende costoso provare i 100 milioni di PIN anche a chi copiasse il DB.
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const hash = (pin, sale) => new Promise((ok, ko) => crypto.scrypt(pin, sale, 64, SCRYPT, (e, k) => (e ? ko(e) : ok(k))));
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

const q = {
  principale: db.prepare("SELECT id FROM pin WHERE tipo = 'principale' AND revocato_il IS NULL"),
  validi: db.prepare('SELECT id, hash, sale FROM pin WHERE revocato_il IS NULL AND (scade_il IS NULL OR scade_il > ?)'),
  creaPin: db.prepare('INSERT INTO pin (tipo, nome, hash, sale, scade_il, creato_il) VALUES (?, ?, ?, ?, ?, ?)'),
  creaSessione: db.prepare('INSERT INTO sessioni (pin_id, hash_token, dispositivo, creata_il, ultimo_accesso, scade_il) VALUES (?, ?, ?, ?, ?, ?)'),
  sessione: db.prepare(`SELECT s.id, s.scade_il, s.ultimo_accesso, p.tipo FROM sessioni s JOIN pin p ON p.id = s.pin_id
    WHERE s.hash_token = ? AND s.scade_il > ? AND p.revocato_il IS NULL AND (p.scade_il IS NULL OR p.scade_il > ?)`),
  tocca: db.prepare('UPDATE sessioni SET ultimo_accesso = ? WHERE id = ?'),
  chiudi: db.prepare('DELETE FROM sessioni WHERE id = ?'),
  tentativi: db.prepare('SELECT errori, ultimo, bloccato_fino FROM tentativi WHERE indirizzo = ?'),
  segna: db.prepare(`INSERT INTO tentativi (indirizzo, errori, ultimo, bloccato_fino) VALUES (?, ?, ?, ?)
    ON CONFLICT(indirizzo) DO UPDATE SET errori = excluded.errori, ultimo = excluded.ultimo, bloccato_fino = excluded.bloccato_fino`),
  azzera: db.prepare('DELETE FROM tentativi WHERE indirizzo = ?'),
  potaSessioni: db.prepare('DELETE FROM sessioni WHERE scade_il < ?'),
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
    const atteso = Buffer.from(p.hash, 'hex'), h = await hash(pin, Buffer.from(p.sale, 'hex'));
    if (h.length === atteso.length && crypto.timingSafeEqual(h, atteso)) return p;
  }
  return null;
}

const bloccatoPer = (fino) => bloccato(`Troppi tentativi: riprova tra ${Math.ceil((fino - Date.now()) / 60e3)} min`, { bloccatoFino: fino });

async function entra(pin, indirizzo, dispositivo) {
  if (!haPrincipale()) throw conflitto('Crea prima il PIN', { primo: true });
  const ora = Date.now();
  const a = regole.conta(q.tentativi.get(indirizzo), ora, regole.MAX_ERRORI), g = regole.conta(q.tentativi.get(TUTTI), ora, regole.MAX_ERRORI_TUTTI);
  if (a.bloccatoFino || g.bloccatoFino) throw bloccatoPer(Math.max(a.bloccatoFino || 0, g.bloccatoFino || 0));
  tx(() => { for (const [k, r] of [[indirizzo, a.riga], [TUTTI, g.riga]]) q.segna.run(k, r.errori, r.ultimo, r.bloccato_fino); });
  const p = regole.formato(pin) ? await trova(pin) : null;
  if (p) { q.azzera.run(indirizzo); return apriSessione(p.id, dispositivo); }
  const restano = Math.min(a.restano, g.restano);
  if (restano <= 0) {
    addLog('avviso', 'Accesso bloccato per 15 minuti: troppi PIN errati');
    throw bloccatoPer(Math.max(a.riga.bloccato_fino, g.riga.bloccato_fino));
  }
  throw nonAutorizzato('PIN errato', { restano });
}

// Stato per la schermata PIN: c'è da creare il primo PIN? questo dispositivo è collegato? c'è un blocco in corso?
function stato(token, indirizzo) {
  const s = sessione(token), ora = Date.now();
  const fino = Math.max(...[indirizzo, TUTTI].map(k => q.tentativi.get(k)?.bloccato_fino || 0));
  return { primo: !haPrincipale(), collegato: !!s, tipo: s?.tipo || null, scade: s?.scade_il || null, bloccatoFino: fino > ora ? fino : null };
}

const esci = (token) => { const s = sessione(token); if (s) q.chiudi.run(s.id); };

// Sessioni scadute e tentativi vecchi (oltre un giorno, senza blocco in corso): si tolgono con la potatura del server.
function pota(ora = Date.now()) {
  return { sessioni: Number(q.potaSessioni.run(ora).changes), tentativi: Number(q.potaTentativi.run(ora - 86400e3, ora).changes) };
}

// Reset dal server (npm run reset-pin): via il PIN principale, tutte le sessioni e i blocchi. L'app chiederà un PIN nuovo.
function reset() {
  tx(() => { q.togliPrincipale.run(); q.togliSessioni.run(); q.togliTentativi.run(); });
  addLog('accesso', 'PIN principale reimpostato dal server: tutti i dispositivi scollegati');
}

module.exports = { COOKIE, SESSIONE_MS, sessione, primo, entra, stato, esci, pota, reset, haPrincipale };
