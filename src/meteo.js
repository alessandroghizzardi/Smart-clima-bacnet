// Meteo (Open-Meteo, solo previsioni) per la card Energia della Home. Il telefono non chiama mai Open-Meteo: legge da qui.
// - posizione: quella dell'impianto fotovoltaico (FusionSolar), quindi senza fotovoltaico niente meteo; nel mock Milano,
//   con chiamate vere (Open-Meteo è pubblico, senza chiave: niente dati inventati);
// - nelle richieste solo latitudine e longitudine arrotondate al centesimo (circa 1 km), nient'altro;
// - una lettura ogni 20 minuti, salvata nel database (kv), così dopo un riavvio la Home ha subito il meteo;
// - Open-Meteo non risponde: resta la lettura salvata; più vecchia di 3 ore non si mostra più;
// - il meteo non comanda l'impianto e non entra nelle decisioni del motore.
// Dati Open-Meteo con licenza CC BY 4.0: la fonte è citata nella riga meteo aperta, accanto ai dati.
const cfg = require('./config');
const { kvGet, kvSet, addLog } = require('./db');
const energia = require('./energia');
const M = require('./engine/meteo');
const { nonValido } = require('./errori');

const K = { attivo: 'meteo.attivo', dati: 'meteo.dati' };
const OGNI_MS = 20 * 60e3, VALE_MS = 3 * 3600e3, ATTESA_MS = 10e3;
const MILANO = { lat: 45.46, lon: 9.19 };
const URL_BASE = 'https://api.open-meteo.com/v1/forecast';

const attivo = () => kvGet(K.attivo) !== false;   // acceso di default
function posizione() {
  if (cfg.mock) return MILANO;
  const imp = kvGet('fv.impianto');
  const ok = (v, lim) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim;
  return ok(imp?.lat, 90) && ok(imp?.lon, 180) ? { lat: imp.lat, lon: imp.lon } : null;
}
const disponibile = () => energia.collegato() && attivo() && !!posizione();

function indirizzo({ lat, lon }) {
  const p = new URLSearchParams({
    latitude: lat.toFixed(2), longitude: lon.toFixed(2), timezone: 'auto', timeformat: 'unixtime', forecast_days: '2',
    current: 'temperature_2m,weather_code,wind_gusts_10m',
    hourly: 'temperature_2m,weather_code,cloud_cover,precipitation_probability,wind_gusts_10m',
    daily: 'temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max',
  });
  return `${URL_BASE}?${p}`;
}

let timer = null, inCorso = null, erroreDal = null;
async function leggiOra() {
  const pos = posizione();
  if (!pos || !energia.collegato() || !attivo()) return;
  try {
    const r = await fetch(indirizzo(pos), { signal: AbortSignal.timeout(ATTESA_MS) });
    if (!r.ok) throw new Error(`risposta ${r.status}`);
    const m = M.leggi(await r.json());
    if (!m) throw new Error('risposta senza i dati attesi');
    kvSet(K.dati, { il: Date.now(), m });
    if (erroreDal) addLog('lettura', 'Meteo: letture di nuovo regolari');
    erroreDal = null;
  } catch (e) {
    if (!erroreDal) { erroreDal = Date.now(); console.warn(`[meteo] lettura non riuscita: ${e.message}`); }
  }
}
const giro = () => { if (!inCorso) inCorso = leggiOra().finally(() => { inCorso = null; }); return inCorso; };
function avvia() {
  if (timer) return;
  timer = setInterval(giro, OGNI_MS); timer.unref?.();
  setTimeout(giro, 8000).unref?.();
}
function ferma() { clearInterval(timer); timer = null; }

// Per la Home: null se il meteo non c'è (spento, senza fotovoltaico o posizione, mai letto o troppo vecchio).
// Niente errori al telefono: la riga semplicemente non compare.
function dati(ora = Date.now()) {
  if (!disponibile()) return null;
  const s = kvGet(K.dati);
  if (!s?.m || ora - s.il > VALE_MS) return null;
  return M.vista(s.m, ora);
}
// Alba e tramonto di oggi dal meteo, per «È notte» del fotovoltaico (un solo calcolo); null se il meteo non c'è.
function sole(ora = Date.now()) {
  const v = dati(ora);
  return v?.oggi.alba && v?.oggi.tramonto ? { alba: v.oggi.alba, tramonto: v.oggi.tramonto } : null;
}

// Sistema › Fotovoltaico: interruttore del meteo.
const quadro = () => ({ attivo: attivo(), posizione: !!posizione(), ultimo: kvGet(K.dati)?.il || null });
function imposta(body) {
  if (typeof body?.attivo !== 'boolean') throw nonValido('Scegli se mostrare o nascondere il meteo');
  kvSet(K.attivo, body.attivo);
  addLog('impostazioni', `Meteo ${body.attivo ? 'acceso' : 'spento'}`);
  if (body.attivo) setImmediate(giro);
  return quadro();
}

module.exports = { dati, sole, quadro, imposta, avvia, ferma, giro, _indirizzo: indirizzo };
