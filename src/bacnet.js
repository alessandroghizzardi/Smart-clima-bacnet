const Bacnet = require('node-bacnet');
const cfg = require('./config');
const { limita } = require('./engine/logic');
const mappa = cfg.leggiFile('bacnet-map');

const PRESENT_VALUE = 85;
// tag applicativi BACnet: 4 = REAL, 9 = ENUMERATED, 2 = UNSIGNED_INT
// modeCmd e fanCmd sono multi-state-value (tipo 14): il valore si scrive come UNSIGNED, non ENUMERATED (altrimenti INVALID_DATA_TYPE)
const TAG = { UNSIGNED: 2, REAL: 4, ENUM: 9 };

const ipImpianto = () => { if (!cfg.bacnet.ip) throw new Error('IP del gateway BACnet non configurato (AC_IP nel file .env o Impostazioni nell\'app)'); return cfg.bacnet.ip; };

// Il client UDP si crea alla prima richiesta. Dopo ERRORI_RICREA errori di fila (o un errore del socket) si chiude
// e il successivo si ricrea da zero: così un socket rimasto in uno stato strano non blocca l'app fino al riavvio.
const ERRORI_RICREA = 3;
let client, errori = 0;
let lettureKo = 0;   // letture di stato fallite di fila
function chiudiClient() { try { client && client.close(); } catch { /* già chiuso */ } client = null; errori = 0; }
function getClient() {
  if (!client) {
    const o = { port: cfg.bacnet.localPort, apduTimeout: cfg.bacnet.timeoutMs };
    if (cfg.bacnet.iface) o.interface = cfg.bacnet.iface;
    client = new Bacnet(o);
    client.on('error', e => { console.error('[bacnet] errore del socket:', e.message); chiudiClient(); });
  }
  return client;
}
const p = (fn) => new Promise((res, rej) => fn((err, v) => err ? rej(err) : res(v)));
const conta = (pr) => pr.then(v => { errori = 0; return v; }, e => { if (++errori >= ERRORI_RICREA) chiudiClient(); throw e; });

// Coda: una richiesta BACnet alla volta, per non affollare l'impianto
let coda = Promise.resolve();
const serializza = (fn) => { const r = coda.then(() => conta(fn())); coda = r.catch(() => {}); return r; };

// Valore di una proprietà letta; null se manca o non è un valore semplice (lettura mancante, non un errore).
function valoreDa(entry) {
  const v = entry?.value?.[0]?.value;
  return v === undefined || v === null || typeof v === 'object' ? null : v;
}

// Letture in più, solo informative: umidità della stanza, ThermoStatus (Thermo ON: l'unità sta chiedendo potenza;
// Thermo OFF: accesa ma ferma perché la stanza è al setpoint), filtro da pulire e codice d'errore LG (0 = nessuno). Su AC Smart 5 ogni unità ha i suoi oggetti a un passo
// fisso da StartStopCommand: se la mappa non ha la voce, l'oggetto si ricava da lì. Solo letture, mai scritture.
const EXTRA = {   // type 3 = binary-input, 0 = analog-input
  filtro: { type: 3, passo: 4 }, codice: { type: 0, passo: 15 }, thermo: { type: 3, passo: 48 }, umidita: { type: 0, passo: 56 },
};
const VUOTO = { thermo: null, umidita: null, filtro: null, codice: null };
const oggettoExtra = (m, v) => m[v] || (m.startStopCmd ? { type: EXTRA[v].type, instance: m.startStopCmd.instance + EXTRA[v].passo } : null);
// Valori letti → { thermo, filtro: true/false/null, umidita: 1–100 o null, codice: intero ≥ 0 o null }:
// un valore fuori forma è una lettura mancante.
const bin = (x) => x === 1 ? true : x === 0 ? false : null;
function valoriExtra({ thermo, umidita, filtro, codice } = {}) {
  return {
    thermo: bin(thermo),
    umidita: typeof umidita === 'number' && umidita > 0 && umidita <= 100 ? Math.round(umidita) : null,
    filtro: bin(filtro),
    codice: Number.isInteger(codice) && codice >= 0 && codice < 1000 ? codice : null,
  };
}
// Una richiesta a parte, dopo quella principale: se il gateway la rifiuta, le letture principali non ne risentono
// e per PAUSA_EXTRA_MS non si riprova (così un timeout ripetuto non rallenta la coda dei comandi).
const PAUSA_EXTRA_MS = 3600e3;
let extraKoFino = 0;
async function leggiExtra(unita) {
  if (Date.now() < extraKoFino) return {};
  const ogg = unita.flatMap(u => Object.keys(EXTRA).map(v => [u, v, oggettoExtra(mappa[u], v)])).filter(x => x[2]);
  if (!ogg.length) return {};
  try {
    const res = await serializza(() => p(cb => getClient().readPropertyMultiple(ipImpianto(),
      ogg.map(([, , o]) => ({ objectId: { type: o.type, instance: o.instance }, properties: [{ id: PRESENT_VALUE }] })), cb)));
    const letti = new Map();
    for (const o of res?.values || []) if (o?.objectId) letti.set(`${o.objectId.type}:${o.objectId.instance}`, valoreDa(o.values?.[0]));
    const g = (u, v) => { const o = oggettoExtra(mappa[u], v); return o ? letti.get(`${o.type}:${o.instance}`) ?? null : null; };
    return Object.fromEntries(unita.map(u => [u, valoriExtra(Object.fromEntries(Object.keys(EXTRA).map(v => [v, g(u, v)])))]));
  } catch (e) {
    console.error('[bacnet] letture in più (umidità, thermo, filtro, codice) non riuscite, riprovo tra un\'ora:', e.message);
    extraKoFino = Date.now() + PAUSA_EXTRA_MS;
    return {};
  }
}

// Legge lo stato di tutte le unità con una sola richiesta ReadPropertyMultiple (più quella delle letture in più)
async function leggiStato() {
  const unita = Object.keys(mappa);
  const voci = ['startStopStatus', 'setTempStatus', 'roomTemp', 'modeStatus', 'fanStatus', 'swingStatus', 'alarm'];
  // limiti del setpoint (TempRangeLower/UpperLimitStatus, analog-input in sola lettura): letti solo se la mappa li ha.
  // Gli oggetti …LimitCommand non sono nella mappa e l'app non li scrive mai.
  const facoltative = ['tempMin', 'tempMax'];
  const vociDi = (u) => [...voci, ...facoltative.filter(v => mappa[u][v])];
  const richiesta = [];
  for (const u of unita) for (const v of vociDi(u))
    richiesta.push({ objectId: { type: mappa[u][v].type, instance: mappa[u][v].instance }, properties: [{ id: PRESENT_VALUE }] });
  // la lettura è idempotente: un timeout isolato si ritenta una volta (le scritture invece mai). Se l'ultima lettura
  // era già fallita l'impianto è probabilmente giù: niente secondo tentativo, così l'esito arriva in un solo timeout.
  const leggi = () => serializza(() => p(cb => getClient().readPropertyMultiple(ipImpianto(), richiesta, cb)));
  const res = await leggi().catch(e => /TIMEOUT/.test(e.message) && !lettureKo ? leggi() : Promise.reject(e))
    .then(r => { lettureKo = 0; return r; }, e => { lettureKo++; throw e; });
  if (!res || !Array.isArray(res.values)) throw new Error('risposta BACnet incompleta (nessun valore)');
  const perOggetto = new Map();
  for (const o of res.values) if (o?.objectId) perOggetto.set(`${o.objectId.type}:${o.objectId.instance}`, valoreDa(o.values?.[0]));
  const out = {};
  for (const u of unita) {
    const g = (v) => !mappa[u][v] ? null : perOggetto.get(`${mappa[u][v].type}:${mappa[u][v].instance}`) ?? null;
    const num = (v) => { const x = g(v); return typeof x === 'number' && Number.isFinite(x) ? x : null; };
    out[u] = {
      acceso: g('startStopStatus') === 1,
      setpoint: num('setTempStatus'),
      temp: num('roomTemp'),
      modo: g('modeStatus'),      // 1 COOL, 2 DRY, 3 FAN, 4 AUTO, 5 HEAT
      ventola: g('fanStatus'),    // 1 LOW, 2 MIDDLE, 3 HIGH, 4 AUTO
      oscillazione: g('swingStatus') === 1,   // solo on/off: l'impianto non espone "Auto"
      allarme: g('alarm') === 1,
      tmin: num('tempMin'),       // null se la mappa non ha l'oggetto: vale cfg.setpoint
      tmax: num('tempMax'),
    };
  }
  const extra = await leggiExtra(unita);
  for (const u of unita) Object.assign(out[u], extra[u] || VUOTO);
  return out;
}

// Unità esterne (AC Smart 5, oggetti fissi del gateway, non nella mappa delle unità): sbrinamento in corso (DEFROST),
// temperatura dell'aria esterna e modo di funzionamento. Solo letture, una richiesta a parte. Da verificare sul campo:
// nella lettura completa degli oggetti valevano tutti 0 (forse il gateway non li aggiorna).
// Esterna 2: stessi oggetti dell'esterna 1 a +256.
const ESTERNA_1 = { sbrinamento: { type: 3, instance: 196901 }, aria: { type: 0, instance: 196877 }, modo: { type: 13, instance: 196878 } };
const piu = (m, d) => Object.fromEntries(Object.entries(m).map(([k, o]) => [k, { type: o.type, instance: o.instance + d }]));
const ESTERNE = [1, 2].map(n => ({ n, ...piu(ESTERNA_1, (n - 1) * 256) }));
const VOCI_ESTERNE = Object.keys(ESTERNA_1);
// Valori letti → { sbrinamento: true/false/null, aria: °C o null, modo: intero ≥ 0 o null }: fuori forma = lettura mancante.
function valoriEsterna({ sbrinamento, aria, modo } = {}) {
  return {
    sbrinamento: bin(sbrinamento),
    aria: typeof aria === 'number' && Number.isFinite(aria) && aria > -50 && aria < 70 ? Math.round(aria * 10) / 10 : null,
    modo: Number.isInteger(modo) && modo >= 0 && modo < 100 ? modo : null,
  };
}
async function leggiEsterne() {
  const ogg = ESTERNE.flatMap(e => VOCI_ESTERNE.map(v => e[v]));
  const res = await serializza(() => p(cb => getClient().readPropertyMultiple(ipImpianto(),
    ogg.map(o => ({ objectId: o, properties: [{ id: PRESENT_VALUE }] })), cb)));
  const letti = new Map();
  for (const o of res?.values || []) if (o?.objectId) letti.set(`${o.objectId.type}:${o.objectId.instance}`, valoreDa(o.values?.[0]));
  return ESTERNE.map(e => {
    const g = (v) => letti.get(`${e[v].type}:${e[v].instance}`) ?? null;
    return { n: e.n, ...valoriEsterna(Object.fromEntries(VOCI_ESTERNE.map(v => [v, g(v)]))) };
  });
}

// TEMPORANEO (diagnosi fino al prossimo sbrinamento, poi si toglie): tutti gli oggetti del gateway, SOLO lettura.
// Ogni unità interna: 71 oggetti da StartStopCommand (passo = indice). Ogni esterna: 4 blocchi da 37 oggetti
// (outdoor, slave1–3, a +64), sistema 2 a +256. Generali: 14 oggetti da 327681. Voce: 'tipo:nome'.
const OGG_UNITA = ('4:StartStopCommand 3:StartStopStatus 4:LockCommand 3:LockStatus 3:FilterSign 5:FilterSignReset 14:AirConModeCommand ' +
  '13:AirConModeStatus 4:SwingCommand 3:SwingStatus 14:FanSpeedCommand 13:FanSpeedStatus 2:SetRoomTemp 0:RoomTemp 3:Alarm 0:MalfunctionCode ' +
  '14:UserModeCommand 13:UserModeStatus 0:SetTempStatus 0:AccumulatedPower 14:UserModeAcCommand 13:UserModeAcStatus 4:UserModeAcOperCommand ' +
  '3:UserModeAcOperStatus 4:HumidifierOperCommand 3:HumidifierOperStatus 2:TempRangeUpperLimitCommand 2:TempRangeLowerLimitCommand ' +
  '0:TempRangeUpperLimitStatus 0:TempRangeLowerLimitStatus 4:ModeLockCommand 3:ModeLockStatus 4:FanLockCommand 3:FanLockStatus ' +
  '4:OccupancyCommand 3:OccupancyStatus 2:2SetCoolingTempCommand 0:2SetCoolingTempStatus 2:2SetHeatingTempCommand 0:2SetHeatingTempStatus ' +
  '2:2SetCoolUpperLimitCommand 0:2SetCoolUpperLimitStatus 2:2SetCoolLowerLimitCommand 0:2SetCoolLowerLimitStatus 2:2SetHeatUpperLimitCommand ' +
  '0:2SetHeatUpperLimitStatus 2:2SetHeatLowerLimitCommand 0:2SetHeatLowerLimitStatus 3:ThermoStatus 0:AccumulatedGas 3:DustSensorAvail ' +
  '4:AirCleaningOperCommand 3:AirCleaningOperStatus 0:FineDustStatus 0:UltraFineDustStatus 0:SuperUltraFineDustStatus 0:HumidityStatus ' +
  '3:ComfortCoolingAvail 4:ComfortCoolingOperCommand 3:ComfortCoolingOperStatus 2:ComfortCoolingStepCommand 0:ComfortCoolingStepStatus ' +
  '3:HumanDetectionAvail 14:HumanDetectionOperCommand 13:HumanDetectionOperStatus 14:HumanDetectionWindCommand 13:HumanDetectionWindStatus ' +
  '14:HumanDetectionTimeCommand 13:HumanDetectionTimeStatus 4:HotelCheckinCommand 14:HotelModeCommand').split(' ');
const OGG_ESTERNA = ('3:CompressorOperation 13:RefrigerantType 0:Fan1Frequency 0:HighPressure 0:LowPressure 0:CompressorSunctionTemp ' +
  '0:LiquidPipeTemp 0:HeatExchangeTemp 0:OutdoorUnitEEV 0:Over-coolerEEV 3:HotGasValve 0:InverterDischargeTemp 0:AirTemp 13:OperationMode ' +
  '0:ErrorCode 0:Inverter1CompressorFrequency 0:Inverter2CompressorFrequency 0:Fan2Frequency 0:Inverter2DischargeTemp 0:Std1DischargeTemp ' +
  '0:Std2DischargeTemp 0:UpperHexTemp 0:LowerHexTemp 0:SubCoolPipeInTemp 0:SubCoolPipeOutTemp 0:SubEevPulse 0:OilEqualizingEEV 0:ViEev1 ' +
  '0:ViEev2 3:Inverter1Heater 3:Inverter2Heater 3:Inverter1OilSensor 3:Inverter2OilSensor 3:Inverter1Backup 3:Inverter2Backup 3:DDC 3:DEFROST').split(' ');
const OGG_GENERALI = ('4:AllStartStopCommand 2:AllSetRoomTempCommand 4:AllTempLockCommand 0:TotalAccumulatedPower 4:PeakStartStopCommand ' +
  '3:PeakStartStopStatus 2:PeakShiftTimeCommand 0:PeakShiftTimeStatus 2:PeakTargetCommand 0:PeakTargetStatus 0:PeakCurrentStatus ' +
  '4:RemoteShutDownCommand 4:TempUnitCommand 3:TempUnitStatus').split(' ');
// Gruppi di oggetti, uno per richiesta: [{ gruppo, oggetti: [{ nome, type, instance }] }]
function oggettiTutti() {
  const blocco = (voci, base, nome) => voci.map((v, i) => { const [t, n] = v.split(':'); return { nome: nome(n), type: Number(t), instance: base + i }; });
  const gruppi = [];
  for (const [u, m] of Object.entries(mappa)) if (m.startStopCmd) gruppi.push({ gruppo: `unità ${u}`, oggetti: blocco(OGG_UNITA, m.startStopCmd.instance, n => `${n} ${u}`) });
  for (const s of [1, 2]) ['outdoor', 'slave1', 'slave2', 'slave3'].forEach((b, k) =>
    gruppi.push({ gruppo: `${b} ${s}`, oggetti: blocco(OGG_ESTERNA, 196865 + (s - 1) * 256 + k * 64, n => `${b} ${n} ${s}`) }));
  gruppi.push({ gruppo: 'generali', oggetti: blocco(OGG_GENERALI, 327681, n => `general ${n}`) });
  return gruppi;
}
// Legge tutti gli oggetti, una richiesta per gruppo nella coda (così i comandi si alternano alle letture).
// → { valori: Map nome → valore (null se non letto), ko: gruppi non letti }. Numeri arrotondati a 2 decimali.
async function leggiTutto() {
  const valori = new Map(); let ko = 0, giu = false;
  for (const { oggetti } of oggettiTutti()) {
    if (giu) { ko++; for (const o of oggetti) valori.set(o.nome, null); continue; }   // gateway che non risponde: non si insiste
    try {
      const res = await serializza(() => p(cb => getClient().readPropertyMultiple(ipImpianto(),
        oggetti.map(o => ({ objectId: { type: o.type, instance: o.instance }, properties: [{ id: PRESENT_VALUE }] })), cb)));
      const letti = new Map();
      for (const o of res?.values || []) if (o?.objectId) letti.set(`${o.objectId.type}:${o.objectId.instance}`, valoreDa(o.values?.[0]));
      for (const o of oggetti) {
        const v = letti.get(`${o.type}:${o.instance}`) ?? null;
        valori.set(o.nome, typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : v);
      }
    } catch (e) { ko++; giu = /TIMEOUT/.test(e.message); for (const o of oggetti) valori.set(o.nome, null); }
  }
  return { valori, ko };
}

async function scrivi(unita, voce, tag, valore) {
  const o = mappa[unita] && mappa[unita][voce];
  if (!o) throw new Error(`unità o voce sconosciuta: ${unita}/${voce}`);
  if (!Number.isFinite(valore)) throw new Error(`valore non valido per ${unita}/${voce}: ${valore}`);   // mai NaN verso l'impianto
  await serializza(() => p(cb => getClient().writeProperty(ipImpianto(),
    { type: o.type, instance: o.instance }, PRESENT_VALUE, [{ type: tag, value: valore }], cb)));
}

const accendi = (u, on) => scrivi(u, 'startStopCmd', TAG.ENUM, on ? 1 : 0);
const imposta = (u, t) => {
  const v = limita(t, cfg.setpoint);              // ultima difesa: numero finito, dentro i limiti, passi da 0,5
  return scrivi(u, 'setTempCmd', TAG.REAL, v).then(() => v);
};
const modo = (u, m) => scrivi(u, 'modeCmd', TAG.UNSIGNED, m);
const ventola = (u, f) => scrivi(u, 'fanCmd', TAG.UNSIGNED, f);
const oscillazione = (u, on) => scrivi(u, 'swingCmd', TAG.ENUM, on ? 1 : 0);

module.exports = { _oggettoExtra: oggettoExtra, _valoriExtra: valoriExtra, _valoriEsterna: valoriEsterna, _oggettiTutti: oggettiTutti, leggiStato, leggiEsterne, leggiTutto, accendi, imposta, modo, ventola, oscillazione, unita: () => Object.keys(mappa), chiudi: chiudiClient };
