// Centrale d'allarme simulata, stessa interfaccia di centrale-reale.js. Nessuna richiesta in rete: sicura per le prove.
// MOCK_ALLARME sceglie la situazione: aperte (predefinita), chiuso, inserito, in_corso, memoria, occupata.
// Il PIN 0000 viene rifiutato (per provare «PIN rifiutato»). Il PIN 2222 è il codice della seconda area: come sulla
// centrale vera vede solo i suoi settori (3 e 4) e i nomi delle sue zone; lo stato delle zone arriva comunque per 1–16.
const SCENA = (process.env.MOCK_ALLARME || 'aperte').toLowerCase();
const NOMI = { zone: { 1: 'Porta ingresso', 2: 'Fin. cucina 1', 3: 'Fin. cucina 2', 4: 'Volumetrico soggiorno', 5: 'Fin. soggiorno', 6: 'Porta garage',
  7: 'Fin. bagno', 8: 'Volumetrico corridoio', 9: 'Fin. camera', 10: 'Fin. cameretta', 11: 'Fin. studio', 12: 'Volumetrico piano 1',
  13: 'Porta terrazzo', 14: 'Sirena esterna' }, settori: { 1: 'Piano terra', 2: 'Piano primo' } };
const NOMI_2 = { zone: { 16: 'Porta app. ospiti', 17: 'Fin. sala ospiti', 18: 'Fin. camera ospiti', 19: 'Porta fin. ospiti', 20: 'Bagno ospiti', 21: 'Matrimoniale ospiti' },
  settori: { 3: 'Appartamento ospiti', 4: 'Area 04' } };
const zona = (x = {}) => ({ open: false, tamper: false, fault: false, low_battery: false, alarm: false, alarm_in_memory: false, bypassed: false, ...x });
const settore = (x = {}) => ({ armed: false, stay: false, away: false, night: false, exit_delay: false, entry_delay: false, ready: true, alarm: false,
  alarm_in_memory: false, troubles: false, bypassed_zones: false, fire_alarm: false, ...x });
let letture = 0;
// Comandi simulati: cambiano solo lo stato di questa centrale finta (in memoria), che le letture successive mostrano.
const SETTORI_ZONE = { 1: [1, 2, 3, 4, 5, 6, 7, 8, 15], 2: [9, 10, 11, 12, 13, 14] };
const forzati = { settori: {}, zone: {} };   // n -> true/false (inserito / esclusa)

function stato() {
  const zone = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [String(i + 1), zona()]));
  const settori = { 1: settore(), 2: settore(), 3: settore(), 4: settore() };
  const problemi = ['Comunicatore IP: guasto comunicazioni'];
  if (SCENA === 'aperte' || SCENA === 'memoria') { zone[2].open = true; zone[9].open = true; zone[11].low_battery = true; zone[13].bypassed = true; settori[1].ready = false; settori[2].ready = false; }
  if (SCENA === 'aperte') settori[3].ready = false;   // aperta una zona oltre la 16: si vede solo dal settore
  if (SCENA === 'memoria') { zone[3].alarm_in_memory = true; settori[1].alarm_in_memory = true; }
  if (SCENA === 'inserito' || SCENA === 'in_corso') Object.assign(settori[1], { armed: true, away: true }), Object.assign(settori[2], { armed: true, away: true });
  if (SCENA === 'in_corso') { zone[2].alarm = true; zone[2].open = true; zone[2].alarm_in_memory = true; settori[1].alarm = true; settori[1].alarm_in_memory = true; }
  for (const [n, v] of Object.entries(forzati.zone)) zone[n].bypassed = v;
  for (const [n, v] of Object.entries(forzati.settori)) Object.assign(settori[n], { armed: v, away: v });
  // Pronto: nessuna zona del settore aperta e non esclusa (il 3 ha una zona aperta oltre la 16, che non si può escludere da qui).
  for (const [n, zz] of Object.entries(SETTORI_ZONE)) if (zz.some(z => zone[z])) settori[n].ready = !zz.some(z => zone[z]?.open && !zone[z].bypassed);
  return { zone, settori, problemi };
}

async function leggi({ pin, nomi }) {
  await new Promise(r => setTimeout(r, 1200));
  letture++;
  if (pin === '0000') return { ok: false, errore: 'pin', durata: 1.2 };
  if (SCENA === 'occupata' && letture > 1) return { ok: false, errore: 'occupata', stadio: 'open_session', durata: 1.2 };
  const s = stato(), seconda = pin === '2222', miei = seconda ? ['3', '4'] : ['1', '2'];
  return { ok: true, modello: 'Absoluta 48', firmware: '4.20', settori: Object.fromEntries(miei.map(n => [n, s.settori[n]])), zone: s.zone,
    settori_zone: seconda ? { 3: [16, 17, 18, 19, 20, 21], 4: [] } : SETTORI_ZONE, problemi: s.problemi,
    ...(nomi ? { nomi: seconda ? NOMI_2 : NOMI } : {}), durata: 1.2 };
}
// Comandi finti: stessa firma di centrale-reale.js. Rifiutano il PIN 0000 come le letture.
async function comando({ pin }, fai) {
  await new Promise(r => setTimeout(r, 600));
  if (pin === '0000') return { ok: false, errore: 'pin' };
  fai();
  return { ok: true };
}
const inserisci = (acc, { settore }) => comando(acc, () => { forzati.settori[settore] = true; });
const disinserisci = (acc, { settore }) => comando(acc, () => { forzati.settori[settore] = false; });
const escludi = (acc, { zona: z }) => comando(acc, () => { forzati.zone[z] = true; });
const includi = (acc, { zona: z }) => comando(acc, () => { forzati.zone[z] = false; });
module.exports = { leggi, inserisci, disinserisci, escludi, includi };
