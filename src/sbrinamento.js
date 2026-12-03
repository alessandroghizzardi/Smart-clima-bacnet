// Sbrinamento delle unità esterne: SOLO lettura, per capire se il segnale DEFROST del gateway è affidabile.
// Ogni minuto, se c'è una fase in corso con «Evita sbrinamento», legge DEFROST, aria esterna e modo delle due esterne
// e scrive nel registro (tipo 'lettura') la prima lettura, ogni inizio e fine sbrinamento (con la durata) e i cambi di modo.
// Nessun comando verso l'impianto.
const bac = require('./plant');
const poller = require('./poller');
const { addLog } = require('./db');

const OGNI_MS = 60e3;
// TEMPORANEO: per DIAGNOSI_MS dall'avvio legge ogni minuto anche fuori dalle fasi con «Evita sbrinamento» e scrive una riga
// per esterna con tutti i valori (compressore, frequenza, pressioni, batteria, gas caldo, errore) e una riga con la
// temperatura di tutte le stanze (per vedere se uno sbrinamento fa calare insieme le stanze di un sistema). Poi si toglie.
const DIAGNOSI_MS = 4 * 60 * 60e3, avvio = Date.now();
const fmt = (v) => v === null ? '—' : String(v).replace('.', ',');
const rigaDiagnosi = (e) => `Esterna ${e.n} (diagnosi): sbrinamento ${fmt(e.sbrinamento)}, aria ${fmt(e.aria)}, modo ${fmt(e.modo)}, ` +
  Object.entries(e.diagnosi || {}).map(([k, v]) => `${k} ${fmt(v)}`).join(', ');
// Temperature delle stanze e ThermoStatus: "11 16 T · 12 15,5 · 13 16 sp" (T = Thermo ON, t? = Thermo non letto,
// sp = spenta). Lettura senza salvare nello storico.
const rigaStanze = (stato) => 'Stanze (diagnosi): ' + Object.entries(stato)
  .map(([u, x]) => `${u} ${fmt(x.temp)}${x.thermo === true ? ' T' : x.thermo == null ? ' t?' : ''}${x.acceso ? '' : ' sp'}`).join(' · ');
const prima = new Map();      // n esterna -> { sbrinamento, modo, dal }
let errore = null, timer = null;

const desc = (e) => `aria ${e.aria === null ? '—' : e.aria.toFixed(1).replace('.', ',') + '°'}, modo ${e.modo ?? '—'}`;

// Confronta le letture con le precedenti e registra cosa è cambiato. t: istante della lettura (ms).
function registra(esterne, t = Date.now()) {
  for (const e of esterne) {
    const p = prima.get(e.n), nome = `Esterna ${e.n}`;
    if (!p) addLog('lettura', `${nome}: sbrinamento ${e.sbrinamento === null ? 'non letto' : e.sbrinamento ? 'in corso' : 'no'}, ${desc(e)} (prima lettura)`);
    else if (e.sbrinamento === true && p.sbrinamento !== true) addLog('lettura', `${nome}: inizio sbrinamento, ${desc(e)}`);
    else if (e.sbrinamento === false && p.sbrinamento === true) addLog('lettura', `${nome}: fine sbrinamento dopo ${Math.max(1, Math.round((t - p.dal) / 60e3))} min, ${desc(e)}`);
    else if (e.modo !== p.modo && e.modo !== null) addLog('lettura', `${nome}: modo ${p.modo ?? '—'} → ${e.modo}, ${desc(e)}`);
    const dal = e.sbrinamento === true && p?.sbrinamento === true ? p.dal : t;
    prima.set(e.n, { sbrinamento: e.sbrinamento, modo: e.modo, dal });
  }
}

// Un controllo: attivo() dice se c'è una fase con «Evita sbrinamento» in corso. Fuori da quelle fasi si dimentica lo stato,
// così alla fase dopo la prima lettura si registra di nuovo.
async function controlla(attivo) {
  const diagnosi = Date.now() - avvio < DIAGNOSI_MS, gradini = attivo();
  if (!gradini) prima.clear();
  if (!gradini && !diagnosi) return;
  try {
    const esterne = await bac.leggiEsterne();
    if (diagnosi) for (const e of esterne) addLog('lettura', rigaDiagnosi(e));
    if (diagnosi) { const l = await poller.leggi(false).catch(() => null); if (l?.stato && !l.errore) addLog('lettura', rigaStanze(l.stato)); }
    if (gradini) registra(esterne);
    if (errore) { addLog('lettura', 'Esterne: letture di nuovo riuscite'); errore = null; }
  } catch (e) {
    if (!errore) addLog('avviso', `Esterne: lettura dello sbrinamento non riuscita (${e.message})`);
    errore = e.message;
  }
}

const avvia = (attivo) => { timer = setInterval(() => controlla(attivo).catch(() => {}), OGNI_MS); timer.unref(); };
const ferma = () => clearInterval(timer);

module.exports = { avvia, ferma, controlla, registra, _rigaDiagnosi: rigaDiagnosi, _rigaStanze: rigaStanze, _azzera: () => { prima.clear(); errore = null; } };
