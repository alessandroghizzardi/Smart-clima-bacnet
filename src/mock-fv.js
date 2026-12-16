// FusionSolar finto, stessa interfaccia di fv-reale.js. Nessuna richiesta in rete: sicuro per le prove.
// Niente dati inventati: rimette in scena una giornata vera (mock-fv-dati.json, registrata il 15/12/2026) come se fosse
// oggi, fino all'ora attuale; ieri e gli altri giorni non hanno curva (buco dichiarato). I totali sono quelli veri di
// dicembre 2026, dei mesi 2026 e degli anni 2025-2026, spostati sul mese e sull'anno in corso.
// La password sceglie il caso da provare: «rifiutata», «limite» (troppe richieste), «giu» (Huawei non risponde),
// «buchi» (curva senza dati dalle 13 alle 16). Ogni altra password funziona.
const { validaServer } = require('./fv-reale');
const DATI = require('./mock-fv-dati.json');

const attendi = (ms) => new Promise(r => setTimeout(r, ms));
const errore = (tipo, msg) => Object.assign(new Error(msg), { tipo });
const inizioOggi = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

async function controlla(acc) {
  await attendi(150);
  if (!validaServer(acc?.server)) throw errore('altro', 'indirizzo del server non ammesso');
  if (acc.password === 'rifiutata') throw errore('rifiutata', 'Huawei ha rifiutato utente o password');
  if (acc.password === 'limite') throw errore('limite', 'Huawei chiede di fare meno richieste');
  if (acc.password === 'giu') throw errore('irraggiungibile', 'FusionSolar non risponde');
}

// Punti della giornata registrata fino ad adesso: [ts, kW fotovoltaico, kW contatore].
function punti(acc, giorno = inizioOggi()) {
  if (giorno !== inizioOggi()) return [];
  const ora = Date.now(), buchi = acc.password === 'buchi';
  return DATI.curva.map(([min, fv, rete]) => [giorno + min * 60e3, fv, rete])
    .filter(([ts]) => ts <= ora && !(buchi && new Date(ts).getHours() >= 13 && new Date(ts).getHours() < 16));
}

async function prova(acc) {
  await controlla(acc); await attendi(600);
  return { codice: 'MOCK', nome: 'Impianto di prova', potenza: 6, lat: 41.9, lon: 12.5, inverter: { id: '1', modello: 'SUN2000 (simulato)' }, contatore: { id: '2' } };
}

async function adesso(acc) {
  await controlla(acc);
  const p = punti(acc), u = p.at(-1);
  const kwh = (f) => Math.round(p.reduce((s, x) => s + (f(x) || 0) * 5 / 60, 0) * 100) / 100;
  return { ts: Date.now(), fv: u ? u[1] : null, rete: u ? u[2] : null, inverterAcceso: !!u && u[1] > 0,
    oggi: { prodotto: kwh(x => x[1]), consumato: kwh(x => (x[1] ?? 0) - (x[2] ?? 0)), immesso: kwh(x => Math.max(0, x[2] ?? 0)) } };
}

async function curva(acc, imp, giorno) { await controlla(acc); return punti(acc, giorno); }

async function totali(acc, imp, tipo, quando) {
  await controlla(acc);
  const q = new Date(quando), oggi = new Date();
  if (tipo === 'giorno') return DATI.giorni.filter(([g]) => new Date(q.getFullYear(), q.getMonth(), g) < new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate()))
    .map(([g, t]) => [new Date(q.getFullYear(), q.getMonth(), g).getTime(), t]);
  if (tipo === 'mese') return DATI.mesi.filter(([m]) => m - 1 <= oggi.getMonth()).map(([m, t]) => [new Date(q.getFullYear(), m - 1, 1).getTime(), t]);
  return DATI.anni.map(([a, t]) => [new Date(oggi.getFullYear() - (2026 - a), 0, 1).getTime(), t]);
}

module.exports = { validaServer, prova, adesso, curva, totali };
