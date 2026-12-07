const https = require('node:https');
const webpush = require('web-push');
const cfg = require('./config');
const { db, kvGet, kvSet, addLog } = require('./db');
const { nonValido } = require('./errori');

let chiavi = kvGet('vapid');
if (!chiavi) { chiavi = webpush.generateVAPIDKeys(); kvSet('vapid', chiavi); }
webpush.setVapidDetails(cfg.vapidSubject, chiavi.publicKey, chiavi.privateKey);

// Node prova ogni indirizzo per 250 ms e poi passa al successivo: dalla rete di casa il collegamento al servizio Apple
// ne chiede di più e IPv6 non c'è, così ogni invio falliva (errore vuoto, ETIMEDOUT). Qui ogni tentativo ha 5 s.
const agent = new https.Agent({ keepAlive: true, autoSelectFamilyAttemptTimeout: 5000 });
const OPZIONI = { agent, timeout: 20000 };
// Nel registro il codice vero (HTTP o di rete): il messaggio di un errore di collegamento è vuoto.
const errore = (e) => `push: ${[e.statusCode, e.code, e.message].filter(Boolean).join(' ') || 'errore sconosciuto'}`;

const publicKey = () => chiavi.publicKey;
const q = {
  salva: db.prepare('INSERT OR REPLACE INTO push_subs (endpoint,sub) VALUES (?,?)'),
  rimuovi: db.prepare('DELETE FROM push_subs WHERE endpoint=?'),
  quanti: db.prepare('SELECT COUNT(*) n FROM push_subs'),
  tutte: db.prepare('SELECT endpoint, sub FROM push_subs'),
};

// Dell'iscrizione ricevuta dal browser si salvano solo endpoint (https) e le due chiavi: nient'altro dal body.
const testo = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;
function pulisci(sub) {
  const e = sub?.endpoint, k = sub?.keys;
  let ok = testo(e, 2048) && testo(k?.p256dh, 200) && testo(k?.auth, 100);
  if (ok) { try { ok = new URL(e).protocol === 'https:'; } catch { ok = false; } }
  if (!ok) throw nonValido('Iscrizione alle notifiche non valida: disattiva e riattiva le notifiche dal telefono');
  return { endpoint: e, keys: { p256dh: k.p256dh, auth: k.auth } };
}
const salva = (sub) => { const s = pulisci(sub); q.salva.run(s.endpoint, JSON.stringify(s)); };
const rimuovi = (endpoint) => q.rimuovi.run(String(endpoint ?? ''));
const quanti = () => q.quanti.get().n;

// `vai` (facoltativo): pagina dell'app da aprire toccando la notifica, es. «#/programma/3».
async function invia(titolo, testo, vai) {
  const subs = q.tutte.all();
  for (const s of subs) {
    try { await webpush.sendNotification(JSON.parse(s.sub), JSON.stringify({ titolo, testo, ...(vai ? { vai } : {}) }), OPZIONI); }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) rimuovi(s.endpoint); else addLog('errore', errore(e)); }
  }
  return subs.length;
}
module.exports = { publicKey, salva, rimuovi, quanti, invia, pulisci };
