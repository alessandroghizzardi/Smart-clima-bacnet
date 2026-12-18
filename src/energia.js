// Fotovoltaico (FusionSolar): collegamento, letture ogni 5 minuti e dati salvati per Home, sezione Fotovoltaico e Programma.
// Il telefono non chiama mai Huawei: legge solo da qui. Solo letture, nessun comando all'inverter.
// - ogni 5 minuti: potenza adesso e totali di oggi (3 chiamate, il limite di Huawei è 1 ogni 5 minuti per tipo);
// - ogni 2 ore: la curva ufficiale di oggi, che riempie i punti persi; una volta al giorno: curva di ieri, totali di
//   giorni, mesi e anni, e impianto (nome, posizione per alba e tramonto);
// - password rifiutata: letture ferme finché non la si aggiorna, per non far bloccare l'utente da Huawei;
// - troppe richieste: pausa di 10 minuti.
// La password è cifrata nel database (segreti.js) e non torna mai al telefono.
const crypto = require('crypto');
const cfg = require('./config');
const fv = cfg.mock ? require('./mock-fv') : require('./fv-reale');
const { db, tx, addLog, kvGet, kvSet } = require('./db');
const segreti = require('./segreti');
const E = require('./engine/energia');
const { nonValido, conflitto, impianto: errImpianto } = require('./errori');

const K = { attiva: 'fv.attiva', conto: 'fv.conto', impianto: 'fv.impianto', stato: 'fv.stato', ultimo: 'fv.ultimo', fatti: 'fv.fatti' };
const CICLO_MS = 5 * 60e3 + 5e3, PAUSA_LIMITE_MS = 10 * 60e3, CURVA_OGNI_MS = 2 * 3600e3, PROVA_VALE_MS = 10 * 60e3;
const SERVER_PREDEFINITO = 'https://eu5.fusionsolar.huawei.com';

const q = {
  punto: db.prepare('INSERT INTO fv_punti (ts, giorno, fv, rete) VALUES (?, ?, ?, ?) ON CONFLICT(ts) DO UPDATE SET fv=COALESCE(excluded.fv, fv), rete=COALESCE(excluded.rete, rete)'),
  punti: db.prepare('SELECT ts, fv, rete FROM fv_punti WHERE giorno = ? ORDER BY ts'),
  totale: db.prepare(`INSERT INTO fv_totali (periodo, prodotto, consumato, immesso, autoconsumo, comprato, aggiornato) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(periodo) DO UPDATE SET prodotto=excluded.prodotto, consumato=excluded.consumato, immesso=excluded.immesso, autoconsumo=excluded.autoconsumo, comprato=excluded.comprato, aggiornato=excluded.aggiornato`),
  totali: db.prepare('SELECT periodo, prodotto, consumato, immesso, autoconsumo, comprato FROM fv_totali WHERE periodo LIKE ? ORDER BY periodo'),
  totaleDi: db.prepare('SELECT prodotto, consumato, immesso, autoconsumo, comprato, aggiornato FROM fv_totali WHERE periodo = ?'),
  primoAnno: db.prepare('SELECT MIN(substr(periodo, 1, 4)) AS a FROM fv_totali'),
};

// Giorni nel fuso dell'impianto: '2026-12-16', '2026-12', '2026'.
const giornoDi = (ts) => new Date(ts).toLocaleDateString('sv-SE', { timeZone: cfg.timezone });
const inizioDi = (giorno) => { const [a, m, g] = giorno.split('-').map(Number); return new Date(a, m - 1, g).getTime(); };

const attiva = () => kvGet(K.attiva) === true;
const conto = () => kvGet(K.conto);
// Collegato: attivo e con utente e password salvati. Solo così la sezione e la voce del menu hanno senso.
const collegato = () => attiva() && !!(conto()?.utente && conto()?.password);
const statoSalvato = () => kvGet(K.stato) || {};
const fatti = () => kvGet(K.fatti) || {};
const segnaFatto = (k, v) => kvSet(K.fatti, { ...fatti(), [k]: v });
// Account con la password in chiaro, solo in memoria e solo per fv-reale.js. null se la password non si decifra più.
function account() {
  const c = conto();
  if (!c?.utente || !c?.password) return null;
  const password = segreti.decifra(c.password);
  return password ? { server: c.server, utente: c.utente, password } : null;
}

function segnaErrore(e) {
  const s = statoSalvato(), tipo = e.tipo || 'altro';
  const nuovo = s.errore !== tipo;
  kvSet(K.stato, { errore: tipo, dal: nuovo ? Date.now() : s.dal, messaggio: String(e.message).slice(0, 200), pausaFino: tipo === 'limite' ? Date.now() + PAUSA_LIMITE_MS : null });
  if (nuovo) addLog('avviso', tipo === 'rifiutata' ? 'Fotovoltaico: Huawei ha rifiutato utente o password, letture ferme finché non la aggiorni in Sistema › Fotovoltaico'
    : tipo === 'limite' ? 'Fotovoltaico: Huawei chiede di fare meno richieste, riprovo tra 10 minuti'
      : `Fotovoltaico: lettura non riuscita (${e.message})`);
}
function segnaOk() {
  const s = statoSalvato();
  if (s.errore) addLog('lettura', 'Fotovoltaico: letture di nuovo regolari');
  kvSet(K.stato, { errore: null, dal: null, messaggio: null, pausaFino: null });
}

const salvaPunti = (punti) => tx(() => { for (const [ts, a, b] of punti) q.punto.run(ts, giornoDi(ts), a, b); });
const kWh = (v) => (v == null ? null : Math.round(v * 100) / 100);   // centesimi di kWh: niente resti delle sottrazioni
const salvaTotale = (periodo, t) => t && q.totale.run(periodo, kWh(t.prodotto), kWh(t.consumato), kWh(t.immesso), kWh(t.autoconsumo), kWh(t.comprato), Date.now());
const salvaTotali = (righe, fmt) => tx(() => { for (const [ts, t] of righe) if (t.prodotto != null || t.consumato != null) salvaTotale(fmt(giornoDi(ts)), t); });

// Le letture facoltative (curve e totali) non fermano quelle di adesso: un errore si annota e si riprova al giro dopo.
async function facoltativa(nome, fn) {
  try { await fn(); return true; } catch (e) {
    if (e.tipo === 'rifiutata' || e.tipo === 'irraggiungibile') throw e;
    console.warn(`[fotovoltaico] ${nome} non riuscita: ${e.message}`);
    return e.tipo === 'limite';   // troppe richieste per questo tipo: si salta fino al prossimo turno
  }
}

let timer = null, inCorso = null;
async function ciclo() {
  if (!attiva()) return;
  const s = statoSalvato();
  if (s.errore === 'rifiutata' || (s.pausaFino && s.pausaFino > Date.now())) return;
  const acc = account();
  if (!acc) return;
  try {
    const ora = Date.now(), oggi = giornoDi(ora), f = fatti();
    let imp = kvGet(K.impianto);
    if (!imp || f.impianto !== oggi) { imp = await fv.prova(acc); kvSet(K.impianto, imp); segnaFatto('impianto', oggi); }
    const a = await fv.adesso(acc, imp);
    kvSet(K.ultimo, a);
    salvaPunti([[Math.floor(a.ts / 300e3) * 300e3, a.fv, a.rete]]);
    salvaTotale(oggi, E.totaliOggi(a.oggi));
    segnaOk();
    if (!f.curva || ora - f.curva > CURVA_OGNI_MS) {
      if (await facoltativa('curva di oggi', async () => salvaPunti(await fv.curva(acc, imp, inizioDi(oggi))))) segnaFatto('curva', ora);
    }
    const ieri = giornoDi(inizioDi(oggi) - 12 * 3600e3);
    if (f.ieri !== ieri && await facoltativa('curva di ieri', async () => salvaPunti(await fv.curva(acc, imp, inizioDi(ieri))))) segnaFatto('ieri', ieri);
    if (f.totali !== oggi && await facoltativa('totali', async () => {
      salvaTotali(await fv.totali(acc, imp, 'giorno', inizioDi(ieri)), (g) => g);
      salvaTotali(await fv.totali(acc, imp, 'mese', inizioDi(oggi)), (g) => g.slice(0, 7));
      salvaTotali(await fv.totali(acc, imp, 'anno', inizioDi(oggi)), (g) => g.slice(0, 4));
    })) segnaFatto('totali', oggi);
  } catch (e) { segnaErrore(e); }
}
const giro = () => { inCorso = ciclo().finally(() => { inCorso = null; }); return inCorso; };
function avvia() {
  if (timer) return;
  const passo = () => { timer = setTimeout(async () => { await giro(); if (timer) passo(); }, CICLO_MS); timer.unref?.(); };
  setTimeout(giro, 5000).unref?.();
  passo();
}
function ferma() { clearTimeout(timer); timer = null; }

// ---- configurazione (Sistema › Fotovoltaico). Mai la password, mai codici o posizione dell'impianto.
function quadro() {
  const c = conto(), s = statoSalvato(), imp = kvGet(K.impianto), u = kvGet(K.ultimo);
  const configurato = !!(c?.utente && c?.password);
  return {
    attiva: attiva(),
    conto: { utente: c?.utente || '', server: c?.server || SERVER_PREDEFINITO, password: !!c?.password, passwordLeggibile: !c?.password || !!segreti.decifra(c.password) },
    impianto: imp ? { nome: imp.nome, inverter: imp.inverter?.modello || null, contatore: !!imp.contatore, potenza: imp.potenza } : null,
    stato: E.stato({ attiva: attiva(), configurato, errore: s.errore, ultimo: u?.ts }),
    errore: s.errore || null, dal: s.dal || null, ultimo: u?.ts || null, server: c?.server || SERVER_PREDEFINITO,
  };
}

function imposta(body) {
  if (typeof body?.attiva !== 'boolean') throw nonValido('Scegli se attivare o spegnere il fotovoltaico');
  kvSet(K.attiva, body.attiva);
  addLog('impostazioni', `Fotovoltaico ${body.attiva ? 'attivato' : 'spento'}`);
  if (body.attiva) { avvia(); if (account()) setImmediate(giro); } else ferma();
  return quadro();
}

// Dati del modulo: utente e server obbligatori; la password se manca resta quella salvata.
function datiModulo(body) {
  const utente = typeof body?.utente === 'string' ? body.utente.trim() : '';
  if (!utente || utente.length > 100) throw nonValido('Scrivi l\'utente API creato dall\'installatore');
  const server = fv.validaServer(body?.server || SERVER_PREDEFINITO);
  if (!server) throw nonValido('Server non valido: usa l\'indirizzo https di FusionSolar, per esempio https://eu5.fusionsolar.huawei.com');
  let password = typeof body?.password === 'string' && body.password !== '' ? body.password : null;
  if (password && password.length > 200) throw nonValido('Password troppo lunga');
  if (!password) {
    const c = conto();
    password = c?.password && c.utente === utente ? segreti.decifra(c.password) : null;
    if (!password) throw nonValido('Scrivi la password dell\'utente API');
  }
  return { utente, server, password };
}

const MSG = {
  rifiutata: 'Huawei non accetta utente o password: controllali o chiedili all\'installatore',
  limite: 'Huawei chiede di fare meno richieste: riprova tra qualche minuto',
  irraggiungibile: 'FusionSolar non risponde: riprova tra qualche minuto',
  permesso: 'L\'utente API non ha accesso ai dati dell\'impianto: chiedi all\'installatore di abilitarlo',
};
const errUtente = (e) => (e.tipo === 'rifiutata' ? conflitto(MSG.rifiutata) : errImpianto(MSG[e.tipo] || `Collegamento non riuscito: ${e.message}`));

// «Prova collegamento»: trova impianto, inverter e contatore. L'esito vale 10 minuti, così «Salva» non rifà il login.
let provato = null;
const firma = (d) => crypto.createHash('sha256').update(`${d.server}\n${d.utente}\n${d.password}`).digest('hex');
async function prova(body) {
  const d = datiModulo(body);
  let imp;
  try { imp = await fv.prova(d); } catch (e) { throw errUtente(e); }
  provato = { firma: firma(d), imp, il: Date.now() };
  return { impianto: { nome: imp.nome, inverter: imp.inverter?.modello || null, contatore: !!imp.contatore, potenza: imp.potenza } };
}
async function salva(body) {
  const d = datiModulo(body);
  let imp = provato && provato.firma === firma(d) && Date.now() - provato.il < PROVA_VALE_MS ? provato.imp : null;
  if (!imp) { try { imp = await fv.prova(d); } catch (e) { throw errUtente(e); } }
  provato = null;
  kvSet(K.conto, { utente: d.utente, server: d.server, password: segreti.cifra(d.password) });
  kvSet(K.impianto, imp); segnaFatto('impianto', giornoDi(Date.now()));
  kvSet(K.stato, {});
  if (!attiva()) kvSet(K.attiva, true);
  addLog('impostazioni', `Fotovoltaico collegato: impianto «${imp.nome}», utente ${d.utente}`);
  avvia(); setImmediate(giro);
  return quadro();
}

// ---- dati per l'app
const tondo = (v, n = 3) => (v == null ? null : Math.round(v * 10 ** n) / 10 ** n);
function adesso() {
  const u = kvGet(K.ultimo), imp = kvGet(K.impianto), q0 = quadro();
  const fl = u ? E.flussi(u.fv, u.rete) : { casa: null, daFv: null };
  return { stato: q0.stato, errore: q0.errore, dal: q0.dal, ts: u?.ts || null, fv: tondo(u?.fv), rete: tondo(u?.rete), casa: tondo(fl.casa), daFv: tondo(fl.daFv),
    notte: notte(imp) };
}
// «È notte»: alba e tramonto del meteo se c'è (un solo calcolo), altrimenti quelli calcolati dalla posizione.
function notte(imp, ora = Date.now()) {
  const s = require('./meteo').sole(ora);   // richiesto qui: meteo.js usa a sua volta questo modulo
  if (s) return ora < s.alba || ora > s.tramonto;
  return imp ? E.notte(imp.lat, imp.lon, ora) : null;
}
// Per il Programma (fasi collegate al fotovoltaico): collegato, dato valido (non più vecchio di 15 minuti) e produzione in kW.
function perProgramma() {
  const u = kvGet(K.ultimo), q0 = quadro();
  return { collegato: collegato(), ok: q0.stato === 'ok', kw: u?.fv ?? null, ts: u?.ts || null };
}
const totaleDi = (periodo) => { const r = q.totaleDi.get(periodo); return r ? { ...r } : null; };

// vista giorno: curva ogni 5 minuti, buchi, totali del giorno; mese: totali per giorno; anno: totali per mese.
// riepilogo (testa della sezione): oggi con la sua curva, il mese in corso giorno per giorno, gli ultimi 7 giorni
// (anche a cavallo di due mesi) e il primo anno con dati, che limita le frecce. Un giorno senza totali resta null.
function dati(vista = 'giorno', data) {
  if (!attiva()) throw conflitto('Il fotovoltaico non è collegato: si attiva in Sistema › Fotovoltaico');
  const oggi = giornoDi(Date.now());
  if (vista === 'riepilogo') {
    const m = oggi.slice(0, 7), inizio = inizioDi(oggi);
    const ultimi = Array.from({ length: 7 }, (_, i) => giornoDi(inizio - (6 - i) * 86400e3 + 12 * 3600e3)).map(g => ({ periodo: g, totale: totaleDi(g) }));
    return { vista, oggi, adesso: adesso(), punti: q.punti.all(oggi).map(r => [r.ts, r.fv, r.rete]), totali: totaleDi(oggi),
      mese: { data: m, totale: totaleDi(m), periodi: q.totali.all(m + '-__').map(r => ({ ...r })) }, ultimi, primoAnno: q.primoAnno.get()?.a || oggi.slice(0, 4) };
  }
  if (vista === 'giorno') {
    const g = /^\d{4}-\d{2}-\d{2}$/.test(data || '') ? data : oggi, inizio = inizioDi(g);
    const fine = g === oggi ? Math.min(Date.now(), inizio + 86400e3) : inizioDi(giornoDi(inizio + 36 * 3600e3));
    const punti = q.punti.all(g).map(r => [r.ts, r.fv, r.rete]);
    return { vista, data: g, adesso: adesso(), punti, buchi: E.buchi(punti, inizio, fine), totali: totaleDi(g) };
  }
  if (vista === 'mese') {
    const m = /^\d{4}-\d{2}$/.test(data || '') ? data : oggi.slice(0, 7);
    return { vista, data: m, totale: totaleDi(m), periodi: q.totali.all(m + '-__').map(r => ({ ...r })) };
  }
  if (vista === 'anno') {
    const a = /^\d{4}$/.test(data || '') ? data : oggi.slice(0, 4);
    return { vista, data: a, totale: totaleDi(a), periodi: q.totali.all(a + '-__').filter(r => r.periodo.length === 7).map(r => ({ ...r })) };
  }
  throw nonValido('Vista non valida: scegli giorno, mese o anno');
}

if (attiva()) setImmediate(avvia);
module.exports = { attiva, collegato, quadro, imposta, prova, salva, dati, adesso, perProgramma, avvia, ferma, giro, _q: q };
