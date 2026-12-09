// Allarme (centrale Bentel Absoluta), SOLA LETTURA: ogni minuto una sessione breve (collega, legge, scollega)
// tramite centrale.js. La centrale accetta una connessione alla volta: se l'app Bentel è aperta la lettura salta
// e resta l'ultimo stato noto. Con il PIN rifiutato le letture si fermano finché non si salva un PIN nuovo,
// così i tentativi sbagliati non bloccano l'utente della centrale. Nessun comando verso la centrale.
const { db, addLog, kvGet, kvSet } = require('./db');
const centrale = require('./centrale');
const repoAmbienti = require('./repo/ambienti');
const A = require('./engine/allarme');
const { nonValido, conflitto } = require('./errori');

const OGNI = 60e3;
const K = { attiva: 'allarme.attiva', accesso: 'allarme.accesso', nomi: 'allarme.nomi', ultimo: 'allarme.ultimo', dalle: 'allarme.dalle', visto: 'allarme.visto' };
const MSG = { pin: 'PIN rifiutato dalla centrale', occupata: 'la centrale è occupata (forse l\'app Bentel è aperta)', rete: 'la centrale non risponde', altro: 'lettura non riuscita' };

const q = {
  zone: db.prepare('SELECT zona, nome, ambiente_id FROM allarme_zone'),
  salva: db.prepare(`INSERT INTO allarme_zone (zona, nome, ambiente_id) VALUES (?,?,?)
    ON CONFLICT(zona) DO UPDATE SET nome=excluded.nome, ambiente_id=excluded.ambiente_id`),
};

const attiva = () => kvGet(K.attiva) === true;
// Esito dell'ultimo tentativo (in memoria): { il, ok, errore }. Al riavvio si riparte dall'ultimo stato salvato.
let tentativo = null, inCorso = null, timer = null;

async function leggi({ nomi = false } = {}) {
  if (inCorso) return inCorso;
  const acc = kvGet(K.accesso);
  if (!acc?.pin) return null;
  inCorso = (async () => {
    const caricaNomi = nomi || !kvGet(K.nomi);
    let r;
    try { r = await centrale.leggi({ host: acc.host, porta: acc.porta, pin: acc.pin, nomi: caricaNomi }); }
    catch (e) { r = { ok: false, errore: 'altro', messaggio: e.message }; }
    const ora = Date.now(), prima = tentativo;
    tentativo = { il: ora, ok: !!r.ok, errore: r.ok ? null : r.errore || 'altro' };
    if (r.ok) {
      const { nomi: n, ok, durata, ...lettura } = r; void ok; void durata;
      if (n) kvSet(K.nomi, n);
      kvSet(K.dalle, A.aggiornaDalle(kvGet(K.dalle), lettura, ora));
      kvSet(K.ultimo, { il: ora, lettura });
      kvSet(K.accesso, { ...acc, esito: 'valida', verificata_il: ora });
      if (prima && !prima.ok) addLog('avviso', 'Allarme: centrale di nuovo raggiungibile');
    } else {
      if (r.errore === 'pin') { kvSet(K.accesso, { ...acc, esito: 'pin', verificata_il: ora }); addLog('avviso', 'Allarme: PIN rifiutato dalla centrale, letture sospese finché non si salva un PIN nuovo'); }
      else if (!prima || prima.ok) addLog('avviso', `Allarme: ${MSG[r.errore] || MSG.altro}${r.messaggio ? ` (${r.messaggio})` : ''}`);
    }
    return tentativo;
  })();
  try { return await inCorso; } finally { inCorso = null; }
}

const giro = () => { if (attiva() && kvGet(K.accesso)?.esito !== 'pin') leggi().catch(e => addLog('errore', 'Allarme: ' + e.message)); };
function avvia() { if (timer) return; giro(); timer = setInterval(giro, OGNI); timer.unref?.(); }
function ferma() { clearInterval(timer); timer = null; }

// ---- quadro per l'app (il PIN non esce mai)
function quadro() {
  const acc = kvGet(K.accesso), u = kvGet(K.ultimo), ambienti = repoAmbienti.elenco().map(a => ({ id: a.id, nome: a.nome }));
  const conf = Object.fromEntries(q.zone.all().map(z => [z.zona, z]));
  const qd = A.quadro({ lettura: u?.lettura, dalle: kvGet(K.dalle) || {}, nomi: kvGet(K.nomi), conf, ambienti, visto: kvGet(K.visto) });
  // Raggiungibile: l'ultimo tentativo è andato bene, oppure (appena riavviato) l'ultima lettura salvata è recente.
  const raggiungibile = tentativo ? tentativo.ok : !!u && Date.now() - u.il < A.DATO_VECCHIO_MS;
  return {
    attiva: attiva(), letta_il: u?.il || null, inLettura: !!inCorso,
    tentativo: tentativo && { il: tentativo.il, ok: tentativo.ok, errore: tentativo.errore },
    accesso: acc ? { configurato: true, host: acc.host, porta: acc.porta, esito: acc.esito || null, verificata_il: acc.verificata_il || null } : { configurato: false },
    riassunto: A.riassunto(qd, raggiungibile),
    ...(qd || { settori: [], zone: [], problemi: [], memoria: { zone: [], daVedere: false }, senzaNome: 0, totaleZone: 0, centrale: {} }),
  };
}
// Zone per la Configurazione: tutte, anche quelle a riposo senza nome.
function zoneConf() {
  const u = kvGet(K.ultimo), nomi = kvGet(K.nomi), conf = Object.fromEntries(q.zone.all().map(z => [z.zona, z]));
  const ns = new Set([...Object.keys(u?.lettura?.zone || {}), ...Object.keys(nomi?.zone || {}), ...Object.keys(conf)].map(Number));
  return [...ns].sort((a, b) => a - b).map(n => ({ n, nome: conf[n]?.nome || null, nomeCentrale: nomi?.zone?.[n] || null, ambiente_id: conf[n]?.ambiente_id ?? null }));
}

// ---- impostazioni (solo PIN principale)
function imposta(body) {
  if (typeof body?.attiva !== 'boolean') throw nonValido('Valore non valido: ricarica la pagina e riprova');
  kvSet(K.attiva, body.attiva);
  addLog('impostazioni', `Allarme: integrazione ${body.attiva ? 'attivata' : 'spenta'}`);
  if (body.attiva) avvia(); else ferma();
  return quadro();
}
// Salva indirizzo e PIN e fa subito una lettura (con i nomi). Il PIN vuoto tiene quello salvato.
async function salvaAccesso(body) {
  const prec = kvGet(K.accesso), acc = A.validaAccesso(body, prec);
  const cambia = !prec || prec.host !== acc.host || prec.porta !== acc.porta || prec.pin !== acc.pin;
  if (!cambia && prec.esito === 'pin') throw nonValido('Questo PIN è già stato rifiutato: controlla le cifre');
  if (prec && prec.host !== acc.host) { kvSet(K.ultimo, null); kvSet(K.dalle, null); kvSet(K.nomi, null); }   // altra centrale: si riparte da zero
  kvSet(K.accesso, { ...acc, esito: null, verificata_il: null });
  addLog('impostazioni', 'Allarme: dati della centrale salvati');
  tentativo = null;
  await leggi({ nomi: true });
  if (attiva()) avvia();
  return quadro();
}
// «Verifica di nuovo» / «Riprova adesso»: una lettura subito (con i nomi se richiesto). Mai con un PIN già rifiutato.
async function rileggi(body) {
  const acc = kvGet(K.accesso);
  if (!acc) throw conflitto('Prima inserisci indirizzo e PIN della centrale in Sistema → Integrazione allarme');
  if (acc.esito === 'pin') throw conflitto('Il PIN salvato è stato rifiutato: inseriscine uno nuovo prima di riprovare');
  await leggi({ nomi: body?.nomi === true });
  return quadro();
}
function salvaZona(n, body) {
  const z = Number(n);
  if (!Number.isInteger(z) || z < 1 || z > 512) throw nonValido('Zona non valida: ricarica la pagina e riprova');
  const v = A.validaZona(body, repoAmbienti.elenco());
  q.salva.run(z, v.nome, v.ambiente_id);
  return { zone: zoneConf() };
}
function segnaVisto() { kvSet(K.visto, Date.now()); return quadro(); }

if (attiva()) setImmediate(avvia);
module.exports = { quadro, zoneConf, imposta, salvaAccesso, rileggi, salvaZona, segnaVisto, avvia, ferma, attiva };
