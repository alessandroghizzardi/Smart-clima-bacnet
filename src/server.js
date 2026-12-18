const fs = require('fs'), path = require('path'), crypto = require('crypto');
const express = require('express');
const cfg = require('./config');
const { db, addLog, pota, backupGiornaliero } = require('./db');
const units = require('./units');
const bac = require('./plant');
const poller = require('./poller');
const scenes = require('./scenes');
const runner = require('./engine/runner');
const repoScenari = require('./repo/scenari');
const repoAmbienti = require('./repo/ambienti');
const vAmbiente = require('./engine/ambienti').valida;
const logic = require('./engine/logic');
const push = require('./push');
const clock = require('./clock');
const impostazioni = require('./impostazioni');
const nomi = require('./engine/nomi');
const accesso = require('./accesso');
const casa = require('./casa');
const allarme = require('./allarme');
const energia = require('./energia');
const meteo = require('./meteo');
const VERSIONE_APP = require('../package.json').version;
const { dispositivo, cookie } = require('./engine/pin');
const { HTTP, nonValido, nonTrovato, conflitto, vietato } = require('./errori');

const app = express();
app.use(express.json());
// Dietro un proxy sulla stessa macchina (es. Tailscale Funnel): indirizzo del client e HTTPS dalle intestazioni X-Forwarded-*.
// Da qualsiasi altro indirizzo le intestazioni si ignorano, così nessuno può fingere un indirizzo per aggirare il blocco.
app.set('trust proxy', 'loopback');
// Errori con codice (errori.js) → 400/403/404/409/503 con il loro messaggio, già scritto per l'utente.
// Tutto il resto è un imprevisto: dettaglio nel registro, a schermo un messaggio generico (CODE_POLICY §2 e §5).
const IMPREVISTO = 'Errore imprevisto del server: riprova. Se si ripete, guarda il registro in Altro';
function rispondiErrore(e, req, res) {
  const stato = HTTP[e.code];
  if (stato) return res.status(stato).json({ ...e.dati, errore: e.message });
  console.error(e);
  addLog('errore', `${req.method} ${req.path}: ${e.message}`);
  res.status(500).json({ errore: IMPREVISTO });
}
const wrap = (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch(e => rispondiErrore(e, req, res));

// ---- accesso con PIN (src/accesso.js). Libere solo queste rotte; tutte le altre /api/* chiedono una sessione valida.
const token = (req) => cookie(req.headers.cookie, accesso.COOKIE);
// Cookie della sessione: HttpOnly (JavaScript non lo legge), SameSite=Strict, Secure solo se la richiesta arriva in HTTPS.
const metticookie = (req, res, s) => res.cookie(accesso.COOKIE, s.token, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: accesso.SESSIONE_MS, path: '/' });
const pinDi = (req) => typeof req.body?.pin === 'string' ? req.body.pin : '';
app.get('/api/accesso/stato', (req, res) => res.json(accesso.stato(token(req), req.ip)));
app.post('/api/accesso/primo', wrap(async (req, res) => { const s = await accesso.primo(pinDi(req), dispositivo(req.get('user-agent'))); metticookie(req, res, s); res.json({ scade: s.scade }); }));
app.post('/api/accesso/entra', wrap(async (req, res) => { const s = await accesso.entra(pinDi(req), req.ip, dispositivo(req.get('user-agent'))); metticookie(req, res, s); res.json({ scade: s.scade }); }));
app.post('/api/accesso/esci', (req, res) => { accesso.esci(token(req)); res.clearCookie(accesso.COOKIE, { path: '/' }); res.json({ ok: true }); });
app.use('/api', (req, res, next) => {
  const s = accesso.sessione(token(req));
  if (s) { req.sessione = s; return next(); }
  const primo = !accesso.haPrincipale();
  res.status(401).json({ errore: primo ? 'Crea il PIN per usare l\'app' : 'Accesso scaduto: inserisci il PIN per continuare', accesso: primo ? 'primo' : 'pin' });
});

// Gestione dell'accesso: solo con il PIN principale (gli ospiti non vedono la sezione Accesso).
const soloPrincipale = (req, res, next) => (req.sessione.tipo === 'principale' ? next() : rispondiErrore(vietato('Solo chi ha il PIN principale può gestire l\'accesso'), req, res));
app.get('/api/accesso', soloPrincipale, (req, res) => res.json(accesso.riepilogo(req.sessione)));
app.post('/api/accesso/cambia', soloPrincipale, wrap(async (req, res) => res.json(await accesso.cambia(req.sessione, req.ip, String(req.body?.attuale ?? ''), pinDi(req)))));
app.post('/api/accesso/scollega', soloPrincipale, (req, res) => res.json(accesso.scollegaAltri(req.sessione)));
app.get('/api/accesso/ospiti', soloPrincipale, (req, res) => res.json(accesso.ospiti()));
app.post('/api/accesso/ospiti', soloPrincipale, wrap(async (req, res) => res.json(await accesso.creaOspite(req.body))));
app.post('/api/accesso/ospiti/:id/revoca', soloPrincipale, wrap((req, res) => { accesso.revocaOspite(req.params.id); res.json({ ok: true }); }));
app.delete('/api/accesso/ospiti/:id', soloPrincipale, wrap((req, res) => { accesso.eliminaOspite(req.params.id); res.json({ ok: true }); }));

// ---- configurazione e stato
// Limiti del setpoint letti dall'impianto (ultima lettura): `setpoint` vale per tutte le unità, `limitiUnita` per ognuna.
const limitiDa = (ids) => logic.limitiDi(poller.ultimo().stato, ids, cfg.setpoint);
const limitiApp = () => ({ setpoint: { ...limitiDa(units.unita.map(u => u.id)), step: cfg.setpoint.step },
  limitiUnita: Object.fromEntries(units.unita.map(u => [u.id, limitiDa([u.id])])) });
app.get('/api/config', (req, res) => res.json({
  nome: cfg.siteName, unita: units.unita, gruppi: repoAmbienti.elenco(), pollMinutes: cfg.pollMinutes, controlMinutes: cfg.controlMinutes,
  ...limitiApp(), soglia: logic.SOGLIA, frostAlertC: cfg.frostAlertC, push: { publicKey: push.publicKey(), iscritti: push.quanti() }, nomi, versione: VERSIONE_APP,
  integrazioni: { shelly: casa.attiva(), allarme: allarme.attiva(), fotovoltaico: energia.collegato() },
}));
// Con l'impianto offline risponde comunque 200: ultimo stato noto + `errore` e ultimi avvisi/errori del registro,
// sempre con lo storico della connessione (barra anche in «Impianto e sistema»), per la schermata «Impianto non raggiungibile». `inVerifica`: server appena partito, primo
// tentativo di lettura non ancora concluso (i valori sono quelli salvati prima del riavvio).
const qErrori = db.prepare("SELECT rowid AS id, ts, tipo, testo FROM log WHERE tipo IN ('avviso','errore') ORDER BY rowid DESC LIMIT ?");
app.get('/api/state', wrap(async (req, res) => {
  const u = req.query.live === '1' ? await poller.leggiViva().catch(() => poller.ultimo()) : poller.ultimo();
  const offline = u.errore ? { erroriRecenti: qErrori.all(9) } : {};
  res.json({ ...u, connessione: poller.connessione(), ...offline, inVerifica: poller.inVerifica(), ora: clock.adesso(), tz: cfg.timezone });
}));

// ---- storico temperature
// Senza `passo`: le singole letture [ts, temp, setpoint, acceso]. Con `passo` (ms, da 5 minuti a un giorno): una media per
// intervallo e unità [inizio intervallo, temp media, setpoint medio, acceso (1 se lo era in almeno una lettura), letture].
// I grafici chiedono le medie: per 7 giorni sono ~2.500 valori invece di ~30.000 letture (circa 2 MB di JSON, lenti da
// preparare sul Raspberry e da scaricare fuori casa).
// Una query per numero di unità richieste e tipo, preparata la prima volta e poi riusata.
const qStorico = new Map();
const storico = (n, medie) => {
  const k = n + (medie ? 'm' : ''), unita = `unit IN (${Array(n).fill('?').join(',')})`;
  // Il passo arriva come numero JS, che SQLite riceve come REAL: senza CAST la divisione non sarebbe intera.
  if (!qStorico.has(k)) qStorico.set(k, db.prepare(medie
    ? `SELECT (ts / CAST(? AS INTEGER)) * CAST(? AS INTEGER) AS b, unit, AVG(temp) AS temp, AVG(setpoint) AS setpoint, MAX(acceso) AS acceso, COUNT(temp) AS n FROM readings WHERE ts BETWEEN ? AND ? AND ${unita} GROUP BY unit, b ORDER BY b`
    : `SELECT ts, unit, temp, setpoint, acceso FROM readings WHERE ts BETWEEN ? AND ? AND ${unita} ORDER BY ts`));
  return qStorico.get(k);
};
const tondo = (v) => v == null ? null : Math.round(v * 100) / 100;
app.get('/api/history', wrap((req, res) => {
  const a = Number(req.query.from) || Date.now() - 7 * 86400e3, b = Number(req.query.to) || Date.now();
  const lista = [...new Set(String(req.query.units || '').split(','))].filter(u => units.byId[u]);
  const ids = lista.length ? lista : units.unita.map(u => u.id);
  const passo = req.query.passo === undefined ? null : Math.round(Number(req.query.passo));
  if (passo !== null && !(passo >= 5 * 60e3 && passo <= 86400e3)) throw nonValido('Intervallo del grafico non valido: va da 5 minuti a un giorno');
  const out = {}; ids.forEach(i => out[i] = []);
  if (passo) for (const r of storico(ids.length, true).all(passo, passo, a, b, ...ids)) out[r.unit].push([r.b, tondo(r.temp), tondo(r.setpoint), r.acceso, r.n]);
  else for (const r of storico(ids.length).all(a, b, ...ids)) out[r.unit].push([r.ts, r.temp, r.setpoint, r.acceso]);
  res.json({ from: a, to: b, passo, serie: out });
}));

// ---- comandi diretti (unità, gruppo, tutto)
// Ogni campo è validato qui, al bordo: niente NaN, stringhe o valori fuori elenco verso l'impianto.
// Codice di modalità/ventola: solo un intero (numero o stringa numerica) presente nell'elenco. Object.hasOwn evita che
// nomi ereditati da ogni oggetto ("constructor", "toString") risultino validi; il controllo sul tipo esclude true → 1 e [2] → 2.
const codice = (v, elenco) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== ''))
  && Number.isInteger(Number(v)) && Object.hasOwn(elenco, Number(v));
function comandoValido(b) {
  const { target, power = null, setpoint = null, modo = null, ventola = null, oscillazione = null } = b || {};
  if (typeof target !== 'string' || !target) throw nonValido('Comando senza destinazione: scegli un\'unità, un ambiente o tutto l\'impianto');
  if (power !== null && power !== 'on' && power !== 'off') throw nonValido('Comando di accensione non valido: usa acceso o spento');
  if (setpoint !== null && (setpoint === '' || typeof setpoint === 'boolean' || !Number.isFinite(Number(setpoint)))) throw nonValido('Temperatura non valida: scegli un valore in gradi, per esempio 20,5');
  if (modo !== null && !codice(modo, nomi.modi)) throw nonValido('Modalità non valida: scegli tra raffrescamento, riscaldamento, ventilazione, deumidificazione e auto');
  if (ventola !== null && !codice(ventola, nomi.ventola)) throw nonValido('Velocità della ventola non valida: scegli tra bassa, media, alta e auto');
  if (oscillazione !== null && typeof oscillazione !== 'boolean') throw nonValido('Oscillazione non valida: può essere solo attiva o ferma');
  if ([power, setpoint, modo, ventola, oscillazione].every(v => v === null)) throw nonValido('Nessun comando da inviare');
  return { target, power, setpoint: setpoint === null ? null : Number(setpoint), modo: modo === null ? null : Number(modo), ventola: ventola === null ? null : Number(ventola), oscillazione };
}
app.post('/api/control', wrap(async (req, res) => {
  const c = comandoValido(req.body);
  const r = await scenes.esegui([c], `manuale ${c.target}`);
  poller.leggi(false).catch(() => {});
  res.json(r);
}));

const noteUnita = Object.fromEntries(units.unita.map(u => [u.id, true]));
const AMBIENTE_SPARITO = 'Ambiente non trovato: forse è stato eliminato da un altro telefono';
const SCENARIO_SPARITO = 'Scenario non trovato: forse è stato eliminato da un altro telefono';

// ---- ambienti (gruppi di unità, tutti modificabili)
app.get('/api/ambienti', (req, res) => res.json(repoAmbienti.elenco()));
app.post('/api/ambienti', wrap((req, res) => { const v = vAmbiente(req.body, noteUnita, repoAmbienti.elenco()); res.json({ id: repoAmbienti.crea(v.nome, v.unita) }); }));
app.put('/api/ambienti/ordine', wrap((req, res) => {
  const ids = (req.body.ids || []).map(String), ora = repoAmbienti.elenco().map(a => a.id);
  if (ids.length !== ora.length || ora.some(i => !ids.includes(i))) throw conflitto('L\'elenco degli ambienti è cambiato da un altro telefono: ricarica la pagina e riprova');
  repoAmbienti.riordina(ids); res.json({ ok: true });
}));
app.put('/api/ambienti/:id', wrap((req, res) => {
  if (!repoAmbienti.trova(req.params.id)) throw nonTrovato(AMBIENTE_SPARITO);
  const v = vAmbiente(req.body, noteUnita, repoAmbienti.elenco(), req.params.id); repoAmbienti.aggiorna(req.params.id, v.nome, v.unita); res.json({ ok: true });
}));
app.delete('/api/ambienti/:id', wrap((req, res) => { if (!repoAmbienti.trova(req.params.id)) throw nonTrovato(AMBIENTE_SPARITO); repoAmbienti.elimina(req.params.id); res.json({ ok: true }); }));

// ---- scenari a fasi, calendario (Programma) e motore
// Le azioni che toccano calendario e scenari in corso passano dal blocco esclusivo del runner.
// `avviso` = fatto, ma con qualche comando non riuscito. Un 409 con `chiedi` vuol dire «serve una scelta»: la UI apre il foglio giusto.
const situazione = (extra = {}) => ({ ...runner.situazione(), ...extra });
const dopoSpegni = (spegni) => { if (spegni) poller.leggi(false).catch(() => {}); };
const siNo = (v) => v === undefined ? undefined : v === true || v === 1 || v === '1' || v === 'true';
// ---- Casa (Shelly, src/casa.js). Integrazione e chiave del cloud: solo PIN principale; la chiave non torna mai indietro.
app.get('/api/casa', (req, res) => res.json(casa.quadro()));
app.put('/api/casa/integrazione', soloPrincipale, wrap((req, res) => res.json(casa.imposta(req.body))));
app.post('/api/casa/cloud', soloPrincipale, wrap(async (req, res) => res.json(await casa.salvaCloud(req.body))));
app.post('/api/casa/cloud/verifica', soloPrincipale, wrap(async (req, res) => res.json(await casa.verificaCloud())));
app.put('/api/casa/esterno', soloPrincipale, wrap((req, res) => res.json(casa.impostaEsterno(req.body))));
app.post('/api/casa/ricerca', wrap((req, res) => res.json(casa.cerca())));
app.put('/api/casa/dispositivi/:id', wrap((req, res) => { casa.salva(req.params.id, req.body); res.json(casa.quadro()); }));
app.delete('/api/casa/dispositivi/:id', wrap((req, res) => { casa.elimina(req.params.id); res.json({ ok: true }); }));
app.post('/api/casa/dispositivi/:id/identifica', wrap(async (req, res) => res.json(await casa.identifica(req.params.id, req.body))));
app.post('/api/casa/comando', wrap(async (req, res) => res.json(await casa.comando(req.body))));
app.post('/api/casa/riprova', wrap(async (req, res) => res.json(await casa.riprova(req.body?.chiave))));
app.post('/api/casa/spegni-tutto', wrap(async (req, res) => res.json(await casa.spegniTutto(req.body))));
app.get('/api/casa/sensori/:id', wrap(async (req, res) => res.json(await casa.sensore(req.params.id))));

// ---- Allarme (src/allarme.js): letture, e comandi che sulla centrale vera non sono implementati. Integrazione e PIN: solo PIN principale;
// il PIN non torna mai indietro.
app.get('/api/allarme', (req, res) => res.json(allarme.quadro()));
app.put('/api/allarme/integrazione', soloPrincipale, wrap((req, res) => res.json(allarme.imposta(req.body))));
app.post('/api/allarme/accesso', soloPrincipale, wrap(async (req, res) => res.json(await allarme.salvaAccesso(req.body))));
app.delete('/api/allarme/accesso/:id', soloPrincipale, wrap(async (req, res) => res.json(await allarme.eliminaAccesso(req.params.id))));
app.post('/api/allarme/leggi', wrap(async (req, res) => res.json(await allarme.rileggi(req.body))));
app.post('/api/allarme/visto', wrap((req, res) => res.json(allarme.segnaVisto())));
// Comandi (inserisci, disinserisci, escludi, includi): sulla centrale vera non sono implementati e rispondono 409, niente rete.
app.post('/api/allarme/comando/:tipo', wrap(async (req, res) => res.json(await allarme.comanda(req.params.tipo, req.body))));
app.get('/api/allarme/zone', (req, res) => res.json({ zone: allarme.zoneConf() }));
app.put('/api/allarme/zone/:n', wrap((req, res) => res.json(allarme.salvaZona(req.params.n, req.body))));

// ---- Fotovoltaico (src/energia.js), SOLA LETTURA da FusionSolar. Configurazione solo col PIN principale; la password
// non torna mai indietro. I dati li vedono tutti, ospiti compresi.
app.get('/api/fotovoltaico/config', soloPrincipale, (req, res) => res.json(energia.quadro()));
app.put('/api/fotovoltaico/integrazione', soloPrincipale, wrap((req, res) => res.json(energia.imposta(req.body))));
app.post('/api/fotovoltaico/prova', soloPrincipale, wrap(async (req, res) => res.json(await energia.prova(req.body))));
app.put('/api/fotovoltaico/config', soloPrincipale, wrap(async (req, res) => res.json(await energia.salva(req.body))));
app.get('/api/energia', wrap((req, res) => res.json(energia.dati(req.query.vista, req.query.data))));
// Meteo (src/meteo.js): previsioni Open-Meteo lette dal server, null se non c'è. Interruttore col PIN principale.
app.get('/api/meteo', (req, res) => res.json({ meteo: meteo.dati() }));
app.get('/api/meteo/config', soloPrincipale, (req, res) => res.json(meteo.quadro()));
app.put('/api/meteo/config', soloPrincipale, wrap((req, res) => res.json(meteo.imposta(req.body))));

app.get('/api/scenari', (req, res) => res.json(repoScenari.elenco()));
app.post('/api/scenari', wrap((req, res) => res.json({ id: repoScenari.crea(logic.valida(req.body, noteUnita, limitiDa)) })));   // solo «Salva»: lo scenario nasce senza giorni
app.put('/api/scenari/:id', wrap(async (req, res) => {
  if (!repoScenari.trova(req.params.id)) throw nonTrovato(SCENARIO_SPARITO);
  const e = await runner.aggiornaScenario(Number(req.params.id), logic.valida(req.body, noteUnita, limitiDa), req.body.togliDa);
  res.json({ ok: true, tolti: e.tolti });
}));
app.delete('/api/scenari/:id', wrap(async (req, res) => {
  const spegni = siNo(req.query.spegni) === true, e = await runner.cancellaScenario(Number(req.params.id), { spegni });
  dopoSpegni(spegni); res.json(situazione({ avviso: e.avviso }));
}));
app.get('/api/calendario', (req, res) => res.json(runner.situazione().settimana));
app.put('/api/calendario/:id/:giorno', wrap(async (req, res) => {
  if (typeof req.body.attiva !== 'boolean') throw nonValido('Casella non valida: ricarica la pagina e riprova');
  const spegni = siNo(req.body.spegni), e = await runner.casella(Number(req.params.id), req.params.giorno, req.body.attiva, { spegni });
  dopoSpegni(spegni); res.json(situazione({ avviso: e.avviso }));
}));
app.post('/api/calendario/risolvi', wrap(async (req, res) => {
  const e = await runner.risolvi(Number(req.body.scenario_id), req.body.giorni, req.body.tieni);
  res.json(situazione({ avviso: e.avviso, tolti: e.tolti }));
}));
app.get('/api/run', (req, res) => res.json(runner.situazione()));
app.post('/api/run/interrompi', wrap(async (req, res) => {
  const { ambito, scenario_id } = req.body || {}, spegni = siNo(req.body?.spegni) === true;
  let e;
  if (ambito === 'oggi') e = await runner.interrompiOggi({ ids: scenario_id === undefined || scenario_id === null ? undefined : [Number(scenario_id)], spegni });
  else if (ambito === 'tutto') e = await runner.interrompiTutto({ spegni });
  else throw nonValido('Scegli cosa interrompere: oggi o tutto');
  dopoSpegni(spegni); res.json(situazione({ avviso: e.avviso }));
}));
app.post('/api/run/salta', wrap(async (req, res) => {
  const f = req.body.fase;
  await runner.salta(Number(req.body.scenario_id), f === undefined || f === null ? undefined : Number(f));
  res.json(runner.situazione());
}));

// ---- notifiche push
app.post('/api/push/subscribe', wrap((req, res) => { push.salva(req.body); res.json({ ok: true }); }));
app.post('/api/push/unsubscribe', wrap((req, res) => { push.rimuovi(req.body.endpoint); res.json({ ok: true }); }));
app.post('/api/push/test', wrap(async (req, res) => res.json({ inviate: await push.invia('Prova notifica', 'Le notifiche funzionano') })));

// ---- impostazioni di sistema (tabella `impostazioni`); la modifica richiede la conferma esplicita "zona pericolo"
app.get('/api/impostazioni', (req, res) => res.json(impostazioni.elenco()));
app.put('/api/impostazioni', soloPrincipale, wrap((req, res) => {
  if (req.body.pericolo !== true) throw nonValido('Sblocca la zona pericolo per modificare le impostazioni');
  const cambi = impostazioni.salva(db, req.body.valori);
  if (cambi.length) addLog('impostazioni', 'Impostazioni modificate — ' + cambi.join('; '));
  res.json({ cambi: cambi.length, impostazioni: impostazioni.elenco() });
}));

// ---- registro
// Paginato a cursore: ?before=<id> per proseguire, ?q=<testo> per filtrare, 30 voci per pagina,
// ?tipi=comando,avvio per mostrare solo alcuni tipi (i filtri del Registro).
const qLog = db.prepare('SELECT rowid AS id, ts, tipo, testo FROM log WHERE rowid < ?1 AND testo LIKE ?2 ESCAPE \'\\\' AND (?4 IS NULL OR tipo IN (SELECT value FROM json_each(?4))) ORDER BY rowid DESC LIMIT ?3');
app.get('/api/log', (req, res) => {
  const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER, n = Math.min(Number(req.query.limit) || 30, 100), q = String(req.query.q || '');
  const tipi = req.query.tipi ? JSON.stringify(String(req.query.tipi).split(',').slice(0, 10)) : null;
  res.json(qLog.all(before, '%' + q.replace(/[\\%_]/g, '\\$&') + '%', n, tipi));
});

// index.html e manifest.json portano il nome configurato (SITE_NAME)
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const conNome = (file, fmt) => { const t = fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8').replaceAll('{{NOME}}', fmt(cfg.siteName)); return t; };
const pagina = { html: conNome('index.html', esc).replaceAll('{{UNITA}}', String(units.unita.length)), manifest: conNome('manifest.json', s => JSON.stringify(s).slice(1, -1)) };
app.get(['/', '/index.html'], (req, res) => res.type('html').send(pagina.html));
app.get('/manifest.json', (req, res) => res.type('application/manifest+json').send(pagina.manifest));
// Versione della cache del service worker: impronta dei file statici, così cambia da sola a ogni modifica (niente vNN a mano).
const pub = path.join(__dirname, '..', 'public');
const impronta = crypto.createHash('sha1');
for (const f of fs.readdirSync(pub).filter(f => fs.statSync(path.join(pub, f)).isFile()).sort()) impronta.update(f).update(fs.readFileSync(path.join(pub, f)));
const CHART_JS = path.join(__dirname, '..', 'node_modules', 'chart.js', 'dist', 'chart.umd.js');
impronta.update(cfg.siteName).update(String(units.unita.length)).update(fs.readFileSync(CHART_JS));   // nome e unità sono nella pagina in cache
const VERSIONE = impronta.digest('hex').slice(0, 10);
const sw = fs.readFileSync(path.join(pub, 'sw.js'), 'utf8').replaceAll('{{VER}}', VERSIONE).replaceAll("'{{NOME}}'", JSON.stringify(cfg.siteName));
app.get('/sw.js', (req, res) => res.type('application/javascript').set('Cache-Control', 'no-cache').send(sw));
app.use('/vendor/chart.js', express.static(CHART_JS));
app.use(express.static(pub));
app.use('/api', (req, res) => res.status(404).json({ errore: 'Funzione non disponibile: aggiorna l\'app e riprova' }));
// JSON non valido nel body e altri errori di Express: sempre { errore } in italiano, mai una pagina HTML.
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ errore: 'Richiesta non valida: ricarica la pagina e riprova' });
  rispondiErrore(err, req, res);
});

// Potatura di registro e letture storiche (ultimi 3 mesi), sessioni scadute e tentativi vecchi: all'avvio e ogni 6 ore.
const potatura = () => {
  const n = pota(); if (n.log || n.letture || n.consumi || n.fv) console.log(`[pulizia] tolte ${n.log} voci di registro, ${n.letture} letture, ${n.consumi} consumi e ${n.fv} punti del fotovoltaico oltre i 3 mesi`);
  const a = accesso.pota(); if (a.sessioni) console.log(`[pulizia] tolte ${a.sessioni} sessioni scadute`);
};
// Copia giornaliera del database (data/backup/, ultime 7). Un errore finisce nel registro, non ferma il server.
const backup = () => { try { if (backupGiornaliero().fatto) console.log('[backup] copia giornaliera del database salvata'); } catch (e) { addLog('avviso', 'Copia giornaliera del database non riuscita: ' + e.message); } };

function avviaServer() {
  const server = app.listen(cfg.port, cfg.host, () => {
    addLog('avvio', `app clima su http://${cfg.host}:${cfg.port} — impianto ${cfg.mock ? 'simulato' : cfg.bacnet.ip || 'IP non configurato'}`);
    potatura(); setInterval(potatura, 6 * 3600e3).unref();
    backup(); setInterval(backup, 3600e3).unref();
    poller.avvia(); runner.avviaTimer(); meteo.avvia();
  });
  server.on('error', e => {
    console.error(e.code === 'EADDRINUSE' ? `La porta ${cfg.port} è già in uso: chiudi l'altra istanza o cambia PORT nel file .env` : `Avvio del server non riuscito: ${e.message}`);
    process.exit(1);
  });
  // Chiusura pulita (systemd, Ctrl+C): smette di accettare richieste, aspetta il ciclo scenario in corso (max 5 s),
  // poi chiude il socket BACnet e il database.
  let chiusura = false;
  const chiudi = async (segnale) => {
    if (chiusura) return; chiusura = true;
    addLog('avvio', `arresto dell'app (${segnale})`);
    server.close();
    await Promise.race([runner.fermaTimer(), new Promise(r => setTimeout(r, 5000).unref())]);
    casa.ferma();
    energia.ferma(); meteo.ferma();
    allarme.ferma();
    try { bac.chiudi(); } catch { /* già chiuso */ }
    try { db.close(); } catch { /* già chiuso */ }
    process.exit(0);
  };
  process.on('SIGTERM', () => chiudi('SIGTERM'));
  process.on('SIGINT', () => chiudi('SIGINT'));
  process.on('unhandledRejection', e => { try { addLog('errore', 'errore non gestito: ' + (e?.message || e)); } catch { console.error(e); } });
}
if (require.main === module) avviaServer();
module.exports = { app, comandoValido };
