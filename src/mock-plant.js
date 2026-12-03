// Impianto simulato in memoria, stessa interfaccia di bacnet.js. Non apre alcun socket: sicuro per le prove.
const cfg = require('./config');
const { limita } = require('./engine/logic');
const mappa = cfg.leggiFile('bacnet-map');

// MOCK_OFFLINE=on (o _offline(true) nei test): l'impianto non risponde, per provare la schermata «Impianto non raggiungibile».
let offline = (process.env.MOCK_OFFLINE || 'off').toLowerCase() === 'on';
const giu = () => { if (offline) throw new Error('ERR_TIMEOUT: nessuna risposta dal gateway (simulato)'); };

const stato = {};
for (const u of Object.keys(mappa)) stato[u] = { acceso: false, setpoint: 19, temp: 14 + (Number(u) % 5) * 0.6, modo: 5, ventola: 4, oscillazione: false, tmin: 16, tmax: 26, thermo: false, umidita: 55 + (Number(u) % 7) * 3, filtro: u === '12', codice: u === '14' ? 5 : 0, allarme: u === '14' };   // limiti come l'impianto vero
let ultimoTick = Date.now();

// ogni lettura fa evolvere la temperatura verso il setpoint (se acceso) o verso 12 °C (se spento)
function evolvi() {
  const dt = Math.min((Date.now() - ultimoTick) / 60000, 30); ultimoTick = Date.now();
  for (const s of Object.values(stato)) {
    const meta = s.acceso ? s.setpoint : 12;
    s.temp = Math.round((s.temp + (meta - s.temp) * Math.min(1, 0.04 * dt)) * 10) / 10;
    s.thermo = s.acceso && (s.modo === 1 ? s.temp > s.setpoint + .5 : s.temp < s.setpoint - .5);   // ThermoStatus: chiede potenza
  }
}
const clone = () => JSON.parse(JSON.stringify(stato));
const leggiStato = async () => { giu(); evolvi(); return clone(); };
const prendi = (u) => { giu(); if (!stato[u]) throw new Error(`unità sconosciuta: ${u}`); return stato[u]; };
const accendi = async (u, on) => { prendi(u).acceso = !!on; };
const imposta = async (u, t) => { const s = prendi(u), v = limita(t, cfg.setpoint); s.setpoint = v; return v; };
const modo = async (u, m) => { prendi(u).modo = m; };
const ventola = async (u, f) => { prendi(u).ventola = f; };
const oscillazione = async (u, on) => { prendi(u).oscillazione = !!on; };
// unità esterne: nessuno sbrinamento, salvo _sbrina(n, on) nei test
const esterne = [1, 2].map(n => ({ n, sbrinamento: false, aria: 4, modo: 4 }));
const leggiEsterne = async () => { giu(); return JSON.parse(JSON.stringify(esterne)); };
const _sbrina = (n, on) => { esterne[n - 1].sbrinamento = !!on; };
// TEMPORANEO (diagnosi di tutti gli oggetti): temperatura e setpoint delle unità, il resto fisso
const leggiTutto = async () => {
  giu(); const valori = new Map([['general PeakCurrentStatus', 6], ['outdoor DEFROST 1', esterne[0].sbrinamento ? 1 : 0]]);
  for (const [u, s] of Object.entries(stato)) { valori.set(`RoomTemp ${u}`, s.temp); valori.set(`SetTempStatus ${u}`, s.setpoint); valori.set(`ThermoStatus ${u}`, s.thermo ? 1 : 0); }
  return { valori, ko: 0 };
};
// solo per i test: forza la temperatura di una unità
const _forza = (u, temp) => { stato[u].temp = temp; };
const _offline = (on) => { offline = !!on; };
module.exports = { leggiStato, leggiEsterne, leggiTutto, _sbrina, accendi, imposta, modo, ventola, oscillazione, unita: () => Object.keys(stato), chiudi: () => {}, _forza, _offline, _stato: () => clone() };
