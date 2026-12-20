// Shelly simulati in memoria, stessa interfaccia di shelly-reale.js. Nessuna richiesta in rete: sicuro per le prove.
// Ci sono: 5 prese (una lenta che passa al cloud, una che a un certo punto non risponde più), un relè a 2 uscite,
// un sensore di temperatura solo cloud e una presa che sparisce dopo la prima ricerca («Non più trovati»).
// Come i veri: con la chiave del cloud letture e comandi passano dal cloud, senza dalla rete locale.
const ora = () => Date.now();
const presa = (n, extra = {}) => ({ id: `a0dd6c0000${n}`, mac: `A0DD6C0000${n}`.toUpperCase(), modello: 'Plug S Gen3', ip: `192.0.2.${10 + Number(n)}`,
  fw: '1.4.4', canali: [0], tipo: 'presa', soloCloud: false, rssi: -55, uscite: { 0: { on: false, watt: 0, wh: 1000 + Number(n) * 300, timerFine: null } }, ...extra });
const DISP = [
  presa('01', { uscite: { 0: { on: true, watt: 1250, wh: 5000, timerFine: null } } }),
  presa('02', { rssi: -82 }),
  presa('03', { uscite: { 0: { on: true, watt: 85, wh: 2200, timerFine: null } }, rssi: -71 }),
  presa('04', { lenta: true }),                       // la rete locale non risponde: passa al cloud
  presa('05', { guasta: false }),                     // dopo la prima ricerca smette di rispondere
  presa('06', { sparisce: true }),
  { id: 'a0dd6c000020', mac: 'A0DD6C000020', modello: 'Plus 2PM', ip: '192.0.2.30', fw: '1.4.4', aggiornamento: '1.5.0', canali: [0, 1], tipo: 'luce', soloCloud: false, rssi: -84,
    uscite: { 0: { on: true, watt: 24, wh: 800, timerFine: null }, 1: { on: false, watt: 0, wh: 300, timerFine: null } } },
  { id: 'c4d8d5', mac: 'C4D8D5000030', modello: 'H&T', ip: null, fw: '1.2.0', canali: [], tipo: 'temperatura', soloCloud: true, rssi: -60, uscite: {} },
];
const byId = Object.fromEntries(DISP.map(d => [d.id, d]));
let ricerche = 0;

const attendi = (ms) => new Promise(r => setTimeout(r, ms));
// temperatura esterna verosimile: minima all'alba, massima nel primo pomeriggio
const tempA = (t) => { const h = new Date(t).getHours() + new Date(t).getMinutes() / 60; return Math.round((7 + 4 * Math.sin((h - 9) / 24 * 2 * Math.PI) + Math.sin(t / 9e6)) * 10) / 10; };
const misura = () => { const t = Math.floor(ora() / (3 * 3600e3)) * 3 * 3600e3 + 20 * 60e3; return t > ora() ? t - 3 * 3600e3 : t; };   // una misura ogni 3 ore

function scadenze(d) {
  for (const u of Object.values(d.uscite)) if (u.timerFine && u.timerFine <= ora()) { u.on = !u.on; u.watt = u.on ? 40 : 0; u.timerFine = null; }
}
const vista = (d) => {
  scadenze(d);
  const canali = Object.fromEntries(Object.entries(d.uscite).map(([n, u]) => [n, { ...u, watt: u.on ? u.watt : 0, wh: u.wh + (u.on ? (ora() % 86400e3) / 3600e3 * u.watt / 10 : 0) }]));
  return { canali, rssi: d.rssi, aggiornamento: d.aggiornamento || null };
};
const pubblico = (d) => ({ id: d.id, mac: d.mac, modello: d.modello, ip: d.ip, fw: d.fw, uscite: d.canali, tipo: d.tipo, soloCloud: d.soloCloud, cloud: true, ...(d.tipo === 'temperatura' ? sensore() : vista(d)) });
const sensore = () => ({ temp: tempA(misura()), um: 78, bat: 82, misurato: misura(), rssi: -60 });
const senzaCloud = (acc) => { if (!acc?.chiave) throw Object.assign(new Error('cloud non configurato'), { senzaCloud: true }); };

async function cerca(acc, avanzamento = () => {}) {
  ricerche++;
  const visibili = DISP.filter(d => (!d.sparisce || ricerche === 1) && (acc?.chiave || !d.soloCloud));
  for (let i = 1; i <= 10; i++) { await attendi(250); avanzamento(i / 10, Math.round(visibili.length * i / 10)); }
  if (ricerche === 1) byId.a0dd6c000005.guasta = 'dopo';   // si guasta dopo la prima lettura successiva
  return visibili.map(pubblico);
}
async function leggi(d, acc) {
  const m = byId[d.id], t0 = ora();
  const loc = acc?.chiave ? null : 'nessuna risposta (3 s)';
  if (!m || (d.id === 'a0dd6c000006' && ricerche > 1)) { await attendi(300); throw Object.assign(new Error('non raggiungibile'), { erroreLocale: loc }); }
  if (m.guasta === true) { await attendi(300); throw Object.assign(new Error(loc ? 'non raggiungibile in rete locale' : 'non raggiungibile dal cloud'), { erroreLocale: loc }); }
  if (m.guasta === 'dopo') m.guasta = true;
  if (acc?.chiave) { await attendi(m.lenta ? 400 : 120); return { ...vista(m), via: 'cloud', ms: ora() - t0 }; }
  if (m.lenta) { await attendi(300); throw Object.assign(new Error('non raggiungibile in rete locale'), { erroreLocale: 'nessuna risposta (3 s)', senzaCloud: true }); }
  await attendi(40); return { ...vista(m), via: 'locale', ms: ora() - t0 + 30 };
}
async function leggiMolti(ds, acc) {
  const out = {};
  await Promise.all(ds.map(async d => { try { out[d.id] = await leggi(d, acc); } catch (e) { out[d.id] = { errore: e }; } }));
  return out;
}
async function imposta(d, canale, on, durata, acc) {
  const m = byId[d.id], t0 = ora();
  if (!m || m.guasta === true) { await attendi(800); throw Object.assign(new Error('il comando non è arrivato'), { erroreLocale: acc?.chiave ? null : 'nessuna risposta (3 s)' }); }
  const u = m.uscite[canale]; if (!u) throw new Error('uscita inesistente');
  if (m.lenta && !acc?.chiave) { await attendi(300); throw Object.assign(new Error('non raggiungibile in rete locale'), { erroreLocale: 'nessuna risposta (3 s)', senzaCloud: true }); }
  await attendi(acc?.chiave ? 600 : 120);
  u.on = !!on; u.watt = on ? (u.watt || (m.tipo === 'luce' ? 24 : 40)) : 0; u.timerFine = durata ? ora() + durata * 1000 : null;
  return acc?.chiave ? { via: 'cloud', ms: ora() - t0 } : { via: 'locale', ms: ora() - t0 };
}
async function sensori(acc) { senzaCloud(acc); return { c4d8d5: sensore() }; }
async function storico(id, intervallo, acc) {
  senzaCloud(acc);
  const fine = Math.floor(ora() / 3600e3) * 3600e3, out = [];
  if (intervallo === 'settimana') {
    for (let g = 6; g >= 0; g--) { const t = fine - g * 86400e3; const v = Array.from({ length: 24 }, (_, h) => tempA(t - h * 3600e3)); out.push({ t, min: Math.min(...v), max: Math.max(...v) }); }
  } else {
    for (let h = 23; h >= 0; h--) { if (h % 3) continue; const t = fine - h * 3600e3 + 20 * 60e3; if (t <= ora() && h !== 9) out.push({ t, min: tempA(t), max: tempA(t) }); }
  }
  return out;
}
// Nel mock la chiave «rifiutata» è rifiutata, ogni altra è valida.
async function verifica(acc) {
  await attendi(400);
  if (!acc?.chiave || acc.chiave === 'rifiutata') throw Object.assign(new Error('chiave rifiutata dal cloud'), { rifiutata: true });
  return { dispositivi: DISP.length };
}

module.exports = { cerca, leggi, leggiMolti, imposta, sensori, storico, verifica };
