'use strict';
// ===== Smart Clima — front-end (HTML+JS semplice, nessuna build). Le viste sono funzioni che ritornano HTML.
const $ = (s, r = document) => r.querySelector(s);
// Nomi di modalità e ventola: arrivano dal server con /api/config (src/engine/nomi.js), vedi usaNomi().
let MODI_LUNGO = {}, MODI = {}, ORDINE_MODI = [], VENT = {}, NO_T = {}, TIPO_MODO = {};
const usaNomi = (n) => { MODI_LUNGO = n.modi; MODI = n.modiBrevi; ORDINE_MODI = n.ordineModi; VENT = n.ventolaBrevi; NO_T = n.senzaTemp; TIPO_MODO = n.TIPO_MODO; };
const GG = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'], GG_ORD = [1, 2, 3, 4, 5, 6, 0], GG_L = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];
const MES = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
// Lista «Singole unità» del grafico: quante se ne vedono a lista chiusa.
const UNITA_CHIUSE = 4;

let SALVO = false;   // salvataggio dello scenario in corso (pulsante Salva fermo)
let CFG, STATO = {}, ORA = null, TS = null, ERR = null, CONN = null, ERRORI = [], ERR_TUTTI = false, RUN = { inCorsoOggi: [], interrottiOggi: [], libereOggi: [], settimana: null }, SC = [], LOG = [];
let TAB = 'stato', SUB = null, SHEET = null, FILTRO = 'tutti', chart = null, chartH = null, chartF = null;
const S = { pt: { pw: null, sp: null, modo: null, vent: null, osc: null }, ud: null, wz: null, ph: null, am: null,
  g: { range: '1', sel: ['all'], altre: false, hist: null, applied: false }, dt: { f: null, t: null, m: null } };
let SPDRAG = null;   // slider del setpoint in trascinamento: niente render finché non si rilascia

const I = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
const IC = {
  presa: '<rect x="4" y="4" width="16" height="16" rx="5"/><path d="M10 9v2.5M14 9v2.5M9.5 15h5"/>', cloud: '<path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4.2 4.2 0 0 1-.5 8.5z"/>', wifi: '<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.6 16a5 5 0 0 1 6.8 0M12 19.5v.1"/>',
  cal: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  chev: '<path d="M9 5l7 7-7 7"/>',
  1: '<path d="M12 2v20M4.9 7l14.2 10M4.9 17L19.1 7M9 3.5l3 2.5 3-2.5M9 20.5l3-2.5 3 2.5"/>',
  2: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  3: '<circle cx="12" cy="12" r="2"/><path d="M12 10c0-4 1-7 4-7 3 0 3 4 0 6l-2.5 1.5M14 12c4 0 7 1 7 4 0 3-4 3-6 0l-1.5-2.5M12 14c0 4-1 7-4 7-3 0-3-4 0-6l2.5-1.5M10 12c-4 0-7-1-7-4 0-3 4-3 6 0l1.5 2.5"/>',
  4: '<path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z"/>',
  5: '<path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z"/>',
  gradini: '<path d="M3 20h5v-5h5v-5h5V5h3"/>',
  goccia: '<path d="M12 3c3 4 6 7 6 10.5a6 6 0 0 1-12 0C6 10 9 7 12 3z"/>',
  filtro: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 8v8M12 8v8M15 8v8"/>',
  allarme: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.4v.1"/>',
  orologio: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  boost: '<path d="M5 4h14M12 20V9M6.5 14.5 12 9l5.5 5.5"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>', loop: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 013-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 01-3 3H3"/>',
  fulmine: '<path d="M13 3L5 14h6l-1 7 8-11h-6l1-7z"/>',
  power: '<path d="M12 3v9M6.3 6.8a8 8 0 1 0 11.4 0"/>', powerNo: '<path d="M12 3v8M6.3 6.8a8 8 0 1 0 11.4 0"/><path d="M4 4l16 16"/>', termo: '<path d="M14 14.5V5a2 2 0 00-4 0v9.5a4 4 0 104 0z"/><path d="M12 11v6"/>', refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  grip: '<path d="M9 7h.01M15 7h.01M9 12h.01M15 12h.01M9 17h.01M15 17h.01" stroke-width="3.2"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', trash: '<path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v6M14 11v6"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0013.5 4h-7A2.5 2.5 0 004 6.5v7A2.5 2.5 0 006.5 16H8"/>', stop: '<circle cx="12" cy="12" r="9.5" stroke-width="2.6"/><rect x="8.3" y="8.3" width="7.4" height="7.4" rx="2" fill="currentColor" stroke="none"/>', play: '<path d="M7 4l13 8-13 8z"/>',
  warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>', err: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.8v.01"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', right: '<path d="M9 5l7 7-7 7"/>', skip: '<path d="M5 5l9 7-9 7zM18 5v14"/>', down: '<path d="M6 9l6 6 6-6"/>', left: '<path d="M15 5l-7 7 7 7"/>',
  osc: '<path d="M7 5l-4 4 4 4M17 11l4 4-4 4M3 9h13M21 15H8"/>', fermo: '<path d="M5 12h14"/>',
  chiave: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>', campana: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
  elenco: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  tel: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>', pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  ospiti: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>', esci: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10"/>',
  occhio: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', occhioNo: '<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  dado: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h.01M15 15h.01M15 9h.01M9 15h.01M12 12h.01" stroke-width="3"/>',
  tStato: '<path d="M4 11l8-7 8 7v9H4z"/>', tGraf: '<path d="M4 19V5M4 19h16M8 15l3-4 3 3 5-7"/>', tScen: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', tAmb: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10M10 20v-6h4v6"/>', tAltro: '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
  tCasa: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>', tAllarme: '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/>', tFv: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>', tConf: '<path d="M4 7h8M16 7h4M4 17h4M12 17h8M14 4v6M10 14v6"/>', tSis: '<path d="M4 5h16v11H4zM8 20h8M12 16v4"/>',
};
// ---- utilità
const NO_SERVER = 'Connessione al server non riuscita: controlla la rete e riprova';
const api = async (url, method = 'GET', body) => {
  let r;
  try { r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); }
  catch { throw Object.assign(new Error(NO_SERVER), { rete: true }); }            // «Failed to fetch» non va a schermo
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.accesso) { await chiediPin(j.accesso); return api(url, method, body); }   // PIN, poi la stessa richiesta
  if (!r.ok) throw Object.assign(new Error(j.errore || `Il server ha risposto con un errore (${r.status}): riprova`), { stato: r.status, dati: j });
  return j;
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (n, d = 1) => n == null || Number.isNaN(n) ? '–' : Number(n).toFixed(d).replace('.', ',');
const hm = (ts) => new Date(ts).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
// Limiti del setpoint letti dall'impianto: di tutte le unità, oppure (ids) l'intersezione delle unità indicate.
const LIM = (ids) => {
  let lo = CFG.setpoint?.min ?? 16, hi = CFG.setpoint?.max ?? 26;
  if (ids?.length && CFG.limitiUnita) { lo = -Infinity; hi = Infinity; for (const u of ids) { const l = CFG.limitiUnita[u]; if (l) { lo = Math.max(lo, l.min); hi = Math.min(hi, l.max); } } }
  return Number.isFinite(lo) && Number.isFinite(hi) && lo < hi ? [lo, hi] : [CFG.setpoint?.min ?? 16, CFG.setpoint?.max ?? 26];
};
const clamp = (v, [lo, hi] = LIM()) => Math.min(hi, Math.max(lo, v));
// Soglie del mantenimento (target e ritorno): confrontate con la stanza, mai inviate all'impianto → 10–30 °C.
const SOG = () => [CFG.soglia?.min ?? 10, CFG.soglia?.max ?? 30];
const LIMSC = () => LIM(S.wz?.unita);                 // setpoint dello scenario in modifica: limiti delle sue unità
const unita = (id) => CFG.unita.find(u => u.id === id) || { id, nome: id };
const grp = (id) => CFG.gruppi.find(g => g.id === id);
const gruppiVisibili = () => CFG.gruppi;
// Banner di notifica a fascia dall'alto: tipo 'ok' | 'err' | 'warn', titolo + dettaglio opzionale.
const TOAST_IC = { ok: 'check', err: 'err', warn: 'warn' };
function toast(t, tipo = 'ok', d = '') {
  const e = $('#toast'), ms = tipo === 'ok' ? 5000 : 9000;
  e.className = 't-' + tipo; e.style.setProperty('--dur', ms + 'ms');
  e.innerHTML = `<div class="ti">${I(IC[TOAST_IC[tipo]])}</div><div class="tx"><b>${esc(t)}</b>${d ? `<span>${esc(d)}</span>` : ''}</div><div class="tclose">${I(IC.close)}</div><div class="tbar"><i></i></div>`;
  e.style.display = 'flex'; void e.offsetWidth; e.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(chiudiToast, ms);
}
function chiudiToast() { const e = $('#toast'); e.classList.remove('show'); clearTimeout(toast.h); toast.h = setTimeout(() => { if (!e.classList.contains('show')) e.style.display = 'none'; }, 250); }
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dm = (s) => { const [, m, d] = s.split('-'); return `${Number(d)} ${MES[Number(m) - 1]}`; };
const dmg = (s) => { const [y, m, d] = s.split('-').map(Number); return `${GG[new Date(y, m - 1, d).getDay()]} ${d} ${MES[m - 1]}`; };
const minuti = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const hhmm = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const nomeGruppoDi = (ids) => { if (ids.length === CFG.unita.length) return 'Tutto l\'impianto'; const g = gruppiVisibili().find(g => g.unita.length === ids.length && g.unita.every(x => ids.includes(x))); return g ? g.nome : 'Selezione'; };

async function ctl(target, f, ok) {
  const [tipo, id] = target.split(':'), pw = f.power === 'on' ? true : f.power === 'off' ? false : null;
  const prima = tipo === 'unit' && STATO[id] ? { ...STATO[id] } : null;
  if (prima) {                                        // aggiornamento immediato: il tasto risponde subito
    if (pw !== null) STATO[id].acceso = pw;
    if (f.setpoint !== undefined && f.setpoint !== null) STATO[id].setpoint = f.setpoint;
    ATTESA[id] = { acceso: pw, setpoint: f.setpoint ?? null, fino: Date.now() + 25000 };   // finché l'impianto non conferma, le letture vecchie non sovrascrivono
    rerender();
  }
  try {
    const r = await api('/api/control', 'POST', { target, ...f });
    const n = (r.comandi || []).length, ko = (r.comandi || []).filter(c => !c.ok).length;
    const nome = id && CFG.unita.find(u => u.id === id)?.nome;
    if (ko) toast('Comando non riuscito', 'err', (r.comandi.find(c => !c.ok) || {}).errore || 'L\'impianto non ha risposto');
    else if (!n) toast('Già così', 'warn', 'Nessuna modifica da inviare');
    else toast(ok || 'Comando inviato', 'ok', n === 1 && nome ? nome : `${n} modifiche inviate`);
    if (ko && prima) { delete ATTESA[id]; STATO[id] = prima; rerender(); }
    // verifica: rilegge dall'impianto a 3, 8 e 15 s; avvisa solo se alla fine non ha ancora eseguito
    if (prima && !ko && pw !== null) {
      const nome = CFG.unita.find(u => u.id === id)?.nome || 'Unità';
      for (const t of [3000, 5000, 7000]) {
        await new Promise(r => setTimeout(r, t));
        await caricaStato(true);
        if (!ATTESA[id]) { caricaLog(); return; }
      }
      delete ATTESA[id]; await caricaStato(true);
      toast(`${nome} non risulta ${pw ? 'accesa' : 'spenta'}`, 'warn', 'L\'impianto non ha ancora confermato: controlla l\'unità o riprova');
      caricaLog();
    } else setTimeout(() => { caricaStato(true); caricaLog(); }, 3000);
  } catch (e) { if (prima) { delete ATTESA[id]; STATO[id] = prima; rerender(); } toast(e.message, 'err'); }
}
// Conferma in sovraimpressione (al posto di window.confirm): tocca fuori o "Annulla" per chiudere.
let CONF = null;
const conferma = (t, fn, o = {}) => { CONF = { fn }; const d = $('#dlg'); d.innerHTML = `<div class="dim" data-a="confNo"></div><div class="dlg" role="dialog" aria-modal="true"><b>${esc(o.titolo || 'Confermi?')}</b><p>${esc(t)}</p><div class="r"><button class="cta g" data-a="confNo">Annulla</button><button class="cta${o.pericolo ? ' bad' : ''}" data-a="confSi">${esc(o.ok || 'Conferma')}</button></div></div>`; };
const chiudiConf = () => { $('#dlg').innerHTML = ''; const c = CONF; CONF = null; return c; };

// ---- caricamento dati
const ATTESA = {};   // comandi inviati e non ancora confermati dall'impianto: id -> valori attesi
function applicaAttese(stato) {
  for (const [id, a] of Object.entries(ATTESA)) {
    const u = stato[id];
    if (!u || Date.now() > a.fino) { delete ATTESA[id]; continue; }
    const okP = a.acceso === null || !!u.acceso === a.acceso, okS = a.setpoint === null || Number(u.setpoint) === Number(a.setpoint);
    if (okP && okS) delete ATTESA[id];                       // confermato
    else { if (a.acceso !== null) u.acceso = a.acceso; if (a.setpoint !== null) u.setpoint = a.setpoint; }
  }
  return stato;
}
let VERIFICA = false;   // server appena riavviato: primo tentativo di lettura in corso
// Schermata di caricamento (#boot in index.html, visibile prima ancora del JS): resta finché il server dà il
// primo stato dell'impianto, al massimo BOOT_S secondi; poi, se non ha risposto, «Impianto non raggiungibile».
const BOOT_S = 10;
let BOOT = true;
function fineBoot() {
  if (!BOOT) return; BOOT = false;
  const b = document.getElementById('boot'); if (b) { b.classList.add('via'); setTimeout(() => b.remove(), 300); }
}
setTimeout(() => {
  if (!BOOT) return;
  if (CFG && (VERIFICA || !TS) && !ERR) ERR = `Nessuna risposta dall'impianto in ${BOOT_S} secondi`;
  fineBoot(); rerender();
}, BOOT_S * 1000);
async function caricaStato(live) {
  try {
    const s = await api('/api/state' + (live === true ? '?live=1' : ''));
    STATO = applicaAttese(s.stato || {}); ORA = s.ora; TS = s.ts; ERR = s.errore || null; VERIFICA = !!s.inVerifica;
    CONN = s.connessione || null; ERRORI = s.erroriRecenti || []; if (!ERR) ERR_TUTTI = false;
  } catch (e) { ERR = e.message; CONN = null; }   // server irraggiungibile: restano gli ultimi valori ricevuti
  if (TAB === 'stato' && !ERR) caricaH24();
  if (ROTTE_OK && (ERR || !VERIFICA)) fineBoot();   // all'avvio lo toglie il primo disegno completo
  rerender();
}
async function caricaRun() {
  if (document.hidden) return;                        // a pagina nascosta non serve: si ricarica al ritorno (visibilitychange)
  try { RUN = await api('/api/run'); } catch { /* restano gli ultimi dati ricevuti */ }
  if (TAB === 'programma' || SUB?.k === 'scd') { try { SC = await api('/api/scenari'); } catch {} }
  rerender();
}
let LOGFINE = false, LOGBUSY = false, LOGSC = [], LOGF = 'tutto';
let IMP = [], IMPD = {}, PERIC = false;
// Filtri del Registro: tipi delle voci (src/db.js addLog).
const LOG_FILTRI = { tutto: ['Tutto', ''], comandi: ['Comandi', 'comando,avvio'], letture: ['Letture', 'lettura'], avvisi: ['Avvisi', 'avviso,errore'], accessi: ['Accessi', 'accesso,accesso-errore'] };
const logUrl = (extra) => `/api/log?limit=30${LOG_FILTRI[LOGF][1] ? '&tipi=' + LOG_FILTRI[LOGF][1] : ''}${extra}`;
async function caricaLog() {          // prima pagina (le voci più vecchie già caricate restano)
  const f0 = LOGF;
  try {
    const f = await api(logUrl('')), min = f.length ? f[f.length - 1].id : 0;
    if (f0 !== LOGF) return;          // filtro cambiato nel frattempo
    LOG = f.concat(LOG.filter(l => l.id < min)); if (f.length < 30) LOGFINE = true;
  } catch {} rerender();
}
async function altroLog() {           // scorrimento continuo: 30 voci alla volta
  if (LOGFINE || LOGBUSY || !LOG.length) return; LOGBUSY = true;
  const f0 = LOGF;
  try { const p = await api(logUrl('&before=' + LOG[LOG.length - 1].id)); if (f0 === LOGF) { LOG = LOG.concat(p); if (p.length < 30) LOGFINE = true; } } catch {}
  LOGBUSY = false; rerender();
}
async function logScenario(nome) { try { LOGSC = await api('/api/log?limit=5&q=' + encodeURIComponent(`"${nome}"`)); } catch {} rerender(); }
function rerender() {
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT') && (SUB || a.dataset.imp || a.dataset.f)) return;      // non cancellare ciò che si sta scrivendo
  const y = scrollY, lb = document.querySelector('.logbox'), t = lb ? lb.scrollTop : 0; render(); scrollTo(0, y);
  const nb = document.querySelector('.logbox'); if (nb) nb.scrollTop = t;
}

// ---- struttura
function hdr() {
  const eta = TS ? (Date.now() - TS) / 60000 : null, offline = !!ERR, cls = eta == null ? 'bad' : eta > 10 ? 'old' : '';
  const [, m, g] = ORA ? ORA.data.split('-') : [], giorno = ORA ? `${GG[ORA.giorno]} ${Number(g)} ${MES[Number(m) - 1]}` : '';
  const h = $('#hd'); h.classList.toggle('off', offline); document.body.classList.toggle('offl', offline);
  h.innerHTML = offline
    ? `<span class="oi">${I(IC.warn)}</span><div class="ot"><b>Impianto non raggiungibile</b><span>${esc(CFG?.nome)} · ultima lettura ${TS ? hm(TS) : 'mai'}${giorno && ' · ' + giorno}</span></div><button class="ob" data-a="live">Riprova</button>`
    : `<span class="lv"><i class="${cls}"></i>${eta == null ? 'In attesa della prima lettura' : cls ? `Ultima lettura ${hm(TS)}` : 'Impianto collegato'}</span>${ORA ? `<span>·</span><span><b>${giorno}</b> · ${ORA.ora}</span>` : ''}`;
}
// ---- tablet: sotto i 600 px (o su un telefono girato) la pagina resta quella del telefono. Da 600 il menu va a sinistra
// e la pagina è una colonna centrale da 680 px (stessa soglia in style.css).
const TABLET = matchMedia('(min-width:600px) and (min-height:500px), (min-width:1024px)');
TABLET.addEventListener('change', () => rerender());
// ---- Menu: un solo componente. Le chiavi interne delle schede restano quelle di prima (stato = Home, ambienti =
// Configurazione, altro = Sistema). Casa, Allarme e Fotovoltaico compaiono solo quando la loro integrazione è attiva.
const VOCI = { stato: ['Home', 'tStato'], programma: ['Programma', 'tScen'], casa: ['Casa', 'tCasa'], allarme: ['Allarme', 'tAllarme'], grafico: ['Grafico', 'tGraf'], fotovoltaico: ['Fotovoltaico', 'tFv'], ambienti: ['Configurazione', 'tConf'], sistema: ['Sistema', 'tSis'] };
const integr = () => CFG?.integrazioni || {};
// Voci in due gruppi: le prime stanno sempre nella barra; le seconde ci stanno se in tutto sono al più 5, se no vanno in «Altro».
const vociPrime = () => ['stato', 'programma', ...(integr().shelly ? ['casa'] : []), ...(integr().allarme ? ['allarme'] : [])];
const vociAltre = () => ['grafico', ...(integr().fotovoltaico ? ['fotovoltaico'] : []), 'ambienti', 'sistema'];
const conAltro = () => vociPrime().length + vociAltre().length > 5;
let MENU_ALTRO = false;                          // telefono: pillola «Altro» aperta sopra la barra
function navBar() {
  const voce = (k, nome = VOCI[k][0], on = TAB === k, a = `data-a="tab" data-t="${k}"`, ic = VOCI[k][1]) =>
    `<button class="${on ? 'on' : ''}${k === 'grafico' ? ' sep' : ''}" ${a}>${I(IC[ic])}${nome}</button>`;
  let h;
  if (TABLET.matches || !conAltro()) {
    // tablet: tutte le voci, Grafico / Fotovoltaico / Configurazione / Sistema in un secondo gruppo; telefono: ci stanno tutte
    h = [...vociPrime(), ...vociAltre()].map(k => voce(k)).join('');
  } else {
    const dentro = vociAltre();
    h = vociPrime().map(k => voce(k)).join('')
      + voce('sistema', 'Altro', dentro.includes(TAB) || MENU_ALTRO, 'data-a="menualtro"', 'tAltro');
    // fuori dal nav: il suo backdrop-filter chiuderebbe dentro la barra anche gli elementi fissi
    // riscritto solo se cambia: a ogni render l'animazione d'apertura ripartirebbe
    const mx = MENU_ALTRO ? `<div class="mxs" data-a="menualtro"></div><div class="mpill">${dentro.map(k => voce(k)).join('')}</div>` : '';
    if ($('#mx').dataset.h !== mx) { $('#mx').innerHTML = mx; $('#mx').dataset.h = mx; }
  }
  if ((TABLET.matches || !conAltro()) && $('#mx').dataset.h) { $('#mx').innerHTML = ''; $('#mx').dataset.h = ''; }
  $('#nav').innerHTML = h;
}
// ---- rotte (hash): #/home #/grafico #/programma #/programma/<id> #/configurazione #/sistema #/sistema/<pagina> #/unita/<id>
// I vecchi indirizzi (#/stato, #/scenari, #/ambienti, #/altro) portano alla pagina nuova.
// Gli editor (scenario, fase, ambiente) non hanno una rotta propria: ricaricando si torna alla pagina di partenza.
const TABS = ['stato', 'grafico', 'programma', 'casa', 'allarme', 'fotovoltaico', 'ambienti', 'sistema'];
const SLUG = { stato: 'home', grafico: 'grafico', programma: 'programma', casa: 'casa', allarme: 'allarme', fotovoltaico: 'fotovoltaico', ambienti: 'configurazione', sistema: 'sistema' };
const DA_SLUG = { fotovoltaico: 'fotovoltaico', home: 'stato', stato: 'stato', grafico: 'grafico', programma: 'programma', scenari: 'programma', configurazione: 'ambienti', ambienti: 'ambienti', sistema: 'sistema', altro: 'sistema', casa: 'casa', allarme: 'allarme' };
let ROTTE_OK = false, SALTA_POP = false;
function rotta() {
  if (SUB?.k === 'unit') return '#/unita/' + encodeURIComponent(S.ud.id);
  if (SUB?.k === 'scd') return '#/programma/' + SUB.id;
  if (SUB?.k === 'wiz' || SUB?.k === 'ph') return S.wz?.id ? '#/programma/' + S.wz.id : '#/programma';
  if (SUB?.k === 'amb') return '#/configurazione';
  if (SUB?.k === 'shl') return '#/configurazione/shelly';
  if (SUB?.k === 'alz') return '#/configurazione/zone-allarme';
  if (SUB?.k === 'csl') return '#/casa/' + SUB.t;
  if (SUB?.k === 'csd') return '#/casa/dispositivo/' + encodeURIComponent(SUB.chiave);
  if (SUB?.k === 'css') return '#/casa/sensore/' + encodeURIComponent(SUB.id);
  if (ALTRO_ROTTE[SUB?.k]) return '#/sistema/' + ALTRO_ROTTE[SUB.k];
  return '#/' + SLUG[TAB];
}
function sincronizzaRotta() {
  if (!ROTTE_OK) return;
  const r = rotta(), h = location.hash || '#/home';
  if (h === r) return;
  if (h.startsWith('#/unita/') && r.startsWith('#/unita/')) return history.replaceState(history.state, '', r);
  if (history.state?.prima === r) { SALTA_POP = true; history.back(); }     // «indietro» nell'app = indietro nella cronologia
  else history.pushState({ prima: h }, '', r);
}
function caricaTab() { if (integr().allarme && ['allarme', 'stato', 'ambienti'].includes(TAB)) caricaAllarme(); if (TAB === 'casa' || TAB === 'ambienti') caricaCasa(); if (TAB === 'stato') { caricaH24(); caricaFvHome(true); if (integr().shelly) caricaCasa(); } if (TAB === 'grafico') caricaStorico(); if (TAB === 'programma') caricaRun(); if (TAB === 'sistema') caricaAltro(); if (TAB === 'fotovoltaico') caricaFv(true); }
function applicaRotta() {
  const [, a0, b, c] = location.hash.match(/^#\/([a-z]+)(?:\/([^/]+))?(?:\/([^/]+))?/) || [], id = b && decodeURIComponent(b), a = DA_SLUG[a0] || a0;
  SUB = null; SHEET = null;
  if (a === 'unita' && id && CFG.unita.some(u => u.id === id)) { TAB = 'stato'; apriUnita(id); }
  else {
    TAB = TABS.includes(a) ? a : 'stato';
    if (a === 'programma' && id && SC.some(s => s.id === Number(id))) ACT.scd({ id });
    if (a === 'casa' && CS_TIPI[id]) SUB = { k: 'csl', t: id, da: null };
    if (a === 'casa' && id === 'dispositivo' && c) SUB = { k: 'csd', chiave: decodeURIComponent(c), da: null };
    if (a === 'casa' && id === 'sensore' && c) { SUB = { k: 'css', id: decodeURIComponent(c), da: null }; caricaSensore(SUB.id); }
    if (a === 'ambienti' && id === 'shelly') SUB = { k: 'shl', da: null };
    if (a === 'ambienti' && id === 'zone-allarme') { SUB = { k: 'alz', da: null }; caricaZoneAllarme(); }
    const k = a === 'sistema' && Object.keys(ALTRO_ROTTE).find(x => ALTRO_ROTTE[x] === (id === 'sistema' ? 'impianto' : id));   // #/altro/sistema era «Impianto e sistema»
    if (k && (!ALTRO_PRINC.includes(k) || ME?.tipo === 'principale')) SUB = { k };
  }
  caricaTab();
}
// Tema del telefono cambiato (chiaro / scuro): si ridisegna, così grafico e legenda prendono i colori nuovi.
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => render());
addEventListener('popstate', () => { if (SALTA_POP) { SALTA_POP = false; return; } if (!ROTTE_OK) return; applicaRotta(); render(); aPosto(); });

function render() {
  if (!CFG || DRAG || SPDRAG || SW?.oriz) return;   // durante il trascinamento (ambienti, riga scenario) il DOM non va ricostruito
  sincronizzaRotta();
  hdr(); navBar();
  $('main').dataset.v = SUB?.k || TAB;            // la larghezza della pagina su tablet dipende dalla vista (style.css)
  const lato = $('#v .lato'), scorso = lato && [lato.dataset.k, lato.scrollTop];
  let h;
  if (SUB?.k === 'unit' && TABLET.matches) h = vStato(vUnit());     // tablet: l'unità si apre accanto all'elenco
  else if (SUB) h = { unit: vUnit, scd: vScd, wiz: vWiz, ph: vFase, amb: vAmb, csl: vCsTipo, csd: vCsDisp, css: vCsSens, shl: vShelly, alz: vAlZone, ...ALTRO_VISTE }[SUB.k](); else h = { stato: vStato, grafico: vGrafico, programma: vProgramma, casa: vCasa, allarme: vAllarme, fotovoltaico: vFotovoltaico, ambienti: vAmbienti, sistema: vAltro }[TAB]();
  const box = [chart, chartH, chartF].map(c => c?.canvas?.parentNode).filter(Boolean);   // contenitori dei grafici esistenti: si rimettono al loro posto invece di ricrearli
  $('#v').innerHTML = h;
  box.forEach(b => { const nuovo = $('#v #' + b.id); if (nuovo?.querySelector('canvas')) nuovo.replaceWith(b); });
  const di = $('#v .lato'); if (di && di.dataset.k === scorso?.[0]) di.scrollTop = scorso[1];   // il pannello non torna in cima
  $('#ov').innerHTML = SHEET ? vSheet() : '';
  if (SHEET?.k === 'sp') spAggiorna();
  if (!SUB && TAB === 'grafico') disegna();
  disegna24(); disegnaFv();
  nonOltre();
}
// iPhone: se la pagina nuova è più corta e lo scorrimento è ancora oltre la fine (scorrimento a inerzia in corso, ritorno
// dall'app in background), lo schermo resta vuoto con la sola barra in basso finché non si tocca. Si riporta dentro la pagina.
function nonOltre() { const max = Math.max(0, document.documentElement.scrollHeight - innerHeight); if (scrollY > max) scrollTo(0, max); }
// Cambio scheda: in cima dopo aver disegnato la pagina nuova, e di nuovo al fotogramma dopo (durante lo scorrimento a inerzia
// iOS ignora il primo scrollTo).
function inCima() { scrollTo(0, 0); requestAnimationFrame(() => scrollTo(0, 0)); }
// Posizione di scorrimento di ogni pagina: si torna in cima solo dal menu in basso; tornando indietro (pulsante, Annulla, Salva,
// gesto del telefono) la pagina riappare dov'era. La chiave distingue le pagine con la stessa rotta (dettaglio e editor).
// Il browser non rimette lui la posizione al «indietro» della cronologia: la sua arriva dopo la nostra e la annulla.
history.scrollRestoration = 'manual';
const POS = {}, vista = () => TABLET.matches && SUB?.k === 'unit' ? '#/home|' : rotta() + '|' + (SUB?.k || '');
addEventListener('scroll', () => { if (CFG) POS[vista()] = scrollY; }, { passive: true });
function aPosto() { const y = POS[vista()] || 0, f = () => scrollTo(0, y); f(); requestAnimationFrame(f); }
const wh = (t, s, extra = '') => `<div class="wh"><button class="bk" data-a="back">${I(IC.back)}</button><div><b>${esc(t)}</b><span>${esc(s || '')}</span></div>${extra}</div>`;

// ---- elementi comuni
const seg = (opts, cur, act, cls = '') => `<div class="seg ${cls}">${opts.map(([k, l]) => `<button class="${String(cur) === String(k) ? 'on' : ''}" data-a="${act}" data-v="${k}">${l}</button>`).join('')}</div>`;
const modiGrid = (cur, act) => `<div class="mg">${ORDINE_MODI.map(m => `<button class="mc m${m} ${cur === m ? 'on' : ''}" data-a="${act}" data-v="${m}">${I(IC[m])}${MODI[m]}</button>`).join('')}</div>`;
// Chip dell'unità (board «Chip delle unità»): umidità e filtro da pulire; senza dato, niente chip. Thermo tolto: il gateway lo dà sempre OFF.
const chip = (cl, ic, txt, tit = '') => `<small class="c ${cl}"${tit ? ` title="${tit}"` : ''}>${I(ic)}${txt}</small>`;
function chipRiga(s) {
  const c = [
    s.umidita != null ? chip('h', IC.goccia, s.umidita + '%', 'Umidità della stanza') : '',
    s.filtro ? chip('f', IC.filtro, 'Pulire filtro', 'Segnalato dall’unità: pulire il filtro e azzerare il segnale dal comando') : '',
  ].join('');
  return c ? `<div class="cx">${c}</div>` : '';
}
const stepSp = (v, act, data = '') => `<div class="step"><button data-a="${act}" data-d="-0.5" ${data}>${I(IC.minus)}</button><span data-a="spsheet" data-k="${act}" ${data}>${v == null ? '–' : fmt(v) + ' °C'}</span><button data-a="${act}" data-d="0.5" ${data}>${I(IC.plus)}</button></div>`;
const bst = (v, act, unit = '°C', extra = '') => `<div class="bst"><button data-a="${act}" data-d="-0.5" ${extra}>${I(IC.minus)}</button><div data-a="spsheet" data-k="${act}" ${extra}><b>${fmt(v)}</b> <small>${unit}</small></div><button data-a="${act}" data-d="0.5" ${extra}>${I(IC.plus)}</button></div>`;
const oscSeg = (cur, act) => `<div class="seg">${[[false, 'Ferma'], [true, 'Su–giù']].map(([k, l]) => `<button class="${cur === k ? 'on' : ''}" data-a="${act}" data-v="${k}">${l}</button>`).join('')}</div>`;

// ===== STATO
const idsFiltro = () => FILTRO === 'tutti' ? CFG.unita.map(u => u.id) : (grp(FILTRO)?.unita || []);
// L'ambiente scelto come filtro può essere stato eliminato (da un altro telefono): si torna a «Tutte».
function filtroValido() {
  if (FILTRO === 'tutti' || grp(FILTRO)) return true;
  FILTRO = 'tutti'; toast('Ambiente non più disponibile', 'err', 'È stato eliminato: ora vedi tutte le unità'); return false;
}
const vociFiltro = () => [['tutti', 'Tutte'], ...gruppiVisibili().map(g => [g.id, g.nome])];
const segFiltro = () => `<div class="segw"><div class="seg x">${vociFiltro().map(([k, l]) => `<button class="${FILTRO === k ? 'on' : ''}" data-a="filtro" data-v="${k}">${esc(l)}</button>`).join('')}</div></div>`;
// «dalle 08:49» (oggi), «da ieri 21:00», «dal 10/12»: da quando l'unità è accesa o spenta.
function dalleTxt(ts) {
  if (!ts) return '';
  const d = new Date(ts), oggi = new Date(), ieri = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() - 1);
  if (d.toDateString() === oggi.toDateString()) return 'dalle ' + hm(ts);
  if (d.toDateString() === ieri.toDateString()) return 'da ieri ' + hm(ts);
  return `dal ${d.getDate()}/${d.getMonth() + 1}`;
}
const giornoTxt = (ts) => { const d = new Date(ts); return `${GG[d.getDay()]} ${d.getDate()} ${MES[d.getMonth()]}`; };
const mediaTemp = () => { const t = CFG.unita.map(u => STATO[u.id]?.temp).filter(v => v != null); return t.length ? t.reduce((a, b) => a + b, 0) / t.length : null; };
const saluto = () => { const h = ORA ? Number(ORA.ora.slice(0, 2)) : 12; return h < 12 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera'; };
const bigTemp = (avg) => avg != null ? `<b>${fmt(avg)}<sup>°</sup></b>` : '<b>–</b>';   // come nel design: «13,9°», decimale grande
const durata = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad(m % 60)}`; };

// Barra «Connessione»: esito delle letture negli ultimi slot (verde ok, rosso errore, grigio nessuna lettura).
function barraConn(c, ko, stile = 'margin-bottom:4px') {
  const ora = Date.now(), fine = c.da + c.slot.length * c.slotMinuti * 60e3, pos = TS ? (TS - c.da) / (fine - c.da) * 100 : -1;
  return `<div class="panel" style="${stile}"><div class="cn"><div><b>Connessione</b></div>${ko ? `<span class="pill"><i></i>KO da ${durata(ora - ko)}</span>` : ''}</div>
      <div class="cnb">${c.slot.map(x => `<i class="${x === 'ko' ? 'k' : x ? '' : 'n'}"></i>`).join('')}</div>
      <div class="cnx"><span>${hm(c.da)}</span>${ko && pos > 15 && pos < 85 ? `<span style="left:${pos}%;transform:translateX(-50%)">${hm(TS)}</span>` : ''}<span style="right:0">${hm(ora)}</span></div></div>`;
}
// Stato con l'impianto (o il server) che non risponde: ultimi valori noti in sola lettura, storico della connessione e ultimi errori.
function vStatoOffline() {
  const ora = Date.now(), c = CONN, ko = c?.koDa || TS, avg = mediaTemp(), ids = idsFiltro();
  const tag = (l) => l.tipo === 'errore' ? '<span class="k a">Errore</span>' : '<span class="k w">Avviso</span>';
  const errori = ERR_TUTTI ? ERRORI : ERRORI.slice(0, 6), altri = ERRORI.length - errori.length;
  const conn = c ? barraConn(c, ko) : `<div class="panel"><div class="cn"><div><b>Server non raggiungibile</b><span>${esc(ERR)}</span></div></div></div>`;
  return `<div class="hero ko"><div class="l"><span>${saluto()}</span><span class="badge"><i></i>Offline</span></div>
    <h2>Nessuna comunicazione</h2><div class="big"><div>${bigTemp(avg)}</div><small>${TS ? `ultimo valore noto<br>${hm(TS)} · ${giornoTxt(TS)}` : 'nessun valore<br>ricevuto'}</small></div>
    <div class="stat"><div><b>${ko ? durata(ora - ko) : '–'}</b><span>senza risposta</span></div><div><b>${c ? c.fallite : '–'}</b><span>tentativi falliti</span></div></div></div>
  ${conn}
  ${ERRORI.length ? `<div class="lb lbr"><span>Ultimi errori</span><button data-a="tab" data-t="sistema">Registro</button></div>
  <div class="panel" style="padding:6px 14px">${errori.map(l => `<div class="lg"><time>${hm(l.ts)}</time>${tag(l)}<p>${esc(l.testo)}</p></div>`).join('')}
    ${altri > 0 ? `<button class="piu" data-a="errtutti">Mostra altri ${altri}</button>` : ''}</div>` : ''}
  <div class="lb">${TS ? `Unità · valori delle ${hm(TS)}` : 'Unità'}</div>
  <div class="offdim home">${segFiltro()}${riquadri(ids, true)}</div>`;
}
// Server appena riavviato, primo tentativo di lettura in corso: niente valori vecchi spacciati per attuali.
const vStatoAttesa = () => `<div class="hero attesa"><i class="ld" aria-hidden="true"></i><h2>Collegamento all'impianto…</h2>
  <small>${TS ? 'ultima lettura ' + hm(TS) : 'in attesa della prima lettura'}</small></div>`;
const lato = (k, h, cl = 'pane') => `<aside class="lato ${cl}" data-k="${k}">${h}</aside>`;
function vStato(scheda = '') {
  const conScheda = (h) => !scheda ? h : `${h}<div class="scrim" data-a="back"></div>${lato('u' + S.ud.id, scheda, 'drawer')}`;
  if (VERIFICA && !ERR) return conScheda(vStatoAttesa());
  if (ERR) return conScheda(vStatoOffline());
  const all = CFG.unita.map(u => STATO[u.id]).filter(Boolean), on = all.filter(s => s.acceso).length, avg = mediaTemp();
  const titolo = on === 0 ? 'La casa è spenta' : avg != null && avg < 17 ? 'La casa è fredda' : avg != null && avg < 21 ? 'La casa si sta scaldando' : 'La casa è in temperatura';
  const ids = idsFiltro();
  return conScheda(`<div class="home"><div class="hl">${titolo}</div>${cardAccese()}${cardGrafico(avg)}${cardFv()}${sezioneOggi(false)}${segFiltro()}${avvioManuale(ids)}${riquadri(ids)}${rigaAllarme()}${sezioneCasa()}</div>`);
}
// Casa in fondo alla Home: fino a 6 uscite (prima le accese) in riquadri 3:2, poi «Tutti i dispositivi».
// Sopra c'è la riga dell'allarme (v3.2), se l'integrazione è attiva.
function sezioneCasa() {
  if (!integr().shelly || !CASA?.attiva || !CASA.uscite.length) return '';
  const l = [...CASA.uscite].sort((a, b) => (b.on ? 1 : 0) - (a.on ? 1 : 0)).slice(0, 6);
  const t = (u) => `<div class="ctl${csOn(u) ? ' on' : ''}"><div class="tt"><span class="ic">${icTipo(u.tipo)}</span>${csPb(u)}</div>
    <a data-a="csApri" data-k="${esc(u.chiave)}" role="button" tabindex="0"><b>${esc(u.nome)}</b><span>${csStato(u)}</span></a></div>`;
  return `<div class="sh"><h2>Casa</h2></div><div class="cs"><div class="ht">${l.map(t).join('')}</div>
    <button class="more" data-a="tab" data-t="casa">Tutti i dispositivi${CASA.uscite.length > l.length ? ` (${CASA.uscite.length})` : ''}</button></div>`;
}
// ===== HOME (v3): titolo, card del grafico a 24 ore, «Avvio manuale» a fisarmonica, riquadri ad anello.
// Storico delle ultime 24 ore per la card: media interna per fascia di mezz'ora, ricaricata al più ogni 10 minuti.
const H24 = { pts: null, da: 0, busy: false, ora: null };
async function caricaH24(forza) {
  if (H24.busy || (!forza && H24.pts && Date.now() - H24.da < 600e3)) return;
  H24.busy = true;
  try {
    const b = Date.now(), a = b - 86400e3, F = 1800e3, h = await api(`/api/history?from=${a}&to=${b}&passo=${F}`), m = new Map();
    Object.values(h.serie).forEach(r => r.forEach(([ts, t]) => { if (t == null) return; const k = Math.floor(ts / F) * F, e = m.get(k) || [0, 0]; e[0] += t; e[1]++; m.set(k, e); }));
    H24.pts = [...m.entries()].sort((x, y) => x[0] - y[0]).map(([k, [s, n]]) => [k + F / 2, s / n]); H24.da = b;
  } catch { /* resta il grafico precedente */ }
  H24.busy = false; if (TAB === 'stato') rerender();
}
// Grafico in caricamento: un cerchio d'acqua in grafite che ondeggia (due quadrati arrotondati che ruotano sopra
// il liquido ne fanno la superficie), al centro del grafico, con la scritta sotto. Solo CSS.
const onda = (testo = 'Carico lo storico…') => `<div class="onda" role="img" aria-label="${testo}"><i class="goccia"></i><span class="ondat">${testo}</span></div>`;
// Misure di un sensore a batteria: arrivano a intervalli irregolari. Tratti continui dove le misure sono fitte,
// ponti (tratteggio leggero) sui buchi fino a 12 ore, linea interrotta solo oltre. `ts` sono i tempi in ms.
const PONTE_MAX = 12 * 3600e3;
function tratti(ts) {
  const passo = Math.min(...ts.slice(1).map((t, i) => t - ts[i])), soglia = Math.max(passo * 1.6, 3600e3), seg = [[0]], ponti = [];
  ts.forEach((t, i) => { if (!i) return; const d = t - ts[i - 1];
    if (d > soglia) { if (d <= PONTE_MAX) ponti.push([i - 1, i]); seg.push([]); }
    seg[seg.length - 1].push(i); });
  return { seg, ponti };
}
// Sensore esterno (Casa): ultima misura e storico a 24 ore, se l'integrazione è attiva e un sensore è scelto in Sistema.
const sensEsterno = () => CASA?.attiva && CASA.esterno ? CASA.sensori.find(x => x.id === CASA.esterno) || null : null;
// Grafico della card: lo stesso della sezione Grafico (graficoLinee), disegnato da disegna24 dopo il render.
function grafico24(avg) {
  H24.ora = avg;
  const dentro = !H24.pts ? onda() : H24.pts.some(x => x[0] >= Date.now() - 86400e3) || avg != null ? '<canvas id="chart24"></canvas>' : '<div class="cap">Nessuna lettura nelle ultime 24 ore</div>';
  return `<div class="chart h24" id="ch24">${dentro}</div>`;
}
function cardGrafico(avg) {
  const e = sensEsterno();
  const est = e ? `<div class="ge"><span class="v">${e.temp != null ? fmt(e.temp) : '–'}<small>°C</small></span><span class="l">esterna${e.misurato ? ' · ' + faTempo(e.misurato) : ''}</span></div>` : '';
  return `<div class="gc"><div class="gt"><div><span class="v">${avg != null ? fmt(avg) : '–'}<small>°C</small></span><span class="l">interna</span></div>${est}</div>
  ${grafico24(avg)}<div class="lgh"><span><i></i>Interna</span>${e ? '<span><i class="e"></i>Esterna</span>' : ''}<em>ultime 24 ore</em></div></div>`;
}
// «Unità accese»: quante, i primi nomi, una tacca per unità nell'ordine reale. Caldo o freddo secondo il modo più usato tra le accese.
function cardAccese() {
  const tot = CFG.unita.length, accese = CFG.unita.filter(u => STATO[u.id]?.acceso), n = accese.length;
  const conta = (m) => accese.filter(u => STATO[u.id].modo === m).length;
  const cl = !n ? ' none' : conta(1) > conta(5) ? ' cool' : '';
  const nomi = accese.slice(0, 4).map(u => esc(u.nome)).join(', ') + (n > 4 ? ` +${n - 4}` : '');
  const testo = !n ? `<b>Nessuna unità accesa</b><span>Tutte e ${tot} spente</span>` : `<b>${n === 1 ? 'Unità accesa' : 'Unità accese'}</b><span>${nomi}</span>`;
  const tacche = CFG.unita.map(u => `<i${STATO[u.id]?.acceso ? ' class="on"' : ''}></i>`).join('');
  return `<div class="onc${cl}"><div class="oh"><div class="n1"><b>${n}</b><span>su ${tot}</span></div><div class="ot">${testo}</div></div><div class="pips" aria-hidden="true">${tacche}</div></div>`;
}
// Riquadro dell'unità: anello con la temperatura, accensione, nome, modo e setpoint, una riga di stato.
const MODI_T = [1, 4, 5];   // modi che inseguono una temperatura (Raff., Auto, Risc.)
function riquadro(id, ro = false) {
  const u = unita(id), s = STATO[id] || {}, r = riferimento(id, s), pieno = s.acceso && raggiunta(r), p = pieno ? 100 : ringP(r);
  const conT = MODI_T.includes(s.modo), m = s.modo || 5;
  const da = ro ? '' : dalleTxt(s.dal);   // in sola lettura (offline) l'orario potrebbe essere vecchio: non si mostra
  const riga = s.acceso || (ro && s.modo) ? `${I(IC[m])}${MODI[m] || ''}${s.acceso && da ? ' · ' + da : ''}` : `Spento${da ? ' ' + da : ''}`;
  // Sempre, anche da spenta: temperatura impostata sull'unità e umidità misurata (senza dato, «–»).
  const mis = `<span class="mx"><span>${I(IC.termo)}${s.setpoint != null ? gradi(s.setpoint) : '–'}</span><span class="h">${I(IC.goccia)}${s.umidita != null ? s.umidita + '%' : '–'}</span></span>`;
  const s2 = s.allarme ? `<span class="s2 al">Allarme${s.codice ? ' ' + s.codice : ''}</span>`
    : s.filtro ? '<span class="s2">Pulire filtro</span>'
    : !s.acceso ? '' : !conT ? `<span class="s2">Ventola ${(VENT[s.ventola] || '').toLowerCase()}</span>`
    : pieno ? '<span class="s2">In temperatura</span>' : r.setpoint != null && s.temp != null ? `<span class="s2">${s.temp < r.setpoint ? 'Sale' : 'Scende'} a ${gradi(r.setpoint)}</span>` : '';
  const aperta = TABLET.matches && SUB?.k === 'unit' && S.ud.id === u.id;
  return `<div class="u2 ${s.acceso ? 'on' : 'off'}${ro ? ' ro' : ''}${aperta ? ' picked' : ''}" style="--c:var(--c${m});--p:${p}">
    <div class="tp"><div class="rg"><div>${gradi(s.temp)}</div></div>${ro ? '' : `<button class="pw ${s.acceso ? 'on' : ''}" data-a="upw" data-id="${u.id}" aria-label="${s.acceso ? 'Spegni' : 'Accendi'} ${esc(u.nome)}">${I(IC.power)}</button>`}</div>
    <a${ro ? '' : ` data-a="unit" data-id="${u.id}" role="button" tabindex="0"`}><b>${esc(u.nome)}</b><span class="s">${riga}</span>${s2}${mis}</a></div>`;
}
const VISIBILI = () => TABLET.matches ? 12 : 10;
function riquadri(ids, ro = false) {
  const n = VISIBILI(), chiusa = !S.tutte && ids.length > n + 1, viste = chiusa ? ids.slice(0, n) : ids;
  return `<div class="gu">${viste.map(id => riquadro(id, ro)).join('')}</div>${chiusa ? `<button class="more" data-a="tutte">Mostra tutte le ${ids.length} unità</button>` : ''}`;
}
// «Avvio manuale»: i comandi di gruppo di prima, chiusi in una fisarmonica.
function avvioManuale(ids) {
  const PT = S.pt, aperta = S.amOpen;
  // Senza modalità i pulsanti sono grafite, poi ne prendono il colore (--mc: Accendi/Spegni, --mb e --mt: fondo e segno di − e +).
  const tinta = PT.modo ? `--mc:var(--c${PT.modo});--mb:color-mix(in srgb,var(--mc) 18%,var(--card));--mt:var(--mc)` : '--mc:var(--ac);--mb:var(--ac);--mt:var(--acT)';
  const corpo = `<div class="ab" style="${tinta}">
    <div class="lab">Accensione</div><div class="sg">${[['on', 'Accendi'], ['off', 'Spegni']].map(([k, l]) => `<button class="${PT.pw === k ? 'on' : ''}" data-a="ptpw" data-v="${k}">${I(k === 'on' ? IC.power : IC.powerNo)}${l}</button>`).join('')}</div>
    <div class="lab">Modalità</div>${modiGrid(PT.modo, 'ptmodo')}
    <div class="lab">Temperatura</div>${stepSp(PT.sp, 'ptsp')}
    <div class="lab">Ventilatore</div>${seg(Object.entries(VENT), PT.vent, 'ptvent')}
    <div class="lab">Oscillazione</div>${oscSeg(PT.osc, 'ptosc')}
    <button class="cta2" data-a="ptapplica">Applica a ${ids.length} unità</button><div class="nt2">Poi puoi comunque ritoccare ogni stanza</div></div>`;
  return `<div class="ac${aperta ? ' open' : ''}"><button class="ah" data-a="amtoggle" aria-expanded="${!!aperta}"><span class="ic">${I(IC.fulmine)}</span><span><b>Avvio manuale</b><span class="s">Accendi, spegni o imposta più unità insieme</span></span>${I(IC.down).replace('<svg', '<svg class="cv"')}</button>${aperta ? corpo : ''}</div>`;
}
// Riferimento di anello e card: per un'unità in una fase a temperatura di uno scenario in corso (non a mano, stesso modo)
// è la temperatura di arrivo della fase (banner.arrivo: target del mantenimento o della fase), non il setpoint del gradino
// o del boost; in mantenimento l'unità è arrivata. Altrimenti il setpoint letto.
function riferimento(id, s) {
  if (!s.acceso) return s;
  for (const b of RUN.inCorsoOggi || []) {
    if (b.stato !== 'in_corso' || b.arrivo == null || b.modo !== s.modo) continue;
    const x = b.unita.find(v => String(v.id) === String(id));
    if (!x || x.aMano) continue;
    return x.stato === 'mant' ? { ...s, arrivata: true } : { ...s, setpoint: b.arrivo };
  }
  return s;
}
// Anello: quanto manca al riferimento (unità accese in Raff., Risc. o Auto). Vuoto a 10 gradi o più di distanza, pieno all'arrivo.
const RING_SPAN = 10;
const ringP = (s) => {
  if (!s.acceso || s.temp == null || s.setpoint == null || ![1, 4, 5].includes(s.modo)) return 0;
  const manca = s.modo === 5 ? s.setpoint - s.temp : s.modo === 1 ? s.temp - s.setpoint : Math.abs(s.temp - s.setpoint);
  return Math.round(Math.max(0, Math.min(1, 1 - manca / RING_SPAN)) * 100);
};
// Unità accesa che ha raggiunto la temperatura impostata: card a colore pieno e anello pieno. Finché non la raggiunge la card è
// in trasparenza e l'anello si riempie man mano. Auto: raggiunta entro mezzo grado. Ventilazione e deumidificazione non
// inseguono una temperatura, e senza letture non si può dire: in quei casi la card è piena.
const raggiunta = (s) => {
  if (s.arrivata) return true;
  if (s.temp == null || s.setpoint == null) return true;
  if (s.modo === 5) return s.temp >= s.setpoint;
  if (s.modo === 1) return s.temp <= s.setpoint;
  if (s.modo === 4) return Math.abs(s.temp - s.setpoint) <= 0.5;
  return true;
};
const gradi = (v) => v == null ? fmt(v) : fmt(v) + '°';

// ===== DETTAGLIO UNITÀ
function apriUnita(id) {
  const s = STATO[id] || {};
  S.ud = { id, pw: !!s.acceso, sp: s.setpoint ?? 20, modo: s.modo ?? 5, vent: s.ventola ?? 4, osc: !!s.oscillazione };
  SUB = { k: 'unit' }; if (!TABLET.matches) scrollTo(0, 0);
}
function vUnit() {
  const d = S.ud, u = unita(d.id), s = STATO[d.id] || {}, c = d.pw ? `var(--c${d.modo})` : 'var(--muted)', r = riferimento(d.id, s), p = s.acceso && raggiunta(r) ? 100 : ringP(r);
  const mod = d.pw !== !!s.acceso || d.sp !== s.setpoint || d.modo !== s.modo || d.vent !== s.ventola || d.osc !== !!s.oscillazione;   // Applica attivo solo se c'è una modifica
  return `${wh(u.nome, 'Gruppo ' + u.id)}
  <div class="panel" style="--c:${c}"><div class="u" style="--c:${c};border:0;background:none;padding:0"><div class="rw"><div class="ring" style="--p:${p}"><div>${gradi(s.temp)}</div></div><span class="rb">${I(IC[d.modo])}</span></div>
    <div class="m" style="cursor:default"><b>${MODI[d.modo]}</b><span>Temperatura attuale · aggiornato ${TS ? hm(TS) : '–'}</span>${chipRiga(s)}</div></div>${s.allarme ? `<div class="alr"><div class="ai">${I(IC.allarme)}</div><div><b>Allarme${s.codice ? ' ' + s.codice : ''}</b><span>Codice errore LG: descrizione sull’AC Smart</span></div></div>` : ''}</div>
  <div class="panel" style="--c:var(--c${d.modo})"><div class="t"><b>Operazione</b><span>${d.pw ? 'Acceso' : 'Spento'}</span></div><div class="acts">${seg([['on', 'Acceso'], ['off', 'Spento']], d.pw ? 'on' : 'off', 'udpw')}<button class="pwb ${d.pw ? 'on' : ''}" style="--c:${c}" data-a="udpwt">${I(IC.power)}</button></div>
    <div class="lbl">Modalità</div>${modiGrid(d.modo, 'udmodo')}
    <div class="lbl">Temperatura impostata</div>${bst(d.sp, 'udsp')}
    <div class="lbl">Ventilatore</div>${seg(Object.entries(VENT), d.vent, 'udvent')}
    <div class="lbl">Oscillazione</div>${oscSeg(d.osc, 'udosc')}</div>
  <div class="panel"><div class="t"><b>Limiti temperatura</b><span>${fmt(LIM()[0])} – ${fmt(LIM()[1])} °C</span></div><div class="cap" style="margin:0">Gestiti da AC Smart · sola lettura</div></div>
  <button class="cta${mod ? '' : ' off'}" style="--c:var(--c${d.modo})" data-a="udapplica">Applica</button><div style="height:20px"></div>`;
}

// ===== GRAFICO
const idsSerie = (k) => k === 'all' ? CFG.unita.map(u => u.id) : k.startsWith('g:') ? grp(k.slice(2))?.unita || [] : [k.slice(2)];
const nomeSerie = (k) => k === 'all' ? 'Tutto' : k.startsWith('g:') ? grp(k.slice(2))?.nome || 'Ambiente eliminato' : unita(k.slice(2)).nome;
function periodo() {
  const g = S.g, b = Date.now();
  if (g.range === 'c') { if (!g.applied || !S.dt.f) return null; return [new Date(S.dt.f + 'T00:00').getTime(), new Date((S.dt.t || S.dt.f) + 'T23:59:59').getTime()]; }
  return [b - Number(g.range) * 86400e3, b];
}
// Il server manda già le medie al passo del grafico (con un giorno in più per il confronto con ieri): poche migliaia di
// valori anche per 30 giorni. Mentre carica un periodo nuovo il grafico mostra l'onda; una risposta arrivata dopo un
// cambio di periodo si ignora.
let STORICO_N = 0;
async function caricaStorico() {
  const p = periodo(), n = ++STORICO_N; if (!p) { S.g.hist = null; S.g.carica = false; return rerender(); }
  const k = S.g.range + (S.g.range === 'c' ? S.dt.f + S.dt.t : '');
  if (S.g.hist?.k !== k) { S.g.carica = true; if (chart) { chart.destroy(); chart = null; } rerender(); }
  let hist = null;
  try { const passo = passoPer(p), h = await api(`/api/history?from=${p[0] - 86400e3}&to=${p[1]}&passo=${passo}`); hist = { p, k, passo, serie: h.serie }; } catch { /* resta senza dati */ }
  if (n !== STORICO_N) return;
  S.g.hist = hist; S.g.carica = false; rerender();
}
// Media delle unità della serie per intervallo: [inizio, temperatura, letture].
function calcola(k) {
  const H = S.g.hist; if (!H) return [];
  const m = new Map(); idsSerie(k).forEach(id => (H.serie[id] || []).forEach(([ts, t, , , n]) => { if (t == null) return; const e = m.get(ts) || [0, 0, 0]; e[0] += t; e[1]++; e[2] += n ?? 1; m.set(ts, e); }));
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([ts, [s, c, n]]) => [ts, s / c, n]);
}
function vGrafico() {
  const g = S.g, R = [['1', '24 ore'], ['7', '7 giorni'], ['30', '30 giorni'], ['c', 'Date…']];
  let h = `<div class="h1">Temperature</div>${seg(R, g.range, 'range')}`;
  if (g.range === 'c' && !g.applied) return h + vDate();
  const quanto = (ms) => ms < 3600e3 ? `ultimi ${ms / 60e3} min` : ms === 3600e3 ? 'ultima ora' : `ultime ${ms / 3600e3} ore`;
  const prim = g.sel[0], pts = g.carica ? [] : calcola(prim), p = periodo(), inP = p ? pts.filter(x => x[0] >= p[0]) : [];
  const ult = inP.length ? inP[inP.length - 1] : null;
  // «vs ieri»: media dell'ultima ora contro la stessa ora di ieri (le letture singole oscillano troppo per un confronto).
  const mediaOra = (t) => { const v = pts.filter(x => x[0] > t - 3600e3 && x[0] <= t).map(x => x[1]); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  let conf = ''; if (ult) { const ora = mediaOra(ult[0]), ieri = mediaOra(ult[0] - 86400e3); if (ora != null && ieri != null) { const d = Math.round((ora - ieri) * 10) / 10; conf = `<span class="dl ${d >= 0 ? 'up' : 'dn'}">${d >= 0 ? '▲' : '▼'} ${fmt(Math.abs(d))}° vs ieri</span>`; } }
  const v = inP.map(x => x[1]);
  // Card come in Home: valore grande, serie e confronto con ieri, grafico, legenda delle serie sovrapposte.
  const leg = g.sel.map(k => `<span><i style="border-color:${colore(k)}"></i>${esc(nomeSerie(k))}</span>`).join('');
  const curva = `<div class="gc"><div class="gt"><div><span class="v">${ult ? fmt(ult[1]) : '–'}<small>°C</small></span><span class="l">${esc(nomeSerie(prim))}${g.hist && !g.carica ? ' · ' + quanto(g.hist.passo) : ''}</span></div>${conf}</div><div class="chart" id="chg">${g.carica || !g.hist ? onda(g.carica ? 'Carico lo storico…' : 'Storico non disponibile: riprova tra poco') : '<canvas id="chart"></canvas>'}</div><div class="lgh">${leg}<em>${R.find(x => x[0] === g.range)[1]}</em></div></div>`;
  const scelta = `<div class="lb">Ambienti · tocca per sovrapporre</div><div class="lgd">${[['all', 'Tutto'], ...gruppiVisibili().map(x => ['g:' + x.id, x.nome])].map(([k, l]) => chipSerie(k, l)).join('')}</div>
  <div class="lb">Singole unità</div><div class="lgd">${chipUnita()}</div>`;
  let numeri = `<div class="panel"><div class="mm"><div><b>${v.length ? fmt(Math.min(...v)) + '°' : '–'}</b><br><span>min</span></div><div><b>${v.length ? fmt(v.reduce((a, b) => a + b, 0) / v.length) + '°' : '–'}</b><br><span>media</span></div><div><b>${v.length ? fmt(Math.max(...v)) + '°' : '–'}</b><br><span>max</span></div></div></div>
  <div class="cap">${v.length ? `${inP.reduce((t, x) => t + x[2], 0)} letture · una ogni ${CFG.pollMinutes} min, il grafico ne mostra la media` : 'Nessun dato nel periodo (la prima lettura può richiedere qualche minuto).'}</div>`;
  if (g.range === 'c') numeri += `<div class="cap">Periodo: ${dm(S.dt.f)}${S.dt.t && S.dt.t !== S.dt.f ? ' – ' + dm(S.dt.t) : ''}</div>`;
  return h + curva + scelta + numeri;
}
// Lista chiusa: le prime unità più quelle selezionate (una serie sul grafico resta sempre visibile anche qui).
function chipUnita() {
  const tutte = CFG.unita, aperta = S.g.altre, viste = aperta ? tutte : tutte.filter((u, i) => i < UNITA_CHIUSE || S.g.sel.includes('u:' + u.id));
  const nascoste = tutte.length - viste.length;
  const extra = aperta && tutte.length > UNITA_CHIUSE ? '<button class="alt" data-a="altre">Mostra meno</button>' : nascoste ? `<button class="alt" data-a="altre">+ altre ${nascoste}</button>` : '';
  return viste.map(u => chipSerie('u:' + u.id, u.nome)).join('') + extra;
}
// Colore di una serie: fisso per ambiente o unità (public/colori.js), non dipende da cosa è selezionato.
// La palette si ricalcola quando cambiano i colori del tema (chiaro / scuro).
let PAL = null;
function palette() {
  const st = getComputedStyle(document.documentElement), v = (n) => st.getPropertyValue(n).trim();
  const base = ['--m3', '--m1', '--m5', '--m4', '--m2'].map(v), evita = ['--ok', '--bad', '--gl'].map(v), bg = v('--bg');
  const key = [...base, ...evita, bg].join();
  if (PAL?.key !== key) PAL = { key, base, evita, tutto: v('--gl'), scuro: Colori.luce(bg) < 50, seq: [] };
  return PAL;
}
function colore(k) {
  const P = palette(); if (k === 'all') return P.tutto;
  const [t, id] = k.split(':'), ids = (t === 'g' ? CFG.gruppi : CFG.unita).map(x => String(x.id)).sort((a, b) => a - b);
  const p = Colori.posto(t, Math.max(0, ids.indexOf(id)));
  if (P.seq.length <= p) P.seq = Colori.sequenza(Math.max(p + 1, 2 * P.seq.length, 32), P);
  return P.seq[p];
}
function chipSerie(k, l) { const i = S.g.sel.indexOf(k), c = colore(k); return `<button class="${i >= 0 ? 'on' : ''}" style="--c:${c}" data-a="serie" data-k="${k}"><i></i>${esc(l)}</button>`; }
// Il grafico mostra la media per intervallo (passo), non le singole letture: tra un ciclo e l'altro del compressore
// la temperatura oscilla e le letture grezze diventano un pettine. Il passo cresce col periodo (~200 punti al massimo)
// e non scende sotto l'intervallo di lettura.
const PASSI = [15, 30, 60, 120, 240, 360, 720, 1440].map(m => m * 60e3);
const passoPer = (p) => Math.max(PASSI.find(x => (p[1] - p[0]) / x <= 200) || PASSI.at(-1), CFG.pollMinutes * 60e3);
// Stessa griglia di istanti per tutte le serie (null dove una serie non ha letture), così il tocco le mostra tutte insieme.
function medie(p, passo) {
  const mm = S.g.sel.map(k => { const m = new Map(); calcola(k).forEach(([ts, t]) => { if (ts < p[0]) return; const b = Math.floor(ts / passo) * passo, e = m.get(b) || [0, 0]; e[0] += t; e[1]++; m.set(b, e); }); return m; });
  const xs = [...new Set(mm.flatMap(m => [...m.keys()]))].sort((a, b) => a - b);
  return mm.map(m => xs.map(b => { const e = m.get(b); return { x: b + passo / 2, y: e ? e[0] / e[1] : null }; }));
}
// Dove mancano letture per più di tre intervalli la linea continua sottile, sbiadita e tratteggiata, senza riempimento.
const buco = (passo) => (c) => c.p1.parsed.x - c.p0.parsed.x > 3 * passo;
const sfuma = (c) => (ctx) => { const a = ctx.chart.chartArea; if (!a) return c + '30'; const g = ctx.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom); g.addColorStop(0, c + '38'); g.addColorStop(1, c + '00'); return g; };
// Al tocco: riga verticale tratteggiata sull'istante scelto.
const crocePlugin = (col) => ({ id: 'croce', afterDatasetsDraw(c) { const a = c.tooltip?.getActiveElements(); if (!a?.length) return; const x = a[0].element.x, k = c.ctx; k.save(); k.setLineDash([3, 3]); k.strokeStyle = col; k.beginPath(); k.moveTo(x, c.chartArea.top); k.lineTo(x, c.chartArea.bottom); k.stroke(); k.restore(); } });
// Media tratteggiata delle letture in vista (sta dentro i dati, non allarga la scala): una per le serie a sinistra (in grigio, etichetta a destra) e una per quella a destra (sensore
// esterno: nel suo colore, sul suo asse, etichetta a sinistra).
const mediaPlugin = (col) => ({ id: 'media', afterDatasetsDraw(c) {
  const riga = (dd, sc, colore, sx) => { const v = dd.flatMap(d => d.data.map(q => q.y)).filter(y => y != null); if (!v.length || !c.scales[sc]) return; const y = v.reduce((t, x) => t + x, 0) / v.length;
    const p = c.scales[sc].getPixelForValue(y), a = c.chartArea, k = c.ctx; k.save(); k.setLineDash([5, 4]); k.strokeStyle = colore; k.globalAlpha = .7; k.beginPath(); k.moveTo(a.left, p); k.lineTo(a.right, p); k.stroke();
    k.globalAlpha = 1; k.fillStyle = colore; k.font = '600 11px Inter,system-ui,sans-serif'; k.textAlign = sx ? 'left' : 'right'; k.fillText(`media ${fmt(y)}°`, sx ? a.left + 4 : a.right, p - 5); k.restore(); };
  const ds = c.data.datasets; riga(ds.filter(d => d.yAxisID !== 'y2'), 'y', col, false); const e = ds.filter(d => d.yAxisID === 'y2'); if (e.length) riga(e, 'y2', e[0].borderColor, true); } });
// Tacche dell'asse x: ogni 6 ore (24 ore), a mezzanotte (7 giorni: giorno della settimana), ogni lunedì (30 giorni).
function tacche(p, ore) {
  const d = new Date(p[0]); d.setMinutes(0, 0, 0); while (d.getHours() % Math.min(ore, 24) || (ore > 24 && d.getDay() !== 1)) d.setHours(d.getHours() + 1);
  const t = []; for (; d.getTime() <= p[1]; d.setHours(d.getHours() + ore)) t.push({ value: d.getTime() }); return t;
}
// Grafico a linee condiviso da Home e Grafico: stesso disegno e stesso tocco (riga verticale, valori di tutte le serie, media).
// `serie`: [{ label, colore, dati: [{x, y}], destra }] sulla stessa griglia di istanti (null dove una serie non ha dati).
// La prima ha la sfumatura; `destra` (sensore esterno, in salvia) sta sul suo asse a destra con la sua media.
// Se la chiave non cambia si aggiornano solo dati e periodo (niente lavoro a ogni poll).
// Fotovoltaico: `unita` 'kW', senza media, asse da 0, `ponti: false` (un null interrompe la linea: il buco resta buco);
// per serie `area` (opacità esadecimale, riempimento pieno) e `linea: false` (solo area).
// Scale con il sensore esterno: la posizione dice com'è davvero. Esterna più fredda dell'interna (in media) → sta sotto,
// in una fascia bassa sulla sua scala; più calda → sta sopra. Se i valori si sovrappongono, una scala sola per tutte e due.
function scaleEsterna(serie) {
  const val = (f) => serie.filter(f).flatMap(s => s.dati.map(q => q.y)).filter(y => y != null);
  const vi = val(s => !s.destra), ve = val(s => s.destra); if (!vi.length || !ve.length) return null;
  const li = Math.min(...vi), hi = Math.max(...vi), le = Math.min(...ve), he = Math.max(...ve);
  if (le <= hi && he >= li) { const r = { min: Math.floor(Math.min(li, le) - 0.5), max: Math.ceil(Math.max(hi, he) + 0.5) }; return { y: r, y2: { ...r } }; }
  const fascia = (lo, up, a, b) => { const t = Math.max(up - lo, 1) / (b - a), min = lo - a * t; return { min, max: min + t }; };   // [lo, up] tra le frazioni a e b dell'altezza
  const sotto = he < li;
  return sotto ? { y: fascia(li, hi, 0.42, 0.95), y2: fascia(le, he, 0.05, 0.32) } : { y: fascia(li, hi, 0.05, 0.58), y2: fascia(le, he, 0.68, 0.95) };
}
function graficoLinee(cv, vecchio, chiave, { p, passo, r, serie, unita = '°', media = true, ponti = true }) {
  if (vecchio && vecchio.canvas === cv && vecchio.$chiave === chiave) {
    serie.forEach((s, i) => { vecchio.data.datasets[i].data = s.dati; }); Object.assign(vecchio.options.scales.x, { min: p[0], max: p[1] }); const sc = scaleEsterna(serie); if (sc) { Object.assign(vecchio.options.scales.y, sc.y); Object.assign(vecchio.options.scales.y2, sc.y2); } vecchio.update('none'); return vecchio;
  }
  if (vecchio) vecchio.destroy();
  const st = getComputedStyle(document.body), css = (n) => st.getPropertyValue(n).trim(), mu = css('--muted'), ln = css('--line'), cd = css('--card'), tx = css('--text');
  const gap = buco(passo), punto = (c) => ({ pointRadius: 0, pointHoverRadius: 5, pointHoverBorderWidth: 2, pointHoverBorderColor: cd, pointHoverBackgroundColor: c, cubicInterpolationMode: 'monotone', spanGaps: ponti });
  const ds = serie.map((s, i) => { const c = s.colore; return s.destra
    ? { label: s.label, data: s.dati, yAxisID: 'y2', borderColor: c, borderWidth: 1.8, fill: false, ...punto(c) }
    : s.area ? { label: s.label, data: s.dati, borderColor: c, borderWidth: s.linea === false ? 0 : 2, ...punto(c), fill: 'origin', backgroundColor: c + s.area, ...(s.linea === false ? { pointHoverRadius: 0 } : {}) }
    : { label: s.label, data: s.dati, borderColor: c, borderWidth: i ? 2 : 2.5, ...punto(c), fill: i === 0 ? 'origin' : false, backgroundColor: i === 0 ? sfuma(c) : c,
      segment: { borderDash: q => gap(q) ? [4, 5] : undefined, borderWidth: q => gap(q) ? 1.2 : undefined, borderColor: q => gap(q) ? c + '80' : undefined, backgroundColor: q => gap(q) ? 'transparent' : undefined } }; });
  const gr = unita === '°', val = (y) => gr ? fmt(y) + '°' : fmt(y, 2) + ' ' + unita;
  const ore = { 1: 6, 7: 24, 30: 168 }[r] || 0, gradi = gr ? { color: mu, precision: 0, callback: v => Number.isInteger(v) ? v + '°' : '' } : { color: mu, maxTicksLimit: 4, callback: v => fmt(v, Number.isInteger(v) ? 0 : 1) + ' ' + unita };
  const xt = ore ? { afterBuildTicks: a => { a.ticks = tacche([a.min, a.max], ore); }, ticks: { color: mu, autoSkip: false, maxRotation: 0, callback: v => r === '1' ? String(new Date(v).getHours()).padStart(2, '0') + ':00' : r === '7' ? ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'][new Date(v).getDay()] : new Date(v).toLocaleString('it-IT', { day: 'numeric', month: 'short' }) } }
    : { ticks: { color: mu, maxTicksLimit: 5, maxRotation: 0, callback: v => new Date(v).toLocaleString('it-IT', { day: 'numeric', month: 'short' }) } };
  const sc = serie.some(s => s.destra) ? scaleEsterna(serie) : null, y2 = serie.some(s => s.destra) ? { y2: { position: 'right', grid: { display: false }, border: { display: false }, ticks: gradi, ...sc?.y2 } } : {};
  const c = new Chart(cv, { type: 'line', data: { datasets: ds }, plugins: [crocePlugin(mu), ...(media ? [mediaPlugin(mu)] : [])],
    options: { responsive: true, maintainAspectRatio: false, parsing: false, animation: false, interaction: { mode: 'index', intersect: false },
      scales: { x: { type: 'linear', min: p[0], max: p[1], grid: { display: false }, border: { display: false }, ...xt },
        y: { grid: { color: ln }, border: { display: false }, ticks: gradi, ...(gr ? {} : { beginAtZero: true }), ...sc?.y }, ...y2 },
      plugins: { legend: { display: false }, tooltip: { backgroundColor: tx, titleColor: cd, bodyColor: cd, padding: 10, cornerRadius: 12, boxPadding: 4, usePointStyle: true, filter: i => i.parsed.y != null,
        callbacks: { title: i => new Date(i[0].parsed.x).toLocaleString('it-IT', r === '1' ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), label: q => ` ${q.dataset.label}  ${q.raw?.stima ? '≈' : ''}${val(q.parsed.y)}`, labelColor: q => ({ borderColor: q.dataset.borderColor, backgroundColor: q.dataset.borderColor }) } } } } });
  c.$chiave = chiave; return c;
}
function disegna() {
  const cv = $('#chart'); if (!cv || !S.g.hist) { if (chart) { chart.destroy(); chart = null; } return; }
  const p = S.g.hist.p, passo = S.g.hist.passo, dd = medie(p, passo);
  const chiave = S.g.sel.join('|') + '#' + p.join('-') + '#' + S.g.range + '#' + palette().key;
  chart = graficoLinee(cv, chart, chiave, { p, passo, r: S.g.range, serie: S.g.sel.map((k, i) => ({ label: nomeSerie(k), colore: colore(k), dati: dd[i] })) });
}
// Il sensore esterno manda una misura solo quando la temperatura cambia (di solito di mezzo grado), quindi poche al
// giorno. Come l'app Shelly si ipotizza una curva morbida tra le misure (monotona: non inventa picchi). Prima della
// prima misura del giorno si parte dall'ultima della settimana; dopo l'ultima il valore resta quello fino ad adesso.
// Le ipotesi hanno `stima` e nel fumetto «≈». Senza nessuna misura la linea non c'è.
function curvaEsterna(note, xs) {
  if (!note.length) return xs.map(x => ({ x, y: null }));
  const n = note.length, X = note.map(p => p[0]), Y = note.map(p => p[1]), d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((Y[i + 1] - Y[i]) / (X[i + 1] - X[i]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] ?? 0 : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  for (let i = 0; i < n - 1; i++) { if (!d[i]) { m[i] = m[i + 1] = 0; continue; }   // Fritsch-Carlson: niente oscillazioni
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b; if (h > 9) { const k = 3 / Math.sqrt(h); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; } }
  const vero = new Set(X.filter((x, i) => !note[i][2]));
  return xs.map(x => {
    if (x < X[0]) return { x, y: null };
    if (vero.has(x)) return { x, y: Y[X.indexOf(x)] };
    if (x >= X[n - 1]) return { x, y: Y[n - 1], stima: true };
    const i = X.findIndex((v, k) => x >= v && x < X[k + 1]), h = X[i + 1] - X[i], s = (x - X[i]) / h;
    const y = (2 * s ** 3 - 3 * s * s + 1) * Y[i] + (s ** 3 - 2 * s * s + s) * h * m[i] + (-2 * s ** 3 + 3 * s * s) * Y[i + 1] + (s ** 3 - s * s) * h * m[i + 1];
    return { x, y, stima: true };
  });
}
// Card della Home: media interna per mezz'ora più la temperatura di adesso e, se c'è, il sensore esterno sulla stessa griglia.
function disegna24() {
  const cv = $('#chart24'); if (!cv) { if (chartH) { chartH.destroy(); chartH = null; } return; }
  const b = Date.now(), a = b - 86400e3, F = 1800e3, m = new Map(), metti = (x, i, y) => { const e = m.get(x) || [null, null]; e[i] = y; m.set(x, e); };
  (H24.pts || []).filter(x => x[0] >= a).forEach(([x, y]) => metti(x, 0, y));
  if (H24.ora != null) metti(b, 0, H24.ora);
  const s = sensEsterno(), note = [];
  if (s) {
    for (let x = Math.floor(a / F) * F + F / 2; x < b; x += F) if (x >= a) metti(x, 0, m.get(x)?.[0] ?? null);   // griglia piena: la curva arriva ovunque
    const fasce = new Map(), st = SENS[s.id] || {};
    (st.giorno || []).filter(x => x.t >= a).forEach(x => { const k = Math.floor(x.t / F) * F + F / 2, e = fasce.get(k) || [0, 0]; e[0] += (x.min + x.max) / 2; e[1]++; fasce.set(k, e); });
    const prima = [...(st.settimana || []), ...(st.giorno || [])].filter(x => x.t < a && x.min != null).sort((p, q) => p.t - q.t).at(-1);
    if (prima) { metti(a, 1, null); note.push([a, (prima.min + prima.max) / 2, true]); }   // dal bordo sinistro, col valore di prima
    fasce.forEach(([v, k], x) => { metti(x, 1, v / k); note.push([x, v / k]); });
    if (s.temp != null && s.misurato) { const x = Math.min(Math.max(s.misurato, a), b); metti(x, 1, s.temp); note.push([x, s.temp]); }
    note.sort((p, q) => p[0] - q[0]);
  }
  const xs = [...m.keys()].sort((x, y) => x - y), serie = [{ label: 'Interna', colore: palette().tutto, dati: xs.map(x => ({ x, y: m.get(x)[0] })) }];
  if (s) serie.push({ label: 'Esterna', colore: getComputedStyle(document.body).getPropertyValue('--sv').trim(), destra: true, dati: curvaEsterna(note.filter((p, i) => !i || p[0] !== note[i - 1][0]), xs) });
  chartH = graficoLinee(cv, chartH, 'h24#' + serie.length + '#' + palette().key, { p: [a, b], passo: F, r: '1', serie });
}
function vDate() {
  const dt = S.dt; if (!dt.m) { const n = new Date(); dt.m = new Date(n.getFullYear(), n.getMonth(), 1); }
  const m = dt.m, primo = (m.getDay() + 6) % 7, giorni = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), celle = [];
  for (let i = primo; i > 0; i--) celle.push([new Date(m.getFullYear(), m.getMonth(), 1 - i), true]);
  for (let d = 1; d <= giorni; d++) celle.push([new Date(m.getFullYear(), m.getMonth(), d), false]);
  while (celle.length % 7) celle.push([new Date(m.getFullYear(), m.getMonth() + 1, celle.length - primo - giorni + 1), true]);
  const oggiS = ymd(new Date()), dmin = dt.f, dmax = dt.t || dt.f;
  const cal = celle.map(([d, fuori]) => { const s = ymd(d), est = s === dmin || s === dmax, dentro = dmin && s >= dmin && s <= dmax, cl = [fuori ? 'd' : '', dentro && dmin !== dmax ? 'r' : '', s === dmin && dmax !== dmin ? 'rs' : '', s === dmax && dmax !== dmin ? 're' : '', s === oggiS ? 't' : ''].join(' ');
    return `<span class="${cl}" data-a="giorno" data-d="${s}">${est ? `<b class="a">${d.getDate()}</b>` : d.getDate()}</span>`; }).join('');
  const lab = dt.f ? `${dm(dt.f)}${dt.t && dt.t !== dt.f ? ' – ' + dm(dt.t) : ''}` : '';
  const calendario = `<div class="dtr"><div class="fld"><small>Dal</small><b>${dt.f ? dmg(dt.f) : '–'}</b></div><div class="fld"><small>Al</small><b>${dt.t || dt.f ? dmg(dt.t || dt.f) : '–'}</b></div></div>
  <div class="panel"><div class="cm"><button data-a="mese" data-d="-1">${I(IC.left)}</button><b>${['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'][m.getMonth()]} ${m.getFullYear()}</b><button data-a="mese" data-d="1">${I(IC.right)}</button></div>
    <div class="cal">${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map(x => `<span class="h">${x}</span>`).join('')}${cal}</div></div>`;
  const scorciatoie = `<div class="lb">Scorciatoie</div><div class="lgd">${[['we', 'Questo weekend'], ['wes', 'Weekend scorso'], ['14', 'Ultimi 14 giorni'], ['mese', 'Questo mese']].map(([k, l]) => `<button data-a="scorc" data-k="${k}">${l}</button>`).join('')}</div>
  <button class="cta ${dt.f ? '' : 'dis'}" style="--c:var(--warm)" data-a="mostra">${dt.f ? 'Mostra ' + lab : 'Scegli un periodo'}</button><div class="cap" style="text-align:center">${dt.f ? 'Letture nel periodo scelto' : ''}</div>`;
  return calendario + scorciatoie;
}
function scorciatoia(k) {
  const n = new Date(), oggi = new Date(n.getFullYear(), n.getMonth(), n.getDate()), dow = oggi.getDay();
  let f, t;
  if (k === 'we' || k === 'wes') { const sab = new Date(oggi); sab.setDate(oggi.getDate() - ((dow + 1) % 7)); if (k === 'wes') sab.setDate(sab.getDate() - 7); f = sab; t = new Date(sab); t.setDate(sab.getDate() + 1); }
  else if (k === '14') { t = oggi; f = new Date(oggi); f.setDate(oggi.getDate() - 13); }
  else { f = new Date(oggi.getFullYear(), oggi.getMonth(), 1); t = oggi; }
  S.dt.f = ymd(f); S.dt.t = ymd(t); S.dt.m = new Date(f.getFullYear(), f.getMonth(), 1);
}

// ===== PROGRAMMA (calendario della settimana, scenari di oggi, elenco degli scenari)
// RUN = situazione del server (GET /api/run): oggi, inCorsoOggi (un banner per scenario), interrottiOggi, libereOggi, settimana.
const GG_LUNGO = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const Maiusc = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ilG = (g) => (g === 0 ? 'la ' : 'il ') + GG_LUNGO[g];
const alG = (g) => (g === 0 ? 'alla ' : 'al ') + GG_LUNGO[g];
const dalG = (g) => (g === 0 ? 'dalla ' : 'dal ') + GG_LUNGO[g];
const elencoE = (a) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} e ${a[a.length - 1]}`;
const virg = (nomi) => elencoE(nomi.map(n => `«${esc(n)}»`));
const giorniTxt = (s) => GG_ORD.filter(g => s.giorni.includes(g)).map(g => GG[g]).join(' · ');
const inizioFase = (sc, i) => i === 0 ? sc.fasi[0].inizio : sc.fasi[i - 1].fino;
// Barra delle 24 ore (passo 3 e dettaglio): un blocco per fase con la temperatura, le fasi dopo la prima più scure;
// una fase oltre la mezzanotte si spezza in due. Con `ora` (minuti) la linea dell'ora attuale con etichetta e pallino.
function barraGiorno(sc, c, ora = null) {
  let t = minuti(sc.fasi[0].inizio), seg = '';
  sc.fasi.forEach((f, i) => {
    if (f.tipo === 'off') return;
    let z = minuti(f.fino); while (z <= t) z += 1440;
    // Sulla barra contano solo le ore del giorno: una fase che parte dopo mezzanotte (ciclo iniziato il giorno prima) si riporta su 0–24.
    const a = t % 1440, b = a + z - t; t = z;
    const pezzi = b > 1440 ? [[a, 1440], [0, b - 1440]] : [[a, b]];
    const col = i ? 'color-mix(in srgb,var(--c) 65%,#000)' : 'var(--c)', et = f.target == null ? '' : (Number.isInteger(f.target) ? f.target : fmt(f.target)) + '°';
    seg += pezzi.map(([x, y]) => `<i style="left:${x / 14.4}%;width:${(y - x) / 14.4}%;background:${col}">${(y - x) / 14.4 >= 6 ? et : ''}</i>`).join('');
  });
  const mk = ora == null ? '' : `<div class="oramk" style="left:${ora / 14.4}%"><span>${String(Math.floor(ora / 60)).padStart(2, '0')}:${String(ora % 60).padStart(2, '0')}</span></div>`;
  return `<div class="panel" style="--c:${c};padding:12px 14px">${mk ? `<div class="dayw">${mk}<div class="day">${seg}</div></div>` : `<div class="day">${seg}</div>`}<div class="day-h"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div></div>`;
}
// Unità in ordine di id, con il numero di gruppo dell'impianto.
const unitaPerId = (ids) => [...ids].sort((a, b) => Number(a) - Number(b) || String(a).localeCompare(String(b))).map(unita);
// colore del chip di una riga del registro (DS-Pannello-Colori): avviso, accesso, lettura (--ok), comando (--warn)
const clsLog = (t) => (t === 'avviso' || t === 'errore' || t === 'accesso-errore' ? 'a' : t === 'accesso' ? 'p' : t === 'lettura' ? 'ok' : t === 'comando' || t === 'avvio' ? 'cm' : '');
const tagLog = (l) => l.tipo === 'comando' && /: .+ (boost \d|fine boost)/.test(l.testo) ? 'Boost' : TAG_LOG[l.tipo] || 'Comando';
const TAG_LOG = { comando: 'Comando', avvio: 'Comando', lettura: 'Lettura', avviso: 'Avviso', errore: 'Avviso', accesso: 'Accesso', 'accesso-errore': 'Accesso', impostazioni: 'Sistema' };
const etichettaFase = (modo, f) => f.tipo === 'off' ? 'Spento' : NO_T[f.tipo] || `${MODI[modo]} ${fmt(f.target)}°`;
// Velocità ventola di una fase a temperatura (solo se impostata: le fasi salvate prima non la comandano).
const ventFase = (f) => !NO_T[f.tipo] && VENT[f.ventola] ? VENT[f.ventola].toLowerCase() : '';
const oggiDi = (id) => (RUN.inCorsoOggi || []).find(b => b.scenario_id === id);
// Unità degli scenari di oggi (tutti, o solo quello con id).
const idsDiOggi = (id) => [...new Set((RUN.inCorsoOggi || []).filter(b => !id || b.scenario_id === id).flatMap(b => b.unita.map(u => u.id)))];

// Fase collegata al fotovoltaico (b.fv dal server, tavole A-Stati-fv): perché l'impianto è spento o la fase non vale, o quando cambia.
function fvAvviso(x) {
  if (!x) return '';
  const kw = (v) => fmt(v, 1), so = kw(x.soglia), prod = `Produzione ${kw(x.kw)} kW`, min = (m) => (m < 2 ? '1 minuto' : `${m} minuti`);
  const avv = (txt, cl = '', ic = IC_SOLE) => `<div class="avv${cl}">${I(ic)}<div>${txt}</div></div>`;
  const giu = x.sotto === 'spegni' ? 'spengo l’impianto' : x.precedente ? `torna la fase «${esc(x.precedente)}»` : 'lascio le unità come sono';
  if (x.senza) return avv(`Fotovoltaico non collegato: la fase va come con soglia 0 kW.`, ' warn', IC.warn);
  if (!x.dato) return avv(`Il dato del fotovoltaico non arriva${x.datoDal ? ` dalle ${hm(x.datoDal)}` : ''}: lascio l’impianto com’è.`, ' warn', IC.warn);
  if (x.attiva && x.alle) return avv(`${prod}, sotto la soglia da ${min(x.da)}. Se resta sotto, alle ${x.alle} ${giu}.`);
  if (x.attiva === false) {
    const poi = x.alle ? ` Sopra soglia da ${min(x.da)}: se resta sopra, alle ${x.alle} ${x.sotto === 'spegni' ? 'riparte' : 'parte questa fase'}.` : ` ${x.sotto === 'spegni' ? 'Riparte' : 'Questa fase parte'} quando la produzione resta sopra soglia per ${FVS.conferma} minuti.`;
    if (x.sotto === 'spegni') return avv(`${prod}, sotto i ${so} kW: impianto spento dalle ${x.dalle}.${poi}`, ' bad');
    return avv(`${prod}, sotto i ${so} kW: ${x.precedente ? `resta la fase «${esc(x.precedente)}»` : 'unità lasciate come sono'} dalle ${x.dalle}.${poi}`);
  }
  return '';
}

// Scheda di uno scenario di oggi, la stessa in Home, in Programma e nel dettaglio (tavola B-StatoScen): in corso con barra
// e avanzamento, altrimenti compatta. tap = false nel dettaglio dello scenario: non si tocca, ci siamo già.
function schedaOggi(b, tap = true) {
  const att = tap ? ` data-a="scd" data-id="${b.scenario_id}" role="button" tabindex="0"` : '';
  const zona = esc(nomeGruppoDi(b.unita.map(u => u.id))), run = b.stato === 'in_corso', ferma = b.stato === 'interrotto', et = ferma ? '' : etichettaFase(b.modo, { tipo: b.faseTipo, target: b.target });
  const st = run ? 'In corso' : { avvio: 'In avvio', finito: 'Finito per oggi', interrotto: 'Interrotto per oggi' }[b.stato] || 'In attesa';
  const riga = b.stato === 'avvio' ? 'l\'impianto non ha ancora risposto' : b.stato === 'finito' ? 'fasi di oggi finite' : ferma ? `fermato alle ${b.ora}` : b.parteAlle ? `parte alle ${b.parteAlle}` : '';
  const chip = [et, `${b.nUnita} unità`, b.inAttesa ? `${b.inAttesa} in attesa` : ''].filter(Boolean).join(' · ');
  const poi = b.poi ? `Poi: ${esc(b.poi.nome)}${b.poi.tipo === 'temp' && b.poi.target != null ? ' ' + fmt(b.poi.target) + '°' : ''}` : 'Poi: fine scenario';
  if (run) {
    const pl = [`<span class="p1">${et}</span>`, b.fv ? `<span>${I(IC_SOLE)}soglia ${fmt(b.fv.soglia, 1)} kW</span>` : '', `<span>${b.nUnita} unità</span>`, b.inAttesa ? `<span>${b.inAttesa} in attesa</span>` : '', b.inMantenimento ? `<span>${b.inMantenimento} in mantenimento</span>` : '',
      b.aMano ? `<span>${b.aMano === 1 ? '1 spenta' : b.aMano + ' spente'} a mano</span>` : ''].join('');
    return `<div class="scr" style="--ph:var(--c${b.modo})"${att}><div class="rh"><span class="rk">${I(IC[b.modo])}${MODI_LUNGO[b.modo]}</span><span class="rs"><i></i>In corso</span></div>
      <div class="rm"><span class="g"><b>${esc(b.nome)}</b><span class="s">${zona} · Fase ${b.fase + 1} di ${b.nFasi} · ${esc(String(b.nomeFase || '').toLowerCase())}</span></span>${tap ? `<span class="go">${I(IC.chev)}</span>` : ''}</div>
      <div class="rpl">${pl}</div><div class="bar"><i style="width:${Math.round((b.progresso || 0) * 100)}%"></i></div><div class="rf"><span>Fino alle ${b.finoAlle}</span><b>${poi}</b></div>${fvAvviso(b.fv)}</div>`;
  }
  const tra = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number), t = new Date(); t.setHours(h, m, 0, 0); return t > Date.now() ? 'Tra ' + durataMin(Math.round((t - Date.now()) / 60000)) : ''; };
  const ft = ferma ? (b.inCalendario ? 'Da domani riparte come da calendario' : '') : b.stato === 'attesa' && b.parteAlle ? tra(b.parteAlle) : '';
  return `<div class="scn" style="--c:var(--c${b.modo})"${att}><div class="ic">${I(ferma ? IC.stop : IC.orologio)}</div>
    <span class="g"><span class="stt">${st}</span><b>${esc(b.nome)}</b><span class="s">${zona}${riga ? ' · ' + riga : ''}</span><span class="chq"><span>${chip}</span></span>${ft ? `<span class="s ft">${ft}</span>` : ''}</span></div>`;
}
const bannerNil = (et, t, s) => `<div class="ban nil"><div class="bt"><span>${et}</span></div><div class="bn"><div><b>${t}</b><span>${s}</span></div></div></div>`;
// Scenari interrotti per oggi, nella forma di schedaOggi: restano visibili fino a mezzanotte.
const interrottiDiOggi = () => (RUN.interrottiOggi || []).flatMap(x => {
  const sc = SC.find(s => s.id === x.scenario_id);
  return sc ? [{ scenario_id: sc.id, nome: sc.nome, modo: sc.modo, stato: 'interrotto', ora: x.ora, inCalendario: sc.giorni.length > 0, unita: sc.unita.map(id => ({ id })), nUnita: sc.unita.length }] : [];
});
// Sezione «In corso oggi»: scenari di oggi, poi quelli interrotti. Senza niente: in Programma (vuoti=true) il banner tratteggiato.
function sezioneOggi(vuoti) {
  const bb = [...(RUN.inCorsoOggi || []), ...interrottiDiOggi()];
  const tit = bb.some(b => b.stato === 'in_corso') ? 'In corso oggi' : bb.every(b => b.stato === 'interrotto') ? 'Oggi' : 'In programma oggi';
  if (bb.length) return `${vuoti ? `<div class="lb">${tit}</div>` : `<div class="sh"><h2>${tit}</h2></div>`}${bb.map(b => schedaOggi(b)).join('')}`;
  if (!vuoti) return '';
  return `<div class="lb">Oggi</div>${bannerNil(`${(RUN.libereOggi || []).length} unità libere`, 'Nessuno scenario oggi', 'L\'app non comanda le unità: restano come le lasci.')}`;
}

// Griglia della settimana: una riga per scenario, colonne da lunedì a domenica. Le caselle accese vicine si uniscono.
let NUOVA = null;   // casella appena accesa: anello verde per qualche secondo
function griglia() {
  const w = RUN.settimana, oggi = RUN.oggi?.giorno, n = w.righe.length, col = (g) => GG_ORD.indexOf(g) + 2;
  let h = '<div></div>' + GG_ORD.map(g => `<div class="d${g === oggi ? ' oggi' : ''}" style="grid-row:1;grid-column:${col(g)}">${GG_L[g]}</div>`).join('');
  if (oggi != null) h += `<div class="tc" style="grid-row:1 / ${n + 4};grid-column:${col(oggi)}"></div>`;
  w.righe.forEach((r, i) => {
    const row = i + 2, c = `--c:var(--c${r.modo})`;
    h += `<button class="sn" style="${c};grid-row:${row};grid-column:1" data-a="scd" data-id="${r.scenario_id}"><i>${I(IC[r.modo])}</i><span><b>${esc(r.nome)}</b><small>${r.nUnita} unità</small></span></button>`;
    GG_ORD.forEach((g, k) => {
      const st = r.caselle[g], on = st === 'on', jl = on && k > 0 && r.caselle[GG_ORD[k - 1]] === 'on', jr = on && k < 6 && r.caselle[GG_ORD[k + 1]] === 'on';
      const nuova = NUOVA && NUOVA.id === r.scenario_id && NUOVA.g === g, lab = `${r.nome}, ${GG_LUNGO[g]}: ${on ? 'gira' : st === 'occ' ? 'unità già usate' : 'libero'}`;
      h += `<button class="bx ${st}${jl ? ' jl' : ''}${jr ? ' jr' : ''}${nuova ? ' new' : ''}" style="${c};grid-row:${row};grid-column:${col(g)}" data-a="casella" data-id="${r.scenario_id}" data-g="${g}" aria-pressed="${on}" aria-label="${esc(lab)}">${on && !jl ? I(IC[r.modo]) : ''}</button>`;
    });
  });
  h += `<div class="sepr" style="grid-row:${n + 2};grid-column:1 / 9"></div><div class="tot" style="grid-row:${n + 3};grid-column:1">Unità su ${w.unitaTotali}</div>`
    + GG_ORD.map(g => `<div class="tn${w.unitaTotali && w.totali[g] >= w.unitaTotali ? ' full' : ''}" style="grid-row:${n + 3};grid-column:${col(g)}"><b>${w.totali[g]}</b></div>`).join('');
  const vuoto = !w.righe.some(r => r.caselle.includes('on'));
  return `<div class="wkc"><div class="ct"><b>Settimana</b><span>una riga per scenario</span></div><div class="wk">${h}</div>
    <div class="wkl"><span><i class="on"></i>Gira</span><span><i class="lib"></i>Si può aggiungere</span><span><i class="occ"></i>Unità già usate</span></div>
    <div class="cnote">${vuoto ? 'Gli scenari ci sono ma nessuno è in calendario. Tocca una casella per farlo girare in quel giorno.' : 'Tocca una casella per accendere o spegnere lo scenario in quel giorno. Le caselle a righe usano unità già prese da un altro scenario.'}</div></div>`;
}
// Durata della giornata di uno scenario: dalla prima fase alla fine dell'ultima a tempo.
const orarioScen = (s) => { const t = s.fasi.filter(f => f.tipo !== 'off'); return t.length ? `${s.fasi[0].inizio}–${t[t.length - 1].fino}` : s.fasi[0]?.inizio || ''; };
function vProgramma() {
  const oggi = RUN.oggi?.giorno;
  if (!SC.length) return `<div class="h1">Programma</div><div class="wkc"><div class="ct"><b>Settimana</b><span>nessuno scenario</span></div>
    <div class="dh">${GG_ORD.map(g => `<div class="${g === oggi ? 'oggi' : ''}">${GG_L[g]}<i></i></div>`).join('')}</div>
    <div class="emp"><div class="ei">${I(IC.tScen)}</div><b>Ancora nessuno scenario</b><span>Uno scenario dice a quali unità dare quale clima e a che ora. Poi scegli in quali giorni della settimana gira.</span>
    <button class="cta" style="--c:var(--warm);margin:0" data-a="nuovo">${I(IC.plus)}Crea il primo scenario</button></div></div>`;
  const bb = RUN.inCorsoOggi || [], lib = RUN.libereOggi || [], pieno = (RUN.settimana?.righe || []).some(r => r.caselle.includes('on'));
  const nomiLib = lib.map(id => unita(id).nome);
  const settimana = `<div class="h1">Programma</div>${griglia()}<div style="height:6px"></div>
  ${sezioneOggi(true)}
  ${bb.length && lib.length ? `<div class="fr"><span><b>${lib.length === 1 ? '1 unità libera' : lib.length + ' unità libere'} oggi</b>${lib.length <= 4 ? ' · ' + esc(nomiLib.join(', ')) : ''}</span></div>` : ''}
  ${bb.length || pieno ? `<div class="two">${bb.length ? `<button class="cta stop" data-a="sheetOggi">${I(IC.stop)}Interrompi oggi</button>` : ''}${pieno ? `<button class="cta stop" data-a="sheetTutto">Interrompi tutto</button>` : ''}</div>` : ''}`;
  const scenari = `<div class="lb lbr"><span>Scenari</span><button class="nw" data-a="nuovo">${I(IC.plus)}Nuovo scenario</button></div>
  ${SC.length ? '<div class="note scwn">Scorri uno scenario verso sinistra per modificarlo, duplicarlo o eliminarlo.</div>' : ''}
  ${SC.map(s => `<div class="scw${SW_APERTA === s.id ? ' ap' : ''}" style="--c:var(--c${s.modo})" data-sw="${s.id}">
    <div class="scwa">${[['modifica', 'edit', 'Modifica'], ['duplica', 'copy', 'Duplica'], ['cancella', 'trash', 'Elimina']].map(([a, ic, l]) => `<button class="${a}" data-a="${a}" data-id="${s.id}" aria-label="${l} ${esc(s.nome)}">${I(IC[ic])}</button>`).join('')}</div>
    <div class="sc2 k" data-a="scd" data-id="${s.id}"><div class="ico">${I(IC[s.modo])}</div><div><b>${esc(s.nome)}</b><span>${MODI[s.modo]} · ${orarioScen(s)} · ${s.unita.length} unità<br>${esc(nomeGruppoDi(s.unita))} · ${s.giorni.length ? giorniTxt(s) : 'Nessun giorno'}</span></div><span class="go">${I(IC.chev)}</span></div></div>`).join('')}`;
  return settimana + scenari;
}
function vScd() {
  const sc = SC.find(s => s.id === SUB.id); if (!sc) return wh('Scenario non trovato', '');
  const b = oggiDi(sc.id), run = b?.stato === 'in_corso', c = `var(--c${sc.modo})`, nTemp = sc.fasi.filter(f => f.tipo !== 'off');
  const f = run ? sc.fasi[b.fase] : null, ico14 = (k) => I(IC[k]).replace('<svg', '<svg style="width:14px;height:14px"');
  const int = (RUN.interrottiOggi || []).find(x => x.scenario_id === sc.id);
  const tl = sc.fasi.map((p, i) => {
    const stato = run ? (i === b.fase ? 'now' : i < b.fase ? 'ok' : '') : '', dt = stato === 'ok' ? ico14('check') : p.tipo === 'off' ? ico14('power') : i + 1;
    if (p.tipo === 'off') return `<div class="tp ${stato}"><span class="dt">${dt}</span><b>Spegni impianto</b><span class="s">alle ${inizioFase(sc, i)}</span></div>`;
    return `<div class="tp ${stato}"><span class="dt">${dt}</span><b>${esc(p.nome)}</b><span class="s">${inizioFase(sc, i)} → ${p.fino} · ${etichettaFase(sc.modo, p)}${ventFase(p) ? ` · vent. ${ventFase(p)}` : ''}</span>
      <div class="chs">${stato === 'now' ? '<span class="chp c">In corso</span>' : ''}${gradChip(p, sc.modo)}${mantChip(p, true)}${diffChip(p)}</div></div>`;
  }).join('');
  const ban = run ? `<div class="ban" style="--c:${c};margin-top:6px"><div class="bt"><span>${I(IC.cal)} Fase in corso</span><span class="live"><i></i>Dalle ${b.dalle}</span></div>
      <div class="bn"><div><b>${b.fase + 1} · ${esc(b.nomeFase)}</b><span>${etichettaFase(sc.modo, f)} · fino alle ${b.finoAlle}</span></div></div>
      ${b.inAttesa && b.prossimoGruppo != null ? `<div class="nx">${I(IC.orologio)}Prossimo gruppo entro <b>${durataMin(b.prossimoGruppo)}</b></div>` : ''}
      <div class="bar"><i style="width:${Math.round((b.progresso || 0) * 100)}%"></i></div><div class="bl"><span>Ora <b>${hm(Date.now())}</b></span><span>Fine <b>${b.finoAlle}</b></span></div>${fvAvviso(b.fv)}</div>`
    : b ? schedaOggi(b, false) : '';
  const cal = sc.giorni.length ? `Nel calendario: ${giorniTxt(sc)}. In quei giorni vale da mezzanotte a mezzanotte, con la prima fase alle ${sc.fasi[0].inizio}.` : 'Non è in calendario, quindi non gira mai.';
  const fermo = b ? '' : `<div class="nonav"><span class="pl"><i></i>${int ? `Interrotto oggi alle ${int.ora}` : 'Oggi non è in corso'}</span><p>${int ? 'Da domani riparte come da calendario. ' : ''}${cal} Per cambiare i giorni tocca le sue caselle nel calendario, in Programma.</p></div>`;
  const ora = new Date(), oggi = run ? `<div class="lb">Oggi</div>${barraGiorno(sc, c, ora.getHours() * 60 + ora.getMinutes())}` : '';
  const aperto = S.acc === sc.id;
  const chip = (id) => {                         // stato dell'unità: dalla run se lo scenario è in corso, altrimenti dalla lettura
    const u = run && b.unita.find(x => x.id === id), s = STATO[id];
    if (u?.aMano) return '<span class="chp">A mano</span>';
    if (run && f.tipo === 'off') return '<span class="chp">Spenta</span>';
    if (u?.attesa) return `<span class="chp o">${I(IC.orologio)}In attesa · gruppo ${u.attesa}</span>`;
    if (u?.stato === 'gradino') return `<span class="chp">${I(IC.gradini)}Gradino ${fmt(u.setpoint)}°</span>`;
    if (u?.stato === 'boost') return `<span class="chp c">${I(icBoost(sc.modo))}Boost ${fmt(u.setpoint)}°</span>`;
    if (u?.stato === 'mant') return `<span class="chp">${u.spento ? 'Mant. · spenta' : `Mant. ${fmt(u.setpoint)}°`}</span>`;
    if (run) return `<span class="chp c">${f.tipo === 'temp' ? `${MODI[sc.modo]} ${fmt(u?.setpoint ?? f.target)}°` : etichettaFase(sc.modo, f)}</span>`;
    return !s ? '' : s.acceso ? `<span class="chp c">${MODI[s.modo] || ''}${s.setpoint != null && (s.modo === 1 || s.modo === 5) ? ` ${fmt(s.setpoint)}°` : ''}</span>` : '<span class="chp">Spenta</span>';
  };
  const impianti = `<div class="lb">Impianti</div><div class="panel acc${aperto ? ' open' : ''}" style="--c:${c}"><button class="acch" data-a="accimp" data-id="${sc.id}" aria-expanded="${aperto}"><div><b>${esc(nomeGruppoDi(sc.unita))}</b><small>${sc.unita.length} unità</small></div><span class="cv">${I(IC.down)}</span></button>
    ${aperto ? unitaPerId(sc.unita).map(u => `<div class="accu"><div><b>${esc(u.nome)}</b><small>Gruppo ${esc(u.id)}</small></div>${chip(u.id)}<span class="tc">${STATO[u.id]?.temp != null ? fmt(STATO[u.id].temp) + '°' : '—'}</span></div>`).join('') : ''}</div>`;
  const sotto = `${MODI_LUNGO[sc.modo]} · ${sc.unita.length} unità${run ? ' · oggi in corso' : b ? ' · oggi in programma' : ''}`;
  const salta = run && b.fase + 1 < nTemp.length ? `<button class="cta piena" style="--c:${c}" data-a="salta" data-id="${sc.id}" data-i="${b.fase + 1}">${I(IC.skip)}Salta alla fase ${b.fase + 2}</button>` : '';
  const fasi = `${ban}${oggi}${fermo}
  <div class="lb">Fasi</div><div class="panel" style="--c:${c}"><div class="tl">${tl}</div></div>`;
  const resto = `${impianti}
  ${LOGSC.length ? `<div class="lb">Cronologia</div><div class="panel" style="padding:4px 14px">${LOGSC.map(l => `<div class="lg"><time>${hm(l.ts)}</time><span class="k ${clsLog(l.tipo)}">${tagLog(l)}</span><span>${esc(l.testo)}</span></div>`).join('')}</div>` : ''}
  <div class="azs"><div class="two"><button class="cta g" data-a="modifica" data-id="${sc.id}">${I(IC.edit)}Modifica</button><button class="cta g" data-a="duplica" data-id="${sc.id}">${I(IC.copy)}Duplica</button></div>
  ${salta}
  ${b ? `<button class="cta stop" data-a="sheetOggi" data-id="${sc.id}">${I(IC.stop)}Interrompi oggi</button>` : ''}
  ${run ? '' : `<button class="cta d" data-a="cancella" data-id="${sc.id}">${I(IC.trash)}Elimina scenario</button>`}</div><div style="height:20px"></div>`;
  return wh(sc.nome, sotto) + fasi + resto;
}
// Dopo un'azione del Programma: avviso (o conferma), elenco degli scenari ricaricato (i giorni cambiano), rilettura dell'impianto.
async function dopoProgramma(t, avviso, d = '') {
  if (avviso) toast(t, 'warn', avviso); else toast(t, 'ok', d);
  try { SC = await api('/api/scenari'); } catch { /* si riallinea al prossimo caricamento */ }
  render(); setTimeout(() => caricaStato(true), 1500);
}
// Casella del calendario. Un 409 vuol dire «serve una scelta»: unità già usate [03] o scenario in corso da fermare [30].
async function cambiaCasella(id, g, attiva, spegni) {
  const nome = RUN.settimana?.righe.find(x => x.scenario_id === id)?.nome || SC.find(s => s.id === id)?.nome || 'Scenario';
  try {
    RUN = await api(`/api/calendario/${id}/${g}`, 'PUT', spegni === undefined ? { attiva } : { attiva, spegni });
    NUOVA = attiva ? { id, g } : null; clearTimeout(cambiaCasella.t);
    if (attiva) cambiaCasella.t = setTimeout(() => { NUOVA = null; rerender(); }, 6000);
    dopoProgramma(attiva ? `${nome} aggiunto ${alG(g)}` : `${nome} tolto ${dalG(g)}`, RUN.avviso, attiva ? 'Tocca di nuovo la casella per toglierlo' : 'Tocca di nuovo la casella per rimetterlo');
  } catch (e) {
    const x = e.dati || {};
    if (x.chiedi === 'conflitto') {
      const r = RUN.settimana?.righe.find(y => y.scenario_id === id);
      SHEET = { k: 'conflitto', id, g, nome: x.scenario?.nome || nome, altri: x.altri || [], giorni: [g], altriGiorni: r ? GG_ORD.filter(k => k !== g && r.caselle[k] === 'occ') : [], sel: 'nuovo' };
    } else if (x.chiedi === 'ferma') SHEET = { k: 'togli', id, g, nome, ids: SC.find(s => s.id === id)?.unita || [], sel: '1' };
    else toast(e.message, 'err');
    render();
  }
}

// ===== AMBIENTI (gruppi di unità: elenco, nuovo, modifica)
function vAmbienti() {
  const l = CFG.gruppi;
  const ds = CASA?.dispositivi?.filter(d => !d.assente) || [], ko = ds.filter(d => d.stato?.raggiungibile === false).length;
  const shelly = integr().shelly ? `<button class="li" data-a="csConf"><span class="ic">${I(IC.tCasa)}</span><span class="m"><b>Dispositivi Shelly</b><span>${!CASA ? '…' : ds.length ? `${ds.length} trovati${ko ? ` · ${ko} non raggiungibil${ko === 1 ? 'e' : 'i'}` : ''}${ds.some(d => !d.nome) ? ' · da configurare' : ''}` : 'Nessuno: cerca i dispositivi'}</span></span><span class="ch">${I(IC.chev)}</span></button>` : '';
  const zoneAl = integr().allarme ? `<button class="li" data-a="alZone"><span class="ic">${I(IC.tAllarme)}</span><span class="m"><b>Zone antifurto</b><span>${!AL ? '…' : AL.totaleZone ? `${AL.zone.length} usate · nomi e stanze` : 'Compaiono dopo la prima lettura'}</span></span><span class="ch">${I(IC.chev)}</span></button>` : '';
  const casa = shelly || zoneAl ? `<div class="lb">Casa</div><div class="panel ls">${shelly}${zoneAl}</div>` : '';
  return `<div class="h1">Configurazione</div>${casa}<div class="lb">Ambienti</div><div class="cap" style="margin:-4px 4px 14px">Gruppi di unità da usare in Home, Programma e comandi rapidi.</div>
  <button class="cta cfg" data-a="ambnuovo" style="--c:var(--warm);margin:0 0 6px">${I(IC.plus)}Crea nuovo ambiente</button>
  <div class="lb">${l.length} ambient${l.length === 1 ? 'e' : 'i'}</div>
  <div class="ambl">${l.map(g => `<div class="amb" data-a="ambmod" data-id="${g.id}"><div class="ic">${I(IC.tAmb)}</div><div class="g"><b>${esc(g.nome)}</b><span class="s">${g.unita.length} unità${g.unita.length <= 4 ? ' · ' + g.unita.map(id => esc(unita(id).nome)).join(', ') : ''}</span></div><div class="ch">${I(IC.right)}</div></div>`).join('')}</div>${l.length ? '' : '<div class="note">Nessun ambiente: creane uno per comandare più unità insieme.</div>'}
  ${l.length > 1 ? '<div class="cap" style="margin:10px 4px 0">Tieni premuto un ambiente e trascinalo per cambiare l\'ordine.</div>' : ''}`;
}
function vAmb() {
  const a = S.am, tutte = CFG.unita.length;
  const testa = wh(a.id ? 'Modifica ambiente' : 'Nuovo ambiente', '', '<button class="an" data-a="back">Annulla</button>');
  const nome = `<label class="fld"><small>Nome ambiente</small><input data-m="am.nome" value="${esc(a.nome)}" placeholder="Es. Zona notte" maxlength="40"></label>`;
  const scelte = `<div class="lb" style="display:flex;justify-content:space-between;align-items:center"><span>Unità · ${a.unita.length} di ${tutte}</span><button class="pillb" data-a="ambtutti"><i></i>${a.unita.length === tutte ? 'Deseleziona tutti' : 'Seleziona tutti'}</button></div>
  <div class="unr">${CFG.unita.map(u => { const on = a.unita.includes(u.id); return `<div class="row ${on ? 'sel' : ''}" style="--c:var(--warm)" data-a="ambun" data-id="${u.id}"><span class="ck ${on ? 'on' : ''}">${on ? I(IC.check) : ''}</span><div class="g"><b>${esc(u.nome)}</b><span class="s">${esc(u.stanza || '')}</span></div></div>`; }).join('')}</div>`;
  const elimina = a.id ? `<button class="cta bad" style="margin-top:6px" data-a="ambdel">Elimina ambiente</button><div class="cap" style="margin:10px 4px 0">Gli scenari che usano questo ambiente mantengono le unità già scelte.</div>` : '';
  return testa + nome + scelte + elimina + `<div style="height:90px"></div><div class="foot"><button class="cta g" data-a="back">Annulla</button><button class="cta cfg" style="--c:var(--warm)" data-a="ambsalva">${a.id ? 'Salva modifiche' : 'Salva ambiente'}</button></div>`;
}
// Trascinamento: tocco prolungato (o mouse + movimento) sulla riga, poi si sposta; al rilascio l'ordine viene salvato.
let DRAG = null, PRESS = null, SOPPRIMI = 0;
const premiAnnulla = () => { if (PRESS) clearTimeout(PRESS.tm); PRESS = null; };
function dragInizio(row, x, y) {
  const r = row.getBoundingClientRect(); DRAG = { row, offX: x - r.left, off: y - r.top }; row.classList.add('drag'); document.body.classList.add('dragging');
}
// Il centro trascinato ha superato la riga n? verso: 1 = n viene dopo, -1 = prima. Sulla stessa fila (tablet) conta la x.
function oltre(n, nat, cx, cy, verso) {
  const r = n.getBoundingClientRect();
  return Math.abs(r.top - nat.top) < r.height / 2 ? (cx - r.left - r.width / 2) * verso > 0 : (cy - r.top - r.height / 2) * verso > 0;
}
function dragMuovi(x, y) {
  const row = DRAG.row; row.style.transform = '';
  let nat = row.getBoundingClientRect();
  const cx = x - DRAG.offX + nat.width / 2, cy = y - DRAG.off + nat.height / 2;
  for (let n; (n = row.nextElementSibling) && oltre(n, nat, cx, cy, 1); nat = row.getBoundingClientRect()) row.parentNode.insertBefore(n, row);
  for (let n; (n = row.previousElementSibling) && oltre(n, nat, cx, cy, -1); nat = row.getBoundingClientRect()) row.parentNode.insertBefore(row, n);
  nat = row.getBoundingClientRect(); row.style.transform = `translate(${TABLET.matches ? x - DRAG.offX - nat.left : 0}px,${y - DRAG.off - nat.top}px)`;
}
async function dragFine() {
  const { row } = DRAG, ids = [...row.parentNode.querySelectorAll('.amb')].map(r => r.dataset.id), prima = CFG.gruppi;
  row.classList.remove('drag'); row.style.transform = ''; document.body.classList.remove('dragging'); DRAG = null; SOPPRIMI = Date.now();
  if (ids.every((id, i) => id === prima[i].id)) return;
  CFG.gruppi = ids.map(id => prima.find(g => g.id === id)); render();
  try { await api('/api/ambienti/ordine', 'PUT', { ids }); } catch (e) { CFG.gruppi = prima; toast(e.message, 'err'); render(); }
}
const inLista = () => TAB === 'ambienti' && !SUB && !SHEET;
document.addEventListener('touchstart', e => {
  const row = inLista() && e.target.closest('.amb'); if (!row || e.touches.length > 1) return; const t = e.touches[0];
  PRESS = { x: t.clientX, y: t.clientY, tm: setTimeout(() => { if (PRESS) { dragInizio(row, PRESS.x, PRESS.y); navigator.vibrate?.(12); } }, 350) };
}, { passive: true });
document.addEventListener('touchmove', e => {
  const t = e.touches[0]; if (DRAG) { e.preventDefault(); dragMuovi(t.clientX, t.clientY); return; }
  if (PRESS && Math.hypot(t.clientX - PRESS.x, t.clientY - PRESS.y) > 8) premiAnnulla();
}, { passive: false });
for (const ev of ['touchend', 'touchcancel']) document.addEventListener(ev, () => { premiAnnulla(); if (DRAG) dragFine(); });
// Stato: tirando giù dall'inizio della pagina si aggiorna, come con «Aggiorna ora». Il cerchio segue il dito (a metà
// velocità) e gira; oltre la soglia, al rilascio, parte l'aggiornamento e il cerchio resta finché non finisce.
const PTR_SOGLIA = 70; let PTR = null;
// Programma, lista scenari: scorrendo una riga verso sinistra compaiono Modifica, Duplica, Elimina (eventi pointer).
// Una sola riga aperta (SW_APERTA, ridisegnata aperta anche dagli aggiornamenti automatici); si chiude toccando fuori,
// toccando la riga o scorrendo la pagina. Il gesto parte solo se è soprattutto orizzontale.
const SW_LARGO = 180;
let SW = null, SW_APERTA = null;
function swChiudi() { SW_APERTA = null; for (const el of document.querySelectorAll('.scw.ap')) el.classList.remove('ap'); }
function swApri(el) { swChiudi(); SW_APERTA = Number(el.dataset.sw); el.classList.add('ap'); }
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('.scw'); if (!el || e.target.closest('.scwa') || (e.pointerType === 'mouse' && e.button !== 0)) return;
  SW = { el, id: e.pointerId, x: e.clientX, y: e.clientY, base: el.classList.contains('ap') ? -SW_LARGO : 0, oriz: false, dx: 0 };
});
document.addEventListener('pointermove', e => {
  if (!SW || e.pointerId !== SW.id) return; const dx = e.clientX - SW.x, dy = e.clientY - SW.y;
  if (!SW.oriz) {
    if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { SW = null; return; }   // gesto verticale: scorre la pagina
    if (Math.abs(dx) < 8) return;
    SW.oriz = true; SW.el.classList.add('mv'); if (SW_APERTA !== null && SW_APERTA !== Number(SW.el.dataset.sw)) swChiudi();
    try { SW.el.setPointerCapture(e.pointerId); } catch { /* puntatore già rilasciato */ }
  }
  SW.dx = Math.max(-SW_LARGO - 30, Math.min(0, SW.base + dx));
  SW.el.querySelector('.sc2').style.transform = `translateX(${SW.dx}px)`;
});
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, e => {
  if (!SW || e.pointerId !== SW.id) return; const s = SW; SW = null; if (!s.oriz) return;
  s.el.classList.remove('mv'); s.el.querySelector('.sc2').style.transform = '';
  if (ev === 'pointerup' && s.dx < -SW_LARGO / 2) swApri(s.el); else { s.el.classList.remove('ap'); if (SW_APERTA === Number(s.el.dataset.sw)) SW_APERTA = null; }
  SOPPRIMI = Date.now();                      // il clic che segue il gesto non apre il dettaglio
});
// Clic: dopo un gesto non conta; con una riga aperta, un tocco fuori dai suoi pulsanti la chiude e basta.
document.addEventListener('click', e => {
  if (e.target.closest('.scwa')) { swChiudi(); return; }          // un pulsante della riga: l'azione parte, la riga si richiude
  const dopoGesto = Date.now() - SOPPRIMI < 400 && e.target.closest('.scw');
  if (!dopoGesto && SW_APERTA === null) return;
  e.stopPropagation(); e.preventDefault(); if (!dopoGesto) swChiudi();
}, true);
addEventListener('scroll', () => { if (SW_APERTA !== null && !SW?.oriz) swChiudi(); }, { passive: true });
// Tastiera e lettore di schermo: i pulsanti dietro la riga sono raggiungibili anche senza scorrere; col fuoco la riga si apre.
document.addEventListener('focusin', e => { const a = e.target.closest('.scwa'); if (a && !a.closest('.scw').classList.contains('ap')) swApri(a.closest('.scw')); });
const ptrEl = () => $('#ptr') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'ptr', innerHTML: I(IC.refresh) }));
function ptrPos(el, d, giro = d * 4) { el.style.transform = `translate(-50%,${d}px)`; el.firstChild.style.transform = `rotate(${giro}deg)`; el.style.opacity = Math.min(1, d / PTR_SOGLIA); }
function ptrChiudi() { const el = $('#ptr'); PTR = null; if (!el) return; el.classList.remove('gira', 'ok'); el.classList.add('rit'); ptrPos(el, 0, 0); }
document.addEventListener('touchstart', e => {
  if (PTR?.busy || TAB !== 'stato' || SUB || SHEET || scrollY > 0 || e.touches.length > 1) return;
  const t = e.touches[0]; PTR = { x: t.clientX, y: t.clientY, d: 0, via: false };
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!PTR || PTR.busy) return; const t = e.touches[0], dy = t.clientY - PTR.y, dx = t.clientX - PTR.x;
  if (!PTR.via) { if (Math.hypot(dx, dy) < 8) return; if (dy <= 0 || Math.abs(dx) > dy || scrollY > 0) { PTR = null; return; } PTR.via = true; }
  const el = ptrEl(); el.classList.remove('rit'); PTR.d = Math.max(0, Math.min(110, dy * .5)); ptrPos(el, PTR.d); el.classList.toggle('ok', PTR.d >= PTR_SOGLIA);
}, { passive: true });
for (const ev of ['touchend', 'touchcancel']) document.addEventListener(ev, () => {
  if (!PTR || PTR.busy) return; if (!PTR.via || PTR.d < PTR_SOGLIA || ev === 'touchcancel') return ptrChiudi();
  const el = ptrEl(); PTR.busy = true; el.classList.add('rit', 'gira'); ptrPos(el, PTR_SOGLIA * .8, 0);
  const t0 = Date.now(); ACT.live().finally(() => setTimeout(ptrChiudi, Math.max(0, 600 - (Date.now() - t0))));
});
document.addEventListener('mousedown', e => { const row = inLista() && e.button === 0 && e.target.closest('.amb'); if (row) PRESS = { row, x: e.clientX, y: e.clientY, mouse: true }; });
document.addEventListener('mousemove', e => {
  if (DRAG) return dragMuovi(e.clientX, e.clientY);
  if (PRESS?.mouse && Math.hypot(e.clientX - PRESS.x, e.clientY - PRESS.y) > 5) { dragInizio(PRESS.row, PRESS.x, PRESS.y); dragMuovi(e.clientX, e.clientY); }
});
document.addEventListener('mouseup', () => { if (PRESS?.mouse) PRESS = null; if (DRAG) dragFine(); });
// Maniglie delle fasi: si trascina dalla maniglia; le durate restano, cambiano gli orari (la prima fase mantiene l'orario di inizio).
let FD = null;
function faseRiordina(ord) {
  const w = S.wz, mv = w.fasi.filter(f => f.tipo !== 'off'), off = w.fasi.filter(f => f.tipo === 'off');
  const dur = mv.map((f, i) => { const a = minuti(i === 0 ? f.inizio : mv[i - 1].fino); let d = (minuti(f.fino) - a + 1440) % 1440; return d || 1440; });
  const ini = mv[0].inizio, nuove = ord.map(i => ({ f: mv[i], d: dur[i] }));
  let t = minuti(ini);
  w.fasi = nuove.map(({ f, d }, k) => { t += d; const g = { ...f, fino: hhmm(t % 1440) }; if (k === 0) g.inizio = ini; else delete g.inizio; return g; }).concat(off);
  w.fasi.forEach((f, i) => { if (f.tipo !== 'off' && /^Fase \d+$/.test(f.nome || '')) f.nome = `Fase ${i + 1}`; });
}
document.addEventListener('pointerdown', e => {
  const g = e.target.closest('.gr[data-i]'); if (!g || !S.wz || SUB?.k !== 'wiz') return; const row = g.closest('.ph'); if (!row) return;
  e.preventDefault(); const r = row.getBoundingClientRect(); FD = { row, off: e.clientY - r.top, id: e.pointerId, g };
  g.setPointerCapture?.(e.pointerId); row.classList.add('drag');
});
document.addEventListener('pointermove', e => {
  if (!FD || e.pointerId !== FD.id) return; const { row } = FD, ok = n => n && n.classList.contains('ph') && n.dataset.fi != null;
  row.style.transform = ''; let nat = row.getBoundingClientRect(); const cy = e.clientY - FD.off + nat.height / 2;
  for (let n; ok(n = row.nextElementSibling); ) { const r = n.getBoundingClientRect(); if (cy <= r.top + r.height / 2) break; row.parentNode.insertBefore(n, row); }
  for (let n; ok(n = row.previousElementSibling); ) { const r = n.getBoundingClientRect(); if (cy >= r.top + r.height / 2) break; row.parentNode.insertBefore(row, n); }
  nat = row.getBoundingClientRect(); row.style.transform = `translateY(${e.clientY - FD.off - nat.top}px)`;
});
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, e => {
  if (!FD || e.pointerId !== FD.id) return; const { row } = FD; FD = null;
  const ord = [...row.parentNode.querySelectorAll('.ph[data-fi]')].map(r => Number(r.dataset.fi));
  row.classList.remove('drag'); row.style.transform = ''; SOPPRIMI = Date.now();
  if (ev === 'pointerup' && ord.some((v, i) => v !== i)) faseRiordina(ord); render();
});
async function caricaAmbienti() {
  CFG.gruppi = await api('/api/ambienti');
  if (FILTRO !== 'tutti' && !grp(FILTRO)) FILTRO = 'tutti';
  S.g.sel = S.g.sel.filter(k => !k.startsWith('g:') || grp(k.slice(2)));
  if (!S.g.sel.length) S.g.sel = ['all'];
}

// ---- creazione / modifica scenario (4 passi)
// Fasi di partenza di un nuovo scenario: una fase di giorno nel tipo della modalità, poi lo spegnimento.
const fasiBase = (m) => [{ tipo: TIPO_MODO[m] || 'temp', nome: 'Giorno', inizio: '08:00', fino: '17:00', ...(TIPO_MODO[m] ? {} : { target: m === 5 ? 20 : 24, oscillazione: true, ventola: 4 }) }, { tipo: 'off' }];
// sc + duplica: copia di uno scenario esistente, non salvata finché non si preme Salva.
function nuovoWz(sc, duplica = false) {
  const tutte = CFG.unita.map(u => u.id);
  S.wz = sc ? { id: duplica ? null : sc.id, dup: duplica, da: sc.nome, nome: duplica ? `${sc.nome} copia` : sc.nome, modo: sc.modo, unita: [...sc.unita], um: sc.unita.length === tutte.length ? 'tutto' : 'singole',
      fasi: JSON.parse(JSON.stringify(sc.fasi)), step: 1 }
    : { id: null, nome: '', modo: 5, unita: tutte, um: 'tutto', fasi: fasiBase(5), step: 1 };
  SUB = { k: 'wiz' }; scrollTo(0, 0);
}
const wzInizio = (w, i) => i === 0 ? w.fasi[0].inizio : w.fasi[i - 1].fino;
// Una fase che finisce a un'ora uguale o precedente a quella d'inizio termina il giorno dopo (attraversa la mezzanotte).
const giornoDopo = (da, a) => !!da && !!a && minuti(a) <= minuti(da);
const notaNotte = (w, p, i) => giornoDopo(i > 0 ? wzInizio(w, i) : p.inizio, p.fino) ? `<div class="note" style="margin-top:0">Passa la mezzanotte: dalle 00:00 alle ${p.fino} vale solo se anche il giorno dopo ha questo scenario, altrimenti a mezzanotte parte lo scenario del giorno dopo e, senza scenario, l’impianto si spegne.</div>` : '';
// Selettore del tipo di fase, con le stesse icone delle modalità: dei due modi a temperatura resta attivo solo quello dello scenario;
// Vent. e Deum. sono sempre disponibili (anche in uno scenario Vent./Deum., dove Raff. e Risc. sono entrambi disattivati), Spento solo dopo la prima fase.
function tipiFase(w, i, cur) {
  const tile = (m) => { const temp = m === 1 || m === 5, k = temp ? 'temp' : TIPO_MODO[m], ok = !temp || m === w.modo;
    return `<button class="mc m${m} ${cur === k ? 'on' : ''}" ${ok ? `data-a="phtipo" data-v="${k}"` : 'disabled'}>${I(IC[m])}${MODI[m]}</button>`; };
  return `<div class="mg" style="margin-bottom:14px">${[1, 5, 3, 2].map(tile).join('')}${i > 0 ? `<button class="mc ${cur === 'off' ? 'on' : ''}" style="--c:var(--warm)" data-a="phtipo" data-v="off">${I(IC.power)}Spento</button>` : ''}</div>`;
}
function vWiz() {
  const w = S.wz, c = `var(--c${w.modo})`, titoli = ['Nome e modalità', 'Impianti', 'Fasi', 'Riepilogo'];
  let b = '';
  if (w.step === 1) {
    b = `<label class="fld"><small>Nome</small><input data-m="wz.nome" value="${esc(w.nome)}" placeholder="Es. Weekend freddo"></label>
    <div class="lb">Modalità</div><div class="mg">${[1, 5, 3, 2].map(m => `<button class="mc m${m} ${w.modo === m ? 'on' : ''}" data-a="wzmodo" data-v="${m}">${I(IC[m])}${MODI[m]}</button>`).join('')}</div>
    <div class="note">${w.dup ? `Parti da “${esc(w.da)}”: fasi e impianti restano uguali, puoi cambiare il nome. Se cambi la modalità le fasi vengono azzerate. La copia nasce senza giorni e non viene creata finché non tocchi Salva nell’ultimo passo.` : 'Lo scenario descrive una giornata tipo: l’ora di inizio si sceglie nella prima fase, i giorni toccando le sue caselle nel calendario di Programma. La giornata si ripete: una fase può passare la mezzanotte. Con Risc. o Raff. ogni fase può essere a temperatura, solo Vent., solo Deum. oppure Spento. Con Vent. o Deum. lo scenario fa solo quello, negli orari delle fasi.'}</div>`;
  } else if (w.step === 2) {
    b = `${seg([['tutto', 'Tutto'], ['ambiente', 'Per ambiente'], ['singole', 'Singole']], w.um, 'wzum')}
    ${w.um === 'ambiente' ? `<div class="lgd scx">${gruppiVisibili().map(g => { const on = g.unita.every(x => w.unita.includes(x)); return `<button class="${on ? 'on' : ''}" style="--c:var(--warm)" data-a="wzgr" data-id="${g.id}" aria-pressed="${on}"><i></i>${esc(g.nome)} · ${g.unita.length}</button>`; }).join('')}</div>` : ''}
    ${w.um !== 'tutto' ? `<div class="lgd"><button data-a="wzall" style="--c:var(--warm)"><i></i>${w.unita.length === CFG.unita.length ? 'Deseleziona tutti' : 'Seleziona tutti'}</button></div>` : ''}
    <div class="lb">Unità incluse · ${w.unita.length} di ${CFG.unita.length}</div>
    ${w.um !== 'tutto' ? unitaPerId(CFG.unita.map(u => u.id)).map(u => { const on = w.unita.includes(u.id); return `<div class="row ${on ? 'sel' : ''}" style="--c:${c}" data-a="wzun" data-id="${u.id}"><span class="ck ${on ? 'on' : ''}">${on ? I(IC.check) : ''}</span><div><b>${esc(u.nome)}</b><span>Gruppo ${esc(u.id)}</span></div></div>`; }).join('') : ''}
    <div class="note">Le unità non incluse non vengono toccate dallo scenario.</div>`;
  } else if (w.step === 3) {
    const mov = w.fasi.filter(f => f.tipo !== 'off').length > 1;
    const grip = (i, on) => `<span class="gr"${on ? ` data-i="${i}"` : ' style="opacity:0"'}>${I(IC.grip)}</span>`;
    const del = (i, on) => on ? `<button class="ed del" data-a="wzdel" data-i="${i}" aria-label="Elimina fase">${I(IC.trash)}</button>` : '';
    const spegni = (f, i) => `<div class="ph" style="--c:${c}">${mov ? grip(i, false) : ''}<span class="nn off">${I(IC.power).replace('<svg', '<svg style="width:15px;height:15px"')}</span><div class="pb"><b>Spegni impianto</b><span>alle ${wzInizio(w, i)}</span></div><button class="ed" data-a="wzed" data-i="${i}" aria-label="Modifica">${I(IC.edit)}</button>${del(i, true)}</div>`;
    b = `<div class="note" style="margin:0 4px 12px">Le fasi descrivono una giornata di 24 ore che si ripete: la prima parte all’ora che scegli, ogni altra quando finisce la precedente.</div>
    ${barraGiorno(w, c)}
    <div class="lb">Fasi</div>
    ${w.fasi.map((f, i) => f.tipo === 'off' ? spegni(f, i) : `<div class="ph" style="--c:${c}" data-fi="${i}">${mov ? grip(i, true) : ''}<span class="nn">${i + 1}</span><div class="pb"><b>${esc(f.nome)}</b><span>${wzInizio(w, i)} → ${f.fino}${giornoDopo(wzInizio(w, i), f.fino) ? ' · oltre le 24' : ''}</span><div class="chs"><span class="chp c">${etichettaFase(w.modo, f)}</span>${ventFase(f) ? `<span class="chp">Vent. ${ventFase(f)}</span>` : ''}${gradChip(f, w.modo)}${diffChip(f)}${mantChip(f)}${f.oscillazione ? '<span class="chp">Su–giù</span>' : ''}</div></div><button class="ed" data-a="wzed" data-i="${i}" aria-label="Modifica">${I(IC.edit)}</button>${del(i, mov)}</div>`).join('')}
    <button class="add" style="--c:${c}" data-a="wzadd">${I(IC.plus)}Aggiungi fase</button>`;
  } else {
    const sc = w.id && SC.find(s => s.id === w.id), nota = sc && sc.giorni.length ? `Nel calendario: ${giorniTxt(sc)}.` : 'Lo scenario si salva senza giorni. Per farlo girare tocca le sue caselle nel calendario, in Programma.';
    b = `<div class="panel" style="--c:${c}"><div class="sc2" style="--c:${c};border:0;padding:0;margin:0;cursor:default"><div class="ico">${I(IC[w.modo])}</div><div><b style="font-size:19px">${esc(w.nome || 'Senza nome')}</b><span>${MODI_LUNGO[w.modo]} · dalle ${w.fasi[0].inizio} · ${w.fasi.length} ${w.fasi.length === 1 ? 'fase' : 'fasi'}</span></div><button class="ed" data-a="wzstep" data-s="1" aria-label="Modifica">${I(IC.edit)}</button></div>
    <div class="lb" style="margin:16px 0 6px">Impianti</div><div style="font-size:14px;font-weight:600">${esc(nomeGruppoDi(w.unita))} · ${w.unita.length} unità</div>
    <div class="lb" style="margin:14px 0 6px">Fasi</div>
    <div class="tl" style="margin-top:6px">${w.fasi.map((f, i) => f.tipo === 'off' ? `<div class="tp"><span class="dt">${I(IC.power).replace('<svg', '<svg style="width:14px;height:14px"')}</span><b>${wzInizio(w, i)}</b><span class="s">Spegni impianto</span></div>` : `<div class="tp"><span class="dt">${i + 1}</span><b>${wzInizio(w, i)} → ${f.fino}</b><span class="s">${etichettaFase(w.modo, f)}${ventFase(f) ? ` · vent. ${ventFase(f)}` : ''}${f.mant ? ` · arriva a ${fmt(f.mant.target)}° → ${f.mant.spegni ? 'spenta' : `mantenimento ${fmt(f.mant.temp)}°`} fino a ${fmt(f.mant.ritorno)}°` : ''}${f.differita ? ` · ${f.differita.unita} unità ogni ${f.differita.minuti} min` : ''}${f.oscillazione ? ' · su–giù' : ''}</span></div>`).join('')}</div></div>
    <div class="note">${nota}</div>`;
  }
  const foot = w.step < 4 ? `${w.step > 1 ? '<button class="cta g" data-a="wzprev">Indietro</button>' : ''}<button class="cta" style="--c:${c}" data-a="wznext">Avanti${w.step === 2 ? ` · ${w.unita.length} unità` : ''}</button>`
    : `<button class="cta g back" data-a="wzprev" aria-label="Indietro">${I(IC.back)}</button><button class="cta${SALVO ? ' busy' : ''}" style="--c:${c}" data-a="wzsalva"${SALVO ? ' aria-busy="true"' : ''}>${SALVO ? 'Salvataggio…' : 'Salva'}</button>`;
  return `${wh(w.step === 1 ? (w.id ? 'Modifica scenario' : w.dup ? 'Duplica scenario' : 'Nuovo scenario') : titoli[w.step - 1], `Passo ${w.step} di 4`, '<button class="an" data-a="back">Annulla</button>')}
  <div class="stp" style="--c:${c}">${[1, 2, 3, 4].map(i => `<i class="${i <= w.step ? 'on' : ''}"></i>`).join('')}</div>${b}<div style="height:90px"></div><div class="foot">${foot}</div>`;
}
function eliminaFase(i, nomeFase) {
  const f = S.wz.fasi[i], nome = f.tipo === 'off' ? 'Spegni impianto' : (nomeFase || `Fase ${i + 1}`);
  conferma(`La fase "${nome}" viene tolta dallo scenario. Lo scenario si salva solo quando premi Salva.`, () => {
    const w = S.wz, prima = w.fasi[0]; w.fasi.splice(i, 1);
    if (w.fasi[0] && !w.fasi[0].inizio) w.fasi[0].inizio = i === 0 && prima.inizio ? prima.inizio : '08:00';
    SUB = { k: 'wiz' }; render();
  }, { titolo: 'Eliminare la fase?', ok: 'Elimina', pericolo: true });
}
// «Evita sbrinamento» (fase.gradini, solo riscaldamento): se la stanza è fredda l'unità sale a gradini (regole in logic.decidiUnita).
const gradChip = (f, modo) => (modo === 5 && f.gradini ? `<span class="chp">${I(IC.gradini)}Evita sbrinamento</span>` : '')
  + (f.boost ? `<span class="chp">${I(icBoost(modo))}Boost ${segnoBoost(f.boost, modo)}${f.boostVentola ? ` · ${VENT[f.boostVentola]}` : ''}</span>` : '');
// «Consenti boost» (fase.boost, 0–BOOST_MAX gradi oltre il target, regole in logic.decidiUnita): in riscaldamento sopra, in raffrescamento sotto.
const BOOST_MAX = 5;
const segnoBoost = (b, modo) => `${modo === 1 ? '−' : '+'}${b}°`;
const icBoost = (modo) => modo === 1 ? `<g transform="matrix(1 0 0 -1 0 24)">${IC.boost}</g>` : IC.boost;   // in raffrescamento verso il basso
// «Velocità durante il boost» (fase.boostVentola, codice ventola): solo con boost > 0, regole in logic.ventolaBoost.
// Preselezionata quella della fase (Ventilatore, di default Auto): se resta quella, il boost non tocca la velocità e il campo non si salva.
const ventolaFase = (p) => p.ventola ?? 4;
const boostVentola = (p) => `<div class="bo-fan"><b>Velocità durante il boost</b><small>Solo mentre il boost è attivo. Quando la stanza arriva al target, l’unità torna alla velocità che aveva prima.</small>
  <div class="bo-fs">${Object.entries(VENT).map(([k, l]) => `<button class="${String(p.boostVentola ?? ventolaFase(p)) === k ? 'on' : ''}" data-a="phbfan" data-v="${k}">${l}</button>`).join('')}</div></div>`;
// «Collega a fotovoltaico» (fase.fv = {soglia, sotto}, tavole W3FFv): la fase vale solo se il fotovoltaico produce almeno la
// soglia. Si vede col fotovoltaico collegato, o se la fase lo ha già (per poterlo togliere). Regole in logic.decidiFv.
const FVS = { max: 10, passo: 0.5, conferma: 15 };
const IC_SOLE = '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/>';
function fvRiga(p, c) {
  if (!integr().fotovoltaico && !p.fv) return '';
  const f = p.fv, s = f?.soglia ?? 0, kw = (v) => fmt(v, 1);
  const testa = `<div class="bo-top"><div class="bo-ic${f ? ' fv' : ''}">${I(IC_SOLE)}</div><b>Collega a fotovoltaico</b><button class="sw ${f ? 'on' : ''}" data-a="phfv" aria-label="Collega a fotovoltaico"></button></div>`;
  if (!f) return `<div class="panel">${testa}<div class="bo-d">Tieni attiva questa fase solo finché il fotovoltaico produce abbastanza.</div></div>`;
  const giu = f.sotto === 'precedente' ? 'torna la fase precedente, quando risale riprende questa' : 'l’impianto si spegne, quando torna sopra la fase riparte';
  return `<div class="panel" style="--c:${c}">${testa}<div class="fv-q">Attiva questa fase solo se la produzione è almeno di</div>
    <div class="bst"><button data-a="phfvkw" data-d="-0.5"${s <= 0 ? ' class="dis" disabled' : ''} aria-label="Mezzo kW in meno">${I(IC.minus)}</button><div><b>${kw(s)}</b> <small>kW</small></div><button data-a="phfvkw" data-d="0.5"${s >= FVS.max ? ' class="dis" disabled' : ''} aria-label="Mezzo kW in più">${I(IC.plus)}</button></div>
    ${s ? `<div class="fv-l">Se la produzione non basta</div><div class="seg fv-ch"><div class="${f.sotto === 'spegni' ? 'on' : ''}" data-a="phfvsotto" data-v="spegni" role="button">Spegni impianto</div><div class="${f.sotto === 'precedente' ? 'on' : ''}" data-a="phfvsotto" data-v="precedente" role="button">Mantieni fase precedente</div></div>
    <div class="bo-d">La produzione è controllata anche durante la fase: se scende sotto la soglia ${giu}. Cambia solo dopo ${FVS.conferma} minuti di fila sopra o sotto.</div>`
    : '<div class="bo-d">A 0 kW la fase si attiva comunque, qualunque sia la produzione.</div>'}
    ${!integr().fotovoltaico ? '<div class="note" style="margin:10px 0 0">Il fotovoltaico non è collegato: finché non lo colleghi la fase va come con 0 kW.</div>' : ''}</div>`;
}
function boostRiga(p, modo, c) {               // icona, stepper 0–BOOST_MAX e scala dal target al boost massimo
  const b = p.boost || 0, su = modo !== 1, v = (k) => p.target + (su ? k : -k), [lo, hi] = LIM();
  const scala = Array.from({ length: BOOST_MAX + 1 }, (_, k) => `<div class="${k === 0 ? 'bt0' : k <= b ? `on${k === b ? ' lm' : ''}` : ''}"><i></i><span>${fmt(v(k))}°</span></div>`).join('');
  return `<div class="panel" style="--c:${c}"><div class="bo-top"><div class="bo-ic${b ? ' on' : ''}">${I(icBoost(modo))}</div><b>Consenti boost${b ? ` di ${segnoBoost(b, modo)}` : ''}</b>
    <div class="bo-st"><button data-a="phboost" data-d="-1"${b <= 0 ? ' class="dis" disabled' : ''} aria-label="Un grado di boost in meno">${I(IC.minus)}</button><b${b ? ' class="on"' : ''}>${b ? segnoBoost(b, modo) : '0°'}</b><button data-a="phboost" data-d="1"${b >= BOOST_MAX ? ' class="dis" disabled' : ''} aria-label="Un grado di boost in più">${I(IC.plus)}</button></div></div>
    <div class="bo-d">${b
    ? `Se l’unità è al target ${fmt(p.target)}° e la stanza non ${su ? 'sale' : 'scende'} da un’ora, il setpoint va a ${fmt(v(1))}°, poi di 1° ogni ora${b > 1 ? `, fino a ${fmt(v(b))}°` : ''}. Quando la stanza arriva al target, torna a ${fmt(p.target)}°. Mantieni temperatura ha sempre la precedenza.`
    : `Se l’unità è già al target e la stanza non ${su ? 'sale' : 'scende'} da un’ora, il setpoint resta al target. Scegli di quanti gradi può spingersi oltre.`}</div>
    ${b ? `<div class="bo-sc">${scala}</div>${boostVentola(p)}<div class="note" style="margin:10px 0 0">Il setpoint resta tra ${fmt(lo, 0)} e ${fmt(hi, 0)}°: se il boost li supera, si ferma prima.</div>` : ''}</div>`;
}
function gradDiagramma(st, t) {               // gradini dell'unità (scalini) e stanza (curva) dell'esempio di gradPannello
  // Asse dei tempi: il primo gradino dura di più, il gradino «fermo» ha prima la salita e poi l'ora senza salire (con il calo
  // di uno sbrinamento). Le durate sono in px della tavola (1 h = 81,5) e poi scalate sulla larghezza.
  const W = 326, H = 81.5, r0 = st[0][0], y = (v) => 127 - (v - r0) / (t - r0) * 91;
  const durate = st.slice(1).map(([, , , ferma], k) => k === 0 ? 68 : ferma ? 34 + H : 48), coda = 46;
  const k0 = W / (durate.reduce((a, d) => a + d, 0) + coda), xs = [0];
  durate.forEach(d => xs.push(xs.at(-1) + d * k0));
  const scala = `M0,${y(st[0][1])}` + st.slice(1).map(([, g], k) => ` H${xs[k + 1]} V${y(g)}`).join('') + ` H${W}`;
  const liscia = (P, a, z) => P.slice(1).map((p2, k) => { const p1 = P[k], p0 = P[k - 1] || a || p1, p3 = P[k + 2] || z || p2;   // Catmull-Rom → Bézier
    return ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`; }).join('');
  const P = [...st.map(([r], k) => [xs[k], y(r)]), [W, y(t - .3)]], f = st.findIndex(s => s[3]);
  let curva = `M0,${P[0][1]}`, extra = '';
  if (f < 0) curva += liscia(P);
  else {                                        // fino all'inizio dell'ora, l'ora piatta con il calo, poi di nuovo liscia
    const s0 = xs[f] - H * k0, e = xs[f], yf = P[f][1], L = e - s0, q = (u) => s0 + u * L, a = [...P.slice(0, f), [s0, yf]];
    curva += liscia(a, null, [s0 + 10, yf]) + ` L${q(.17)},${yf} C${q(.27)},${yf} ${q(.31)},${yf + 14} ${q(.44)},${yf + 14} C${q(.58)},${yf + 14} ${q(.61)},${yf} ${q(.71)},${yf} L${e},${yf}`
      + liscia(P.slice(f), [e - 10, yf]);
    extra = `<text x="${q(.44)}" y="${yf + 27}" text-anchor="middle">sbrinamento</text><path d="M${s0},${yf + 36} V${yf + 42} H${e} V${yf + 36}" fill="none" stroke="var(--muted)" stroke-width="1.2"/>
  <text x="${(s0 + e) / 2}" y="${yf + 56}" text-anchor="middle">1 h senza salire</text>`;
  }
  const ore = []; for (let h = 1; h * H * k0 <= W + 1; h++) if (h * H * k0 > 84) ore.push(h);   // non sopra «Inizio fase»
  return `<svg class="dg" viewBox="0 0 ${W} 172" role="img" aria-label="Esempio: l’unità sale a ${st.map(s => fmt(s[1])).join(', ')} gradi mentre la stanza si scalda${f < 0 ? '' : '; durante uno sbrinamento la stanza cala e dopo un’ora senza salire l’unità sale lo stesso'}">
  <line x1="0" x2="${W}" y1="36" y2="36" stroke="var(--muted)" stroke-dasharray="4 4"/><text x="0" y="28" class="tx">Target ${fmt(t)}°</text>
  <path d="${scala}" fill="none" stroke="var(--c)" stroke-width="3" stroke-linejoin="round"/>
  <path d="${curva}" fill="none" stroke="var(--text)" stroke-width="2.2" stroke-linecap="round"/>
  ${P.slice(0, -1).map(([px, py]) => `<circle cx="${px}" cy="${py}" r="4" fill="var(--text)"/>`).join('')}
  ${st.map(([, g], k) => `<text x="${xs[k] + 5}" y="${y(g) - 8}" style="fill:var(--c)">${fmt(g, Number.isInteger(g) ? 0 : 1)}°</text>`).join('')}${extra}
  <text x="9" y="${y(r0) + 4}">${fmt(r0, Number.isInteger(r0) ? 0 : 1)}°</text><text x="0" y="166">Inizio fase</text>
  ${ore.map(h => { const x = h * H * k0, fine = x > W - 14; return `<text x="${fine ? W : x}" y="166" text-anchor="${fine ? 'end' : 'middle'}">+${h} h</text>`; }).join('')}</svg>`;
}
function gradPannello(t, c) {                  // esempio con i numeri della fase: stanza 7° sotto il target, gradini di 1° (logic.GRADINI)
  const st = [], r0 = t - 7; let g = Math.min(t, Math.max(16, Math.ceil(r0 + 2)));
  st.push([r0, g, 'L’unità parte a stanza + 2°, almeno 16°']);
  while (g < t) {                               // il passaggio al penultimo gradino mostra la regola dell'ora (stanza ferma)
    const ferma = st.length >= 3 && g + 1 < t && g + 2 >= t, r = ferma ? g - 1 : g - .5;   // mai dal primo gradino
    g = Math.min(t, g + 1);
    st.push([r, g, g >= t ? 'L’ultimo gradino è il target della fase' : ferma ? 'Non sale da un’ora: si sale lo stesso' : 'Mezzo grado sotto il gradino: si sale', ferma]);
  }
  const riga = ([r, g, sub, ferma], k) => `<div class="mps"><span class="mn">${k + 1}</span><div class="mb"><b>Stanza ${ferma ? 'ferma ' : ''}a ${fmt(r)}°</b><span>${sub}</span></div><span class="chp c">${fmt(g)}°</span></div>`;
  return `<div class="lb">Come sale · esempio</div><div class="panel" style="--c:${c};padding:16px 16px 12px">${gradDiagramma(st, t)}
    <div class="chs"><span class="chp c">Temperatura dell’unità</span><span class="chp">Stanza</span></div>
    <div class="note" style="margin:10px 2px 0">Stanza a ${fmt(st[0][0])}° e target ${fmt(t)}°. Dal secondo gradino, se in un’ora la stanza non supera la sua temperatura più alta, si sale lo stesso; il calo di uno sbrinamento non azzera il conteggio. Il controllo è per singola unità, ogni ${CFG.controlMinutes || 5} minuti.</div></div>
  <div class="lb">I gradini</div><div class="panel" style="--c:${c}">${st.map(riga).join('')}
    <div class="note" style="margin:12px 2px 0">Parte solo se la stanza è almeno 2° sotto il target; altrimenti l’unità va subito a ${fmt(t)}°. Il primo gradino aspetta sempre che la stanza arrivi a mezzo grado dal gradino: a 10° non sale solo perché passa il tempo. Dal secondo gradino in poi vale la regola dell’ora. Il target arriva più tardi: anticipa l’inizio della fase.</div></div>`;
}
// «Partenza differita» (fase.differita = {minuti, unita}, riscaldamento e raffrescamento): le unità spente partono a gruppi
// (regole in logic.codaDifferita / avanzaDifferita). Slider 5–60 minuti a passi di 5; da 1 alle unità dell'impianto alla volta.
const DIFF = { minuti: 30, unita: 3, min: 5, max: 60, passo: 5, tacche: [5, 15, 30, 45, 60] };
const diffChip = (f) => !NO_T[f.tipo] && f.differita ? `<span class="chp">${I(IC.orologio)}Partenza differita · ${f.differita.unita} ogni ${f.differita.minuti} min</span>` : '';
const durataMin = (m) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
const pdPerc = (v) => `${((v - DIFF.min) / (DIFF.max - DIFF.min) * 100).toFixed(2)}%`;
function pdCalcolo(d, n) {                       // riga calcolata sulle unità dello scenario
  const g = Math.ceil(n / d.unita), u = n === 1 ? '1 unità' : `${n} unità`;
  return n <= d.unita ? `Con ${u}: partono tutte insieme` : `Con ${u}: <b>${g} gruppi</b>, l’ultimo parte entro ${durataMin((g - 1) * d.minuti)}`;
}
function diffPannello(d, c) {
  const max = CFG.unita.length;
  return `<div class="pd-sep"></div><div class="pd-hd"><small>Avvia nuove unità ogni</small><b data-pd="v">${d.minuti}<span>min</span></b></div>
    <div class="pd-sl" style="--p:${pdPerc(d.minuti)}"><input type="range" data-pd="minuti" min="${DIFF.min}" max="${DIFF.max}" step="${DIFF.passo}" value="${d.minuti}" aria-label="Avvia nuove unità ogni, in minuti"></div>
    <div class="pd-tk">${DIFF.tacche.map(t => `<span style="left:${pdPerc(t)}"${t === d.minuti ? ' class="on"' : ''}>${t}</span>`).join('')}</div>
    <div class="pd-sep"></div><div class="pd-n"><div><b>Avvia ${d.unita} unità alla volta</b><small>Da 1 a ${max}, le unità dell’impianto</small></div>
      <div class="bst"><button data-a="pdn" data-d="-1"${d.unita <= 1 ? ' class="dis" disabled' : ''} aria-label="Una unità in meno">${I(IC.minus)}</button><b>${d.unita}</b><button data-a="pdn" data-d="1"${d.unita >= max ? ' class="dis" disabled' : ''} aria-label="Una unità in più">${I(IC.plus)}</button></div></div>
    <div class="pd-sep"></div><div class="pd-calc" data-pd="calc">${I(IC.orologio)}<span>${pdCalcolo(d, S.wz.unita.length)}</span></div>`;
}
// Mantieni temperatura: tre soglie per fase (per singola unità). Riscaldamento: ritorno < target del mantenimento; raffrescamento: specchiato.
// Con "si spegne" (mant.spegni) l'unità si spegne invece di tenere un setpoint, e si riaccende al ritorno.
const mantOn = (f) => f.mant && f.mant.target != null;
const mantDur = (m) => m.spegni ? 'spenta' : `${fmt(m.temp)}°`;
// Chip del mantenimento; conRitorno aggiunge la soglia di ritorno al programma (scheda scenario).
const mantChip = (f, conRitorno = false) => mantOn(f) ? `<span class="chp">${I(IC.bolt)}Arriva a ${fmt(f.mant.target)}°</span><span class="chp">${I(f.mant.spegni ? IC.power : IC.loop)}${f.mant.spegni ? 'Spenta' : `Mant. ${fmt(f.mant.temp)}°`}${conRitorno ? ` → ${fmt(f.mant.ritorno)}°` : ''}</span>` : '';
const mantIniziale = (t, risc) => ({ target: clamp(t + (risc ? .5 : -.5), SOG()), temp: clamp(t + (risc ? -2 : 2), LIMSC()), ritorno: clamp(t + (risc ? -1.5 : 1.5), SOG()) });
function mantErrore(p, risc) {                    // stesse regole del server (logic.valida): mantenimento ≤ ritorno < target (riscaldamento)
  const m = p.mant, oltre = (x, y) => risc ? x > y : x < y, sotto = risc ? 'sotto' : 'sopra';
  if (!oltre(m.target, m.ritorno)) return `Il ritorno al programma deve stare ${sotto} il target`;
  if (!m.spegni && oltre(m.temp, m.ritorno)) return `La temperatura di mantenimento non può stare ${risc ? 'sopra' : 'sotto'} il ritorno`;
  return null;
}
function mantDiagramma(p, risc) {              // andamento illustrativo della stanza: programma → mantenimento (o spenta) → programma
  const m = p.mant, off = !!m.spegni, yT = risc ? 30 : 118, yR = risc ? 100 : 48;
  const seg = risc ? ['M0,118 C40,100 60,50 90,30', `M90,30 C120,${off ? 34 : 38} 150,${off ? 74 : 80} 170,100`, 'M170,100 C195,92 215,50 245,30', `M245,30 C270,${off ? 34 : 40} 300,${off ? 76 : 82} 326,100`]
    : ['M0,30 C40,48 60,98 90,118', 'M90,118 C120,110 150,68 170,48', 'M170,48 C195,56 215,98 245,118', 'M245,118 C270,108 300,66 326,48'];
  const linea = (d, k) => `<path d="${d}" fill="none" stroke="${k % 2 && off ? 'var(--muted)' : 'var(--warm)'}" stroke-width="2.6" stroke-linecap="round"${k % 2 && off ? ' stroke-dasharray="1 6"' : ''}/>`;
  const pill = (x, w, k) => `<rect x="${x}" y="132" width="${w}" height="20" rx="10" fill="${k % 2 ? 'var(--card2)' : 'var(--warm)'}"/><text x="${x + w / 2}" y="146" text-anchor="middle" style="fill:${k % 2 ? 'var(--muted)' : '#fff'}">${k % 2 ? (off ? 'Spenta' : fmt(m.temp) + '°') : fmt(p.target) + '°'}</text>`;
  return `<svg class="dg" viewBox="0 0 326 160" role="img" aria-label="Andamento della temperatura della stanza${off ? ' con unità spenta in mantenimento' : ' con mantenimento'}">
  <line x1="0" x2="326" y1="${yT}" y2="${yT}" stroke="var(--muted)" stroke-dasharray="4 4"/><line x1="0" x2="326" y1="${yR}" y2="${yR}" stroke="var(--muted)" stroke-dasharray="4 4"/>
  <text x="326" y="${yT - 9}" text-anchor="end" class="tx">Target ${fmt(m.target)}°</text>
  ${seg.map(linea).join('')}${[[90, yT], [170, yR], [245, yT]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="var(--warm)"/>`).join('')}
  ${[[1, 88], [91, 78], [171, 73], [246, 79]].map(([x, w], k) => pill(x, w, k)).join('')}</svg>`;
}
function mantPannello(p, risc, c) {
  const m = p.mant, off = !!m.spegni, err = mantErrore(p, risc), t = fmt(p.target), verso = risc ? 'sale' : 'scende', contro = risc ? 'scende' : 'sale';   // la stanza va verso il target, poi si allontana fino al ritorno
  const passo = (n, tit, sub) => `<div class="mps"><span class="mn">${n}</span><div class="mb"><b>${tit}</b><span>${sub}</span></div></div>`;
  const scelta = (v, ic, l) => `<button class="${off === v ? 'on' : ''}" data-a="mtspegni" data-v="${v}"><span>${I(ic)}</span>${l}</button>`;
  const freccia = '<span class="mfr">›</span>';
  return `<div class="lb">Come si comporta</div><div class="panel" style="--c:${c};padding:16px 16px 12px">${mantDiagramma(p, risc)}
    <div class="chs"><span class="chp c" style="--c:var(--warm)">Programma ${t}°</span><span class="chp">${off ? `${I(IC.power)}Spenta` : `Mantenimento ${fmt(m.temp)}°`}</span></div>
    <div class="note" style="margin:10px 2px 0">La linea è la temperatura della stanza${off ? '; il tratto a puntini è quando l’unità è spenta' : ''}. Il controllo è per singola unità, ogni ${CFG.controlMinutes || 5} minuti.</div></div>
  <div class="lb">Impostazioni</div><div class="panel" style="--c:${c}">
    ${passo(1, 'L\'unità passa al mantenimento a', `Quando la stanza di quell'unità ${verso} a questa temperatura. Può stare anche prima di ${t}°, per fermarsi in anticipo.`)}${bst(m.target, 'mttarget')}
    ${passo(2, 'Durante il mantenimento l\'unità', `Mantiene una temperatura più ${risc ? 'bassa' : 'alta'} oppure si spegne.`)}
    <div class="mseg">${scelta(false, IC.termo, 'Mantieni temperatura')}${scelta(true, IC.power, 'Si spegne')}</div>
    ${off ? `<div class="note" style="margin:8px 2px 0">L’unità si spegne e resta spenta finché la sua stanza non ${contro} alla soglia del punto 3. Le altre unità non cambiano.</div>` : bst(m.temp, 'mttemp')}
    ${passo(3, 'L\'unità torna al programma a', `Quando la sua stanza ${contro} a questa temperatura, l'unità torna a ${t}°${off ? ' e si riaccende' : ''}.`)}${bst(m.ritorno, 'mtritorno')}
    <div class="note" style="margin:8px 2px 0">${(() => { const [lo, hi] = LIMSC(), [a, b] = SOG(); return `Le temperature che l'unità riceve (programma${off ? '' : ' e mantenimento'}) stanno nei limiti dell'impianto, ${fmt(lo)}–${fmt(hi)} °C. Le soglie dei punti 1 e 3 si confrontano solo con la stanza: puoi sceglierle tra ${fmt(a)} e ${fmt(b)} °C.`; })()}</div>
    <div class="okr ${err ? 'ko' : ''}">${I(err ? IC.warn : IC.check)}<span>${err || (off ? (risc ? `Valori coerenti: ritorno ${fmt(m.ritorno)} < target ${fmt(m.target)}.` : `Valori coerenti: target ${fmt(m.target)} < ritorno ${fmt(m.ritorno)}.`)
      : (risc ? `Valori coerenti: mantenimento ${fmt(m.temp)} ≤ ritorno ${fmt(m.ritorno)} < target ${fmt(m.target)}.` : `Valori coerenti: target ${fmt(m.target)} < ritorno ${fmt(m.ritorno)} ≤ mantenimento ${fmt(m.temp)}.`))}</span></div></div>
  <div class="lb">Riepilogo</div><div class="chs" style="--c:${c};align-items:center"><span class="chp c">${risc ? 'Risc.' : 'Raff.'} ${t}°</span>${freccia}<span class="chp">a ${fmt(m.target)}° → ${mantDur(m)}</span>${freccia}<span class="chp">a ${fmt(m.ritorno)}° → ${t}°</span>${freccia}<span class="chp c">poi di nuovo a ${fmt(m.target)}°</span></div>`;
}
function vFase() {
  const w = S.wz, p = S.ph, i = SUB.i, c = `var(--c${w.modo})`, nuova = SUB.nuova, risc = w.modo === 5, off = p.tipo === 'off';
  const nTemp = w.fasi.filter(f => f.tipo !== 'off').length, nome = MODI[w.modo];
  const base = `<div class="panel" style="--c:${c};display:flex;align-items:center;gap:10px"><div class="chp c" style="--c:${c}">${I(IC[w.modo])}${nome}</div><span class="cap" style="margin:0">Modalità dello scenario</span></div>
  <div class="lb">Cosa fa l'impianto</div>${tipiFase(w, i, p.tipo)}`;
  if (off) return `${wh(`Fase ${i + 1} · Spegnimento`, 'Spegne le unità dello scenario', '<button class="an" data-a="back">Annulla</button>')}${base}
  ${nuova ? `<div class="fld"><small>Spegni alle</small><b style="font-size:18px">${wzInizio(w, i)}</b></div><div class="note" style="margin-top:0">Alle ${wzInizio(w, i)}, quando finisce la fase ${i}, le unità dello scenario si spengono e restano spente fino alle ${w.fasi[0].inizio}, quando riparte la fase 1. Con OFF non serve l’ora di fine.</div>`
    : `<div class="panel"><div class="t"><b>Spegni impianto</b></div><div class="cap" style="margin:0">Le unità dello scenario si spengono quando finisce la fase precedente. Restano spente fino alla prossima fase 1. A mezzanotte parte lo scenario del giorno dopo; senza scenario restano spente.</div></div>
  <div class="fld"><small>Dalle</small><b style="font-size:18px">${wzInizio(w, i)}</b></div><div class="note" style="margin-top:0">Orario di fine dell'ultima fase · non modificabile</div>`}
  ${!nuova ? `<button class="cta bad" data-a="phdel">Elimina fase</button>` : ''}<div style="height:90px"></div>
  <div class="foot"><button class="cta" style="--c:${c}" data-a="phsalva">Salva fase</button></div>`;
  const nt = NO_T[p.tipo];
  if (nt) return `${wh(`Fase ${i + 1} · ${MODI[p.tipo === 'vent' ? 3 : 2]}`, `${nt.replace(/\.$/, '')} · senza temperatura`, '<button class="an" data-a="back">Annulla</button>')}${base}
  <label class="fld"><small>Nome fase</small><input data-m="ph.nome" value="${esc(p.nome)}"></label>
  <div class="panel"><div class="t"><b>${p.tipo === 'vent' ? 'Solo ventilazione' : 'Deumidificazione'}</b></div><div class="cap" style="margin:0">Per tutta la fase le unità restano accese in modalità ${nt} Non serve nessuna temperatura.</div></div>
  <div class="dtr"><label class="fld"><small>Dalle</small>${i === 0 ? `<input type="time" data-m="ph.inizio" value="${p.inizio}">` : `<b style="font-size:18px">${wzInizio(w, i)}</b>`}</label><label class="fld"><small>Fino alle</small><input type="time" data-m="ph.fino" value="${p.fino}"></label></div>
  ${notaNotte(w, p, i)}
  ${fvRiga(p, c) ? `<div class="lb">Opzionale</div>${fvRiga(p, c)}` : ''}
  ${nTemp > 1 && !nuova ? `<button class="cta bad" data-a="phdel">Elimina fase</button>` : ''}<div style="height:90px"></div>
  <div class="foot"><button class="cta" style="--c:${c}" data-a="phsalva">Salva fase</button></div>`;
  const testa = wh(`Fase ${i + 1} · ${nuova ? 'nuova' : 'modifica'}`, `${MODI_LUNGO[w.modo]} · per ogni unità`, '<button class="an" data-a="back">Annulla</button>');
  const quando = `${base}
  <label class="fld"><small>Nome fase</small><input data-m="ph.nome" value="${esc(p.nome)}"></label>
  <div class="panel" style="--c:${c}"><div class="t"><b>Temperatura target</b></div>${bst(p.target, 'phtarget')}</div>
  <div class="dtr"><label class="fld"><small>Dalle</small>${i === 0 ? `<input type="time" data-m="ph.inizio" value="${p.inizio}">` : `<b style="font-size:18px">${wzInizio(w, i)}</b>`}</label><label class="fld"><small>Fino alle</small><input type="time" data-m="ph.fino" value="${p.fino}"></label></div>
  ${notaNotte(w, p, i)}`;
  const come = `<div class="lb">Ventilatore</div>${seg(Object.entries(VENT), p.ventola ?? 4, 'phvent')}
  <div class="lb">Oscillazione</div>${oscSeg(!!p.oscillazione, 'phosc')}
  <div class="lb">Opzionale</div>${fvRiga(p, c)}${risc ? `<div class="row" style="--c:${c}"><div><b>Evita sbrinamento</b><span>Se all’inizio della fase la stanza è fredda, l’unità sale a gradini fino al target invece di partire al massimo. Il compressore spinge meno e l’unità esterna fa meno sbrinamenti.</span></div><button class="sw ${p.gradini ? 'on' : ''}" data-a="phgrad" aria-label="Evita sbrinamento"></button></div>
  ${p.gradini ? gradPannello(p.target, c) : ''}` : ''}${boostRiga(p, w.modo, c)}<div class="panel pd" style="--c:${c}"><div class="pd-t"><div><b>Partenza differita</b><span>Le unità non partono tutte insieme ma a gruppi, dalla stanza più ${risc ? 'fredda' : 'calda'}. Il gruppo dopo parte allo scadere del tempo, o prima se le stanze del gruppo precedente sono già ${risc ? 'salite' : 'scese'} di 1°. Le unità già accese passano subito alla fase.</span></div><button class="sw ${p.differita ? 'on' : ''}" data-a="phdiff" aria-label="Partenza differita"></button></div>${p.differita ? diffPannello(p.differita, c) : ''}</div>
  <div class="row" style="--c:${c}"><div><b>Mantieni temperatura</b><span>${p.mant ? 'Ogni unità segue la sua stanza: quando la stanza arriva al target, quell\'unità passa al mantenimento; le altre restano sul programma.' : 'Quando la stanza raggiunge il target, tieni un setpoint di mantenimento per risparmiare.'}</span></div><button class="sw ${p.mant ? 'on' : ''}" data-a="phmant"></button></div>
  ${p.mant ? mantPannello(p, risc, c) : ''}
  ${nTemp > 1 && !nuova ? `<button class="cta bad" data-a="phdel">Elimina fase</button>` : ''}`;
  return testa + quando + come + `<div style="height:90px"></div>
  <div class="foot"><button class="cta" style="--c:${c}" data-a="phsalva">Salva fase</button></div>`;
}
function wzBody() {
  const w = S.wz, f = w.fasi.map((p, i) => {
    if (p.tipo === 'off') return { tipo: 'off' };
    const fv = p.fv ? { fv: { soglia: p.fv.soglia, sotto: p.fv.sotto } } : {};
    if (NO_T[p.tipo]) { const v = { tipo: p.tipo, nome: p.nome || `Fase ${i + 1}`, fino: p.fino, ...fv }; if (i === 0) v.inizio = p.inizio; return v; }
    const o = { tipo: 'temp', nome: p.nome || `Fase ${i + 1}`, fino: p.fino, target: p.target, oscillazione: !!p.oscillazione, ...(p.ventola ? { ventola: p.ventola } : {}), ...fv };
    if (i === 0) o.inizio = p.inizio; if (p.gradini && w.modo === 5) o.gradini = true; if (p.differita) o.differita = { ...p.differita }; if (p.boost) { o.boost = p.boost; if (p.boostVentola && p.boostVentola !== ventolaFase(p)) o.boostVentola = p.boostVentola; } if (p.mant) o.mant = { ...p.mant }; return o;
  });
  return { nome: w.nome.trim() || 'Scenario', modo: w.modo, unita: w.unita, fasi: f };
}

// ===== ALTRO: elenco delle sezioni e pagine (Accesso, PIN ospiti, Notifiche, Registro, Impianto e sistema)
const ALTRO_ROTTE = { acc: 'accesso', cpin: 'cambia-pin', osp: 'ospiti', ospn: 'nuovo-ospite', not: 'notifiche', reg: 'registro', sis: 'impianto', shi: 'shelly', ali: 'allarme', fvi: 'fotovoltaico' };
const ALTRO_PRINC = ['acc', 'cpin', 'osp', 'ospn', 'shi', 'ali', 'fvi'];          // solo col PIN principale (gli ospiti non le vedono)
const ALTRO_SU = { cpin: 'acc', osp: 'acc', ospn: 'osp' };   // «indietro» da una sottopagina
const MESI_L = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
let ME = null, ACC = null, OSP = null, PUSH = null;
let CP = null, ON = null;   // moduli: cambio PIN, nuovo PIN ospite

const giornoDa = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
const fraGiorni = (ts) => Math.round((giornoDa(ts) - giornoDa(Date.now())) / 86400e3);
const dataLunga = (ts) => { const d = new Date(ts); return `${d.getDate()} ${MESI_L[d.getMonth()]}`; };
const dataGg = (ts) => { const d = new Date(ts); return `${GG[d.getDay()].toLowerCase()} ${d.getDate()} ${MES[d.getMonth()]}`; };
const quando = (ts) => { const g = fraGiorni(ts); if (Date.now() - ts < 120e3) return 'adesso'; return g === 0 ? `oggi, ${hm(ts)}` : g === -1 ? `ieri, ${hm(ts)}` : giornoTxt(ts).slice(4); };
const quandoLog = (ts) => { const g = fraGiorni(ts); return g === 0 ? hm(ts) : g === -1 ? 'ieri' : giornoTxt(ts).slice(4); };
const nDisp = (n) => (n === 1 ? '1 dispositivo' : `${n} dispositivi`);
const elencoNomi = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} e ${a[a.length - 1]}`);
const icDisp = (nome) => I(/iPhone|Android/.test(nome || '') ? IC.tel : IC.pc);
const tit = (t) => wh(t, '');
const voce = (k, ic, t, sub, cls = '') => `<button class="li" data-a="altroVai" data-k="${k}"><span class="ic${cls}">${I(ic)}</span><span class="m"><b>${esc(t)}</b><span>${esc(sub)}</span></span><span class="ch">${I(IC.chev)}</span></button>`;

async function caricaMe() { try { ME = await (await fetch('/api/accesso/stato')).json(); } catch {} }
async function caricaAcc() { if (ME?.tipo !== 'principale') return; try { ACC = await api('/api/accesso'); } catch {} rerender(); }
async function caricaOsp() { try { OSP = await api('/api/accesso/ospiti'); } catch {} rerender(); }
async function caricaImp() { try { IMP = await api('/api/impostazioni'); } catch {} rerender(); }
async function caricaPush() {
  if (!('serviceWorker' in navigator && 'PushManager' in window && window.isSecureContext)) PUSH = 'nd';
  else try { PUSH = !!(await (await navigator.serviceWorker.ready).pushManager.getSubscription()) && Notification.permission === 'granted'; } catch { PUSH = 'nd'; }
  rerender();
}
// Dati della pagina aperta in Sistema (e del riepilogo nell'elenco).
async function caricaAltro() {
  await caricaMe(); rerender();
  const k = SUB?.k;
  if (!k || k === 'acc' || k === 'cpin') caricaAcc();
  if (!k || k === 'not') caricaPush();
  if (k === 'osp' || k === 'acc') caricaOsp();
  if (k === 'reg') caricaLog();
  if (k === 'sis') caricaImp();
  if ((!k && ME?.tipo === 'principale') || k === 'shi') caricaCasa();
  if ((!k && ME?.tipo === 'principale') || k === 'ali') { if (k === 'ali') S.ak = null; caricaAllarme(); }
  if ((!k && ME?.tipo === 'principale') || k === 'fvi') { if (k === 'fvi') S.fk = null; caricaFvi(); }
}

function vAltro() {
  const pr = ME?.tipo === 'principale', osp = ME?.tipo === 'ospite';
  const push = PUSH === 'nd' ? 'Servono HTTPS e l\'app nella schermata Home' : PUSH ? 'Attive su questo dispositivo' : 'Spente su questo dispositivo';
  return `<div class="h1">Sistema</div>
  ${osp ? `<div class="panel"><div class="li st0"><span class="ic">${I(IC.ospiti)}</span><span class="m"><b>Accesso ospite</b><span>Collegato fino al ${ME.scade ? dataLunga(ME.scade) : '–'}</span></span></div><button class="cta o" data-a="esci">${I(IC.esci)}Esci da questo dispositivo</button></div>` : ''}
  <div class="panel ls">${pr ? voce('acc', IC.chiave, 'Accesso', `Collegato fino al ${dataLunga(ME.scade)}${ACC ? ' · ' + nDisp(ACC.dispositivi.length) : ''}`) : ''}
    ${voce('not', IC.campana, 'Notifiche', PUSH == null ? '…' : push)}${voce('reg', IC.elenco, 'Registro', 'Comandi, letture, avvisi e accessi')}</div>
  ${pr ? `<div class="lb">Integrazioni</div><div class="panel ls">${voce('shi', IC.tCasa, 'Integrazione Shelly', !CASA ? '…' : !CASA.attiva ? 'Spenta' : !CASA.cloud.configurato ? 'Attiva · chiave del cloud da aggiungere' : CASA.cloud.esito === 'valida' ? 'Attiva · chiave del cloud valida' : 'Attiva · chiave del cloud rifiutata')}${voce('ali', IC.tAllarme, 'Integrazione allarme', !AL ? '…' : !AL.attiva ? 'Spenta' : !AL.accesso.configurato ? 'Attiva · centrale da collegare' : AL.accessi.some(a => a.esito === 'pin') ? 'Attiva · PIN rifiutato' : AL.tentativo && !AL.tentativo.ok ? 'Attiva · centrale non raggiungibile' : AL.accessi.length > 1 ? `Attiva · ${AL.accessi.length} centrali collegate` : 'Attiva · centrale collegata')}${voce('fvi', IC.tFv, 'Fotovoltaico', fvVoce(), FVI?.stato === 'rifiutata' ? ' dg' : '')}</div>` : ''}
  <div class="lb">Sistema</div>
  <div class="panel ls">${voce('sis', IC.gear, 'Impianto e sistema', 'Gateway, cicli automatici, limiti · zona pericolo', ' dg')}</div>
  <p class="note c">Smart Clima${CFG.versione ? ' · v' + esc(CFG.versione) : ''}</p>`;
}

function vAcc() {
  if (!ACC || !ME) return tit('Accesso') + '<div class="note">Caricamento…</div>';
  const altri = ACC.dispositivi.filter(d => !d.questo), o = ACC.ospiti;
  return `${tit('Accesso')}
  <div class="lb">Questo dispositivo</div>
  <div class="panel"><div class="li st0"><span class="ic">${icDisp(ME.dispositivo)}</span><span class="m"><b>${esc(ME.dispositivo || 'Questo dispositivo')}</b><span>Questo dispositivo resta collegato fino al ${dataLunga(ME.scade)}</span></span></div>
    <button class="cta o" data-a="esci">${I(IC.esci)}Esci da questo dispositivo</button></div>
  <div class="lb">PIN</div>
  <div class="panel ls">${voce('cpin', IC.chiave, 'Cambia PIN', 'Gli altri dispositivi dovranno reinserirlo')}
    ${voce('osp', IC.ospiti, 'PIN ospiti', o.attivi || o.scaduti ? [o.attivi && `${o.attivi} attiv${o.attivi === 1 ? 'o' : 'i'}`, o.scaduti && `${o.scaduti} scadut${o.scaduti === 1 ? 'o' : 'i'}`].filter(Boolean).join(' · ') : 'Nessuno')}</div>
  <div class="lb">Dispositivi collegati · ${ACC.dispositivi.length}</div>
  <div class="panel ls">${ACC.dispositivi.map(d => `<div class="li"><span class="ic">${icDisp(d.dispositivo)}</span><span class="m"><b>${esc(d.dispositivo)}</b><span>Ultimo accesso ${d.questo ? 'adesso' : quando(d.ultimo)}</span></span>${d.questo ? '<span class="tg me">Questo</span>' : ''}</div>`).join('')}</div>
  ${altri.length ? '<button class="cta d" data-a="scollega">Scollega tutti gli altri</button>' : ''}
  <p class="note">Ogni dispositivo resta collegato 30 giorni dall'ultimo inserimento del PIN. Le notifiche arrivano anche ai dispositivi scollegati.</p>`;
}

// Campo PIN: cifre nascoste (con l'occhio per vederle; campo di testo mascherato, così i gestori di password non lo prendono per una password), contatore «6 di 8», errore sotto.
const campoPin = (f, k, label, o = {}) => {
  const v = f[k], vedi = f.vedi?.[k], err = f.err?.campo === k;
  return `<label class="pl" for="pf-${k}">${label}</label><div class="pf${err ? ' err' : ''}${o.aperto ? ' aperto' : ''}">
    <input id="pf-${k}" data-f="${f.id}.${k}" value="${esc(v)}" type="text" class="${vedi || o.aperto ? '' : 'nasc'}" inputmode="numeric" autocomplete="off" data-1p-ignore data-lpignore="true" maxlength="8" spellcheck="false">
    ${o.conta === false ? '' : `<em data-conta="${k}">${v.length ? `${v.length} di 8` : ''}</em>`}
    ${o.aperto ? '' : `<button class="eye${vedi ? ' on' : ''}" data-a="vedi" data-f="${f.id}" data-k="${k}" aria-label="${vedi ? 'Nascondi' : 'Mostra'} le cifre">${I(vedi ? IC.occhioNo : IC.occhio)}</button>`}${o.dopo || ''}</div>
    ${err ? `<p class="hint err" role="alert">${esc(f.err.testo)}</p>` : o.hint ? `<p class="hint">${o.hint}</p>` : ''}`;
};
const REGOLE_TXT = '8 cifre · non tutte uguali né in sequenza';
const avviso = (t, p) => `<div class="avw" role="note">${I(IC.warn)}<div><b>${t}</b><p>${p}</p></div></div>`;

function vCpin() {
  CP = CP || { id: 'CP', attuale: '', nuovo: '', conferma: '', vedi: {}, err: null };
  return `${tit('Cambia PIN')}
  ${campoPin(CP, 'attuale', 'PIN attuale', { conta: false })}
  ${campoPin(CP, 'nuovo', 'Nuovo PIN', { hint: REGOLE_TXT })}
  ${campoPin(CP, 'conferma', 'Conferma nuovo PIN')}
  ${avviso('Gli altri dispositivi dovranno reinserire il PIN', 'Questo dispositivo resta collegato.')}
  <button class="cta" data-a="cpinVai">Cambia PIN</button>`;
}

const statoOsp = { attivo: 'Attivo', scaduto: 'Scaduto', revocato: 'Revocato' };
function vOsp() {
  const el = OSP || [];
  return `${tit('PIN ospiti')}
  <p class="note" style="margin-top:0;margin-bottom:12px">Stesse regole del PIN principale. Gli ospiti non vedono la sezione Accesso. Alla scadenza o alla revoca i loro dispositivi vengono scollegati.</p>
  ${OSP == null ? '<div class="note">Caricamento…</div>' : el.length ? el.map(o => {
    const on = o.stato === 'attivo', sotto = on ? `Scade ${fraGiorni(o.scade) > 6 ? dataLunga(o.scade) : `${dataGg(o.scade)}, ${hm(o.scade)}`}` : o.stato === 'scaduto' ? `Scaduto il ${giornoTxt(o.scade).slice(4)}` : `Revocato il ${giornoTxt(o.revocato).slice(4)}`;
    return `<div class="panel osp"><div class="li st0${on ? '' : ' g'}"><span class="ic">${I(IC.ospiti)}</span><span class="m"><b>${esc(o.nome)}</b><span>${sotto}</span></span><span class="tg${on ? '' : ' off'}">${statoOsp[o.stato]}</span></div>
      <div class="of"><span>${on ? (o.dispositivi ? `${nDisp(o.dispositivi)} collegat${o.dispositivi === 1 ? 'o' : 'i'}` : 'Nessun dispositivo collegato') : 'Dispositivi scollegati'}</span>
      <button class="cta d" data-a="${on ? 'ospRevoca' : 'ospElimina'}" data-id="${o.id}">${on ? 'Revoca' : 'Elimina'}</button></div></div>`;
  }).join('') : '<div class="note" style="margin-bottom:12px">Nessun PIN ospite.</div>'}
  <button class="cta" data-a="ospNuovo">${I(IC.plus)}Nuovo PIN ospite</button>`;
}

const DURATE = [['3', '3 giorni'], ['7', '1 settimana'], ['30', '1 mese'], ['data', 'Data…']];
// Scadenza del PIN ospite: fine del giorno scelto (23:59).
function scadenzaOn() {
  let d;
  if (ON.durata === 'data') { if (!/^\d{4}-\d{2}-\d{2}$/.test(ON.data)) return null; const [y, m, g] = ON.data.split('-').map(Number); d = new Date(y, m - 1, g); }
  else { d = new Date(); d.setDate(d.getDate() + Number(ON.durata)); }
  d.setHours(23, 59, 59, 999); return d.getTime();
}
function generaPin() {
  for (;;) { const p = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b % 10).join(''); if (!PinRegole.semplice(p)) return p; }
}
function vOspn() {
  ON = ON || { id: 'ON', nome: '', pin: generaPin(), durata: '7', data: '', err: null };
  const sc = scadenzaOn(), oggi = new Date(), max = new Date(Date.now() + 365 * 86400e3);
  return `${tit('Nuovo PIN ospite')}
  <label class="pl" for="on-nome">Nome</label><div class="pf${ON.err?.campo === 'nome' ? ' err' : ''}"><input id="on-nome" class="txt" data-f="ON.nome" value="${esc(ON.nome)}" maxlength="40" placeholder="Es. Marco · weekend" autocomplete="off"></div>
  ${ON.err?.campo === 'nome' ? `<p class="hint err" role="alert">${esc(ON.err.testo)}</p>` : ''}
  <label class="pl" for="pf-pin">PIN</label><div class="pr">${campoPin(ON, 'pin', 'PIN', { aperto: true, conta: false })}<button class="cta g gen" data-a="ospGenera">${I(IC.dado)}Genera</button></div>
  ${ON.err?.campo === 'pin' ? '' : `<p class="hint">${REGOLE_TXT} · diverso dal PIN principale</p>`}
  <label class="pl">Scadenza</label><div class="chips">${DURATE.map(([k, l]) => `<button class="${ON.durata === k ? 'on' : ''}" data-a="ospDurata" data-v="${k}">${l}</button>`).join('')}</div>
  ${ON.durata === 'data' ? `<div class="pf" style="margin-top:10px"><input class="txt" type="date" data-f="ON.data" value="${esc(ON.data)}" min="${ymd(oggi)}" max="${ymd(max)}"></div>` : ''}
  <p class="hint">${sc ? `Scade ${dataGg(sc)}, 23:59` : 'Scegli il giorno di scadenza'}</p>
  ${avviso('Annota il PIN', 'Dopo il salvataggio non sarà più visibile. Alla scadenza i dispositivi dell\'ospite vengono scollegati.')}
  <button class="cta" data-a="ospCrea">Crea PIN ospite</button>`;
}

function vNot() {
  const nd = PUSH === 'nd';
  return `${tit('Notifiche')}
  <div class="panel ls"><div class="li"><span class="m"><b>Notifiche su questo dispositivo</b><span>${nd ? 'Servono HTTPS e, su iPhone, l\'app aggiunta alla Home' : 'Arrivano anche se l\'accesso è scaduto'}</span></span>
    <button class="sw ${PUSH === true ? 'on' : ''}${nd ? ' dis' : ''}" data-a="pushSw" role="switch" aria-checked="${PUSH === true}" aria-label="Notifiche su questo dispositivo"></button></div></div>
  <div class="lb">Quando avvisare</div>
  <div class="panel ls"><div class="li"><span class="m"><b>Allarme di un'unità</b><span>Errore o guasto segnalato dall'impianto</span></span></div>
    <div class="li"><span class="m"><b>Scenari</b><span>Cambio fase, unità in mantenimento o di nuovo a regime, fine del ciclo e ripartenza</span></span></div>
    <div class="li"><span class="m"><b>Allerta gelo</b><span>Temperatura sotto ${String(CFG.frostAlertC ?? 4).replace(".", ",")} °C · la soglia è in Impianto e sistema</span></span></div></div>
  <button class="cta g" data-a="pushtest">Invia notifica di prova</button>
  <p class="note">Richiede l'app installata nella schermata Home e HTTPS.${CFG.push.iscritti ? ` Dispositivi iscritti: ${CFG.push.iscritti}.` : ''}</p>`;
}

function vReg() {
  return `${tit('Registro')}
  <div class="segw"><div class="seg x">${Object.entries(LOG_FILTRI).map(([k, [l]]) => `<button class="${LOGF === k ? 'on' : ''}" data-a="logFiltro" data-v="${k}">${l}</button>`).join('')}</div></div>
  <div class="panel ls reg">${LOG.map(l => `<div class="lg"><time>${quandoLog(l.ts)}</time><span class="k ${clsLog(l.tipo)}">${tagLog(l)}</span><span>${esc(l.testo)}</span></div>`).join('') || '<div class="note" style="margin:12px 16px">Nessun evento.</div>'}</div>
  ${LOGBUSY ? '<div class="note c">Caricamento…</div>' : ''}`;
}

function vSis() {
  const eta = TS ? (Date.now() - TS) / 60000 : null, ok = !ERR && eta != null && eta <= 10;
  return `${tit('Impianto e sistema')}
  <div class="panel ls"><div class="li"><span class="ic${ok ? ' okc' : ' dg'}">${I(ok ? IC.check : IC.warn)}</span><span class="m"><b>${ok ? 'Impianto raggiungibile' : 'Impianto non raggiungibile'}</b><span>Ultima lettura ${TS ? hm(TS) : 'mai'} · ${CFG.unita.length} unità</span></span>
    ${ok ? '<span class="tg me">OK</span>' : '<button class="tg off" data-a="live">Riprova</button>'}</div></div>
  ${CONN ? barraConn(CONN, ERR ? CONN.koDa || TS : null, 'margin-top:10px') : ''}
  ${ME?.tipo === 'ospite' ? '<p class="note">Le impostazioni di sistema si modificano solo con il PIN principale.</p>' : vImp()}`;
}

function vImp() {
  const gr = [...new Set(IMP.map(i => i.gruppo))], riav = IMP.some(i => i.daRiavviare);
  return `<div class="lb">Impostazioni di sistema</div>
  <div class="panel danger"><div class="row"><div><b>Zona pericolo</b><span>Sblocca per modificare. Le voci con ↻ richiedono il riavvio del server. Un valore errato può far perdere il collegamento.</span></div><button class="sw ${PERIC ? 'on' : ''}" data-a="peric" role="switch" aria-checked="${PERIC}" aria-label="Zona pericolo"></button></div>
  ${riav ? '<div class="note" style="color:var(--bad)">Modifiche salvate: riavvia il server per applicarle.</div>' : ''}
  ${IMP.length ? gr.map(g => `<div class="lbl">${esc(g)}</div>${IMP.filter(i => i.gruppo === g).map(i => `<label class="fld${PERIC ? '' : ' lock'}"><small>${esc(i.label)}${i.riavvio ? ' ↻' : ''}</small><input data-imp="${i.k}" value="${esc(String(IMPD[i.k] ?? i.valore).replace('.', i.tipo === 'num' ? ',' : '.'))}" ${PERIC ? '' : 'disabled'} inputmode="${i.tipo === 'testo' ? 'text' : 'decimal'}">${i.aiuto ? `<span class="cap">${esc(i.aiuto)}</span>` : ''}</label>`).join('')}`).join('') : '<div class="note">Caricamento…</div>'}
  <button class="cta bad${PERIC ? '' : ' off'}" data-a="impsalva">Salva modifiche</button></div>`;
}
const ALTRO_VISTE = { acc: vAcc, cpin: vCpin, osp: vOsp, ospn: vOspn, not: vNot, reg: vReg, sis: vSis, shi: vShi, ali: vAli, fvi: vFvi };

const b64 = (s) => Uint8Array.from(atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

// ===== FOGLI (bottom sheet)
// Selettore setpoint a slider: limiti e modalità del valore in modifica; il valore si applica solo con «Applica».
const spLim = () => SPK[SHEET.t] ? SPK[SHEET.t].lim() : LIM();
const spModo = () => SPK[SHEET.t] ? S.wz?.modo : SHEET.t === 'ptsp' ? S.pt.modo : SHEET.t === 'usp' ? STATO[SHEET.id]?.modo : S.ud?.modo;
function spAggiorna() {
  const sh = $('.sheet'), [lo, hi] = spLim(), v = SHEET?.v; if (!sh || v == null || !$('.sp-sl', sh)) return;
  const p = (v - lo) / (hi - lo) * 100;
  $('.sp-fi', sh).style.width = p + '%'; $('.sp-th', sh).style.left = p + '%'; $('.sp-sl', sh).setAttribute('aria-valuenow', v);
  $('.sp-val', sh).innerHTML = `${fmt(v)}<sup>°C</sup>`; $('.sp-cta', sh).textContent = `Applica ${fmt(v)}°`;
  const [m, pi] = sh.querySelectorAll('.sp-pm'); m.disabled = v <= lo + 1e-9; pi.disabled = v >= hi - 1e-9;
}
// trascinamento sullo slider: aggiorna solo il foglio, nessun comando finché non si tocca «Applica»
const spDa = (e) => { const r = SPDRAG.getBoundingClientRect(), [lo, hi] = spLim(), f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); SHEET.v = clamp(Math.round((lo + f * (hi - lo)) * 2) / 2, [lo, hi]); spAggiorna(); };
document.addEventListener('pointerdown', e => { const s = e.target.closest('.sp-sl'); if (!s || !SHEET) return; SPDRAG = s; s.setPointerCapture?.(e.pointerId); spDa(e); e.preventDefault(); });
document.addEventListener('pointermove', e => { if (SPDRAG) spDa(e); });
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => { SPDRAG = null; });
function vSheet() {
  if (SHEET.k === 'sp') {
    filtroValido();
    const k = SPK[SHEET.t], [lo, hi] = spLim(), tutte = SHEET.t === 'ptsp', m = spModo();
    const tit = k ? k.tit : tutte ? (FILTRO === 'tutti' ? 'Temperatura per tutte le unità' : `Temperatura · ${esc(grp(FILTRO)?.nome || '')}`) : `${esc(unita(SHEET.id || S.ud.id).nome)} · temperatura`;
    const largo = hi - lo > 12, tick = largo ? 2 : 1, ogni = largo ? 4 : 2, pc = (x) => (x - lo) / (hi - lo) * 100, tk = [];
    for (let x = Math.ceil(lo); x <= hi + 1e-9; x += 1) if ((x - Math.ceil(lo)) % tick === 0) tk.push(`<i style="left:${pc(x)}%"></i>`);
    for (let x = Math.ceil(lo); x <= hi + 1e-9; x += 1) if ((x - Math.ceil(lo)) % ogni === 0 || x === hi) tk.push(`<span class="${x === lo || x === hi ? 'sp-lim' : ''}" style="left:${pc(x)}%">${x}°</span>`);
    return `<div class="dim" data-a="close"></div><div class="sheet" role="dialog" aria-modal="true" aria-label="${tit}" style="--c:${m ? `var(--c${m});--co:var(--co${m})` : 'var(--warm)'}"><div class="grab"></div>
    <div class="sp-hd"><b>${tit}</b>${m ? `<span class="sp-chip">${MODI[m]}</span>` : ''}<button class="sp-x" data-a="close" aria-label="Chiudi">${I(IC.close)}</button></div>
    <div class="sp-val"></div>
    <div class="sp-row"><button class="sp-pm" data-a="spstep" data-d="-0.5" aria-label="Meno mezzo grado">${I(IC.minus)}</button><div class="sp-sl" role="slider" aria-valuemin="${lo}" aria-valuemax="${hi}"><div class="sp-tr"></div><div class="sp-fi"></div><div class="sp-th"></div></div><button class="sp-pm" data-a="spstep" data-d="0.5" aria-label="Più mezzo grado">${I(IC.plus)}</button></div>
    <div class="sp-tk">${tk.join('')}</div>
    ${k?.soglia ? `<div class="shint" style="margin:-6px 0 12px">Soglia della stanza · non viene inviata all'impianto</div>` : ''}
    <button class="cta sp-cta" data-a="spval"></button></div>`;
  }
  if (SHEET.k.startsWith('cs')) return foglioCasa();
  if (SHEET.k === 'alZona') return foglioAlZona();
  return foglioProgramma();
}
// Fogli del Programma. SHEET.sel = scelta corrente ('1'/'0' spegni sì/no, 'nuovo'/'vecchio', 'togli'/'indietro').
const opz = (v, ic, t, s, extra = '', c = 'var(--warm)') => { const on = SHEET.sel === v;
  return `<button class="op${on ? ' on' : ''}" style="--c:${c}" data-a="shsel" data-v="${v}" aria-pressed="${on}"><div class="oi">${I(ic)}</div><div><b>${t}</b><span>${s}</span>${extra}</div><span class="rd${on ? ' on' : ''}"></span></button>`; };
const testaFoglio = (t) => `<div class="dim" data-a="close"></div><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(t)}"><div class="grab"></div><div class="sh"><b>${esc(t)}</b><button data-a="close">Annulla</button></div>`;
// «Vuoi fermare anche l'impianto?» solo per le unità davvero accese: se sono già tutte spente non si chiede nulla.
const accese = (ids) => ids.filter(id => STATO[id]?.acceso).length;
const spegniScelto = (s) => s.sel === '1' && accese(s.ids) > 0;
const opzSpegni = (ids, chi) => { const n = accese(ids);
  return !n ? `<p style="margin-top:12px">${ids.length === 1 ? 'L\'unità è già spenta' : 'Le unità sono già spente'}: restano così.</p>` : `<p style="margin-top:12px"><b class="hi">Vuoi fermare anche l'impianto?</b></p>
  ${opz('1', IC.power, n === 1 ? 'Sì, spegni l\'unità' : `Sì, spegni le ${n} unità`, chi)}${opz('0', IC.stop, 'No, lascia l\'impianto com\'è', 'Le unità restano come sono adesso')}`; };
function foglioProgramma() {
  const S0 = SHEET;
  if (S0.k === 'conflitto') {        // [03] casella con unità già usate da un altro scenario
    const sc = SC.find(s => s.id === S0.id), nomi = S0.altri.map(a => a.nome), comuni = new Set(S0.altri.flatMap(a => a.unita)).size;
    const resto = S0.altri.map(a => { const tot = SC.find(s => s.id === a.id)?.unita.length || a.unita.length; return [a.nome, tot - a.unita.length]; }).filter(([, k]) => k > 0);
    const extra = resto.length ? `<span class="cf">${resto.map(([n, k]) => `${k === 1 ? 'L\'altra unità' : `Le altre ${k} unità`} di ${esc(n)} ${k === 1 ? 'resta' : 'restano'} senza scenario`).join('. ')}</span>` : '';
    const giorni = S0.giorni.length === 1 ? `solo ${GG_LUNGO[S0.g]}` : `${S0.giorni.length} giorni`;
    return `${testaFoglio(`${S0.nome} · ${Maiusc(GG_LUNGO[S0.g])}`)}
    <p>${Maiusc(ilG(S0.g))} ${comuni === 1 ? 'un\'unità' : `${comuni} unità`} di <b class="hi">«${esc(S0.nome)}»</b> ${comuni === 1 ? 'è già' : 'sono già'} in ${virg(nomi)}. Un'unità può stare in un solo scenario al giorno.</p>
    ${opz('nuovo', IC[sc?.modo || 5], `Metti ${esc(S0.nome)}`, `${virg(nomi)} ${nomi.length === 1 ? 'viene tolto' : 'vengono tolti'} ${dalG(S0.g)}`, extra, `var(--c${sc?.modo || 5})`)}
    ${opz('vecchio', IC.check, `Tieni ${esc(elencoE(nomi))}`, `${Maiusc(ilG(S0.g))} non cambia`)}
    ${S0.sel === 'nuovo' && S0.altriGiorni.length ? `<p style="margin-top:12px"><b class="hi">Vale anche per</b></p><div class="dys">${GG_ORD.filter(g => g === S0.g || S0.altriGiorni.includes(g)).map(g => g === S0.g ? `<button class="fix" disabled>${GG[g]}</button>` : `<button class="${S0.giorni.includes(g) ? 'on' : ''}" data-a="shgg" data-v="${g}" aria-pressed="${S0.giorni.includes(g)}">${GG[g]}</button>`).join('')}</div>` : ''}
    <button class="cta" style="--c:var(--warm);margin-top:16px" data-a="risolvi">${S0.sel === 'nuovo' ? `Conferma · ${giorni}` : 'Conferma'}</button></div>`;
  }
  if (S0.k === 'oggi') {             // [04] Interrompi oggi (tutti gli scenari di oggi o uno solo, dal dettaglio)
    const bb = (RUN.inCorsoOggi || []).filter(b => !S0.id || b.scenario_id === S0.id), nomi = bb.map(b => b.nome);
    return `${testaFoglio('Interrompere oggi?')}
    <p>${virg(nomi)} ${nomi.length === 1 ? 'si ferma' : 'si fermano'} per oggi. <b class="hi">Il calendario non cambia</b>: da domani tutto riparte come previsto.</p>
    ${opzSpegni(S0.ids, nomi.length === 1 ? `Le unità di ${esc(nomi[0])} si spengono subito` : 'Le unità degli scenari di oggi si spengono subito')}
    <button class="cta stop" style="margin-top:16px" data-a="interrompi" data-v="oggi">${I(IC.stop)}Interrompi oggi</button></div>`;
  }
  if (S0.k === 'tutto') {            // [06] Interrompi tutto: svuota il calendario
    return `${testaFoglio('Interrompere tutto?')}
    <p>Gli scenari di oggi si fermano adesso e <b class="hi">tutte le caselle del calendario si svuotano</b>. Gli scenari restano salvati: per ripartire tocca di nuovo le loro caselle.</p>
    ${S0.ids.length ? opzSpegni(S0.ids, 'Le unità degli scenari di oggi si spengono subito') : ''}
    <button class="cta stop" style="margin-top:16px" data-a="interrompi" data-v="tutto">Interrompi tutto</button></div>`;
  }
  if (S0.k === 'togli') {            // [30] togliere la casella di oggi a uno scenario in corso
    return `${testaFoglio(`${S0.nome} · ${Maiusc(GG_LUNGO[S0.g])}`)}
    <p><b class="hi">«${esc(S0.nome)}»</b> è in corso: togliendo la casella si ferma subito e <b class="hi">non gira più ${ilG(S0.g)}</b>, anche le prossime settimane. Per fermarlo solo oggi usa «Interrompi oggi».</p>
    ${opzSpegni(S0.ids, `Le unità di ${esc(S0.nome)} si spengono subito`)}
    <button class="cta stop" style="margin-top:16px" data-a="togli">Togli da ${GG_LUNGO[S0.g]}</button></div>`;
  }
  if (S0.k === 'cancella') {         // [07] eliminare uno scenario in corso: si chiede anche se spegnere
    return `${testaFoglio(`Eliminare “${S0.nome}”?`)}
    <p>${testoCancella(S0.id)}</p>${opzSpegni(S0.ids, `Le unità di ${esc(S0.nome)} si spengono subito`)}
    <button class="cta stop" style="margin-top:16px" data-a="cancellaOra" data-id="${S0.id}">${I(IC.trash)}Elimina</button></div>`;
  }
  if (S0.k === 'wzconfl') {          // [31] modifica: le nuove unità sono già usate in un giorno in cui lo scenario gira
    const w = S.wz, gg = S0.giorni, per = gg.map(g => { const a = S0.altri.filter(x => x.giorno === g), u = [...new Set(a.flatMap(x => x.unita))];
      return `${esc(elencoE(u.map(id => unita(id).nome)))} ${ilG(g)} ${u.length === 1 ? 'è già' : 'sono già'} in ${virg([...new Set(a.map(x => x.nome))])}`; });
    const resta = (SC.find(s => s.id === w.id)?.giorni || []).filter(g => !gg.includes(g)), altri = [...new Set(S0.altri.map(x => x.nome))];
    return `${testaFoglio('Unità già usate')}
    <p>${Maiusc(per.join('; '))}. Un'unità può stare in un solo scenario al giorno.</p>
    <p style="margin-top:12px"><b class="hi">Cosa vuoi fare?</b></p>
    ${opz('togli', IC.cal, `Togli ${esc(w.nome.trim() || 'lo scenario')} ${gg.length === 1 ? dalG(gg[0]) : 'da ' + elencoE(gg.map(g => GG_LUNGO[g]))}`, `${esc(w.nome.trim())} ${resta.length ? 'resta ' + GG_ORD.filter(g => resta.includes(g)).map(g => GG[g]).join(' · ') : 'resta senza giorni'}. ${virg(altri)} non ${altri.length === 1 ? 'cambia' : 'cambiano'}`)}
    ${opz('indietro', IC.back, 'Torna indietro', 'Cambia le unità nel passo 2')}
    <button class="cta" style="--c:var(--c${w.modo});margin-top:16px" data-a="wzconfl">Salva</button></div>`;
  }
  return '';
}
// Testo di [07]: le caselle del calendario che si svuotano.
function testoCancella(id) {
  const s = SC.find(x => x.id === id), gg = s ? GG_ORD.filter(g => s.giorni.includes(g)) : [];
  return 'Lo scenario viene eliminato e non si può recuperare.' + (gg.length ? ` È nel calendario di ${elencoE(gg.map(g => GG_LUNGO[g]))}: ${gg.length === 1 ? 'quella casella si svuota' : 'quelle caselle si svuotano'}.` : '');
}
// Campi della fase che usano lo stesso foglio di scelta temperatura del controllo unità.
const SPK = {
  phtarget: { tit: 'Temperatura target della fase', lim: LIMSC, get: () => S.ph.target, set: (x) => { S.ph.target = x; } },
  mttarget: { tit: 'Passa al mantenimento a', lim: SOG, soglia: true, get: () => S.ph.mant.target, set: (x) => { S.ph.mant.target = x; } },
  mttemp: { tit: 'Temperatura di mantenimento', lim: LIMSC, get: () => S.ph.mant.temp, set: (x) => { S.ph.mant.temp = x; } },
  mtritorno: { tit: 'Torna al programma a', lim: SOG, soglia: true, get: () => S.ph.mant.ritorno, set: (x) => { S.ph.mant.ritorno = x; } },
};
// ===== azioni (delegate)
const ACT = {
  confNo() { chiudiConf(); },
  confSi() { const c = chiudiConf(); if (c) c.fn(); },
  peric() { PERIC = !PERIC; if (!PERIC) IMPD = {}; render(); },
  async impsalva() {
    if (!PERIC) return;
    if (!Object.keys(IMPD).length) return toast('Nessuna modifica', 'warn', 'Cambia almeno un valore');
    try {
      const r = await api('/api/impostazioni', 'PUT', { pericolo: true, valori: IMPD });
      IMP = r.impostazioni; IMPD = {}; PERIC = false; caricaLog();
      toast(r.cambi ? 'Impostazioni salvate' : 'Nessuna modifica', r.cambi ? 'ok' : 'warn', IMP.some(i => i.daRiavviare) ? 'Riavvia il server per applicarle' : '');
    } catch (e) { toast(e.message, 'err'); }
    render();
  },
  tab(d) { if (!TABS.includes(d.t)) return;   // Allarme: pagina in arrivo con v3.2
    TAB = d.t; SUB = null; SHEET = null; SW_APERTA = null; MENU_ALTRO = false; caricaTab(); render(); inCima(); },
  menualtro() {                                  // chiusura animata (vedi #mx.via nello stile), salvo movimento ridotto
    const mx = $('#mx');
    if (!MENU_ALTRO || matchMedia('(prefers-reduced-motion: reduce)').matches) { MENU_ALTRO = !MENU_ALTRO; mx.classList.remove('via'); return navBar(); }
    if (mx.classList.contains('via')) return;
    mx.classList.add('via'); setTimeout(() => { mx.classList.remove('via'); MENU_ALTRO = false; navBar(); }, 160);
  },
  fvSistema() { ACT.tab({ t: 'sistema' }); ACT.altroVai({ k: 'fvi' }); },
  back() { const su = ALTRO_SU[SUB?.k]; SUB = SUB?.k === 'ph' ? { k: 'wiz' } : SUB && 'da' in SUB ? SUB.da : su ? { k: su } : null; if (TAB === 'sistema') caricaAltro(); render(); aPosto(); },
  // ---- Sistema
  altroVai(d) { SUB = { k: d.k }; if (d.k === 'cpin') CP = null; if (d.k === 'ospn') ON = null; if (d.k === 'reg') { LOGF = 'tutto'; LOG = []; LOGFINE = false; } scrollTo(0, 0); caricaAltro(); render(); },
  esci() {
    conferma('Su questo dispositivo dovrai reinserire il PIN. Le notifiche continuano ad arrivare.', async () => {
      try { await api('/api/accesso/esci', 'POST'); } catch (e) { return toast(e.message, 'err'); }
      SUB = null; ACC = null; ME = null; chiediPin('pin', false).then(() => { caricaAltro(); render(); });
    }, { titolo: 'Uscire da questo dispositivo?', ok: 'Esci' });
  },
  scollega() {
    const altri = ACC.dispositivi.filter(x => !x.questo).map(x => x.dispositivo);
    conferma(`${elencoNomi([...new Set(altri)])} dovr${altri.length === 1 ? 'à' : 'anno'} reinserire il PIN. Il PIN non cambia e questo dispositivo resta collegato.`, async () => {
      try { const r = await api('/api/accesso/scollega', 'POST'); toast(r.scollegati === 1 ? '1 dispositivo scollegato' : `${r.scollegati} dispositivi scollegati`); } catch (e) { toast(e.message, 'err'); }
      caricaAcc();
    }, { titolo: 'Scollegare gli altri dispositivi?', ok: 'Scollega', pericolo: true });
  },
  vedi(d) {
    const f = d.f === 'CP' ? CP : ON; f.vedi[d.k] = !f.vedi[d.k];
    const i = $('#pf-' + d.k), b = i?.parentNode.querySelector('.eye'); if (!i) return;
    i.classList.toggle('nasc', !f.vedi[d.k]); b.classList.toggle('on', f.vedi[d.k]); b.innerHTML = I(f.vedi[d.k] ? IC.occhioNo : IC.occhio);
    b.setAttribute('aria-label', (f.vedi[d.k] ? 'Nascondi' : 'Mostra') + ' le cifre');
  },
  cpinVai() {
    const f = CP, err = (campo, testo) => { f.err = { campo, testo }; render(); $('#pf-' + campo)?.focus(); };
    if (!PinRegole.formato(f.attuale)) return err('attuale', 'Inserisci le 8 cifre del PIN attuale');
    if (!PinRegole.formato(f.nuovo)) return err('nuovo', 'Il nuovo PIN deve avere 8 cifre');
    if (PinRegole.semplice(f.nuovo)) return err('nuovo', 'PIN troppo semplice: evita cifre tutte uguali o in sequenza');
    if (f.nuovo === f.attuale) return err('nuovo', 'Il nuovo PIN è uguale a quello attuale');
    if (f.conferma !== f.nuovo) return err('conferma', 'I due PIN non coincidono');
    f.err = null; render();
    const n = ACC ? ACC.dispositivi.filter(x => !x.questo).length : 0;
    conferma(n ? `Gli altri ${n === 1 ? 'dispositivo verrà scollegato e dovrà' : n + ' dispositivi verranno scollegati e dovranno'} reinserire il nuovo PIN. Questo resta collegato.` : 'Questo dispositivo resta collegato. Annota il nuovo PIN.', async () => {
      try {
        const r = await api('/api/accesso/cambia', 'POST', { attuale: f.attuale, pin: f.nuovo });
        CP = null; SUB = { k: 'acc' }; caricaAltro();
        toast('PIN cambiato', 'ok', `${r.scollegati ? nDisp(r.scollegati) + (r.scollegati === 1 ? ' scollegato' : ' scollegati') + ' · ' : ''}annota il nuovo PIN`);
      } catch (e) {
        if (e.stato === 429) err('attuale', 'Troppi tentativi: riprova tra 15 minuti');
        else if (e.stato === 401) err('attuale', `PIN attuale errato · rest${e.dati.restano === 1 ? 'a 1 tentativo' : `ano ${e.dati.restano} tentativi`}`);
        else if (e.dati?.semplice || e.dati?.usato || e.stato === 400) err('nuovo', e.message);
        else toast(e.message, 'err');
        return;
      }
      render();
    }, { titolo: 'Cambiare il PIN?', ok: 'Cambia PIN' });
  },
  ospNuovo() { SUB = { k: 'ospn' }; ON = null; scrollTo(0, 0); render(); },
  ospGenera() { ON.pin = generaPin(); if (ON.err?.campo === 'pin') ON.err = null; render(); },
  ospDurata(d) { ON.durata = d.v; render(); },
  async ospCrea() {
    const f = ON, err = (campo, testo) => { f.err = { campo, testo }; render(); };
    if (!f.nome.trim()) return err('nome', 'Scrivi un nome per riconoscere l\'ospite');
    if (!PinRegole.formato(f.pin)) return err('pin', 'Il PIN deve avere 8 cifre');
    if (PinRegole.semplice(f.pin)) return err('pin', 'PIN troppo semplice: evita cifre tutte uguali o in sequenza');
    const scade = scadenzaOn(); if (!scade) return toast('Scegli il giorno di scadenza', 'warn');
    try {
      await api('/api/accesso/ospiti', 'POST', { nome: f.nome.trim(), pin: f.pin, scade });
      toast('PIN ospite creato', 'ok', `${f.nome.trim()} · scade ${dataGg(scade)}`); ON = null; SUB = { k: 'osp' }; caricaOsp();
    } catch (e) { return e.dati?.semplice || e.dati?.usato ? err('pin', e.message) : toast(e.message, 'err'); }
    render();
  },
  ospRevoca(d) {
    const o = OSP.find(x => x.id === Number(d.id));
    conferma(`Il PIN di «${o.nome}» smette subito di funzionare${o.dispositivi ? ` e ${o.dispositivi === 1 ? 'il suo dispositivo viene scollegato' : 'i suoi dispositivi vengono scollegati'}` : ''}.`, async () => {
      try { await api(`/api/accesso/ospiti/${o.id}/revoca`, 'POST'); toast('PIN ospite revocato'); } catch (e) { toast(e.message, 'err'); }
      caricaOsp();
    }, { titolo: 'Revocare il PIN ospite?', ok: 'Revoca', pericolo: true });
  },
  ospElimina(d) {
    const o = OSP.find(x => x.id === Number(d.id));
    conferma(`«${o.nome}» sparisce dall'elenco. Il registro conserva gli accessi.`, async () => {
      try { await api(`/api/accesso/ospiti/${o.id}`, 'DELETE'); } catch (e) { toast(e.message, 'err'); }
      caricaOsp();
    }, { titolo: 'Eliminare il PIN ospite?', ok: 'Elimina', pericolo: true });
  },
  logFiltro(d) { if (LOGF === d.v) return; LOGF = d.v; LOG = []; LOGFINE = false; render(); caricaLog(); },
  async pushSw() {
    if (PUSH === 'nd') return toast('Servono HTTPS e, su iPhone, l\'app aggiunta alla Home', 'warn');
    if (!PUSH) { await ACT.pushon(); return caricaPush(); }
    try {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) { await api('/api/push/unsubscribe', 'POST', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
      toast('Notifiche spente su questo dispositivo');
    } catch (e) { toast(e.message, 'err'); }
    caricaPush();
  },
  close() { SHEET = null; render(); },
  spsheet(d) {
    const k = SPK[d.k];
    const v = k ? k.get() : d.k === 'ptsp' ? S.pt.sp : d.k === 'usp' ? (STATO[d.id] || {}).setpoint : S.ud.sp;
    SHEET = { k: 'sp', t: d.k, id: d.id, v: null }; SHEET.v = clamp(v ?? 20, spLim()); render();
  },
  spstep(d) { SHEET.v = clamp(SHEET.v + Number(d.d), spLim()); spAggiorna(); },
  spval() {
    const t = SHEET.t, x = clamp(SHEET.v, spLim()), id = SHEET.id; SHEET = null;
    if (SPK[t]) SPK[t].set(x); else if (t === 'ptsp') S.pt.sp = x; else if (t === 'usp') ctl('unit:' + id, { setpoint: x }); else S.ud.sp = x;
    render();
  },
  live() {
    const bs = [...document.querySelectorAll('[data-a="live"]')]; bs.forEach(b => b.classList.add('busy'));
    const t0 = Date.now(), fine = () => setTimeout(() => bs.forEach(b => b.classList.remove('busy')), Math.max(0, 700 - (Date.now() - t0)));
    return caricaStato(true).then(() => toast('Aggiornato')).finally(fine);
  },
  filtro(d) { FILTRO = d.v; render(); },
  errtutti() { ERR_TUTTI = true; render(); },
  upw(d) {
    const s = STATO[d.id] || {}, on = !s.acceso;
    ctl('unit:' + d.id, { power: on ? 'on' : 'off' }, on ? `Accesa: ${MODI[s.modo] || 'Riscaldamento'}${s.ventola ? ', ventola ' + (VENT[s.ventola] || '') : ''}` : 'Spenta');
  },
  usp(d) { const s = STATO[d.id] || {}; ctl('unit:' + d.id, { setpoint: clamp((s.setpoint ?? 19) + Number(d.d)) }); },
  unit(d) { apriUnita(d.id); render(); },
  // modifica tutte
  amtoggle() { S.amOpen = !S.amOpen; render(); },
  tutte() { S.tutte = true; render(); },
  ptpw(d) { S.pt.pw = S.pt.pw === d.v ? null : d.v; render(); },
  ptsp(d) { S.pt.sp = clamp((S.pt.sp ?? 20) + Number(d.d)); render(); },
  ptmodo(d) { S.pt.modo = S.pt.modo === Number(d.v) ? null : Number(d.v); render(); },
  ptvent(d) { S.pt.vent = S.pt.vent === Number(d.v) ? null : Number(d.v); render(); },
  ptosc(d) { const v = d.v === 'true'; S.pt.osc = S.pt.osc === v ? null : v; render(); },
  ptapplica() {
    const p = S.pt, ids = idsFiltro(); if (Object.values(p).every(v => v == null)) return toast('Scegli almeno una modifica', 'warn');
    const f = { power: p.pw, setpoint: p.sp, modo: p.modo, ventola: p.vent, oscillazione: p.osc };
    conferma(`Le modifiche vengono inviate a ${ids.length} unità.`, async () => { await ctl(FILTRO === 'tutti' ? 'all' : 'group:' + FILTRO, f, 'Applicato'); S.pt = { pw: null, sp: null, modo: null, vent: null, osc: null }; render(); }, { titolo: `Applicare a ${ids.length} unità?`, ok: 'Applica' });
  },
  // dettaglio unità
  udpw(d) { S.ud.pw = d.v === 'on'; render(); }, udpwt() { S.ud.pw = !S.ud.pw; render(); },
  udmodo(d) { S.ud.modo = Number(d.v); render(); }, udsp(d) { S.ud.sp = clamp(S.ud.sp + Number(d.d)); render(); },
  udvent(d) { S.ud.vent = Number(d.v); render(); }, udosc(d) { S.ud.osc = d.v === 'true'; render(); },
  async udapplica() {
    const d = S.ud, s = STATO[d.id] || {}, f = {};
    if (d.pw !== !!s.acceso) f.power = d.pw ? 'on' : 'off'; if (d.sp !== s.setpoint) f.setpoint = d.sp; if (d.modo !== s.modo) f.modo = d.modo;
    if (d.vent !== s.ventola) f.ventola = d.vent; if (d.osc !== !!s.oscillazione) f.oscillazione = d.osc;
    if (!Object.keys(f).length) return toast('Nessuna modifica', 'warn');
    await ctl('unit:' + d.id, f, 'Applicato');
  },
  // grafico
  range(d) { S.g.range = d.v; S.g.applied = false; if (d.v !== 'c') caricaStorico(); else render(); },
  serie(d) { const s = S.g.sel, i = s.indexOf(d.k); if (i >= 0) { if (s.length > 1) s.splice(i, 1); } else s.push(d.k); render(); },
  altre() { S.g.altre = !S.g.altre; render(); },
  giorno(d) { const dt = S.dt; if (!dt.f || dt.t) { dt.f = d.d; dt.t = null; } else if (d.d < dt.f) { dt.t = dt.f; dt.f = d.d; } else dt.t = d.d; render(); },
  mese(d) { const m = S.dt.m; S.dt.m = new Date(m.getFullYear(), m.getMonth() + Number(d.d), 1); render(); },
  scorc(d) { scorciatoia(d.k); render(); },
  mostra() { S.g.applied = true; caricaStorico(); },
  // scenari
  accimp(d) { S.acc = S.acc === Number(d.id) ? null : Number(d.id); render(); },
  scd(d) { S.acc = null; SUB = { k: 'scd', id: Number(d.id) }; scrollTo(0, 0); LOGSC = []; logScenario(SC.find(s => s.id === Number(d.id))?.nome || ''); render(); },
  nuovo() { nuovoWz(null); render(); },
  modifica(d) { nuovoWz(SC.find(s => s.id === Number(d.id))); render(); },
  duplica(d) { nuovoWz(SC.find(s => s.id === Number(d.id)), true); render(); },
  // programma: caselle del calendario e interruzioni. Ogni risposta è la situazione aggiornata (RUN).
  shsel(d) { SHEET.sel = d.v; render(); },
  shgg(d) { const a = SHEET.giorni, g = Number(d.v), i = a.indexOf(g); if (i >= 0) a.splice(i, 1); else a.push(g); render(); },
  casella(d) {
    const id = Number(d.id), g = Number(d.g), r = RUN.settimana?.righe.find(x => x.scenario_id === id);
    if (r) cambiaCasella(id, g, r.caselle[g] !== 'on');
  },
  async risolvi() {
    const s = SHEET; SHEET = null;
    if (s.sel !== 'nuovo') return render();
    try {
      RUN = await api('/api/calendario/risolvi', 'POST', { scenario_id: s.id, giorni: s.giorni, tieni: 'nuovo' });
      NUOVA = { id: s.id, g: s.g }; dopoProgramma(`${s.nome} ${s.giorni.length === 1 ? 'messo ' + alG(s.g) : `messo in ${s.giorni.length} giorni`}`, RUN.avviso,
        `${virg([...new Set((RUN.tolti || []).map(t => t.nome))])} ${(RUN.tolti || []).length ? (s.giorni.length === 1 ? 'tolto ' + dalG(s.g) : 'tolto da quei giorni') : ''}`.trim());
    } catch (e) { toast(e.message, 'err'); render(); }
  },
  sheetOggi(d) { const id = d.id ? Number(d.id) : null; SHEET = { k: 'oggi', id, ids: idsDiOggi(id), sel: '1' }; render(); },
  sheetTutto() { SHEET = { k: 'tutto', ids: idsDiOggi(null), sel: '1' }; render(); },
  async interrompi(d) {
    const s = SHEET, body = { ambito: d.v, spegni: spegniScelto(s) }; if (s.id) body.scenario_id = s.id;
    SHEET = null;
    try { RUN = await api('/api/run/interrompi', 'POST', body); dopoProgramma(d.v === 'oggi' ? 'Interrotto per oggi' : 'Calendario svuotato', RUN.avviso, d.v === 'oggi' ? 'Da domani si riparte come da calendario' : 'Gli scenari restano salvati'); }
    catch (e) { toast(e.message, 'err'); render(); }
  },
  togli() { const s = SHEET; SHEET = null; cambiaCasella(s.id, s.g, false, spegniScelto(s)); },
  // [07]: con lo scenario in corso si chiede anche se spegnere le unità; altrimenti una conferma semplice.
  cancella(d) {
    const id = Number(d.id), s = SC.find(x => x.id === id), b = oggiDi(id); if (!s) return;
    if (b?.stato === 'in_corso') { SHEET = { k: 'cancella', id, nome: s.nome, ids: s.unita, sel: '1' }; return render(); }
    conferma(testoCancella(id), () => ACT.cancellaOra({ id, spegni: false }), { titolo: `Eliminare “${s.nome}”?`, ok: 'Elimina', pericolo: true });
  },
  async cancellaOra(d) {
    const id = Number(d.id), spegni = d.spegni ?? (SHEET ? spegniScelto(SHEET) : false); SHEET = null;
    try {
      RUN = await api(`/api/scenari/${id}?spegni=${spegni ? 1 : 0}`, 'DELETE');
      if (SUB?.k === 'scd') SUB = null;
      dopoProgramma('Scenario eliminato', RUN.avviso);
    } catch (e) { toast(e.message, 'err'); render(); }
  },
  salta(d) { conferma('Lo scenario passa subito alla fase scelta.', async () => { try { RUN = await api('/api/run/salta', 'POST', { scenario_id: Number(d.id), fase: Number(d.i) }); toast('Fase cambiata'); render(); } catch (e) { toast(e.message, 'err'); } }, { titolo: 'Saltare alla fase?', ok: 'Salta' }); },
  wzconfl() {
    const s = SHEET; SHEET = null;
    if (s.sel === 'togli') { S.wz.togliDa = s.giorni; return ACT.wzsalva(); }
    S.wz.step = 2; scrollTo(0, 0); render();
  },
  // ambienti
  ambnuovo() { S.am = { id: null, nome: '', unita: [] }; SUB = { k: 'amb' }; scrollTo(0, 0); render(); },
  ambmod(d) {
    if (Date.now() - SOPPRIMI < 400) return; const g = grp(d.id);
    if (!g) { toast('Ambiente non più disponibile', 'err', 'È stato eliminato da un altro dispositivo'); return caricaAmbienti().then(render, () => render()); }
    S.am = { id: g.id, nome: g.nome, unita: [...g.unita] }; SUB = { k: 'amb' }; scrollTo(0, 0); render(); },
  ambun(d) { const a = S.am, i = a.unita.indexOf(d.id); if (i >= 0) a.unita.splice(i, 1); else a.unita.push(d.id); render(); },
  ambtutti() { const a = S.am; a.unita = a.unita.length === CFG.unita.length ? [] : CFG.unita.map(u => u.id); render(); },
  async ambsalva() {
    const a = S.am; if (!a.nome.trim()) return toast('Dai un nome all\'ambiente', 'warn'); if (!a.unita.length) return toast('Scegli almeno un\'unità', 'warn');
    try { const b = { nome: a.nome, unita: a.unita }; if (a.id) await api('/api/ambienti/' + a.id, 'PUT', b); else await api('/api/ambienti', 'POST', b); await caricaAmbienti(); SUB = null; toast('Ambiente salvato'); render(); aPosto(); } catch (e) { toast(e.message, 'err'); }
  },
  ambdel() {
    const a = S.am;
    conferma(`L'ambiente "${a.nome}" viene eliminato. Le unità non vengono toccate.`, async () => { try { await api('/api/ambienti/' + a.id, 'DELETE'); await caricaAmbienti(); SUB = null; toast('Ambiente eliminato'); render(); } catch (e) { toast(e.message, 'err'); } }, { titolo: 'Eliminare l\'ambiente?', ok: 'Elimina', pericolo: true });
  },
  // wizard
  wzmodo(d) {
    if (S.wz.dup) {                             // in una copia, cambiare modalità azzera le fasi
      const m = Number(d.v); if (m === S.wz.modo) return;
      S.wz.modo = m; S.wz.fasi = fasiBase(m); toast('Fasi azzerate: ricreale nel passo 3', 'warn'); return render();
    }
    // verso uno scenario Vent./Deum. le fasi a temperatura diventano di quel tipo; all'indietro tornano a temperatura
    const w = S.wz, prima = TIPO_MODO[w.modo], ora = TIPO_MODO[Number(d.v)]; w.modo = Number(d.v);
    if (ora) w.fasi.forEach(f => { if (f.tipo === 'temp') f.tipo = ora; });
    else if (prima) w.fasi.forEach(f => { if (f.tipo !== 'off') Object.assign(f, { tipo: 'temp', target: w.modo === 5 ? 20 : 24, mant: null, oscillazione: true, ventola: 4 }); });
    render();
  },

  wzum(d) { S.wz.um = d.v; if (d.v === 'tutto') S.wz.unita = CFG.unita.map(u => u.id); render(); },
  wzgr(d) {
    if (!grp(d.id)) { toast('Ambiente non più disponibile', 'err', 'Scegli le unità singolarmente o un altro ambiente'); return caricaAmbienti().then(render, () => render()); }
    const w = S.wz, ids = grp(d.id).unita, tutte = ids.every(x => w.unita.includes(x)); w.unita = tutte ? w.unita.filter(x => !ids.includes(x)) : [...new Set([...w.unita, ...ids])]; render(); },
  wzall() { const w = S.wz; w.unita = w.unita.length === CFG.unita.length ? [] : CFG.unita.map(u => u.id); render(); },
  wzun(d) { const w = S.wz, i = w.unita.indexOf(d.id); if (i >= 0) w.unita.splice(i, 1); else w.unita.push(d.id); render(); },
  wzstep(d) { S.wz.step = Number(d.s); scrollTo(0, 0); render(); },
  wzprev() { S.wz.step--; scrollTo(0, 0); render(); },
  wznext() {
    const w = S.wz; if (w.step === 1 && !w.nome.trim()) return toast('Dai un nome allo scenario', 'warn');
    if (w.step === 2 && !w.unita.length) return toast('Scegli almeno un\'unità', 'warn'); w.step++; scrollTo(0, 0); render();
  },
  wzadd() {
    const w = S.wz, temp = w.fasi.filter(f => f.tipo !== 'off'), ult = temp[temp.length - 1], ini = ult ? ult.fino : '08:00', t = w.modo === 5 ? 20 : 24;
    S.ph = { tipo: TIPO_MODO[w.modo] || 'temp', nome: `Fase ${temp.length + 1}`, target: t, inizio: ini, fino: hhmm(minuti(ini) + 240), mant: null, oscillazione: true, ventola: 4 };
    SUB = { k: 'ph', i: temp.length, nuova: true }; scrollTo(0, 0); render();
  },
  wzed(d) { const i = Number(d.i), f = S.wz.fasi[i]; S.ph = JSON.parse(JSON.stringify({ mant: null, oscillazione: false, ventola: 4, fino: hhmm(minuti(wzInizio(S.wz, i)) + 240), ...f, inizio: i === 0 ? f.inizio : wzInizio(S.wz, i) })); SUB = { k: 'ph', i }; scrollTo(0, 0); render(); },
  phtipo(d) { const p = S.ph; p.tipo = d.v; if (d.v !== 'off') { p.nome = p.nome || `Fase ${SUB.i + 1}`; if (p.target == null) p.target = S.wz.modo === 5 ? 20 : 24; if (!p.fino) p.fino = hhmm(minuti(wzInizio(S.wz, SUB.i)) + 240); } render(); }, phosc(d) { S.ph.oscillazione = d.v === 'true'; render(); }, phvent(d) { S.ph.ventola = Number(d.v); render(); },
  phtarget(d) { S.ph.target = clamp(S.ph.target + Number(d.d), LIMSC()); render(); },
  phgrad() { S.ph.gradini = !S.ph.gradini; render(); },
  phfv() { const p = S.ph; if (p.fv) delete p.fv; else p.fv = { soglia: 3, sotto: 'spegni' }; render(); },
  phfvkw(d) { const f = S.ph.fv; f.soglia = Math.min(FVS.max, Math.max(0, Math.round((f.soglia + Number(d.d)) / FVS.passo) * FVS.passo)); render(); },
  phfvsotto(d) { S.ph.fv.sotto = d.v; render(); },
  phboost(d) { const p = S.ph, b = Math.min(BOOST_MAX, Math.max(0, (p.boost || 0) + Number(d.d))); if (b) p.boost = b; else { delete p.boost; delete p.boostVentola; } render(); },
  phbfan(d) { const p = S.ph, v = Number(d.v); if (v !== ventolaFase(p)) p.boostVentola = v; else delete p.boostVentola; render(); },
  phdiff() { const p = S.ph; if (p.differita) delete p.differita; else p.differita = { minuti: DIFF.minuti, unita: Math.min(DIFF.unita, CFG.unita.length) }; render(); },
  pdn(d) { const x = S.ph.differita; x.unita = Math.min(CFG.unita.length, Math.max(1, x.unita + Number(d.d))); render(); },
  phmant() { const p = S.ph; p.mant = p.mant ? null : mantIniziale(p.target, S.wz.modo === 5); render(); },
  mttarget(d) { S.ph.mant.target = clamp(S.ph.mant.target + Number(d.d), SOG()); render(); },
  mttemp(d) { S.ph.mant.temp = clamp(S.ph.mant.temp + Number(d.d), LIMSC()); render(); },
  mtspegni(d) { const m = S.ph.mant; if (d.v === 'true') m.spegni = true; else { delete m.spegni; if (m.temp == null) m.temp = mantIniziale(S.ph.target, S.wz.modo === 5).temp; } render(); },
  mtritorno(d) { S.ph.mant.ritorno = clamp(S.ph.mant.ritorno + Number(d.d), SOG()); render(); },
  phdel() { eliminaFase(SUB.i, S.ph.nome); },
  wzdel(d) { eliminaFase(Number(d.i), S.wz.fasi[Number(d.i)].nome); },
  phsalva() {
    const w = S.wz, p = S.ph, i = SUB.i, nuova = SUB.nuova, off = p.tipo === 'off';
    if (off) {
      if (w.fasi.some((f, k) => f.tipo === 'off' && (nuova || k !== i))) return toast('C\'è già una fase di spegnimento', 'warn');
      if (!nuova && i !== w.fasi.length - 1) return toast('Lo spegnimento deve essere l\'ultima fase', 'warn');
      const o = { tipo: 'off' }; if (nuova) w.fasi.push(o); else w.fasi[i] = o;
    } else {
      if (!p.fino) return toast('Scegli l\'ora di fine', 'warn');
      if (i === 0 && !p.inizio) return toast('Scegli l\'ora di inizio', 'warn');
      if (!NO_T[p.tipo] && p.mant) { const e = mantErrore(p, w.modo === 5); if (e) return toast(e, 'warn'); }
      const o = { ...p }; if (NO_T[o.tipo]) { delete o.target; delete o.mant; delete o.oscillazione; delete o.ventola; delete o.differita; } if (i > 0) delete o.inizio; if (!o.mant) delete o.mant;
      if (nuova) { const k = w.fasi.findIndex(f => f.tipo === 'off'); w.fasi.splice(k < 0 ? w.fasi.length : k, 0, o); } else w.fasi[i] = o;
    }
    SUB = { k: 'wiz' }; render(); aPosto();
  },
  // Modifica di uno scenario che è in calendario: se le nuove unità sono già usate in uno dei suoi giorni il server chiede [31].
  // Una sola richiesta alla volta: con uno scenario in corso il server manda subito i comandi all'impianto e può metterci
  // qualche secondo (un'unità che non risponde); intanto il pulsante è fermo e i tocchi in più non salvano di nuovo.
  async wzsalva() {
    if (SALVO) return;
    SALVO = true; render();
    try { await salvaWz(); } finally { SALVO = false; if (SUB?.k === 'wiz') render(); }   // ancora nel wizard (errore o conflitto): pulsante di nuovo attivo
  },
  // notifiche
  async pushon() {
    try {
      if (!('serviceWorker' in navigator && 'PushManager' in window && window.isSecureContext)) return toast('Servono HTTPS e, su iPhone, l\'app aggiunta alla Home', 'warn');
      const reg = await navigator.serviceWorker.ready; if (await Notification.requestPermission() !== 'granted') return toast('Permesso negato', 'warn');
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(CFG.push.publicKey) });
      await api('/api/push/subscribe', 'POST', sub.toJSON()); toast('Notifiche attivate');
    } catch (e) { toast(e.message, 'err'); }
  },
  async pushtest() { try { await api('/api/push/test', 'POST'); toast('Notifica inviata'); } catch (e) { toast(e.message, 'err'); } },
};
// Salvataggio del wizard (ACT.wzsalva, una richiesta alla volta).
async function salvaWz() {
  const w = S.wz, body = wzBody(); let r;
  try {
    if (w.id) r = await api('/api/scenari/' + w.id, 'PUT', w.togliDa ? { ...body, togliDa: w.togliDa } : body);
    else { r = await api('/api/scenari', 'POST', body); w.id = r.id; w.dup = false; }
  } catch (e) {
    delete w.togliDa;
    if (e.dati?.chiedi === 'conflitto_unita') { SHEET = { k: 'wzconfl', giorni: e.dati.giorni, altri: e.dati.altri, sel: 'togli' }; return; }
    return toast(e.message, 'err');
  }
  const tolti = r.tolti || w.togliDa || []; delete w.togliDa;
  SUB = null; TAB = 'programma'; aPosto();
  await caricaRun();
  try { SC = await api('/api/scenari'); } catch { /* l'elenco si riallinea al prossimo caricamento */ }
  toast('Scenario salvato', 'ok', tolti.length === 1 ? Maiusc(`tolto ${dalG(tolti[0].giorno ?? tolti[0])}`) : tolti.length ? `Tolto da ${elencoE(tolti.map(g => GG_LUNGO[g.giorno ?? g]))}` : '');
  render(); aPosto();
}
document.addEventListener('click', (e) => { const a = e.target.closest('[data-a]'); if (a && !a.classList.contains('dis') && !a.closest('.dis') && ACT[a.dataset.a]) ACT[a.dataset.a](a.dataset, a); });
document.addEventListener('input', (e) => {
  const fk = e.target.dataset.f;
  if (fk) {            // moduli di Sistema: si aggiorna solo lo stato (e il contatore), senza ridisegnare il campo
    const [o, k] = fk.split('.'), f = o === 'CP' ? CP : ON; if (!f) return;
    if (e.target.inputMode === 'numeric') e.target.value = e.target.value.replace(/\D/g, '').slice(0, 8);
    f[k] = e.target.value; const c = document.querySelector(`[data-conta="${k}"]`); if (c) c.textContent = f[k].length ? `${f[k].length} di 8` : '';
    if (f.err?.campo === k) { f.err = null; e.target.closest('.pf')?.classList.remove('err'); e.target.closest('.pf')?.nextElementSibling?.matches('.hint.err') && e.target.closest('.pf').nextElementSibling.remove(); }
    if (o === 'ON' && k === 'data') render();
    return;
  }
  if (e.target.dataset.pd === 'minuti' && S.ph?.differita) {     // slider della partenza differita: aggiorna sul posto (il dito resta sul cursore)
    const d = S.ph.differita, v = Number(e.target.value); d.minuti = v;
    e.target.parentElement.style.setProperty('--p', pdPerc(v));
    document.querySelector('[data-pd="v"]').innerHTML = `${v}<span>min</span>`;
    document.querySelectorAll('.pd-tk span').forEach(t => t.classList.toggle('on', Number(t.textContent) === v));
    document.querySelector('[data-pd="calc"] span').innerHTML = pdCalcolo(d, S.wz.unita.length);
    return;
  }
  if (e.target.dataset.imp) { IMPD[e.target.dataset.imp] = e.target.value; return; } const m = e.target.dataset.m; if (!m) return; const [o, k] = m.split('.'); S[o][k] = e.target.value; if (o === 'fk') fvModifica(); });

// ---- accesso con PIN (server: src/accesso.js). Una risposta 401 con `accesso` apre la schermata PIN; dopo l'accesso
// la richiesta riparte da sola e si resta nella vista di prima (lo stato dell'app non si tocca).
const PIN_SVG = {
  logo: (cls) => `<svg class="logo${cls}" viewBox="0 0 120 120" role="img" aria-label="Icona dell'app"><rect width="120" height="120" rx="27" fill="#15171c"/><path d="M60 26 26 56v40h34z" fill="#ff6f91"/><path d="M60 26 94 56v40H60z" fill="#6aa0ff"/><rect x="57" y="22" width="6" height="78" fill="#15171c"/><rect x="50" y="72" width="20" height="24" rx="3" fill="#15171c"/></svg>`,
  canc: '<svg class="canc" viewBox="0 0 24 24" stroke-width="1.8" aria-hidden="true"><path d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7z"/><path d="M12.5 9.5l5 5M17.5 9.5l-5 5"/></svg>',
  spin: '<svg class="spin" viewBox="0 0 24 24" stroke-width="2.4" aria-hidden="true"><circle cx="12" cy="12" r="9" opacity=".25"/><path d="M21 12a9 9 0 0 0-9-9"/></svg>',
  lucchetto: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  rete: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 8.5a15 15 0 0 1 20 0M5 12a10.5 10.5 0 0 1 14 0M8.5 15.5a5.5 5.5 0 0 1 7 0M12 19h.01M3 3l18 18"/></svg>',
  info: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/></svg>',
};
const NOMI_VISTE = { stato: 'Home', grafico: 'Grafico', programma: 'Programma', ambienti: 'Configurazione', sistema: 'Sistema' };
const SEMPLICE = ['PIN troppo semplice', 'Evita cifre tutte uguali o in sequenza, come 12345678 o 00000000'];
// PIN: schermata aperta, { modo: 'pin'|'crea'|'conferma', cifre, primo, busy, err, scuoti, offline, fino, scaduto }.
let PIN = null, PIN_ATTESA = null;

// Tutte le richieste fermate da una 401 aspettano la stessa promessa: si chiude quando il dispositivo è di nuovo collegato.
// `scaduto` false: uscita voluta da Sistema (niente avviso «Accesso scaduto»).
function chiediPin(tipo, scaduto = true) {
  if (!PIN_ATTESA) PIN_ATTESA = new Promise(ok => {
    PIN = { modo: tipo === 'primo' ? 'crea' : 'pin', cifre: '', primo: '', scaduto: scaduto && !!CFG && tipo !== 'primo', fatto: ok };
    document.body.classList.add('pinv'); chiudiToast(); disegnaPin(); statoPin();
  });
  return PIN_ATTESA;
}
// Blocco in corso o PIN già creato altrove: si chiede al server appena si apre la schermata.
async function statoPin() {
  try {
    const s = await (await fetch('/api/accesso/stato')).json();
    if (!PIN) return;
    if (s.collegato) return pinFatto();                   // collegato in un'altra scheda
    if (s.primo !== (PIN.modo !== 'pin')) Object.assign(PIN, { modo: s.primo ? 'crea' : 'pin', cifre: '', primo: '' });
    if (s.bloccatoFino) return blocco(s.bloccatoFino);
    disegnaPin();
  } catch {}                                             // rete giù: lo dirà il primo tentativo
}
function pinFatto() {
  const fatto = PIN.fatto; clearInterval(PIN.t);
  PIN = null; PIN_ATTESA = null;
  $('#pin').hidden = true; $('#pin').innerHTML = ''; document.body.classList.remove('pinv');
  fatto();
}
function pinErrore(t, d = '') { Object.assign(PIN, { cifre: '', err: { t, d }, scuoti: true }); disegnaPin(); }
function blocco(fino) {
  Object.assign(PIN, { fino, cifre: '', err: null, offline: false }); clearInterval(PIN.t);
  PIN.t = setInterval(() => { if (Date.now() >= PIN.fino) { clearInterval(PIN.t); PIN.fino = null; } disegnaPin(); }, 1000);
  disegnaPin();
}
async function pinInvia() {
  const p = PIN, entra = p.modo === 'pin';
  Object.assign(p, { busy: true, offline: false }); disegnaPin();
  let r, j;
  try {
    r = await fetch(entra ? '/api/accesso/entra' : '/api/accesso/primo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: entra ? p.cifre : p.primo }) });
    j = await r.json().catch(() => ({}));
  } catch { Object.assign(p, { busy: false, offline: true }); return disegnaPin(); }   // il PIN resta inserito
  p.busy = false;
  if (r.ok) return pinFatto();
  if (r.status === 429) return blocco(j.bloccatoFino);
  if (r.status === 409) { Object.assign(p, { modo: j.primo ? 'crea' : 'pin', primo: '' }); return pinErrore(j.errore); }   // PIN creato da un altro dispositivo, o tolto dal server
  if (r.status === 401) return pinErrore('PIN errato', `Restano ${j.restano} tentativ${j.restano === 1 ? 'o' : 'i'}`);
  if (j.semplice) { Object.assign(p, { modo: 'crea', primo: '' }); return pinErrore(...SEMPLICE); }
  pinErrore(j.errore || `Il server ha risposto con un errore (${r.status})`, 'Riprova tra poco');
}
function pinCifra(c) {
  const p = PIN;
  if (!p || p.busy || p.fino || p.offline || p.cifre.length >= PinRegole.CIFRE) return;
  Object.assign(p, { cifre: p.cifre + c, err: null, scuoti: false });
  if (p.cifre.length < PinRegole.CIFRE) return disegnaPin();
  if (p.modo === 'crea') {
    if (PinRegole.semplice(p.cifre)) return pinErrore(...SEMPLICE);
    Object.assign(p, { modo: 'conferma', primo: p.cifre, cifre: '' }); return disegnaPin();
  }
  if (p.modo === 'conferma' && p.cifre !== p.primo) return pinErrore('I due PIN non coincidono', 'Riprova la conferma oppure torna indietro per sceglierne un altro');
  pinInvia();
}
const PIN_AZ = {
  cancella() { if (PIN.busy || PIN.fino) return; Object.assign(PIN, { cifre: PIN.cifre.slice(0, -1), err: null, scuoti: false, offline: false }); disegnaPin(); },
  indietro() { Object.assign(PIN, { modo: 'crea', primo: '', cifre: '', err: null, scuoti: false }); disegnaPin(); },
  riprova() { pinInvia(); },
  dimenticato() { toast('Reimposta il PIN dal server', 'warn', 'Sul server dell\'app lancia «npm run reset-pin», poi riapri l\'app e crea un PIN nuovo.'); },
};
function disegnaPin() {
  const p = PIN; if (!p) return;
  fineBoot();
  const crea = p.modo !== 'pin', n = p.cifre.length, fermo = p.busy || !!p.fino;
  const gruppo = (g) => `<div class="g">${[0, 1, 2, 3].map(i => `<i${g * 4 + i < n ? ' class="f"' : ''}></i>`).join('')}</div>`;
  const testa = crea
    ? `${PIN_SVG.logo(' sm')}<div class="passo">Primo accesso · ${p.modo === 'crea' ? 1 : 2} di 2</div><div class="app" style="margin-top:8px">${p.modo === 'crea' ? 'Crea il PIN' : 'Conferma il PIN'}</div>
       <div class="sub">${p.modo === 'crea' ? 'Scegli 8 cifre per proteggere Smart Clima.<br>Annotale: non si possono rileggere.' : 'Inserisci di nuovo le stesse 8 cifre'}</div>`
    : `${PIN_SVG.logo('')}<div class="app">Smart Clima</div>${p.fino ? '' : p.scaduto
      ? `<div class="avv sc" role="status">${PIN_SVG.info}<div><b>Accesso scaduto</b><p>Inserisci il PIN per continuare: tornerai a <b class="in">${esc(NOMI_VISTE[TAB] || 'Stato')}</b>.</p></div></div>`
      : '<div class="sub">Inserisci il PIN</div>'}`;
  let mezzo;
  if (p.fino) {
    const s = Math.max(0, Math.ceil((p.fino - Date.now()) / 1000));
    mezzo = `<div class="lock" role="alert"><div class="ic">${PIN_SVG.lucchetto}</div><b>Troppi tentativi</b><div class="cd">${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</div>
      <span>Riprova tra ${Math.ceil(s / 60)} min</span><p>Il blocco vale per tutti i nuovi accessi. I dispositivi già collegati continuano a funzionare.</p></div>`;
  } else {
    const dots = `<div class="dots${p.err ? ' err' : ''}${p.scuoti ? ' scuoti' : ''}" aria-label="${n} cifre su 8 inserite">${gruppo(0)}${gruppo(1)}</div>`;
    const msg = p.offline
      ? `<div class="avv of" role="alert">${PIN_SVG.rete}<div><b>Impossibile raggiungere l'app</b><p>Controlla la connessione. Il PIN resta inserito e il tentativo non viene contato.</p><button class="rt" data-p="riprova">Riprova</button></div></div>`
      : p.busy ? `<div class="msg" role="status">${PIN_SVG.spin}Verifica in corso…</div>`
        : p.err ? `<div class="msg err" role="alert">${esc(p.err.t)}${p.err.d ? `<small>${esc(p.err.d)}</small>` : ''}</div>`
          : `<div class="msg">${p.modo === 'crea' ? 'Evita cifre tutte uguali o in sequenza' : p.modo === 'conferma' ? '' : '8 cifre · l\'accesso parte da solo all\'ultima'}</div>`;
    mezzo = dots + msg;
  }
  const tasto = (c) => `<button data-p="cifra" data-c="${c}"${fermo ? ' disabled' : ''}>${c}</button>`;
  const pad = `<div class="pad${fermo ? ' off' : ''}"${p.fino ? ' aria-disabled="true"' : ''}>${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(tasto).join('')}<span></span>${tasto(0)}
    <button class="x" data-p="cancella" aria-label="Elimina l'ultima cifra"${fermo ? ' disabled' : ''}>${PIN_SVG.canc}</button></div>`;
  const piede = p.modo === 'crea' ? '<p class="forgot">Il PIN protegge l\'app su tutti i dispositivi</p>'
    : p.modo === 'conferma' ? '<button class="back" data-p="indietro">‹ Indietro</button>'
      : '<button class="forgot" data-p="dimenticato">PIN dimenticato? <b>Reimpostalo dal server</b></button>';
  const e = $('#pin'); e.hidden = false;
  e.innerHTML = `<div class="pin${crea ? ' primo' : ''}">${testa}${mezzo}${pad}${piede}</div>`;
}
$('#pin').addEventListener('click', (e) => {
  const b = e.target.closest('[data-p]'); if (!b || b.disabled || !PIN) return;
  if (b.dataset.p === 'cifra') pinCifra(b.dataset.c); else PIN_AZ[b.dataset.p]();
});
document.addEventListener('keydown', (e) => {             // anche da tastiera, sul computer
  if (!PIN || e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^\d$/.test(e.key)) pinCifra(e.key);
  else if (e.key === 'Backspace') PIN_AZ.cancella();
  else if (e.key === 'Enter' && PIN.offline) PIN_AZ.riprova();
  else return;
  e.preventDefault();
});

// Senza la configurazione l'app non può disegnare nulla: invece della pagina bianca, un avviso con «Riprova».
async function caricaConfig() {
  for (;;) {
    try { const c = await api('/api/config'); usaNomi(c.nomi); return c; } catch (e) {
      $('#v').innerHTML = `<div class="hero ko"><div class="l"><span>${saluto()}</span><span class="badge"><i></i>Offline</span></div><h2>App non raggiungibile</h2>
        <div class="note" style="color:#f1e3c8;text-align:left;margin:0">${esc(e.message)}</div></div><div class="quick"><button class="q graf" id="riprova">${I(IC.refresh)}Riprova</button></div>`;
      await new Promise(r => { $('#riprova').onclick = r; setTimeout(r, 15000); });
    }
  }
}
(async () => {
  CFG = await caricaConfig();
  if ('serviceWorker' in navigator && window.isSecureContext) {
    // Dopo un deploy il service worker nuovo prende il controllo: ricarica una volta per avere subito i file nuovi
    // (non alla prima installazione, quando prima non c'era nessun service worker).
    const cera = !!navigator.serviceWorker.controller; let ricaricata = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (cera && !ricaricata) { ricaricata = true; location.reload(); } });
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  const t = DA_SLUG[(location.hash.match(/^#\/([a-z]+)/) || [])[1]]; if (t) TAB = t;   // la scheda giusta già dal primo disegno
  await Promise.all([caricaStato(), caricaRun(), caricaMe()]);
  try { SC = await api('/api/scenari'); } catch {}
  applicaRotta(); ROTTE_OK = true; history.replaceState(null, '', rotta()); render();
  if (ERR || !VERIFICA) fineBoot();
  if (VERIFICA) caricaStato(true);   // si aggancia alla lettura in corso sul server: risponde appena finisce
  // Con l'app aperta: lettura dell'impianto ogni POLL_S secondi (solo se la pagina è visibile).
  const POLL_S = 10;
  setInterval(() => { if (!document.hidden && !PIN) { caricaStato(true); if (TAB === 'sistema' && SUB?.k === 'reg') caricaLog(); if (integr().shelly && (TAB === 'casa' || TAB === 'stato' || SUB?.k === 'shl' || SUB?.k === 'shi')) caricaCasa(); if (integr().allarme && (TAB === 'allarme' || TAB === 'stato' || SUB?.k === 'ali')) caricaAllarme(); if (SUB?.k === 'fvi') caricaFvi(); if (TAB === 'fotovoltaico' && !SUB) caricaFv(); if (TAB === 'stato') caricaFvHome(); } }, POLL_S * 1000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; nonOltre(); if (!PIN) { caricaStato(true); caricaRun(); } });
  addEventListener('pageshow', nonOltre);
  setInterval(() => { if (!PIN) caricaRun(); }, 30000);
})();


// ===== CASA (Shelly, v3.1): luci, prese e sensori. Server: src/casa.js (GET /api/casa dà tutto il quadro).
// Rotte: #/casa · #/casa/luci|prese|temperatura · #/casa/dispositivo/<id:canale> · #/casa/sensore/<id> ·
// #/configurazione/shelly (dispositivi trovati) · #/sistema/shelly (integrazione e chiave del cloud).
// Solo grafite: niente colori caldi o freddi per Casa.
let CASA = null, CASA_IN = false, CS_PEND = new Map(), SENS = {}, CS_RIC = null, SENS_T = {};
const CS_TIPI = { luci: ['luce', 'Luci', 'Luce', 'luci'], prese: ['presa', 'Prese', 'Presa', 'prese'], temperatura: ['temperatura', 'Temperatura', 'Sensore', 'sensori'] };
const icTipo = (t) => I(t === 'presa' ? IC.presa : t === 'temperatura' ? IC.termo : IC.tCasa);
const nW = (w) => (w >= 1000 ? (w / 1000).toFixed(1).replace('.', ',') + ' kW' : Math.round(w || 0) + ' W');
const nKwh = (k) => (k == null ? '–' : k.toFixed(k < 10 ? 2 : 1).replace('.', ',') + ' kWh');
const nGradi = (v) => (v == null ? '–' : v.toFixed(1).replace('.', ','));
const faTempo = (ts) => { const m = Math.max(0, Math.round((Date.now() - ts) / 60e3)); return m < 2 ? 'adesso' : m < 60 ? `${m} min fa` : m < 48 * 60 ? `${Math.round(m / 60)} h fa` : `${Math.round(m / 1440)} giorni fa`; };
const csUscita = (k) => CASA?.uscite.find(u => u.chiave === k);
const csSensore = (id) => CASA?.sensori.find(s => s.id === id);
const csDisp = (id) => CASA?.dispositivi.find(d => d.id === id);

async function caricaCasa() {
  if (CASA_IN) return; CASA_IN = true;
  try { CASA = await api('/api/casa'); } catch (e) { if (!CASA) toast(e.message, 'err'); }
  CASA_IN = false; rerender();
  const e = CASA?.attiva && CASA.esterno;   // storico del sensore esterno per il grafico della Home, al più ogni 10 minuti
  if (e && TAB === 'stato' && !(Date.now() - (SENS_T[e] || 0) < 600e3)) { SENS_T[e] = Date.now(); caricaSensore(e); }
  if (CASA?.ricerca?.in_corso && !CS_RIC) CS_RIC = setTimeout(() => { CS_RIC = null; caricaCasa(); }, 1500);   // ricerca in corso: si segue da vicino
}
async function caricaSensore(id) { try { SENS[id] = await api('/api/casa/sensori/' + encodeURIComponent(id)); } catch (e) { SENS[id] = { errore: e.message }; } rerender(); }

// Acceso da mostrare: durante l'invio quello voluto (feedback subito al tocco), poi quello letto.
const csOn = (u) => CS_PEND.get(u.chiave) ?? u.on;
// Riga di stato di un'uscita: «Accesa · 24 W», «Si spegne alle 18:30», «Non raggiungibile».
function csStato(u) {
  if (CS_PEND.has(u.chiave)) return CS_PEND.get(u.chiave) === undefined ? 'Invio del comando…' : CS_PEND.get(u.chiave) ? 'Accensione…' : 'Spegnimento…';
  if (u.comandoFallito) return `Comando non arrivato · ${hm(u.comandoFallito.il)}`;
  if (u.raggiungibile === false) return u.ultimoContatto ? `Non raggiungibile · ultimo contatto ${faTempo(u.ultimoContatto)}` : 'Non raggiungibile';
  if (u.on == null) return 'In attesa della prima lettura';
  if (!u.on) return 'Spenta';
  return ['Accesa', u.watt != null && u.tipo === 'presa' ? nW(u.watt) : '', u.timerFine ? `si spegne alle ${hm(u.timerFine)}` : ''].filter(Boolean).join(' · ');
}
const csPb = (u) => { const on = csOn(u); return `<button class="pb${on ? ' on' : ''}${CS_PEND.has(u.chiave) ? ' pe' : ''}" data-a="csTg" data-k="${esc(u.chiave)}" aria-label="${on ? 'Spegni' : 'Accendi'} ${esc(u.nome)}" aria-pressed="${!!on}">${I(IC.power)}</button>`; };
const csRiga = (u) => `<div class="row${csOn(u) ? ' on' : ''}${u.raggiungibile === false ? ' off' : ''}"><button class="rv" data-a="csApri" data-k="${esc(u.chiave)}"><span class="ic">${icTipo(u.tipo)}</span><span class="g"><b>${esc(u.nome)}</b><span class="s">${esc(csStato(u))}</span></span></button>${csPb(u)}</div>`;
const csTesta = (sub) => `<div class="top"><i class="${CASA?.daControllare?.length ? 'w' : ''}"></i>Shelly collegato${CASA?.aggiornato ? `<span>aggiornato ${hm(CASA.aggiornato)}</span>` : ''}${sub || ''}</div>`;
const csSpenta = () => `<div class="h1">Casa</div><div class="panel"><div class="st"><span class="ic">${I(IC.tCasa)}</span><div><b>Integrazione Shelly spenta</b><span>Si attiva in Sistema → Integrazione Shelly.</span></div></div></div>`;
const csProblema = (p) => p.problema === 'comando' ? `Comando non arrivato${p.il ? ' · ' + hm(p.il) : ''}` : p.problema === 'irraggiungibile' ? `Non raggiungibile${p.il ? ' · ultimo contatto ' + faTempo(p.il) : ''}`
  : p.problema === 'vecchio' ? `Dato vecchio${p.il ? ' · misura ' + faTempo(p.il) : ''}` : `Batteria al ${p.bat}%`;

function vCasa() {
  if (!integr().shelly) return csSpenta();
  if (!CASA) return '<div class="h1">Casa</div><div class="note">Caricamento…</div>';
  const r = CASA.riepilogo, usc = CASA.uscite, sens = CASA.sensori, piano = usc.filter(u => u.on && !u.maiSpegnere).length;
  if (!usc.length && !sens.length) return `<div class="cs">${csTesta()}<div class="h1">Casa</div><div class="panel"><div class="st"><span class="ic">${I(IC.tCasa)}</span><div><b>Nessun dispositivo configurato</b><span>Cerca i dispositivi Shelly e dai loro un nome: compaiono qui.</span></div></div><button class="cta" data-a="csConf">Vai a Dispositivi Shelly</button></div></div>`;
  const tipo = (k) => { const [t, nome] = CS_TIPI[k];
    if (t === 'temperatura') { if (!sens.length) return ''; const s0 = sens[0];
      return `<button class="cat" data-a="csVai" data-t="${k}"><span class="ic">${icTipo(t)}</span><span class="g"><b>${nome}</b><span class="s">${sens.length === 1 ? esc(s0.nome) : sens.length + ' sensori'}</span></span><span class="v"><b>${nGradi(s0.temp)}°</b><span>${s0.um != null ? s0.um + '% umidità' : ''}</span></span></button>`; }
    const l = usc.filter(u => u.tipo === t); if (!l.length) return ''; const on = l.filter(u => u.on), w = on.reduce((a, u) => a + (u.watt || 0), 0);
    return `<button class="cat${on.length ? ' on' : ''}" data-a="csVai" data-t="${k}"><span class="ic">${icTipo(t)}</span><span class="g"><b>${nome}</b><span class="s">${on.length ? `${on.length} ${on.length === 1 ? 'accesa' : 'accese'} di ${l.length}` : `Tutte spente · ${l.length}`}</span></span><span class="v"><b>${on.length}</b><span>${t === 'presa' && on.length ? nW(w) : on.length === 1 ? 'accesa' : 'accese'}</span></span></button>`; };
  return `<div class="cs">${csTesta()}<div class="h1">Casa</div>
  <div class="k3"><div class="kt"><b>${r.accesi}</b><span>accesi</span></div><div class="kt"><b>${nW(r.watt)}</b><span>adesso</span></div><div class="kt${r.daControllare ? ' w' : ''}"><b>${r.daControllare}</b><span>da controllare</span></div></div>
  ${piano ? `<button class="cta" data-a="csSpegni">${I(IC.power)}Spegni tutto · ${piano} acces${piano === 1 ? 'o' : 'i'}</button>` : ''}
  <div class="lb">Per tipo</div>${['luci', 'prese', 'temperatura'].map(tipo).join('')}
  ${CASA.daControllare.length ? `<div class="lb">Da controllare</div><div class="panel ls">${CASA.daControllare.map(p => `<div class="li"><span class="ic">${icTipo(p.tipo)}</span><span class="m"><b>${esc(p.nome)}</b><span>${esc(csProblema(p))}${p.stanza ? ' · ' + esc(p.stanza) : ''}</span></span>${p.azione ? `<button class="mini" data-a="csRiprova" data-k="${esc(p.chiave)}">${p.azione === 'riprova' ? 'Riprova' : 'Rileggi'}</button>` : ''}</div>`).join('')}</div>` : ''}</div>`;
}

// Luci / Prese: righe raggruppate per stanza, interruttore a destra. Temperatura: un sensore per riga.
function vCsTipo() {
  const k = SUB.t, [t, nome] = CS_TIPI[k];
  if (!CASA) return wh(nome, '') + '<div class="note">Caricamento…</div>';
  if (t === 'temperatura') {
    return `<div class="cs">${wh(nome, `${CASA.sensori.length} ${CASA.sensori.length === 1 ? 'sensore' : 'sensori'}`)}${CASA.sensori.map(s => `<button class="row${s.vecchio ? ' off' : ''}" data-a="csSens" data-id="${esc(s.id)}"><span class="ic">${icTipo(t)}</span><span class="g"><b>${esc(s.nome)}</b><span class="s">${esc(s.stanza || 'Nessuna stanza')}${s.misurato ? ' · ' + faTempo(s.misurato) : ''}${s.vecchio ? ' · dato vecchio' : ''}</span></span><span class="v"><b>${nGradi(s.temp)}°</b><span>${s.um != null ? s.um + '%' : ''}</span></span></button>`).join('') || '<div class="note">Nessun sensore configurato.</div>'}</div>`;
  }
  const l = CASA.uscite.filter(u => u.tipo === t), on = l.filter(u => u.on), w = on.reduce((a, u) => a + (u.watt || 0), 0);
  const kwh = l.reduce((a, u) => a + (u.kwhOggi || 0), 0), spegnibili = on.filter(u => !u.maiSpegnere), spente = l.filter(u => !u.on && u.raggiungibile !== false);
  const stanze = [...new Set(l.map(u => u.stanza || ''))].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1) || a.localeCompare(b));
  return `<div class="cs">${wh(nome, `${l.length} ${l.length === 1 ? CS_TIPI[k][2].toLowerCase() : k}`)}
  <div class="k3"><div class="kt"><b>${on.length}<small> di ${l.length}</small></b><span>accese</span></div>${t === 'presa' ? `<div class="kt"><b>${nW(w)}</b><span>adesso</span></div><div class="kt"><b>${nKwh(kwh)}</b><span>consumo oggi</span></div>` : ''}</div>
  <div class="dub">${t === 'luce' ? `<button class="cta g${spente.length ? '' : ' off'}" data-a="csTutte" data-t="${t}" data-v="1">Accendi tutte</button>` : ''}<button class="cta g${spegnibili.length ? '' : ' off'}" data-a="csTutte" data-t="${t}" data-v="0">Spegni tutte</button></div>
  ${stanze.map(s => `<div class="lb">${esc(s || 'Senza stanza')}</div>${l.filter(u => (u.stanza || '') === s).map(csRiga).join('')}`).join('')}
  ${on.some(u => u.maiSpegnere) ? '<p class="note">«Spegni tutte» non spegne le uscite segnate «Non spegnere mai».</p>' : ''}</div>`;
}

// Pagina di un'uscita: tasto grande, durata, percorso del comando (rete locale o cloud).
function vCsDisp() {
  const u = csUscita(SUB.chiave), d = u && csDisp(u.id);
  if (!u) return wh('Dispositivo', '') + `<div class="note">${CASA ? 'Dispositivo non trovato: forse è stato eliminato.' : 'Caricamento…'}</div>`;
  const pend = CS_PEND.has(u.chiave), via = u.via === 'cloud'
    ? `<b>Dal cloud Shelly${u.ms != null ? ` · ${u.ms} ms` : ''}</b><span>Letture e comandi passano dal cloud Shelly.</span>`
    : u.via === 'locale' ? `<b>Rete locale${u.ms != null ? ` · ${u.ms} ms` : ''}</b><span>I comandi arrivano direttamente, senza passare da Internet.</span>` : '<b>Nessuna lettura ancora</b><span>Il percorso del comando si vede dopo la prima lettura.</span>';
  return `<div class="cs">${wh(u.nome, [u.stanza, d?.modello].filter(Boolean).join(' · '), `<button class="an" data-a="csConfDisp" data-id="${esc(u.id)}" aria-label="Impostazioni">${I(IC.gear)}</button>`)}
  <div class="dsp"><button class="bigpw${csOn(u) ? ' on' : ''}${pend ? ' pe' : ''}" data-a="csTg" data-k="${esc(u.chiave)}" aria-label="${csOn(u) ? 'Spegni' : 'Accendi'}" aria-pressed="${!!csOn(u)}">${I(IC.power)}</button>
    <b>${esc(csStato(u))}</b>${u.tipo === 'presa' && u.kwhOggi != null ? `<span>Consumo oggi ${nKwh(u.kwhOggi)}</span>` : ''}</div>
  ${u.comandoFallito ? `<div class="panel"><div class="st bad"><span class="ic">${I(IC.warn)}</span><div><b>Comando non arrivato</b><span>${hm(u.comandoFallito.il)} · ${u.comandoFallito.on ? 'accendere' : 'spegnere'}</span></div><button data-a="csRiprova" data-k="${esc(u.chiave)}">Riprova</button></div></div>` : ''}
  <div class="lb">Accendi per</div><div class="chs">${[[30, '30 min'], [60, '1 ora'], [120, '2 ore']].map(([m, l]) => `<button data-a="csPer" data-k="${esc(u.chiave)}" data-v="${m}"${u.raggiungibile === false ? ' class="dis"' : ''}>${l}</button>`).join('')}</div>
  <p class="note">Si accende subito e si spegne da sola alla fine, anche se l'app è chiusa.</p>
  <div class="lb">Collegamento</div><div class="panel"><div class="st0 via"><span class="ic">${I(u.via === 'cloud' ? IC.cloud : IC.wifi)}</span><div>${via}</div></div></div>
  ${u.maiSpegnere ? '<p class="note">Segnata «Non spegnere mai»: «Spegni tutto» la lascia com\'è.</p>' : ''}</div>`;
}

// Grafici del sensore in SVG (niente Chart.js: due figure semplici, in salvia come l'esterna in Home).
function svg24(p) {
  const W = TABLET.matches ? 560 : 340, H = 150, L = 30, B = 20, T = 8, fine = Date.now(), ini = fine - 24 * 3600e3;
  const v = p.filter(x => x.t >= ini).map(x => ({ t: x.t, y: (x.min + x.max) / 2 }));
  if (v.length < 2) return '<div class="note">Poche misure nelle ultime 24 ore.</div>';
  let lo = Math.floor(Math.min(...v.map(x => x.y)) - 0.5), hi = Math.ceil(Math.max(...v.map(x => x.y)) + 0.5); if (hi - lo < 2) hi = lo + 2;
  const X = (t) => L + (t - ini) / (fine - ini) * (W - L - 4), Y = (y) => T + (hi - y) / (hi - lo) * (H - T - B);
  const { seg: si, ponti } = tratti(v.map(x => x.t)), pt = (i) => `${X(v[i].t).toFixed(1)},${Y(v[i].y).toFixed(1)}`, seg = si.map(x => x.map(pt));
  const gy = [lo, (lo + hi) / 2, hi].map(y => `<line x1="${L}" x2="${W - 4}" y1="${Y(y)}" y2="${Y(y)}"/><text x="${L - 6}" y="${Y(y) + 4}" text-anchor="end">${nGradi(y).replace(',0', '')}°</text>`).join('');
  const gx = [0, 6, 12, 18, 24].map(h => { const t = ini + h * 3600e3; return `<text x="${X(t)}" y="${H - 4}" text-anchor="${h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}">${h === 24 ? 'ora' : hm(t)}</text>`; }).join('');
  const md = v.reduce((t, x) => t + x.y, 0) / v.length;
  return `<svg class="g24" viewBox="0 0 ${W} ${H}" role="img" aria-label="Temperatura delle ultime 24 ore"><g class="gr">${gy}</g><g class="md"><line x1="${L}" x2="${W - 4}" y1="${Y(md)}" y2="${Y(md)}"/><text x="${W - 4}" y="${Y(md) - 5}" text-anchor="end">media ${nGradi(md)}°</text></g><g class="ax">${gx}</g>${ponti.map(([i, j]) => `<polyline class="pn" points="${pt(i)} ${pt(j)}"/>`).join('')}${seg.filter(s => s.length > 1).map(s => `<polyline points="${s.join(' ')}"/>`).join('')}${seg.filter(s => s.length === 1).map(s => `<circle r="2.5" cx="${s[0].split(',')[0]}" cy="${s[0].split(',')[1]}"/>`).join('')}</svg>`;
}
function svg7(p) {
  if (!p.length) return '<div class="note">Nessun dato negli ultimi 7 giorni.</div>';
  const W = TABLET.matches ? 560 : 340, H = 170, T = 18, B = 34, n = p.length, cw = W / n;
  let lo = Math.floor(Math.min(...p.map(x => x.min)) - 0.5), hi = Math.ceil(Math.max(...p.map(x => x.max)) + 0.5); if (hi - lo < 3) hi = lo + 3;
  const Y = (y) => T + (hi - y) / (hi - lo) * (H - T - B);
  return `<svg class="g7" viewBox="0 0 ${W} ${H}" role="img" aria-label="Minima e massima degli ultimi 7 giorni">${p.map((x, i) => { const cx = cw * i + cw / 2, d = new Date(x.t);
    return `<rect x="${cx - 9}" y="${Y(x.max)}" width="18" height="${Math.max(4, Y(x.min) - Y(x.max))}" rx="9"/><text x="${cx}" y="${Y(x.max) - 5}" class="mx">${nGradi(x.max)}</text><text x="${cx}" y="${Y(x.min) + 13}">${nGradi(x.min)}</text><text x="${cx}" y="${H - 4}" class="gg">${i === n - 1 ? 'Oggi' : GG[d.getDay()]}</text>`; }).join('')}</svg>`;
}
function vCsSens() {
  const s = csSensore(SUB.id), st = SENS[SUB.id];
  if (!s) return wh('Sensore', '') + `<div class="note">${CASA ? 'Sensore non trovato: forse è stato eliminato.' : 'Caricamento…'}</div>`;
  const graf = !st ? '<div class="note">Caricamento dello storico…</div>' : st.errore ? `<div class="note">${esc(st.errore)}</div>` : null;
  return `<div class="cs">${wh(s.nome, [s.stanza, s.modello].filter(Boolean).join(' · '), `<button class="an" data-a="csConfDisp" data-id="${esc(s.id)}" aria-label="Impostazioni">${I(IC.gear)}</button>`)}
  <div class="sen${s.vecchio ? ' old' : ''}"><div class="tv">${nGradi(s.temp)}<small>°C</small></div><div class="ts">${s.um != null ? `${I(IC.goccia)}${s.um}% umidità` : ''}</div>
    <div class="tm">${s.misurato ? `Misura delle ${hm(s.misurato)} · ${faTempo(s.misurato)}` : 'Nessuna misura ancora'}${s.vecchio ? ' · <b>dato vecchio</b>' : ''}</div></div>
  <div class="k3"><div class="kt${s.bat != null && s.bat < 20 ? ' w' : ''}"><b>${s.bat != null ? s.bat + '%' : '–'}</b><span>batteria</span></div>${st?.giorno?.length ? (() => { const v = st.giorno.map(x => (x.min + x.max) / 2); return `<div class="kt"><b>${nGradi(Math.min(...v))}°</b><span>minima 24 h</span></div><div class="kt"><b>${nGradi(Math.max(...v))}°</b><span>massima 24 h</span></div>`; })() : ''}</div>
  <div class="lb">Ultime 24 ore</div><div class="panel gp">${graf || svg24(st.giorno)}</div>
  <div class="lb">Ultimi 7 giorni · minima e massima</div><div class="panel gp">${graf || svg7(st.settimana)}</div>
  <p class="note">Il sensore misura ogni tanto per risparmiare la batteria: le misure arrivano dal cloud Shelly.${s.vecchio ? ' Se il dato resta vecchio, controlla la batteria e il Wi-Fi del sensore.' : ''}</p></div>`;
}

// ---- Configurazione → Dispositivi Shelly: ricerca, nome, stanza, identifica, elimina
const csRigaConf = (d) => {
  const st = d.stato, non = st && st.raggiungibile === false, sub = d.assente ? `Non trovato nell'ultima ricerca · ${esc(d.modello)}`
    : [esc(d.modello), d.soloCloud ? 'solo cloud' : esc(d.ip || ''), d.ambiente_id ? esc(CASA.ambienti.find(a => String(a.id) === d.ambiente_id)?.nome || '') : '', non ? 'non raggiungibile' : ''].filter(Boolean).join(' · ');
  return `<div class="cr${d.nome ? '' : ' nn'}${d.assente ? ' off' : ''}"><button class="rv" data-a="csConfDisp" data-id="${esc(d.id)}"><span class="ic">${icTipo(d.tipo === 'temperatura' ? 'temperatura' : d.uscite[0]?.tipo)}</span><span class="g"><b>${esc(d.nome || 'Senza nome')}</b><span class="s">${sub}</span></span></button>${d.assente ? `<button class="rm" data-a="csElimina" data-id="${esc(d.id)}" aria-label="Elimina">${I(IC.trash)}</button>` : `<span class="ed">${I(IC.edit)}</span>`}</div>`;
};
function vShelly() {
  if (!integr().shelly) return wh('Dispositivi Shelly', '') + '<div class="panel"><div class="st"><span class="ic">' + I(IC.tCasa) + '</span><div><b>Integrazione Shelly spenta</b><span>Si attiva in Sistema → Integrazione Shelly.</span></div></div></div>';
  if (!CASA) return wh('Dispositivi Shelly', '') + '<div class="note">Caricamento…</div>';
  const ds = CASA.dispositivi, r = CASA.ricerca || {}, nuovi = ds.filter(d => !d.nome && !d.assente), ok = ds.filter(d => d.nome && !d.assente), via = ds.filter(d => d.assente);
  const grp = (t, l, nota = '') => l.length ? `<div class="lb">${t} · ${l.length}</div>${nota}<div class="panel lst">${l.map(csRigaConf).join('')}</div>` : '';
  const ricerca = r.in_corso
    ? `<div class="panel"><b>Ricerca in corso…</b><div class="bar"><i style="width:${Math.round((r.avanzamento || 0) * 100)}%"></i></div><span class="cap" style="display:block;margin:8px 0 0">${r.trovati || 0} trovati finora · ${CASA.cloud.configurato ? 'dal cloud Shelly' : 'rete locale'}</span></div>`
    : `<button class="cta" data-a="csCerca">${I(IC.refresh)}${ds.length ? 'Cerca di nuovo' : 'Cerca dispositivi'}</button>${r.fine ? `<p class="note">Ultima ricerca ${quando(r.fine)} · ${r.trovati} trovati</p>` : ''}${r.errore ? `<p class="note" style="color:var(--bad)">${esc(r.errore)}</p>` : ''}`;
  return `<div class="cs">${wh('Dispositivi Shelly', `${ds.filter(d => !d.assente).length} trovati`)}
  <p class="cap2">Cerca i dispositivi Shelly in rete${CASA.cloud.configurato ? ' e sul tuo account cloud' : ''}, poi dai a ognuno un nome e una stanza: solo quelli con un nome compaiono in Casa.</p>
  ${CASA.cloud.configurato ? '' : '<div class="panel"><div class="st0 via"><span class="ic">' + I(IC.cloud) + '</span><div><b>Chiave del cloud non configurata</b><span>Senza chiave la ricerca trova solo i dispositivi in rete locale: i sensori a batteria (H&amp;T) non si trovano. Aggiungila in Sistema → Integrazione Shelly.</span></div></div></div>'}
  ${ricerca}
  ${grp('Da configurare', nuovi)}${grp('Configurati', ok)}${grp('Non più trovati', via, '<p class="cap2" style="margin-top:-2px">Non hanno risposto all\'ultima ricerca. Se li hai tolti, eliminali.</p>')}
  ${!ds.length && !r.in_corso ? '<p class="note">Nessun dispositivo ancora: premi «Cerca dispositivi».</p>' : ''}</div>`;
}
function apriConfDisp(id) {
  const d = csDisp(id); if (!d) return;
  S.sh = { id, nome: d.nome || '', ambiente: d.ambiente_id || '', uscite: d.uscite.map(u => ({ ...u, nome: u.nome || '' })) };
  SHEET = { k: 'csDisp', id }; render();
}
function foglioCasa() {
  const S0 = SHEET;
  if (S0.k === 'csSpegni') {
    if (S0.esiti) {
      const ko = S0.esiti.filter(e => e.esito === 'non arrivato'), sp = S0.esiti.filter(e => e.esito === 'spento').length;
      const res = { spento: ['k', IC.check, 'Spento'], 'non arrivato': ['b', IC.warn, 'Non arrivato'], saltato: ['m', IC.minus, 'Non spegnere mai'] };
      return `${testaFoglio(ko.length ? `${sp} spent${sp === 1 ? 'o' : 'i'}, ${ko.length} non arrivat${ko.length === 1 ? 'o' : 'i'}` : 'Tutto spento')}
      <div class="cs"><div class="panel ls">${S0.esiti.map(e => { const [c, ic, t] = res[e.esito]; return `<div class="li"><span class="ic">${icTipo(e.tipo)}</span><span class="m"><b>${esc(e.nome)}</b><span>${esc(e.stanza || '')}${e.via === 'cloud' ? ' · dal cloud' : ''}</span></span><span class="res ${c}">${I(ic)}${t}</span></div>`; }).join('')}</div>
      ${ko.length ? `<button class="cta" data-a="csSpegniVai" data-v="ko">${I(IC.refresh)}Riprova ${ko.length === 1 ? esc(ko[0].nome) : ko.length + ' dispositivi'}</button>` : ''}<button class="cta g" data-a="close">Chiudi</button></div></div>`;
    }
    const on = CASA.uscite.filter(u => u.on), sp = on.filter(u => !u.maiSpegnere), re = on.filter(u => u.maiSpegnere);
    return `${testaFoglio('Spegnere tutto?')}<p>Si spengono luci e prese accese. Chi è segnato <b class="hi">«Non spegnere mai»</b> resta com'è.</p>
    <div class="cs"><div class="panel ls">${sp.map(u => `<div class="li"><span class="ic">${icTipo(u.tipo)}</span><span class="m"><b>${esc(u.nome)}</b><span>${esc([u.stanza, u.watt ? nW(u.watt) : ''].filter(Boolean).join(' · '))}</span></span></div>`).join('')}
    ${re.map(u => `<div class="li g"><span class="ic">${icTipo(u.tipo)}</span><span class="m"><b>${esc(u.nome)}</b><span>Resta accesa · non spegnere mai</span></span></div>`).join('')}</div>
    <button class="cta${S0.invio || !sp.length ? ' off' : ''}" data-a="csSpegniVai">${I(IC.power)}${S0.invio ? 'Spegnimento…' : `Spegni ${sp.length}`}</button></div></div>`;
  }
  if (S0.k === 'csDisp') {
    const d = csDisp(S0.id), f = S.sh; if (!d) return `${testaFoglio('Dispositivo')}<p>Dispositivo non trovato: forse è stato eliminato.</p></div>`;
    const acceso = !!d.stato?.canali?.[f.uscite[0]?.canale]?.on, sens = d.tipo === 'temperatura';
    const amb = [['', 'Nessuna'], ...CASA.ambienti.map(a => [String(a.id), a.nome])];
    const uscite = sens ? '' : f.uscite.map((u, i) => `<div class="lb">${f.uscite.length > 1 ? `Canale ${u.canale + 1}` : 'Uscita'}</div><div class="panel">
      ${f.uscite.length > 1 ? `<label class="fld in"><small>Nome del canale</small><input data-shu="${i}" value="${esc(u.nome)}" placeholder="Es. Luce scala" maxlength="40"></label>` : ''}
      <div class="seg">${[['luce', 'Luce'], ['presa', 'Presa']].map(([k, l]) => `<button class="${u.tipo === k ? 'on' : ''}" data-a="csUTipo" data-i="${i}" data-v="${k}">${icTipo(k)}${l}</button>`).join('')}</div>
      <div class="row0"><div><b>Non spegnere mai</b><span>«Spegni tutto» la lascia com'è (frigo, router…)</span></div><button class="sw ${u.maiSpegnere ? 'on' : ''}" data-a="csUMai" data-i="${i}" role="switch" aria-checked="${u.maiSpegnere}" aria-label="Non spegnere mai"></button></div>${S.sh.uscite.length > 1 ? `
      <div class="row0"><div><b>Nascondi in Casa</b><span>Per un'uscita senza niente collegato</span></div><button class="sw ${u.nascosta ? 'on' : ''}" data-a="csUNasc" data-i="${i}" role="switch" aria-checked="${!!u.nascosta}" aria-label="Nascondi in Casa"></button></div>` : ''}</div>`).join('');
    return `${testaFoglio(d.nome || 'Nuovo dispositivo')}<div class="cs">
    <p>${esc(d.modello)}${d.soloCloud ? ' · solo cloud' : d.ip ? ' · ' + esc(d.ip) : ''}${d.fw ? ' · firmware ' + esc(d.fw) : ''}</p>
    ${d.assente ? `<div class="panel"><div class="st bad"><span class="ic">${I(IC.warn)}</span><div><b>Non trovato nell'ultima ricerca</b><span>Se l'hai tolto, eliminalo. Se è solo spento, ricompare alla prossima ricerca.</span></div></div><button class="cta d" data-a="csElimina" data-id="${esc(d.id)}">${I(IC.trash)}Elimina</button></div>` : ''}
    <label class="fld"><small>Nome</small><input data-m="sh.nome" value="${esc(f.nome)}" placeholder="${sens ? 'Es. Sensore soggiorno' : 'Es. Lampada studio'}" maxlength="40"></label>
    <div class="lb">Stanza</div><div class="zs">${amb.map(([k, l]) => `<button class="${String(f.ambiente) === k ? 'on' : ''}" data-a="csAmb" data-v="${esc(k)}">${esc(l)}</button>`).join('')}</div>
    ${uscite}
    ${!sens && !d.assente ? `<button class="cta g" data-a="csIdent" data-id="${esc(d.id)}">${I(IC.tCasa)}Identifica</button><p class="note">${acceso ? 'Adesso è acceso: si spegne per 3 secondi e poi si riaccende.' : 'Si accende per 3 secondi, così capisci qual è.'}</p>` : ''}
    <button class="cta" data-a="csSalva">Salva</button></div></div>`;
  }
  return '';
}

// ---- Sistema → Integrazione Shelly (solo PIN principale): attiva/spegni, chiave del cloud (mai mostrata dopo il salvataggio)
function vShi() {
  if (!CASA) return tit('Integrazione Shelly') + '<div class="note">Caricamento…</div>';
  const c = CASA.cloud, f = S.ck || (S.ck = { chiave: '', server: '', cambia: false, invio: false });
  const valida = c.configurato && c.esito === 'valida' && !f.cambia;
  const modulo = `<label class="fld"><small>Chiave di autorizzazione cloud</small><input data-m="ck.chiave" value="${esc(f.chiave)}" type="password" autocomplete="off" data-1p-ignore data-lpignore="true" spellcheck="false" placeholder="Incolla la chiave"></label>
    <label class="fld"><small>Server</small><input data-m="ck.server" value="${esc(f.server)}" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="shelly-00-eu.shelly.cloud"></label>
    <p class="note" style="margin-bottom:10px">Nell'app Shelly: Impostazioni utente → Chiave di autorizzazione cloud. Copia la chiave e l'indirizzo del server che c'è sopra.</p>
    <button class="cta${f.invio ? ' off' : ''}" data-a="csCloud">${f.invio ? 'Verifica in corso…' : 'Verifica e salva'}</button>${c.configurato ? '<button class="cta g" data-a="csCambia">Annulla</button>' : ''}`;
  const stato = valida ? `<div class="st0 via"><span class="ic okc">${I(IC.check)}</span><div><b>Chiave valida</b><span>Verificata ${quando(c.verificata_il)} · termina con …${esc(c.finale)} · ${esc(c.server)}</span></div></div>
      <div class="dub"><button class="cta g${f.invio ? ' off' : ''}" data-a="csVerifica">${f.invio ? 'Verifica…' : 'Verifica'}</button><button class="cta g" data-a="csCambia">Cambia chiave</button></div>`
    : c.configurato && c.esito === 'rifiutata' && !f.cambia ? `<div class="st0 via"><span class="ic dg">${I(IC.warn)}</span><div><b>Chiave rifiutata</b><span>Il cloud Shelly non la accetta più (forse è stata rigenerata). I sensori non si aggiornano e i comandi non passano dal cloud.</span></div></div><button class="cta" data-a="csCambia">Inserisci la chiave nuova</button>`
    : modulo;
  return `<div class="cs">${tit('Integrazione Shelly')}
  <div class="panel"><div class="row0"><div><b>Integrazione Shelly</b><span>${CASA.attiva ? 'Attiva: Casa compare nel menu' : 'Spenta: Casa non compare nel menu'}</span></div><button class="sw ${CASA.attiva ? 'on' : ''}" data-a="csAttiva" role="switch" aria-checked="${CASA.attiva}" aria-label="Integrazione Shelly"></button></div></div>
  <div class="lb">Cloud Shelly</div><div class="panel">${stato}</div>
  ${CASA.sensori.length ? `<div class="lb">Temperatura esterna in Home</div><div class="zs">${[...CASA.sensori.map(x => [x.id, x.nome]), [null, 'Nessuna']].map(([id, n]) => `<button class="${CASA.esterno === id ? 'on' : ''}" data-a="csEsterno" data-id="${esc(id ?? '')}">${esc(n)}</button>`).join('')}</div>
  <p class="note">Il sensore scelto compare nel grafico della Home con la linea tratteggiata.</p>` : ''}
  <p class="note">Con la chiave, letture e comandi passano sempre dal cloud Shelly (in rete locale gli indirizzi possono cambiare); senza, solo dalla rete locale. La chiave resta sul server dell'app e non viene più mostrata.</p></div>`;
}

// ---- azioni
async function csComando(k, on, minuti) {
  const u = csUscita(k); if (!u || CS_PEND.has(k)) return;
  CS_PEND.set(k, on); rerender();
  try {
    await api('/api/casa/comando', 'POST', { id: u.id, canale: u.canale, on, ...(minuti ? { minuti } : {}) });
    if (minuti) toast(`${u.nome}: accesa per ${minuti < 60 ? minuti + ' minuti' : minuti / 60 + (minuti === 60 ? ' ora' : ' ore')}`, 'ok');
  } catch (e) { toast(e.message, 'err'); }
  await caricaCasa(); CS_PEND.delete(k); rerender();   // tolto dopo la lettura: niente ritorno allo stato vecchio per un attimo
}
Object.assign(ACT, {
  csVai(d) { SUB = { k: 'csl', t: d.t, da: null }; scrollTo(0, 0); render(); },
  csApri(d) { SUB = { k: 'csd', chiave: d.k, da: SUB }; scrollTo(0, 0); render(); },
  csSens(d) { SUB = { k: 'css', id: d.id, da: SUB }; scrollTo(0, 0); caricaSensore(d.id); render(); },
  csConf() { TAB = 'ambienti'; SUB = { k: 'shl', da: null }; scrollTo(0, 0); caricaCasa(); render(); },
  csTg(d) { const u = csUscita(d.k); if (u) return csComando(d.k, !u.on); },
  csPer(d) { return csComando(d.k, true, Number(d.v)); },
  async csTutte(d) {
    const on = d.v === '1', l = CASA.uscite.filter(u => u.tipo === d.t && (on ? !u.on && u.raggiungibile !== false : u.on && !u.maiSpegnere));
    if (!l.length) return;
    if (on) { await Promise.all(l.map(u => csComando(u.chiave, true))); return; }
    l.forEach(u => CS_PEND.set(u.chiave, false)); rerender();
    try { const r = await api('/api/casa/spegni-tutto', 'POST', { chiavi: l.map(u => u.chiave) }); const ko = r.esiti.filter(e => e.esito !== 'spento').length;
      if (ko) toast(`${ko} non ${ko === 1 ? 'ha' : 'hanno'} ricevuto il comando`, 'err', 'Le trovi in Casa → Da controllare'); } catch (e) { toast(e.message, 'err'); }
    await caricaCasa(); l.forEach(u => CS_PEND.delete(u.chiave)); rerender();
  },
  async csRiprova(d) {
    CS_PEND.set(d.k, csUscita(d.k)?.comandoFallito?.on); rerender();
    try { await api('/api/casa/riprova', 'POST', { chiave: d.k }); } catch (e) { toast(e.message, 'err'); }
    await caricaCasa(); CS_PEND.delete(d.k); rerender();
  },
  csSpegni() { SHEET = { k: 'csSpegni' }; render(); },
  async csSpegniVai(d) {
    const S0 = SHEET; if (!S0 || S0.invio) return;
    const chiavi = d.v === 'ko' ? S0.esiti.filter(e => e.esito === 'non arrivato').map(e => e.chiave) : null;
    S0.invio = true; S0.esiti = null; render();
    try { const r = await api('/api/casa/spegni-tutto', 'POST', chiavi ? { chiavi } : {}); if (SHEET === S0) { S0.esiti = r.esiti; S0.invio = false; } }
    catch (e) { toast(e.message, 'err'); if (SHEET === S0) SHEET = null; }
    await caricaCasa(); render();
  },
  csConfDisp(d) { if (!CASA) return; apriConfDisp(d.id); },
  csAmb(d) { S.sh.ambiente = d.v; render(); },
  csUTipo(d) { S.sh.uscite[d.i].tipo = d.v; render(); },
  csUMai(d) { const u = S.sh.uscite[d.i]; u.maiSpegnere = !u.maiSpegnere; render(); },
  csUNasc(d) { const u = S.sh.uscite[d.i]; u.nascosta = !u.nascosta; render(); },
  async csSalva() {
    const f = S.sh;
    try { CASA = await api('/api/casa/dispositivi/' + encodeURIComponent(f.id), 'PUT', { nome: f.nome, ambiente: f.ambiente || null, uscite: f.uscite.map(u => ({ canale: u.canale, nome: u.nome, tipo: u.tipo, maiSpegnere: u.maiSpegnere, nascosta: !!u.nascosta })) });
      SHEET = null; toast('Dispositivo salvato', 'ok', 'Lo trovi in Casa'); } catch (e) { toast(e.message, 'err'); }
    render();
  },
  async csIdent(d) {
    try { const r = await api('/api/casa/dispositivi/' + encodeURIComponent(d.id) + '/identifica', 'POST', { canale: S.sh?.uscite?.[0]?.canale ?? 0 });
      toast(r.eraAcceso ? 'Guarda quale si spegne' : 'Guarda quale si accende', 'ok', `Per 3 secondi, poi torna com'era${r.via === 'cloud' ? ' · dal cloud' : ''}`); } catch (e) { toast(e.message, 'err'); }
  },
  csElimina(d) {
    const x = csDisp(d.id);
    conferma(`«${x?.nome || x?.modello || 'Dispositivo'}» sparisce da Casa e dall'elenco. Se ricompare in rete, la prossima ricerca lo ritrova da configurare.`, async () => {
      try { await api('/api/casa/dispositivi/' + encodeURIComponent(d.id), 'DELETE'); SHEET = null; toast('Dispositivo eliminato'); } catch (e) { toast(e.message, 'err'); }
      caricaCasa();
    }, { titolo: 'Eliminare il dispositivo?', ok: 'Elimina', pericolo: true });
  },
  async csCerca() {
    try { await api('/api/casa/ricerca', 'POST'); } catch (e) { return toast(e.message, 'err'); }
    caricaCasa();
  },
  async csAttiva() {
    try { await api('/api/casa/integrazione', 'PUT', { attiva: !CASA.attiva }); const c = await api('/api/config'); usaNomi(c.nomi); CFG = c; } catch (e) { toast(e.message, 'err'); }
    caricaCasa();
  },
  csCambia() { S.ck = { chiave: '', server: S.ck?.server || CASA.cloud.server || '', cambia: !S.ck?.cambia && CASA.cloud.configurato, invio: false }; render(); },
  async csCloud() {
    const f = S.ck; if (f.invio) return;
    if (!f.chiave.trim() || !f.server.trim()) return toast('Servono la chiave e il server', 'warn', 'Li trovi nell\'app Shelly, in Impostazioni utente');
    f.invio = true; render();
    try { CASA.cloud = await api('/api/casa/cloud', 'POST', { chiave: f.chiave, server: f.server }); S.ck = null; toast('Chiave valida e salvata'); }
    catch (e) { f.invio = false; toast(e.message, 'err'); }
    caricaCasa();
  },
  async csVerifica() {
    const f = S.ck; f.invio = true; render();
    try { CASA.cloud = await api('/api/casa/cloud/verifica', 'POST'); toast(CASA.cloud.esito === 'valida' ? 'Chiave valida' : 'Chiave rifiutata', CASA.cloud.esito === 'valida' ? 'ok' : 'err'); } catch (e) { toast(e.message, 'err'); }
    f.invio = false; caricaCasa();
  },
  async csEsterno(d) {
    try { Object.assign(CASA, await api('/api/casa/esterno', 'PUT', { id: d.id || null })); toast(d.id ? 'Sensore esterno scelto' : 'Temperatura esterna tolta dalla Home', 'ok'); } catch (e) { toast(e.message, 'err'); }
    render();
  },
});
document.addEventListener('input', (e) => { const i = e.target.dataset.shu; if (i != null && S.sh) S.sh.uscite[i].nome = e.target.value; });

// registro: carica le 30 voci successive quando si arriva in fondo alla finestra
addEventListener('scroll', () => {
  if (SUB?.k === 'reg' && innerHeight + scrollY >= document.documentElement.scrollHeight - 200) altroLog();
}, { passive: true });

document.getElementById('toast').addEventListener('click', chiudiToast);   // tocca per chiudere

// ===== ALLARME (v3.2, SOLA LETTURA): settori, zone e problemi della centrale. Nessun comando: i pulsanti sono solo visivi.
let AL = null, AL_IN = false, AL_ZC = null, AL_APRI = new Set(), AL_CMD = false;   // AL_CMD: un comando in corso
async function caricaAllarme() {
  if (AL_IN) return; AL_IN = true;
  try { AL = await api('/api/allarme'); } catch (e) { if (!AL) toast(e.message, 'err'); }
  AL_IN = false; rerender();
}
async function caricaZoneAllarme() { try { AL_ZC = (await api('/api/allarme/zone')).zone; } catch (e) { toast(e.message, 'err'); } rerender(); }

const AL_ZONA = { allarme: ['In allarme', 'b'], manomessa: ['Manomessa', 'b'], guasto: ['Guasto', 'w'], aperta: ['Aperta', 'w'], batteria: ['Batteria scarica', 'w'], esclusa: ['Esclusa', ''], memoria: ['In memoria', 'b'], chiusa: ['Chiusa', 'k'], senza_stato: ['Senza stato', ''] };
const AL_ORD = Object.keys(AL_ZONA);
const AL_PERCHE = { occupata: 'L\'app Bentel potrebbe essere in uso', rete: 'La centrale non risponde in rete', pin: 'PIN rifiutato dalla centrale', altro: 'Lettura non riuscita' };
const nZone = (n, agg = '') => `${n} zon${n === 1 ? 'a' : 'e'}${agg ? ' ' + (n === 1 ? agg : agg.replace(/a$/, 'e')) : ''}`;
const alRagg = () => AL && AL.riassunto.livello !== 'non_raggiungibile';
const alPronta = () => integr().allarme && AL?.accesso?.configurato;

// Riga di riassunto (Home e testata): il caso più importante vince.
function alTesto(r) {
  switch (r.livello) {
    case 'in_corso': return `${r.incendio ? 'Allarme incendio' : 'Allarme in corso'} · ${r.settore}`;
    case 'inserito': return r.tutti ? 'Allarme inserito' : `${r.nomi.join(', ')} inserit${r.nomi.length > 1 ? 'i' : 'o'}`;
    case 'memoria': return 'Allarme in memoria · da vedere';
    case 'aperte': return `Allarme disinserito · ${[r.aperte ? nZone(r.aperte, 'aperta') : '', ...(r.nonPronti || []).map(n => `${n} non pronto`)].filter(Boolean).join(' · ')}`;
    case 'chiuso': return 'Allarme disinserito · tutto chiuso';
    case 'attesa': return 'Allarme · prima lettura in corso';
    default: return 'Allarme non raggiungibile ora';
  }
}
const AL_CLS = { in_corso: 'hot', inserito: 'arm', memoria: 'mem', non_raggiungibile: 'off' };
function rigaAllarme() {
  if (!alPronta()) return '';
  const r = AL.riassunto;
  return `<button class="am ${AL_CLS[r.livello] || ''}" data-a="tab" data-t="allarme">${I(r.livello === 'in_corso' || r.livello === 'memoria' ? IC.warn : IC.tAllarme)}<span>${esc(alTesto(r))}</span><span class="ch">${I(IC.chev)}</span></button>`;
}

const alTesta = () => alRagg()
  ? `<div class="top"><i></i>Centrale collegata${AL.letta_il ? ` · letta alle ${hm(AL.letta_il)}` : ''}${AL.inLettura ? '<span>lettura…</span>' : ''}</div>`
  : `<div class="top"><i class="w"></i>Centrale non raggiungibile ora</div>`;
// Pulsante del settore: chiama il comando. Nel mock va alla centrale simulata; sulla centrale vera è finto (AL.comandi «prova»): cambia solo quello che mostra l'app.
function alBottone(s) {
  const t = s.inserito ? 'Disinserisci' : 'Inserisci';
  if (!s.inserito && !s.pronto) return `<button class="cta dis" disabled aria-disabled="true">${t}<small>zone aperte</small></button>`;
  return `<button class="cta${s.inserito ? ' g' : ''}" data-a="alComando" data-o="${s.inserito ? 'dis' : 'ins'}" data-n="${s.n}"${AL_CMD ? ' disabled' : ''}>${t}</button>`;
}
function alSettore(s, vecchio) {
  const modo = { totale: 'Inserito', parziale: 'Inserito parziale', notte: 'Inserito notte', inserito: 'Inserito' }[s.modo];
  const sub = s.allarme ? `${s.incendio ? 'Allarme incendio' : 'Allarme in corso'}${s.allarmeDalle ? ' · dalle ' + hm(s.allarmeDalle) : ''}`
    : s.inserito ? (s.uscita ? 'Si sta inserendo · tempo di uscita' : s.ingresso ? 'Tempo di ingresso: va disinserito' : `${modo}${s.dalle && !s.prova ? ' dalle ' + hm(s.dalle) : ''}`)
      : `Disinserito · ${s.pronto ? 'pronto' : 'non si può inserire'}`;
  const tags = vecchio ? '' : s.allarme && s.zoneAllarme.length ? s.zoneAllarme.map(z => `<span class="tg">${esc(z.nome)}${z.dalle ? ' · da ' + faTempo(z.dalle).replace(' fa', '') : ''}</span>`).join('')
    : s.aperte ? `<span class="tg w">${nZone(s.aperte, 'aperta')}</span>` : s.apertaSenzaStato ? '<span class="tg w">Una zona aperta</span>'
      : s.senzaStato && s.pronto && !s.inserito ? '<span class="tg">Tutte chiuse</span>' : s.chiuse ? `<span class="tg">${nZone(s.chiuse, 'chiusa')}</span>` : '';
  const cls = vecchio ? 'vec' : s.allarme ? 'hot' : s.inserito ? 'arm' : '';
  const prova = s.prova && !vecchio ? '<span class="tg w">Prova: la centrale non è cambiata</span>' : '';
  return `<div class="al ${cls}"><div class="t"><span class="ico">${I(s.allarme ? IC.warn : IC.tAllarme)}</span><span class="g"><b>${esc(s.nome)}</b><span class="s">${esc(sub)}</span></span></div>
    ${tags || prova ? `<div class="tags">${prova}${tags}</div>` : ''}
    ${vecchio ? '' : `<div class="btns">${alBottone(s)}</div>`}</div>`;
}
function alSubZona(z) {
  const t = z.stato === 'aperta' ? (z.dalle ? `dalle ${hm(z.dalle)}` : 'aperta') : z.stato === 'allarme' ? (z.dalle ? `alle ${hm(z.dalle)}` : 'in allarme')
    : z.stato === 'manomessa' ? 'manomissione segnalata' : z.stato === 'guasto' ? 'guasto segnalato dalla centrale' : z.stato === 'batteria' ? 'sensore da sostituire'
      : z.stato === 'esclusa' ? (z.prova ? 'esclusa per prova, la centrale non è cambiata' : 'non controllata') : z.stato === 'memoria' ? (z.memoriaDalle ? `scattata ${quando(z.memoriaDalle)}, poi richiusa` : 'scattata, poi richiusa') : 'chiusa';
  return [t, z.stanza].filter(Boolean).join(' · ');
}
// Nel mock: Escludi su una zona aperta, Includi su una esclusa, solo a settore disinserito (centrale finta).
const alEscludi = (z) => { const s = AL.settori.find(x => x.n === z.settore);
  if (!s || s.inserito || s.vecchio || !['aperta', 'esclusa'].includes(z.stato)) return '';
  return `<button class="cta g" data-a="alComando" data-o="${z.stato === 'aperta' ? 'esc' : 'inc'}" data-z="${z.n}"${AL_CMD ? ' disabled' : ''}>${z.stato === 'aperta' ? 'Escludi' : 'Includi'}</button>`; };
const alZona = (z) => { const [tag, c] = AL_ZONA[z.stato];
  return `<div class="zn ${z.stato}"><span class="zi">${I(['allarme', 'manomessa'].includes(z.stato) ? IC.warn : IC.tAllarme)}</span><span class="g"><b>${esc(z.nome)}</b><span class="s">${esc(alSubZona(z))}</span></span>${alEscludi(z)}<span class="tg ${c}">${tag}</span></div>`; };
// Zone di cui la centrale non manda lo stato: si dice quello che sa il settore (pronto = tutte chiuse).
function alZonaSenza(z, s) {
  const [tag, c, sub] = !s || s.inserito ? ['Senza stato', '', 'stato non disponibile'] : s.pronto ? ['Chiusa', 'k', 'il settore è pronto']
    : s.apertaSenzaStato ? ['Da controllare', 'w', 'una zona del settore è aperta'] : ['Senza stato', '', 'stato non disponibile'];
  return `<div class="zn ${c === 'w' ? 'aperta' : 'chiusa'}"><span class="zi">${I(IC.tAllarme)}</span><span class="g"><b>${esc(z.nome)}</b><span class="s">${esc([sub, z.stanza].filter(Boolean).join(' · '))}</span></span><span class="tg ${c}">${tag}</span></div>`;
}
function alGruppo(chiave, nome, zz, s) {
  if (!zz.length) return '';
  // Zone senza stato: con il settore pronto (e disinserito) sono chiuse, quindi vanno nell'elenco chiuso insieme alle altre.
  const tutte = zz, senzaChiuse = !!(s?.pronto && !s.inserito);
  const senza = senzaChiuse ? [] : zz.filter(z => z.stato === 'senza_stato'); zz = zz.filter(z => z.stato !== 'senza_stato');
  const att = zz.filter(z => z.stato !== 'chiusa').sort((a, b) => AL_ORD.indexOf(a.stato) - AL_ORD.indexOf(b.stato)), aperto = AL_APRI.has(chiave);
  const ch = tutte.filter(z => z.stato === 'chiusa' || (senzaChiuse && z.stato === 'senza_stato')).sort((a, b) => a.n - b.n);
  const zonaChiusa = (z) => (z.stato === 'senza_stato' ? alZonaSenza(z, s) : alZona(z));
  const conta = {}; att.forEach(z => { conta[z.stato] = (conta[z.stato] || 0) + 1; });
  const parti = Object.entries(conta).map(([k, n]) => `${n} ${AL_ZONA[k][0].toLowerCase()}`);
  if (s?.apertaSenzaStato) parti.unshift('una aperta, non si sa quale');
  const rias = parti.length ? parti.join(' · ') : senza.length && !(s?.pronto && !s.inserito) ? 'stato solo del settore' : 'tutte chiuse';
  return `<div class="sect">${esc(nome)}<span>${esc(rias)}</span></div><div class="lst">${att.map(alZona).join('')}${senza.map(z => alZonaSenza(z, s)).join('')}
    ${ch.length ? `<button class="clz" data-a="alApri" data-k="${esc(chiave)}" aria-expanded="${aperto}">${I(IC.check)}${nZone(ch.length, 'chiusa')}<span class="ch${aperto ? ' su' : ''}">${I(IC.chev)}</span></button>${aperto ? ch.map(zonaChiusa).join('') : ''}` : ''}</div>`;
}
function vAllarme() {
  if (!integr().allarme) return `<div class="h1">Allarme</div><div class="panel"><div class="st"><span class="ic">${I(IC.tAllarme)}</span><div><b>Integrazione allarme spenta</b><span>Si attiva in Sistema → Integrazione allarme.</span></div></div></div>`;
  if (!AL) return '<div class="h1">Allarme</div><div class="note">Caricamento…</div>';
  if (!AL.accesso.configurato) return `<div class="cs"><div class="h1">Allarme</div><div class="panel"><div class="st"><span class="ic">${I(IC.tAllarme)}</span><div><b>Centrale da collegare</b><span>Inserisci indirizzo e PIN della centrale in Sistema → Integrazione allarme.</span></div></div>${ME?.tipo === 'principale' ? '<button class="cta" data-a="alConf">Vai a Integrazione allarme</button>' : ''}</div></div>`;
  const r = AL.riassunto, ragg = alRagg(), t = AL.tentativo;
  if (!ragg) {
    const pin = t?.errore === 'pin' || AL.accesso.esito === 'pin';
    return `<div class="cs alm">${alTesta()}<div class="h1">Allarme</div>
    <div class="al off"><div class="t"><span class="ico">${I(IC.tAllarme)}</span><span class="g"><b>Allarme non raggiungibile ora</b><span class="s">${esc(AL_PERCHE[pin ? 'pin' : t?.errore] || AL_PERCHE.rete)}</span></span></div></div>
    <div class="panel"><b class="pt">Cosa succede</b><p class="note">${pin ? 'La centrale non accetta il PIN salvato: le letture sono sospese per non bloccare l\'utente. Inserisci il PIN giusto in Sistema → Integrazione allarme.'
      : 'La centrale accetta un solo collegamento alla volta. Quando apri l\'app Bentel, Smart Clima non riesce a leggerla per qualche minuto: è normale. Riprovo da sola ogni minuto.'}</p>
    ${pin ? (ME?.tipo === 'principale' ? '<button class="cta" data-a="alConf">Vai a Integrazione allarme</button>' : '') : `<button class="cta${AL.inLettura ? ' off' : ''}" data-a="alRiprova">${AL.inLettura ? 'Lettura in corso…' : 'Riprova adesso'}</button>`}</div>
    ${AL.letta_il ? `<div class="sect">Ultimo stato noto<span>${hm(AL.letta_il)} · ${faTempo(AL.letta_il)}</span></div>${AL.settori.map(s => alSettore(s, true)).join('')}
    <p class="note">I valori sono grigi perché non sono aggiornati. Le zone restano nascoste finché non torna il collegamento.</p>` : ''}</div>`;
  }
  if (r.livello === 'attesa') return `<div class="cs alm">${alTesta()}<div class="h1">Allarme</div><div class="note">Prima lettura della centrale in corso…</div></div>`;
  const m = AL.memoria;
  const mem = m.daVedere ? `<div class="al mem"><div class="t"><span class="ico">${I(IC.warn)}</span><span class="g"><b>Allarme in memoria</b><span class="s">${m.dalle ? quando(m.dalle) + ' · ' : ''}da vedere</span></span></div>
    ${m.zone.length ? `<div class="mz"><b>Cosa è scattato</b>${m.zone.map(z => `<div><span>${esc(z.nome)}</span><small>${z.dalle ? quando(z.dalle) : ''}</small></div>`).join('')}</div>` : ''}
    <button class="cta g" data-a="alVisto">Segna come visto</button><p class="note">Toglie l'avviso solo nell'app. La memoria della centrale si cancella dalla tastiera.</p></div>` : '';
  const gruppi = AL.settori.map(s => alGruppo('s' + s.n, s.nome, AL.zone.filter(z => z.settore === s.n), s.vecchio ? null : s)).join('') + alGruppo('altre', 'Altre zone', AL.zone.filter(z => !AL.settori.some(s => s.n === z.settore)));
  // Con più centrali, una non letta: i suoi settori restano all'ultimo stato noto, in grigio.
  const nonLette = (AL.accessi || []).length > 1 ? AL.accessi.filter(a => !a.aggiornata) : [];
  const avvisi = nonLette.map(a => `<div class="al off"><div class="t"><span class="ico">${I(IC.warn)}</span><span class="g"><b>${esc(a.nome)} non letta ora</b><span class="s">${esc(a.esito === 'pin' ? AL_PERCHE.pin : AL_PERCHE[a.tentativo?.errore] || AL_PERCHE.rete)}${a.letta_il ? ' · i suoi settori sono fermi alle ' + hm(a.letta_il) : ''}</span></span></div></div>`).join('');
  return `<div class="cs alm">${alTesta()}<div class="h1">Allarme</div>
  ${avvisi}${mem}${AL.settori.map(s => alSettore(s, s.vecchio)).join('')}${gruppi}
  ${AL.zone.some(z => z.stato === 'senza_stato') ? '<p class="note">Per le zone oltre la 16 la centrale manda solo il nome: lo stato si ricava dal settore (pronto vuol dire tutte chiuse).</p>' : ''}
  ${AL.senzaNome ? `<div class="clz fz">${I(IC.minus)}${AL.senzaNome === 1 ? '1 ingresso senza nome, non usato' : `${AL.senzaNome} ingressi senza nome, non usati`}</div>` : ''}
  ${AL.problemi.length ? `<div class="panel prb"><b class="pt">Problemi della centrale</b>${AL.problemi.map(p => `<div class="pr">${I(IC.warn)}<div>${esc(p.testo)}<small>${p.dalle ? `dalle ${hm(p.dalle)} · ` : ''}segnalato dalla centrale</small></div></div>`).join('')}</div>` : ''}
  <p class="note">${AL.simulata ? 'Centrale simulata (mock): i comandi non vanno all\'impianto.' : 'Comandi di prova: Inserisci, Disinserisci, Escludi e Includi non arrivano alla centrale, cambiano solo quello che mostra l\'app (fino al riavvio). Per inserire davvero usa la tastiera o l\'app Bentel.'}</p></div>`;
}

// ---- Configurazione → Zone antifurto: nome e stanza di ogni zona (il nome vuoto usa quello della centrale)
function vAlZone() {
  if (!AL_ZC) return wh('Zone antifurto', '') + '<div class="note">Caricamento…</div>';
  if (!AL_ZC.length) return `<div class="cs">${wh('Zone antifurto', '')}<div class="panel"><div class="st"><span class="ic">${I(IC.tAllarme)}</span><div><b>Nessuna zona letta</b><span>Le zone compaiono dopo la prima lettura della centrale.</span></div></div></div></div>`;
  const amb = (id) => CFG.gruppi.find(g => String(g.id) === String(id))?.nome;
  return `<div class="cs">${wh('Zone antifurto', nZone(AL_ZC.length))}<p class="note" style="margin:0 4px 10px">Il nome vuoto usa quello scritto nella centrale. La stanza collega la zona a un ambiente del clima.</p>
  ${AL_ZC.map(z => `<div class="cr${z.nome || z.nomeCentrale ? '' : ' nn'}"><button class="rv" data-a="alZona" data-n="${z.n}"><span class="ic">${I(IC.tAllarme)}</span><span class="g"><b>${esc(z.nome || z.nomeCentrale || 'Senza nome')}</b><span class="s">${esc([`Ingresso ${z.n}`, z.nome && z.nomeCentrale && z.nome !== z.nomeCentrale ? `in centrale «${z.nomeCentrale}»` : '', amb(z.ambiente_id) || 'Nessuna stanza'].filter(Boolean).join(' · '))}</span></span></button><span class="ed">${I(IC.edit)}</span></div>`).join('')}</div>`;
}
function foglioAlZona() {
  const z = AL_ZC?.find(x => x.n === SHEET.n), f = S.az; if (!z) return `${testaFoglio('Zona')}<p>Zona non trovata.</p></div>`;
  const amb = [['', 'Nessuna'], ...CFG.gruppi.map(a => [String(a.id), a.nome])];
  return `${testaFoglio(z.nome || z.nomeCentrale || `Ingresso ${z.n}`)}<div class="cs">
  <p>Ingresso ${z.n}${z.nomeCentrale ? ` · in centrale «${esc(z.nomeCentrale)}»` : ''}</p>
  <label class="fld"><small>Nome nell'app</small><input data-m="az.nome" value="${esc(f.nome)}" placeholder="${esc(z.nomeCentrale || 'Es. Finestra cucina')}" maxlength="40"></label>
  <div class="lb">Stanza del clima</div><div class="zs">${amb.map(([k, l]) => `<button class="${String(f.ambiente) === k ? 'on' : ''}" data-a="alAmb" data-v="${esc(k)}">${esc(l)}</button>`).join('')}</div>
  <button class="cta" data-a="alSalvaZona">Salva</button></div></div>`;
}

// ---- Sistema → Integrazione allarme (solo PIN principale). Più centrali (es. un codice per area): si leggono una dopo
// l'altra e si vedono insieme. Il PIN non torna mai indietro.
function alStatoAcc(a) {
  if (a.esito === 'pin') return ['dg', IC.warn, 'PIN rifiutato · letture sospese'];
  if (a.tentativo && !a.tentativo.ok) return ['dg', IC.warn, `${AL_PERCHE[a.tentativo.errore] || AL_PERCHE.rete} · ultimo tentativo ${hm(a.tentativo.il)}`];
  if (!a.letta_il) return ['', IC.tAllarme, 'In attesa della prima lettura'];
  return ['okc', IC.check, `Letta ${quando(a.letta_il)}${a.settori ? ` · ${a.settori === 1 ? '1 settore' : a.settori + ' settori'}` : ''}`];
}
function vAli() {
  if (!AL) return tit('Integrazione allarme') + '<div class="note">Caricamento…</div>';
  const L = AL.accessi || [], f = S.ak;
  if (f) {
    const a = L.find(x => x.id === f.id), mod = !!a;
    return `<div class="cs">${tit(mod ? a.nome : 'Aggiungi centrale')}<div class="panel">
    <label class="fld"><small>Nome nell'app</small><input data-m="ak.nome" value="${esc(f.nome)}" maxlength="30" autocomplete="off" placeholder="Es. Appartamento ospiti"></label>
    <label class="fld"><small>Indirizzo della centrale</small><input data-m="ak.host" value="${esc(f.host)}" autocomplete="off" spellcheck="false" autocapitalize="off" inputmode="url" placeholder="Es. 192.168.1.50"></label>
    <label class="fld"><small>Porta</small><input data-m="ak.porta" value="${esc(f.porta)}" inputmode="numeric" autocomplete="off" placeholder="3064"></label>
    <label class="fld"><small>PIN utente</small><input data-m="ak.pin" value="${esc(f.pin)}" type="password" inputmode="numeric" autocomplete="off" data-1p-ignore data-lpignore="true" placeholder="${mod && a.esito !== 'pin' ? 'Lascia vuoto per tenere quello salvato' : '4–6 cifre'}"></label>
    <button class="cta${f.invio ? ' off' : ''}" data-a="alSalvaAcc">${f.invio ? 'Verifica in corso…' : 'Verifica e salva'}</button>${L.length ? '<button class="cta g" data-a="alAnnulla">Annulla</button>' : ''}
    ${mod ? '<button class="cta bad" data-a="alTogli">Togli questa centrale</button>' : ''}</div>
    <p class="note">${mod ? 'Per un\'altra area della stessa centrale aggiungi una centrale con lo stesso indirizzo e il PIN di quell\'area.' : 'Stesso indirizzo e un altro PIN se nessun codice vede tutte le aree: l\'app le legge una dopo l\'altra e le mostra insieme.'}</p></div>`;
  }
  const t = AL.tentativo;
  const info = [AL.centrale?.modello, AL.centrale?.firmware ? 'firmware ' + AL.centrale.firmware : '', AL.settori.length ? `${AL.settori.length} settori · ${AL.totaleZone} zone` : ''].filter(Boolean).join(' · ');
  const righe = L.map(a => { const [c, ic, sub] = alStatoAcc(a);
    return `<button class="li" data-a="alAcc" data-id="${a.id}"><span class="ic ${c}">${I(ic)}</span><span class="m"><b>${esc(a.nome)}</b><span>${esc(a.host)} · ${esc(sub)}</span></span><span class="ch">${I(IC.chev)}</span></button>`; }).join('');
  const azione = t && !t.ok
    ? `<button class="cta g${AL.inLettura ? ' off' : ''}" data-a="alRiprova">${AL.inLettura ? 'Lettura…' : 'Riprova'}</button>`
    : `<button class="cta g${AL.inLettura ? ' off' : ''}" data-a="alVerifica">${AL.inLettura ? 'Verifica…' : 'Verifica'}</button>`;
  return `<div class="cs">${tit('Integrazione allarme')}
  <div class="panel"><div class="row0"><div><b>Abilita integrazione allarme</b><span>Mostra settori, zone e problemi della centrale. In sola lettura.</span></div><button class="sw ${AL.attiva ? 'on' : ''}" data-a="alAttiva" role="switch" aria-checked="${AL.attiva}" aria-label="Integrazione allarme"></button></div></div>
  <div class="lb">Centrali Bentel Absoluta</div>
  ${L.length ? `<div class="panel ls">${righe}</div>` : ''}
  <div class="dub">${L.length && !L.every(a => a.esito === 'pin') ? azione : ''}<button class="cta${L.length ? ' g' : ''}" data-a="alNuova">Aggiungi centrale</button></div>
  ${info ? `<p class="note">${esc(info)}</p>` : ''}
  <p class="note">Il PIN resta sul server dell'impianto e dopo il salvataggio non viene più mostrato. Usa un utente della centrale con meno permessi possibili: l'app legge soltanto.</p>
  ${L.length ? '<p class="note">Nomi e stanze delle zone si cambiano in Configurazione → Zone antifurto.</p>' : ''}</div>`;
}

Object.assign(ACT, {
  alApri(d) { AL_APRI.has(d.k) ? AL_APRI.delete(d.k) : AL_APRI.add(d.k); render(); },
  // Conferma, poi il comando al server (/api/allarme/comando/<tipo>): nel mock va alla centrale simulata, sulla vera è di prova.
  alComando(d) {
    if (!AL?.comandi || AL_CMD) return;
    const nota = AL.comandi === 'prova' ? ' Prova: non arriva alla centrale, cambia solo l\'app.' : '';
    const s = AL.settori.find(x => x.n === Number(d.n)), z = AL.zone.find(x => x.n === Number(d.z));
    const [titolo, testo, ok, tipo, fatto] = {
      ins: [`Inserire ${s?.nome}?`, 'Il settore viene inserito.', 'Inserisci', 'inserisci', `${s?.nome} inserito`],
      dis: [`Disinserire ${s?.nome}?`, 'Il settore viene disinserito.', 'Disinserisci', 'disinserisci', `${s?.nome} disinserito`],
      esc: [`Escludere ${z?.nome}?`, 'La zona non viene controllata finché non la includi di nuovo.', 'Escludi', 'escludi', `${z?.nome} esclusa`],
      inc: [`Includere ${z?.nome}?`, 'La zona torna controllata.', 'Includi', 'includi', `${z?.nome} inclusa`],
    }[d.o] || [];
    if (!titolo || (!s && !z)) return;
    conferma(testo + nota, async () => {
      if (AL_CMD) return; AL_CMD = true; render();
      try { AL = await api('/api/allarme/comando/' + tipo, 'POST', z ? { zona: z.n } : { settore: s.n }); toast(fatto, 'ok', AL.comandi === 'prova' ? 'Prova: nessun comando inviato alla centrale' : 'Centrale simulata: nessun comando all\'impianto'); }
      catch (e) { toast(e.message, 'err'); await caricaAllarme(); }
      AL_CMD = false; render();
    }, { titolo, ok });
  },
  alConf() { TAB = 'sistema'; SUB = { k: 'ali' }; S.ak = null; scrollTo(0, 0); caricaAllarme(); render(); },
  alZone() { TAB = 'ambienti'; SUB = { k: 'alz', da: null }; scrollTo(0, 0); caricaZoneAllarme(); render(); },
  alZona(d) { const z = AL_ZC?.find(x => x.n === Number(d.n)); if (!z) return; S.az = { n: z.n, nome: z.nome || '', ambiente: z.ambiente_id ?? '' }; SHEET = { k: 'alZona', n: z.n }; render(); },
  alAmb(d) { S.az.ambiente = d.v; render(); },
  async alSalvaZona() {
    const f = S.az;
    try { AL_ZC = (await api('/api/allarme/zone/' + f.n, 'PUT', { nome: f.nome, ambiente_id: f.ambiente === '' ? null : f.ambiente })).zone; SHEET = null; toast('Zona salvata'); } catch (e) { toast(e.message, 'err'); }
    render(); caricaAllarme();
  },
  async alRiprova() {
    if (AL?.inLettura) return; if (AL) AL.inLettura = true; render();
    try { AL = await api('/api/allarme/leggi', 'POST', {}); if (AL.tentativo && !AL.tentativo.ok) toast('Centrale ancora non raggiungibile', 'warn', AL_PERCHE[AL.tentativo.errore] || ''); } catch (e) { toast(e.message, 'err'); await caricaAllarme(); }
    render();
  },
  async alVerifica() {
    if (AL?.inLettura) return; AL.inLettura = true; render();
    try { AL = await api('/api/allarme/leggi', 'POST', { nomi: true }); toast(AL.tentativo?.ok ? 'Centrale letta, nomi aggiornati' : 'Centrale non raggiungibile', AL.tentativo?.ok ? 'ok' : 'warn'); } catch (e) { toast(e.message, 'err'); await caricaAllarme(); }
    render();
  },
  async alVisto() { try { AL = await api('/api/allarme/visto', 'POST'); } catch (e) { toast(e.message, 'err'); } render(); },
  async alAttiva() {
    try { AL = await api('/api/allarme/integrazione', 'PUT', { attiva: !AL.attiva }); const c = await api('/api/config'); usaNomi(c.nomi); CFG = c; } catch (e) { toast(e.message, 'err'); }
    render();
  },
  alNuova() { S.ak = { id: null, nome: '', host: AL.accessi?.[0]?.host || '', porta: '', pin: '', invio: false }; scrollTo(0, 0); render(); },
  alAcc(d) { const a = AL.accessi?.find(x => x.id === Number(d.id)); if (!a) return; S.ak = { id: a.id, nome: a.nomeScelto || '', host: a.host, porta: String(a.porta || ''), pin: '', invio: false }; scrollTo(0, 0); render(); },
  alAnnulla() { S.ak = null; render(); },
  alTogli() {
    const a = AL.accessi?.find(x => x.id === S.ak?.id); if (!a) return;
    conferma(`L'app smette di leggere «${a.nome}». Le altre centrali restano. La centrale non viene toccata.`, async () => {
      try { AL = await api('/api/allarme/accesso/' + a.id, 'DELETE'); S.ak = null; toast('Centrale tolta'); } catch (e) { toast(e.message, 'err'); }
      render();
    }, { titolo: 'Togliere la centrale?', ok: 'Togli', pericolo: true });
  },
  async alSalvaAcc() {
    const f = S.ak; if (f.invio) return;
    if (!f.host.trim()) return toast('Scrivi l\'indirizzo della centrale', 'warn');
    f.invio = true; render();
    try {
      AL = await api('/api/allarme/accesso', 'POST', { id: f.id, nome: f.nome, host: f.host, porta: f.porta || null, pin: f.pin });
      S.ak = null;
      const a = f.id != null ? AL.accessi.find(x => x.id === f.id) : AL.accessi.at(-1);
      if (a?.esito === 'pin') toast('PIN rifiutato dalla centrale', 'err', 'Controlla le cifre prima di riprovare');
      else if (a?.tentativo?.ok) toast(`${a.nome} collegata`, 'ok', `${a.settori === 1 ? '1 settore' : a.settori + ' settori'} · ${AL.totaleZone} zone in tutto`);
      else if (a?.tentativo) toast('Dati salvati, ma la centrale non risponde', 'warn', AL_PERCHE[a.tentativo.errore] || '');
      else toast('Dati salvati');
    } catch (e) { f.invio = false; toast(e.message, 'err'); }
    render();
  },
});

// ---- Sistema → Fotovoltaico (solo PIN principale): collegamento a FusionSolar, sola lettura. Stati dalle tavole A-Fotovoltaico.
// La password non torna mai dal server: dopo il salvataggio si vede solo «salvata» e si può cambiare.
let FVI = null, WXI = null;   // WXI: interruttore del meteo
async function caricaFvi() {
  const [f, m] = await Promise.allSettled([api('/api/fotovoltaico/config'), api('/api/meteo/config')]);
  if (f.status === 'fulfilled') FVI = f.value;
  if (m.status === 'fulfilled') WXI = m.value;
  rerender();
}
function fvVoce() {
  if (!FVI) return '…';
  const s = FVI.stato;
  return s === 'spento' || s === 'da-compilare' ? 'Non collegato' : s === 'rifiutata' ? 'Password rifiutata'
    : s === 'irraggiungibile' ? `Huawei non risponde${FVI.dal ? ' dalle ' + hm(FVI.dal) : ''}` : s === 'limite' ? 'Troppe richieste'
      : FVI.ultimo ? `Collegato · ultimo dato ${hm(FVI.ultimo)}` : 'Collegato';
}
const fvSalvata = () => FVI?.conto.password && !S.fk?.cambia;
const fvPronta = () => !!(S.fk?.utente.trim() && (S.fk.password || fvSalvata()));
// Mentre si scrive non si ridisegna (si perderebbe il fuoco): si aggiorna solo il pulsante e si toglie l'esito della prova.
function fvModifica() {
  if (S.fk.trovato) { S.fk.trovato = null; return rerender(); }
  document.querySelector('[data-a="fvProva"]')?.classList.toggle('off', !fvPronta() || S.fk.invio);
}
function fvStato() {
  const ult = FVI.ultimo ? `Ultimo dato ${hm(FVI.ultimo)}.` : '';
  const c = (ic, cls, t, sub) => `<div class="st0"><span class="ic ${cls}">${I(ic)}</span><div><b>${t}</b><span>${sub}</span></div></div>`;
  switch (FVI.stato) {
    case 'da-compilare': return c(IC.cloud, '', 'Non collegato', 'Compila i campi e prova il collegamento.');
    case 'rifiutata': return c(IC.warn, 'dg', 'Password rifiutata', 'Huawei non accetta utente o password. Tocca «Cambia» e riscrivila, oppure chiedila all\'installatore.');
    case 'limite': return c(IC.warn, 'wn', 'Troppe richieste', `Huawei limita le letture. Riprova tra qualche minuto. ${ult}`);
    case 'irraggiungibile': return c(IC.warn, 'wn', 'Huawei non raggiungibile', `Il server ${esc(new URL(FVI.server).hostname.split('.')[0])} non risponde. ${ult}`);
    case 'vecchio': return c(IC.warn, 'wn', 'Dati in ritardo', `Da ${Math.round((Date.now() - FVI.ultimo) / 60e3)} minuti FusionSolar non manda dati nuovi. ${ult}`);
    case 'in-attesa': return c(IC.cloud, 'okc', 'Collegato', 'In attesa del primo dato.');
    default: return c(IC.check, 'okc', 'Collegato', ult ? ult.slice(0, -1) : '');
  }
}
function vFvi() {
  if (!FVI) return tit('Fotovoltaico') + '<div class="note">Caricamento…</div>';
  const f = S.fk || (S.fk = { utente: FVI.conto.utente, password: '', server: FVI.conto.server, cambia: false, av: false, invio: false, trovato: null });
  const sw = `<div class="panel"><div class="row0"><div><b>Fotovoltaico</b><span>Produzione e consumi letti da FusionSolar</span></div><button class="sw ${FVI.attiva ? 'on' : ''}" data-a="fvAttiva" role="switch" aria-checked="${FVI.attiva}" aria-label="Fotovoltaico"></button></div></div>`;
  if (!FVI.attiva) return `<div class="cs">${tit('Fotovoltaico')}${sw}</div>`;
  const rif = FVI.stato === 'rifiutata', ok = !rif && FVI.conto.password && !f.cambia;
  const pw = fvSalvata()
    ? `<div class="fld${rif ? ' err' : ''}"><small>Password</small><div class="row0"><input value="•••••  (salvata)" disabled><button class="mini" data-a="fvCambia">Cambia</button></div></div>`
    : `<label class="fld${rif ? ' err' : ''}"><small>Password</small><input data-m="fk.password" value="${esc(f.password)}" type="password" autocomplete="off" data-1p-ignore data-lpignore="true" spellcheck="false" placeholder="Password dell'utente API"></label>`;
  const t = f.trovato;
  return `<div class="cs">${tit('Fotovoltaico')}${sw}
  <div class="lb">Collegamento</div>
  <label class="fld"><small>Utente API</small><input data-m="fk.utente" value="${esc(f.utente)}" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="es. utente_api"></label>
  <p class="note" style="margin:-4px 4px 10px">Il nome creato dall'installatore.</p>
  ${pw}
  <button class="adv${f.av ? ' open' : ''}" data-a="fvAv" aria-expanded="${f.av}">${I(IC.chev)}Avanzate</button>
  ${f.av ? `<label class="fld" style="margin-top:10px"><small>Server</small><input data-m="fk.server" value="${esc(f.server)}" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="https://eu5.fusionsolar.huawei.com"></label>` : ''}
  <button class="cta${ok && !t ? ' g' : ''}${!fvPronta() || f.invio ? ' off' : ''}" data-a="fvProva">${f.invio ? 'Prova in corso…' : 'Prova collegamento'}</button>
  ${t ? `<div class="lb">${I(IC.check)} Trovato</div><div class="panel">
    <div class="row0"><span>Impianto</span><b>${esc(t.nome)}</b></div>
    <div class="row0" style="margin-top:8px"><span>Inverter</span><b>${esc(t.inverter || '—')}</b></div>
    <div class="row0" style="margin-top:8px"><span>Contatore</span><b>${t.contatore ? '✓ presente' : 'non trovato'}</b></div>
    <button class="cta${f.invio ? ' off' : ''}" data-a="fvSalva">Salva</button></div>` : ''}
  <div class="lb">Stato</div><div class="panel">${fvStato()}</div>
  ${WXI && FVI.conto.password ? `<div class="lb">Meteo</div><div class="panel"><div class="row0"><div><b>Meteo in Home</b><span>${WXI.posizione ? 'Previsioni per il luogo dell\'impianto, sotto il grafico di oggi' : 'Serve la posizione dell\'impianto: arriva con il primo collegamento riuscito'}</span></div>
    <button class="sw ${WXI.attivo ? 'on' : ''}" data-a="wxAttivo" role="switch" aria-checked="${WXI.attivo}" aria-label="Meteo in Home"></button></div></div>` : ''}
  <p class="note">Solo letture: l'app non comanda l'inverter. La password resta cifrata sul server dell'app e non viene più mostrata.</p></div>`;
}
Object.assign(ACT, {
  async fvAttiva() {
    try { FVI = await api('/api/fotovoltaico/integrazione', 'PUT', { attiva: !FVI.attiva }); const c = await api('/api/config'); usaNomi(c.nomi); CFG = c; } catch (e) { toast(e.message, 'err'); }
    render();
  },
  async wxAttivo() {
    try { WXI = await api('/api/meteo/config', 'PUT', { attivo: !WXI.attivo }); if (!WXI.attivo) WX.d = null; FVH.da = 0; } catch (e) { toast(e.message, 'err'); }
    render();
  },
  fvCambia() { S.fk.cambia = true; S.fk.password = ''; S.fk.trovato = null; render(); },
  fvAv() { S.fk.av = !S.fk.av; render(); },
  async fvProva() {
    const f = S.fk; if (f.invio || !fvPronta()) return;
    f.invio = true; f.trovato = null; render();
    try { f.trovato = (await api('/api/fotovoltaico/prova', 'POST', { utente: f.utente, password: f.password, server: f.server })).impianto; }
    catch (e) { toast(e.message, 'err'); }
    f.invio = false; render();
  },
  async fvSalva() {
    const f = S.fk; if (f.invio) return;
    f.invio = true; render();
    try { FVI = await api('/api/fotovoltaico/config', 'PUT', { utente: f.utente, password: f.password, server: f.server }); S.fk = null; const c = await api('/api/config'); usaNomi(c.nomi); CFG = c; toast('Fotovoltaico collegato', 'ok', 'Il primo dato arriva entro qualche minuto'); }
    catch (e) { f.invio = false; toast(e.message, 'err'); }
    render();
  },
});

// ===== FOTOVOLTAICO (sezione): totali di oggi e del mese, Giorno · Mese · Anno con frecce, Resa e Consumo, curva del
// giorno (grafico condiviso, in kW) o barre per giorno / mese, ultimi 7 giorni. Mai dati inventati: un periodo senza
// dati si dice, un buco nella curva resta buco e sotto si scrive quando mancano le letture.
const FV = { vista: 'giorno', data: null, sel: null, rie: null, d: null, carica: false, err: null };
let FVN = 0;
const fvOggi = () => ymd(new Date());
const fvDef = (v) => v === 'giorno' ? fvOggi() : v === 'mese' ? fvOggi().slice(0, 7) : fvOggi().slice(0, 4);
async function caricaFv(tutto) {
  if (!integr().fotovoltaico) return;
  if (!FV.data) FV.data = fvDef(FV.vista);
  const n = ++FVN, k = FV.vista + ':' + FV.data;
  // durante il caricamento la pagina tiene l'altezza di prima: accorciandosi, tornerebbe in cima
  if (FV.d?.k !== k) { document.body.style.minHeight = document.documentElement.scrollHeight + 'px'; FV.carica = true; rerender(); }
  try {
    const [r, d] = await Promise.all([tutto || !FV.rie ? api('/api/energia?vista=riepilogo') : FV.rie, api(`/api/energia?vista=${FV.vista}&data=${FV.data}`)]);
    if (n !== FVN) return;
    FV.rie = r; FV.d = { ...d, k }; FV.err = null;
  } catch (e) { if (n !== FVN) return; FV.err = e.message; }
  FV.carica = false; rerender(); document.body.style.minHeight = '';
}
// kWh con due decimali; da 1000 in su in MWh. Restituisce [numero, unità].
const fvE = (x) => x == null ? ['–', 'kWh'] : x >= 1000 ? [fmt(x / 1000, 2), 'MWh'] : [fmt(x, 2), 'kWh'];
const fvEs = (x) => fvE(x).join(' ');
const fvPc = (a, b) => a != null && b > 0 ? Math.min(100, Math.round(a / b * 100)) : 0;
// Flussi di un punto (come src/engine/energia.js): rete > 0 è energia immessa.
const fvFlussi = (fv, rete) => { if (fv == null || rete == null) return { casa: null, daFv: null }; const casa = Math.max(0, fv - rete); return { casa, daFv: Math.min(casa, Math.max(0, fv - Math.max(0, rete))) }; };
const FV_MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const FV_IC = { casa: IC.tStato, rete: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>', immessi: '<path d="M7 17L17 7M9 7h8v8"/>' };
const fvGTxt = (g) => { const [y, m, d] = g.split('-'); return `${Number(d)} ${MES[m - 1]}${y !== fvOggi().slice(0, 4) ? ' ' + y : ''}`; };
function fvEtichetta() {
  const v = FV.vista, d = FV.data;
  if (v === 'giorno') return (d === fvOggi() ? 'Oggi, ' : '') + d.split('-').reverse().join('/');
  if (v === 'mese') return FV_MESI[Number(d.slice(5)) - 1] + ' ' + d.slice(0, 4);
  return d;
}
// Periodo vicino (passo ±1); null oltre oggi o prima del primo anno con dati.
function fvVicino(passo) {
  const v = FV.vista, d = FV.data, min = FV.rie?.primoAnno || fvOggi().slice(0, 4);
  let n;
  if (v === 'giorno') { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + passo); n = ymd(x); }
  else if (v === 'mese') { const x = new Date(d + '-15T12:00'); x.setMonth(x.getMonth() + passo); n = ymd(x).slice(0, 7); }
  else n = String(Number(d) + passo);
  return n > fvDef(v) || n.slice(0, 4) < min ? null : n;
}
// Quattro valori del riquadro: prodotti, consumati, da rete, immessi.
function fvValori(t) {
  const v = (cl, ic, x, nome) => { const [n, u] = fvE(x); return `<span class="tv ${cl}"><span class="ti">${I(ic)}</span><b>${n}</b><small>${nome}</small><em>${u}</em></span>`; };
  return `<span class="tr">${v('p', IC.tFv, t?.prodotto, 'prodotti')}${v('c', FV_IC.casa, t?.consumato, 'consumati')}${v('r', FV_IC.rete, t?.comprato, 'da rete')}${v('x', FV_IC.immessi, t?.immesso, 'immessi')}</span>`;
}
// Curvetta di oggi: verde l'autoconsumo, verde chiaro l'immesso sopra, linea gialla il consumo. Interrotta dove mancano punti.
function fvCurvetta(punti, g) {
  const t0 = new Date(g + 'T00:00').getTime(), x = (ts) => ((ts - t0) / 864e5 * 100).toFixed(1);
  const pts = punti.filter(p => p[1] != null && p[2] != null), tratti = [];
  pts.forEach((p, i) => { if (!i || p[0] - pts[i - 1][0] > 15 * 60e3) tratti.push([]); tratti.at(-1).push(p); });
  const top = Math.max(0.1, ...pts.map(p => Math.max(p[1], fvFlussi(p[1], p[2]).casa))), y = (v) => (33 - v / top * 31).toFixed(1);
  const linea = (tr, f) => 'M' + tr.map(p => x(p[0]) + ',' + y(f(p))).join(' L');
  // il consumo a 5 minuti è tutto picchi (compressori che partono e si fermano): nella curvetta va la media di mezz'ora
  const liscia = (tr) => tr.map((p, i) => { const v = tr.slice(Math.max(0, i - 3), i + 3).map(q => fvFlussi(q[1], q[2]).casa); return [p[0], v.reduce((a, b) => a + b, 0) / v.length]; });
  const area = (f) => tratti.map(tr => linea(tr, f) + ` L${x(tr.at(-1)[0])},33 L${x(tr[0][0])},33 Z`).join(' ');
  return `<svg class="ek" viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true"><path d="${area(p => p[1])}" fill="var(--ex)" stroke="none"/><path d="${area(p => fvFlussi(p[1], p[2]).daFv)}" fill="var(--fv)" stroke="none"/><path d="${tratti.map(tr => linea(liscia(tr), p => p[1])).join(' ')}" fill="none" stroke="var(--use)" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}
// Barrette del mese: altezza = prodotto del giorno, in chiaro la parte immessa; giorno senza totali = trattino grigio.
function fvBarrette(m) {
  const [y, mm] = m.data.split('-').map(Number), n = new Date(y, mm, 0).getDate(), per = new Map(m.periodi.map(r => [r.periodo, r]));
  const max = Math.max(0.01, ...m.periodi.map(r => r.prodotto || 0));
  return `<span class="ek tm" aria-hidden="true">${Array.from({ length: n }, (_, i) => { const r = per.get(`${m.data}-${pad(i + 1)}`);
    return r?.prodotto != null ? `<i style="height:${Math.max(8, r.prodotto / max * 100).toFixed(0)}%"><u style="height:${r.prodotto > 0 ? (r.immesso / r.prodotto * 100).toFixed(0) : 0}%"></u></i>` : '<i class="no"></i>'; }).join('')}</span>`;
}
function fvTesta() {
  const r = FV.rie; if (!r) return '';
  const agg = r.totali?.aggiornato ? `aggiornato alle ${hm(r.totali.aggiornato)}` : 'nessun totale ancora';
  const mese = FV_MESI[Number(r.mese.data.slice(5)) - 1];
  return `<div class="fvt"><button data-a="fvVai" data-v="giorno" data-d="${r.oggi}"><span class="th"><span><strong>Oggi</strong><small>${agg}</small></span>${r.punti.length ? fvCurvetta(r.punti, r.oggi) : ''}</span>${fvValori(r.totali)}</button>
  <button data-a="fvVai" data-v="mese" data-d="${r.mese.data}"><span class="th"><span><strong>${mese}</strong><small>mese in corso</small></span>${fvBarrette(r.mese)}</span>${fvValori(r.mese.totale)}</button></div>`;
}
// Resa (autoconsumo / in rete) e Consumo (da FV / da rete) del periodo scelto.
function fvRipartizione(t) {
  if (!t || t.prodotto == null) return '<div class="cap">Totali non disponibili per questo periodo.</div>';
  const blocco = (tit, tot, a, b) => `<div class="fvs"><h2>${tit}<b>${fvE(tot)[0]} <small>${fvE(tot)[1]}</small></b></h2><div class="stk" aria-hidden="true"><i style="width:${a[2]}%;background:var(${a[3]})"></i><i style="width:${100 - a[2]}%;background:var(${b[3]})"></i></div>
    <div class="keys"><div><span><i class="dot" style="--c:var(${a[3]})"></i>${a[0]}</span><b>${fvE(a[1])[0]} <small>${fvE(a[1])[1]} · ${a[2]}%</small></b></div><div><span><i class="dot" style="--c:var(${b[3]})"></i>${b[0]}</span><b>${fvE(b[1])[0]} <small>${fvE(b[1])[1]} · ${100 - a[2]}%</small></b></div></div></div>`;
  const ps = fvPc(t.autoconsumo, t.prodotto), pc = fvPc(t.autoconsumo, t.consumato);
  return blocco('Resa', t.prodotto, ['Autoconsumo', t.autoconsumo, ps, '--fv'], ['In rete', t.immesso, 0, '--ex']) + '<div class="fvsep"></div>'
    + blocco('Consumo', t.consumato, ['Da FV', t.autoconsumo, pc, '--cfv'], ['Da rete', t.comprato, 0, '--gd']);
}
// Buchi della curva in parole: «Mancano le letture dalle 13:00 alle 16:00».
function fvBuchiTxt(b) {
  if (!b?.length) return '';
  const t = b.slice(0, 3).map(([a, z]) => `dalle ${hm(a)} alle ${hm(z)}`).join(', ') + (b.length > 3 ? ` e altri ${b.length - 3} tratti` : '');
  return `<div class="cap">Mancano le letture ${t}: lì la curva è interrotta.</div>`;
}
// Grafico del giorno: Chart.js condiviso (tocco = valori dell'istante). Mese e anno: barre (prodotto e consumo affiancati).
function fvGiorno(d) {
  if (!d.punti.length) return `<div class="panel"><div class="fvvuoto">${d.data === fvOggi() ? 'Ancora nessuna lettura oggi: la prima arriva entro qualche minuto.' : 'Curva non disponibile per questo giorno.'}</div></div>`;
  const a = d.adesso, oggi = d.data === fvOggi() && a?.ts;
  const leggi = oggi ? `<div class="fvr"><div><b>Ultimo dato, ${hm(a.ts)}</b>Prodotto ${fmt(a.fv, 2)} kW · Casa ${fmt(a.casa, 2)} kW</div></div>` : '<div class="fvr"><div><b>Tocca il grafico</b>per i valori di un\'ora</div></div>';
  return `<div class="panel">${leggi}<div class="chart fvc" id="chfv"><canvas id="chartFv"></canvas></div>
  <div class="fvl"><span><i class="dot" style="--c:var(--fv)"></i>Prodotto</span><span><i class="dot" style="--c:var(--use)"></i>Consumo casa</span><span><i class="dot" style="--c:var(--cfv)"></i>Dal FV</span></div>${fvBuchiTxt(d.buchi)}</div>`;
}
function fvVoci(d) {
  if (FV.vista === 'mese') {
    const [y, m] = d.data.split('-').map(Number), n = new Date(y, m, 0).getDate(), per = new Map(d.periodi.map(r => [r.periodo, r]));
    return Array.from({ length: n }, (_, i) => { const g = `${d.data}-${pad(i + 1)}`; return { k: g, t: String(i + 1), n: fvGTxt(g), r: per.get(g), futuro: g > fvOggi(), vai: ['giorno', g], cta: 'Apri il giorno' }; });
  }
  const per = new Map(d.periodi.map(r => [r.periodo, r]));
  return FV_MESI.map((nome, i) => { const m = `${d.data}-${pad(i + 1)}`; return { k: m, t: nome[0], n: nome + ' ' + d.data, r: per.get(m), futuro: m > fvOggi().slice(0, 7), vai: ['mese', m], cta: 'Apri il mese' }; });
}
function fvBarre(d) {
  const voci = fvVoci(d), con = voci.filter(o => o.r?.prodotto != null), mancano = voci.filter(o => !o.futuro && o.r?.prodotto == null).length;
  if (!con.length) return `<div class="panel"><div class="fvvuoto">${FV.vista === 'mese' ? 'Nessun totale giornaliero per questo mese.' : 'Nessun totale mensile per questo anno.'}</div></div>`;
  const raw = Math.max(0.01, ...con.map(o => Math.max(o.r.prodotto, o.r.consumato || 0))), pw = 10 ** Math.floor(Math.log10(raw)), mx = [1, 2, 3, 4, 5, 6, 8, 10].find(k => k * pw >= raw) * pw;
  const ax = (v) => v >= 1000 ? fmt(v / 1000, v % 1000 ? 1 : 0) + ' MWh' : (Number.isInteger(v) ? v : fmt(v, 1)) + ' kWh';
  const si = FV.sel != null && voci[FV.sel]?.r?.prodotto != null ? FV.sel : voci.indexOf(con.at(-1)), o = voci[si];
  const h = (x) => ((x || 0) / mx * 100).toFixed(1) + '%';
  const barre = voci.map((v, i) => v.r?.prodotto == null ? '<span class="fvb no"></span>' : `<button class="fvb${i === si && FV.sel != null ? ' on' : ''}" data-a="fvSel" data-i="${i}" aria-label="${v.n}: prodotto ${fvEs(v.r.prodotto)}, consumo ${fvEs(v.r.consumato)}">
    <span class="stk"><i style="height:${h(v.r.immesso)};background:var(--ex)"></i><i style="height:${h(v.r.autoconsumo)};background:var(--fv)"></i></span><span class="stk"><i style="height:${h(v.r.comprato)};background:var(--gd)"></i><i style="height:${h(v.r.autoconsumo)};background:var(--cfv)"></i></span></button>`).join('');
  const x = voci.map((v, i) => `<span>${voci.length > 13 && i % 3 ? '' : v.t}</span>`).join('');
  const manca = mancano ? `<div class="cap">${mancano === 1 ? 'Manca il totale di un ' : `Mancano i totali di ${mancano} `}${FV.vista === 'mese' ? (mancano === 1 ? 'giorno' : 'giorni') : (mancano === 1 ? 'mese' : 'mesi')}: FusionSolar non li ha dati.</div>` : '';
  return `<div class="panel"><div class="fvr"><div><b>${o.n}</b>Prodotto ${fvEs(o.r.prodotto)} · Consumo ${fvEs(o.r.consumato)}</div><button data-a="fvVai" data-v="${o.vai[0]}" data-d="${o.vai[1]}">${o.cta}</button></div>
  <div class="fvp"><div class="gl" style="top:0"></div><div class="gl" style="top:50%"></div><div class="gl" style="bottom:0"></div><span class="yl" style="top:0">${ax(mx)}</span><span class="yl" style="top:50%">${ax(mx / 2)}</span><span class="yl" style="top:100%">0</span><div class="fvbs">${barre}</div></div>
  <div class="fvx">${x}</div><div class="fvl two"><span><b>Fotovoltaico</b><em><i class="dot" style="--c:var(--fv)"></i>Autoconsumo</em><em><i class="dot" style="--c:var(--ex)"></i>In rete</em></span><span><b>Casa da</b><em><i class="dot" style="--c:var(--cfv)"></i>FV</em><em><i class="dot" style="--c:var(--gd)"></i>Rete</em></span></div>${manca}</div>`;
}
// Ultimi 7 giorni (solo nella vista giorno): due barre per giorno con i numeri dentro; tocco = apre il giorno.
function fvSette() {
  const u = FV.rie?.ultimi || [], con = u.filter(x => x.totale?.prodotto != null);
  if (!con.length) return '';
  const m7 = Math.max(0.01, ...con.map(x => Math.max(x.totale.prodotto, x.totale.consumato || 0))), w = (v) => ((v || 0) / m7 * 100).toFixed(1) + '%';
  const n = (v) => fmt(v || 0, 1), ic = (d, t) => `<svg viewBox="0 0 24 24" role="img" aria-label="${t}">${d}</svg>`;
  const righe = [...u].reverse().map(({ periodo: g, totale: t }) => t?.prodotto == null
    ? `<div class="gd no"><span class="gn">${fvGTxt(g)}</span><span class="gg"><span class="cap">Totale non disponibile</span></span></div>`
    : `<button class="gd" data-a="fvVai" data-v="giorno" data-d="${g}" aria-label="${fvGTxt(g)}: prodotto ${fvEs(t.prodotto)}, in rete ${fvEs(t.immesso)}, casa dal fotovoltaico ${fvEs(t.autoconsumo)}, casa da rete ${fvEs(t.comprato)}"><span class="gn">${fvGTxt(g)}</span><span class="gg">
      <span class="gr">${ic(IC.tFv, 'Fotovoltaico')}<span class="gt"><span class="gb" style="width:${w(t.prodotto)}"><i class="cs" style="flex-grow:${t.autoconsumo || 0}">${n(t.autoconsumo)}</i><i class="ce" style="flex-grow:${t.immesso || 0}">${n(t.immesso)}</i></span></span><span class="gv">${n(t.prodotto)}</span></span>
      <span class="gr">${ic(FV_IC.casa, 'Casa')}<span class="gt"><span class="gb" style="width:${w(t.consumato)}"><i class="co" style="flex-grow:${t.autoconsumo || 0}">${n(t.autoconsumo)}</i><i class="cg" style="flex-grow:${t.comprato || 0}">${n(t.comprato)}</i></span></span><span class="gv">${n(t.consumato)}</span></span></span></button>`).join('');
  return `<div class="lb">Ultimi 7 giorni<em>kWh · tocca un giorno</em></div><div class="panel fv7"><div class="gk" aria-hidden="true"><span>${I(IC.tFv)}<em><i class="dot" style="--c:var(--fv)"></i>Autoconsumo</em><em><i class="dot" style="--c:var(--ex)"></i>In rete</em></span><span>${I(FV_IC.casa)}<em><i class="dot" style="--c:var(--cfv)"></i>Dal FV</em><em><i class="dot" style="--c:var(--gd)"></i>Da rete</em></span></div>${righe}</div>`;
}
function vFotovoltaico() { return `<div class="fvpg">${vFv()}</div>`; }
function vFv() {
  const h = '<div class="h1">Fotovoltaico</div>';
  if (!integr().fotovoltaico) return h + `<div class="panel"><div class="fvvuoto">Il fotovoltaico non è collegato.${ME?.tipo === 'principale' ? ' Si collega da Sistema › Fotovoltaico.' : ''}</div></div>`;
  if (!FV.rie && !FV.err) return h + `<div class="chart">${onda('Carico i dati del fotovoltaico…')}</div>`;
  if (FV.err && !FV.rie) return h + `<div class="panel"><div class="fvvuoto">${esc(FV.err)}</div></div>`;
  const prima = fvVicino(-1), dopo = fvVicino(1), d = FV.d;
  const nav = `<div class="cm fvn"><button data-a="fvPasso" data-d="-1" aria-label="Periodo precedente"${prima ? '' : ' disabled'}>${I(IC.left)}</button><b>${fvEtichetta()}</b><button data-a="fvPasso" data-d="1" aria-label="Periodo successivo"${dopo ? '' : ' disabled'}>${I(IC.right)}</button></div>`;
  const pronto = d && !FV.carica && d.k === FV.vista + ':' + FV.data;
  const tot = pronto ? fvRipartizione(FV.vista === 'giorno' ? d.totali : d.totale) : '';
  const corpo = !pronto ? `<div class="chart">${onda('Carico…')}</div>` : FV.vista === 'giorno' ? fvGiorno(d) + fvSette() : fvBarre(d);
  return h + fvTesta() + seg([['giorno', 'Giorno'], ['mese', 'Mese'], ['anno', 'Anno']], FV.vista, 'fvVista') + `<div class="panel">${nav}${tot}</div>` + corpo;
}
// Curva del giorno sul grafico condiviso: punti ogni 5 minuti, un null dove mancano letture (la linea si interrompe).
function disegnaFv() {
  const cv = $('#chartFv'), d = FV.d;
  if (!cv || !d?.punti?.length) { if (chartF) { chartF.destroy(); chartF = null; } return; }
  const st = getComputedStyle(document.body), col = (n) => st.getPropertyValue(n).trim();
  const t0 = new Date(d.data + 'T00:00').getTime(), t1 = new Date(new Date(t0).setDate(new Date(t0).getDate() + 1)).getTime();
  const righe = []; d.punti.forEach((p, i) => { if (i && p[0] - d.punti[i - 1][0] > 15 * 60e3) righe.push([d.punti[i - 1][0] + 5 * 60e3, null, null]); righe.push(p); });
  const serie = (f) => righe.map(([x, a, b]) => ({ x, y: a == null || b == null ? null : f(a, b) }));
  chartF = graficoLinee(cv, chartF, 'fv#' + d.data + '#' + palette().key, { p: [t0, t1], passo: 5 * 60e3, r: '1', unita: 'kW', media: false, ponti: false, serie: [
    { label: 'Consumo casa', colore: col('--use'), area: '40', dati: serie((a, b) => fvFlussi(a, b).casa) },
    { label: 'Dal FV', colore: col('--cfv'), area: '99', linea: false, dati: serie((a, b) => fvFlussi(a, b).daFv) },
    { label: 'Prodotto', colore: col('--fv'), dati: serie((a) => a) }] });
}
Object.assign(ACT, {
  fvVista(d) { FV.vista = d.v; FV.data = fvDef(d.v); FV.sel = null; caricaFv(); },
  fvPasso(d) { const n = fvVicino(Number(d.d)); if (!n) return; FV.data = n; FV.sel = null; caricaFv(); },
  fvVai(d) { FV.vista = d.v; FV.data = d.d; FV.sel = null; caricaFv(); scrollTo({ top: 0, behavior: 'smooth' }); },
  fvSel(d) { FV.sel = Number(d.i); render(); },
});

// ===== FOTOVOLTAICO (blocco in Home): tavola A-Stati-fv. Adesso FV → casa → rete, poi resa e consumo di oggi con le
// barre orarie (in arancio la parte della casa coperta dal FV). Buchi tratteggiati, mai a zero; ore future = trattino.
const FVH = { d: null, da: 0, busy: false }, WX = { d: null, aperto: false };   // WX: meteo, vedi in fondo
async function caricaFvHome(forza) {
  if (!integr().fotovoltaico || FVH.busy || (!forza && FVH.d && Date.now() - FVH.da < 60e3)) return;
  FVH.busy = true;
  // Il meteo non blocca mai il fotovoltaico: se non risponde resta quello di prima (o niente).
  const [d, m] = await Promise.allSettled([api('/api/energia?vista=giorno'), api('/api/meteo')]);
  if (d.status === 'fulfilled') { FVH.d = d.value; FVH.da = Date.now(); }   // altrimenti resta il blocco precedente
  if (m.status === 'fulfilled') WX.d = m.value.meteo;
  FVH.busy = false; if (TAB === 'stato') rerender();
}
const FVH_IC = { notte: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>', nuvola: '<path d="M7 18h10a4 4 0 0 0 .6-7.95 6 6 0 0 0-11.5 1.2A3.4 3.4 0 0 0 7 18z"/>',
  rete: '<path d="M8 3h8l3 18M16 3l-8 0L5 21M7 9h10M6 15h12M7 9l11 6M17 9L6 15"/>', ora: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  avviso: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.5v.01"/>', chiave: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>' };
const fvhNodo = (c, ic, v, txt, spento) => `<div class="nd${spento ? ' spento' : ''}" style="--c:var(${c})"><div class="o">${I(ic)}</div><b>${v == null ? '—' : fmt(v, 2)} <small>kW</small></b><span>${txt}</span></div>`;
// Freccia animata da sinistra a destra (rv: da destra a sinistra, cioè dalla rete verso la casa); senza colore = nessun flusso.
const fvhFreccia = (c, rv, ferma) => !c ? '<div class="ln"></div>' : `<div class="ln${rv ? ' rv' : ''}${ferma ? ' ferma' : ''}" style="--c:var(${c})"><svg class="ar" viewBox="0 0 54 18" aria-hidden="true"><g>${
  (rv ? [13, 31, 49, 67] : [-13, 5, 23, 41]).map(x => `<path d="M${x} 2.5L${rv ? x - 7 : x + 7} 9L${x} 15.5"/>`).join('')}</g></svg></div>`;
function fvhOre(d) {
  const t0 = new Date(d.data + 'T00:00').getTime(), ora = Date.now(), ore = Array.from({ length: 24 }, () => ({ c: 0, f: 0, n: 0 }));
  d.punti.forEach(([ts, fv, rete]) => { const h = Math.floor((ts - t0) / 3600e3), fl = fvFlussi(fv, rete); if (h < 0 || h > 23 || fl.casa == null) return; ore[h].c += fl.casa; ore[h].f += fl.daFv; ore[h].n++; });
  const max = Math.max(0.1, ...ore.map(o => o.n ? o.c / o.n : 0)), y = (v) => Math.max(2, v / max * 64);
  let buchi = 0;
  const barre = ore.map((o, h) => {
    const x = h * 13;
    if (t0 + h * 3600e3 > ora) return `<rect x="${x}" y="61.6" width="9" height="2.4" rx="2" fill="var(--line)"/>`;
    if (!o.n) { buchi++; return `<rect x="${x}" y="0" width="9" height="64" rx="2" fill="url(#fvhb)"/>`; }
    const hc = y(o.c / o.n), hf = o.f > 0 ? y(o.f / o.n) : 0;
    return `<rect x="${x}" y="${(64 - hc).toFixed(1)}" width="9" height="${hc.toFixed(1)}" rx="2" fill="var(--gd)"/>${hf ? `<rect x="${x}" y="${(64 - hf).toFixed(1)}" width="9" height="${hf.toFixed(1)}" rx="2" fill="var(--cfv)"/>` : ''}`;
  }).join('');
  return { buchi, svg: `<svg viewBox="0 0 312 64" preserveAspectRatio="none" aria-hidden="true"><defs><pattern id="fvhb" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="var(--card2)"/><line x1="0" y1="0" x2="0" y2="4" stroke="var(--muted)" stroke-width="1.4" opacity=".55"/></pattern></defs>${barre}</svg>` };
}
function fvhGiorno(d, vecchio) {
  const t = d.totali, o = fvhOre(d), kwh = (v) => v == null ? '–' : fmt(v, 2), cielo = wxCielo(d.data);
  const nota = o.buchi && d.buchi?.length ? `<div class="cap">Mancano i dati ${d.buchi.slice(0, 2).map(([a, z]) => `dalle ${hm(a)} alle ${hm(z)}`).join(', ')}${d.buchi.length > 2 ? ' e altri tratti' : ''}.</div>` : '';
  return `<div class="fvd${vecchio ? ' vecchio' : ''}"><div class="keys"><div>Resa oggi<b>${kwh(t?.prodotto)} <small>kWh</small></b></div><div>Consumo oggi<b>${kwh(t?.consumato)} <small>kWh</small></b></div></div>
    ${o.svg}${cielo}<div class="ax"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
    <div class="lg"><span><i style="--c:var(--cfv)"></i>Dal FV</span><span><i style="--c:var(--gd)"></i>Da rete</span>${cielo ? '<span><i class="wxk"></i>Cielo</span>' : ''}${o.buchi ? '<span><i class="tr"></i>Senza dati</span>' : ''}</div>${nota}</div>`;
}
function cardFv() {
  if (!integr().fotovoltaico) return '';
  const d = FVH.d, a = d?.adesso, testa = (dx) => `<div class="sh3"><span>Fotovoltaico</span>${dx}</div>`;
  const avv = (ic, txt, cl = '') => `<div class="avv${cl}">${I(ic)}<div>${txt}</div></div>`;
  if (!d) return `<div class="panel fvh">${testa('')}${onda('Leggo il fotovoltaico')}</div>`;
  if (a.stato === 'rifiutata') return `<div class="panel fvh">${testa('')}${avv(FVH_IC.chiave, 'Huawei ha rifiutato la password dell\'utente API. Le letture sono ferme finché non la aggiorni.', ' bad')}
    ${ME?.tipo === 'principale' ? '<button class="vai" data-a="fvSistema">Apri Sistema › Fotovoltaico</button>' : ''}</div>`;
  const dett = `<em>Dettaglio${I(IC.right)}</em>`, link = (h) => `<div class="panel fvh"><a class="lk" data-a="tab" data-t="fotovoltaico" role="button" tabindex="0">${h}</a>${wxRiga()}</div>`;
  // Tablet in orizzontale: flusso (e avviso) a sinistra, giorno a destra; altrove impilati.
  const corpo = (sx, giorno) => `<div class="fvb2"><div>${sx}</div>${giorno}</div>`;
  if (a.stato === 'in-attesa' || !a.ts) return link(`${testa(dett)}${avv(FVH_IC.ora, 'Collegato: il primo dato arriva entro qualche minuto.')}${d.punti.length ? fvhGiorno(d) : ''}`);
  if (a.stato === 'irraggiungibile') {
    return link(`${testa(dett)}${corpo(`<div class="flow">${fvhNodo('--muted', IC.tFv, null, 'FV', true)}<div class="ln"></div>${fvhNodo('--muted', FV_IC.casa, null, 'Casa', true)}<div class="ln"></div>${fvhNodo('--muted', FVH_IC.rete, null, 'Rete', true)}</div>
      ${avv(FVH_IC.avviso, `FusionSolar non risponde${a.dal ? ' dalle ' + hm(a.dal) : ''}. Riprovo da solo ogni 5 minuti.`)}`, fvhGiorno(d))}`);
  }
  const vecchio = a.stato === 'vecchio' || a.stato === 'limite', produce = a.fv > 0.005, cede = a.rete > 0.005;
  const fv = produce ? fvhNodo('--fv', IC.tFv, a.fv, 'FV produce') : fvhNodo('--muted', a.notte ? FVH_IC.notte : FVH_IC.nuvola, 0, a.notte ? 'È notte' : 'Non produce', true);
  const rete = cede ? fvhNodo('--ex2', FVH_IC.rete, a.rete, 'Rete · cedi') : fvhNodo('--gd', FVH_IC.rete, Math.max(0, -a.rete), 'Rete · compri');
  const freccia2 = cede ? fvhFreccia('--ex2', false, vecchio) : a.rete < -0.005 ? fvhFreccia('--gd', true, vecchio) : fvhFreccia(null);
  const flusso = `<div class="flow">${fv}${fvhFreccia(produce && a.daFv > 0.005 ? '--fv' : null, false, vecchio)}${fvhNodo('--use', FV_IC.casa, a.casa, 'Casa consuma')}${freccia2}${rete}</div>`;
  const min = Math.round((Date.now() - a.ts) / 60e3);
  const nota = a.stato === 'limite' ? avv(FVH_IC.ora, 'Huawei chiede di fare meno richieste: riprovo tra qualche minuto, i dati arriveranno in ritardo.')
    : vecchio ? avv(FVH_IC.ora, `Da ${min < 120 ? min + ' minuti' : durata(Date.now() - a.ts)} FusionSolar non manda dati nuovi. Mostro gli ultimi ricevuti.`) : '';
  return link(`${testa(vecchio ? `<em class="w">${I(FVH_IC.ora)} dato delle ${hm(a.ts)}</em>` : dett)}${corpo(`${vecchio ? `<div class="vecchio">${flusso}</div>` : flusso}${nota}`, fvhGiorno(d, vecchio))}`);
}

// ===== METEO (dentro il blocco Fotovoltaico): previsioni Open-Meteo lette dal server (/api/meteo), tavole A-Home-meteo.
// Striscia «Cielo» sotto le barre di oggi (di notte piena, di giorno segue la nuvolosità) e riga che si apre con le
// prossime ore, alba e tramonto. Solo previsioni: la sonda esterna resta nel grafico 24 ore. Senza dati non compare niente.
const WX_IC = {
  sereno: '<path class="rays" d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/><circle class="core" cx="12" cy="12" r="4"/>',
  poco: '<g class="rays"><circle cx="8" cy="8" r="2.5"/><path d="M8 2.5v1M2.5 8h1M4.1 4.1l.7.7M11.9 4.1l-.7.7"/></g><path class="wcl" d="M9 20h8.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.4 1.2A3 3 0 0 0 9 20z"/>',
  nuvoloso: '<g transform="translate(10.5 -1.5) scale(.55)" opacity=".55"><path class="wcl2" d="M7 19a4 4 0 0 1-.5-7.97 5.5 5.5 0 0 1 10.5-1.5A4.2 4.2 0 0 1 17.5 19z"/></g><path class="wcl" d="M7 20a4 4 0 0 1-.5-7.97 5.5 5.5 0 0 1 10.5-1.5A4.2 4.2 0 0 1 17.5 20z"/>',
  pioggia: '<path class="wcl" d="M7 15a4 4 0 0 1-.5-7.97 5.5 5.5 0 0 1 10.5-1.5A4.2 4.2 0 0 1 17.5 15z"/><g class="dr"><path style="--d:0s" d="M8 18l-.8 2.4"/><path style="--d:.35s" d="M12 18l-.8 2.8"/><path style="--d:.7s" d="M16 18l-.8 2.4"/></g>',
  neve: '<path class="wcl" d="M7 15a4 4 0 0 1-.5-7.97 5.5 5.5 0 0 1 10.5-1.5A4.2 4.2 0 0 1 17.5 15z"/><g class="sn" fill="currentColor" stroke="none"><circle style="--d:0s" cx="8" cy="18.5" r="1"/><circle style="--d:.9s" cx="12" cy="19" r="1"/><circle style="--d:1.8s" cx="16" cy="18.5" r="1"/></g>',
  vento: '<g class="wd"><path d="M3 8h9.5a2.5 2.5 0 1 0-2.5-2.5"/><path d="M3 12.5h14a3 3 0 1 1-3 3"/><path d="M3 17h6"/></g>',
  luna: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  goccia: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  alba: '<path d="M3 19h18M7 19a5 5 0 0 1 10 0M12 4v6M9.5 6.5L12 4l2.5 2.5"/>', tramonto: '<path d="M3 19h18M7 19a5 5 0 0 1 10 0M12 10V4M9.5 7.5L12 10l2.5-2.5"/>',
  giu: '<path d="M6 9l6 6 6-6"/>',
};
const wxSvg = (dentro, px, cl = '') => `<svg class="${cl}" width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${dentro}</svg>`;
// Di notte sereno e poco nuvoloso diventano la luna.
const wxIcona = (c, px) => wxSvg(c.notte && (c.icona === 'sereno' || c.icona === 'poco') ? WX_IC.luna : WX_IC[c.icona], px, 'ri');
const tondi = (v) => v == null ? '–' : Math.round(v) + '°';   // gradi interi, come nelle tavole
// Striscia «Cielo»: 24 barrette allineate alle barre orarie (stessa griglia 312 × 13), segno sull'ora attuale.
function wxCielo(giorno) {
  const v = WX.d, t0 = new Date(giorno + 'T00:00').getTime();
  if (!v || Math.abs(v.oggi.inizio - t0) > 3 * 3600e3 || !v.cielo.some(Boolean)) return '';
  const barre = v.cielo.map((c, h) => c ? `<rect x="${h * 13}" y="0" width="9" height="12" rx="2" style="--o:${(c.notte ? 0.8 : 0.22 + 0.58 * c.nuvole / 100).toFixed(2)};--i:${h}"/>` : '').join('');
  const x = Math.min(100, Math.max(0, (Date.now() - t0) / 3600e3 * 13 / 312 * 100));
  return `<div class="wxs" role="img" aria-label="Cielo previsto oggi, ora per ora: più pieno è più nuvoloso"><svg viewBox="0 0 312 12" preserveAspectRatio="none">${barre}</svg><i class="nw" style="left:${x.toFixed(2)}%"></i></div>`;
}
function wxRiga() {
  const v = WX.d;
  if (!v) return '';
  const a = v.adesso, o = v.oggi, ap = WX.aperto;
  const dx = a.cond.c === 'neve' ? `neve <b>${o.pioggia ?? '–'}%</b>` : a.cond.c === 'vento' && a.raffica != null ? `vento <b>${Math.round(a.raffica)} km/h</b>` : `pioggia <b>${o.pioggia ?? '–'}%</b>`;
  const ore = v.prossime.map((h, k) => `<div style="--k:${k}"><span>${new Date(h.ts).getHours()}</span>${h.cond ? wxIcona(h.cond, 22) : ''}<b>${tondi(h.temp)}</b><em>${
    h.cond?.c === 'vento' && h.raffica != null ? `${Math.round(h.raffica)} km/h` : `${wxSvg(WX_IC.goccia, 9)}${h.pioggia ?? '–'}%`}</em><i class="vh">${h.cond?.testo || ''}</i></div>`).join('');
  const sole = o.alba && o.tramonto ? `<span>${wxSvg(WX_IC.alba, 16)}Alba ${hm(o.alba)}</span><span>${wxSvg(WX_IC.tramonto, 16)}Tramonto ${hm(o.tramonto)}</span>` : '';
  return `<div class="wxm${ap ? ' on' : ''}"><button class="wxr" data-a="wxApri" aria-expanded="${ap}" aria-controls="wxp">
    <span class="o">${wxIcona(a.cond, 30)}</span><span class="t"><b>${fmt(a.temp, 1)}°</b><span>${a.cond.testo}</span></span>
    <span class="r"><b>${tondi(o.max)}</b> / <b>${tondi(o.min)}</b><br>${dx}</span><span class="cv">${wxSvg(WX_IC.giu, 18)}</span></button>
    <div class="wxp" id="wxp"${ap ? '' : ' inert'}><div><div class="in"><div class="wxh">${ore}</div>
    <div class="wxa">${sole}<a href="https://open-meteo.com/" target="_blank" rel="noopener">Dati meteo: Open-Meteo</a></div></div></div></div></div>`;
}
// Apre e chiude senza ridisegnare la Home, così l'animazione resta fluida.
ACT.wxApri = (d, el) => {
  WX.aperto = !WX.aperto;
  const box = el.closest('.wxm'); box.classList.toggle('on', WX.aperto);
  el.setAttribute('aria-expanded', WX.aperto); box.querySelector('.wxp').inert = !WX.aperto;
};
