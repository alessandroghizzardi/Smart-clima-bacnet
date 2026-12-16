// FusionSolar vero (API Northbound di Huawei): unico modulo che parla con il cloud del fotovoltaico. Solo letture.
// Limiti di Huawei (vedi ARCHITETTURA.md): login al massimo 5 ogni 10 minuti e il token dura 30 minuti, quindi si riusa;
// le letture «adesso» al massimo una ogni 5 minuti per tipo; i totali circa 25 al giorno. Le richieste vanno in fila,
// una alla volta. Password e token non compaiono mai negli errori né nel registro.
const ATTESA_MS = 15000;
const TOKEN_MS = 25 * 60e3;                 // si rifà il login un po' prima dei 30 minuti
const LOGIN_MAX = 3, LOGIN_FINESTRA = 10 * 60e3;   // tre login in 10 minuti al massimo, ben sotto i 5 di Huawei
const TIPO = { inverter: 1, contatore: 47 };

// Errori con `tipo`: rifiutata (utente o password), limite (troppe richieste), irraggiungibile, permesso (API non abilitata).
const errore = (tipo, msg) => Object.assign(new Error(msg), { tipo });

// Solo HTTPS e solo server FusionSolar: la password non deve poter partire verso un altro indirizzo.
function validaServer(v) {
  let u;
  try { u = new URL(String(v || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password || (u.pathname !== '/' && u.pathname !== '') || u.search || u.hash) return null;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.fusionsolar\.huawei\.com$/.test(u.hostname) ? u.origin : null;
}

let coda = Promise.resolve();
const sessione = { chiave: null, token: null, il: 0 };
const login = [];                           // istanti degli ultimi login

const nascondi = (testo, acc) => [acc?.password, sessione.token].filter(Boolean).reduce((t, s) => t.replaceAll(s, '***'), String(testo));

async function post(acc, percorso, corpo, token) {
  const base = validaServer(acc.server);
  if (!base) throw errore('altro', 'indirizzo del server non ammesso');
  let r;
  try {
    r = await fetch(base + percorso, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'xsrf-token': token } : {}) },
      body: JSON.stringify(corpo), signal: AbortSignal.timeout(ATTESA_MS) });
  } catch (e) { throw errore('irraggiungibile', e.name === 'TimeoutError' ? 'FusionSolar non risponde' : 'FusionSolar non raggiungibile'); }
  if (r.status === 429) throw errore('limite', 'Huawei chiede di fare meno richieste');
  if (!r.ok) throw errore('irraggiungibile', 'FusionSolar ha risposto ' + r.status);
  let j;
  try { j = await r.json(); } catch { throw errore('irraggiungibile', 'risposta di FusionSolar non leggibile'); }
  return { r, j };
}

async function entra(acc) {
  const ora = Date.now();
  while (login.length && login[0] < ora - LOGIN_FINESTRA) login.shift();
  if (login.length >= LOGIN_MAX) throw errore('limite', 'troppi accessi a FusionSolar in pochi minuti');
  login.push(ora);
  const { r, j } = await post(acc, '/thirdData/login', { userName: acc.utente, systemCode: acc.password });
  const token = r.headers.get('xsrf-token') || (r.headers.get('set-cookie') || '').match(/XSRF-TOKEN=([^;]+)/)?.[1];
  if (j?.failCode === 407) throw errore('limite', 'Huawei chiede di fare meno richieste');
  if (!j?.success || !token) throw errore('rifiutata', 'Huawei ha rifiutato utente o password');
  Object.assign(sessione, { chiave: acc.server + '|' + acc.utente, token, il: ora });
}

// Una chiamata con login automatico: token riusato finché vale, un nuovo login se Huawei dice che la sessione è scaduta (305).
function chiama(acc, percorso, corpo) {
  const esegui = async () => {
    try {
      for (let tentativo = 0; tentativo < 2; tentativo++) {
        if (sessione.chiave !== acc.server + '|' + acc.utente || !sessione.token || Date.now() - sessione.il > TOKEN_MS) await entra(acc);
        const { j } = await post(acc, percorso, corpo, sessione.token);
        if (j?.failCode === 305) { sessione.token = null; continue; }
        if (j?.failCode === 407) throw errore('limite', 'Huawei chiede di fare meno richieste');
        if (j?.failCode === 401) throw errore('permesso', 'l\'utente API non ha accesso a questi dati');
        if (!j?.success) throw errore('altro', `FusionSolar ha rifiutato la richiesta (codice ${j?.failCode ?? '?'})`);
        return j.data;
      }
      throw errore('rifiutata', 'Huawei chiede di nuovo utente e password');
    } catch (e) { throw errore(e.tipo || 'altro', nascondi(e.message, acc)); }
  };
  const p = coda.then(esegui, esegui); coda = p.catch(() => {}); return p;
}

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// Impianto e dispositivi (la prima voce dell'elenco): nome, posizione per alba e tramonto, inverter e contatore.
async function prova(acc) {
  const imp = (await chiama(acc, '/thirdData/stations', { pageNo: 1 }))?.list?.[0];
  if (!imp) throw errore('altro', 'nessun impianto visibile con questo utente API');
  const disp = await chiama(acc, '/thirdData/getDevList', { stationCodes: imp.plantCode }) || [];
  const inv = disp.find(d => d.devTypeId === TIPO.inverter), met = disp.find(d => d.devTypeId === TIPO.contatore);
  if (!inv) throw errore('altro', 'nell\'impianto non c\'è un inverter');
  return {
    codice: imp.plantCode, nome: imp.plantName || 'Impianto', potenza: num(imp.capacity),
    lat: num(imp.latitude ?? inv.latitude), lon: num(imp.longitude ?? inv.longitude),
    inverter: { id: String(inv.id), modello: inv.invType || inv.model || 'Inverter' }, contatore: met ? { id: String(met.id) } : null,
  };
}

// Adesso: potenza del fotovoltaico e del contatore (kW, + = ceduta in rete) e totali di oggi. Tre chiamate.
async function adesso(acc, imp) {
  const st = (await chiama(acc, '/thirdData/getStationRealKpi', { stationCodes: imp.codice }))?.[0]?.dataItemMap || {};
  const inv = (await chiama(acc, '/thirdData/getDevRealKpi', { devIds: imp.inverter.id, devTypeId: TIPO.inverter }))?.[0]?.dataItemMap || {};
  const met = imp.contatore ? (await chiama(acc, '/thirdData/getDevRealKpi', { devIds: imp.contatore.id, devTypeId: TIPO.contatore }))?.[0]?.dataItemMap || {} : {};
  const w = num(met.active_power);
  return { ts: Date.now(), fv: num(inv.active_power), rete: w === null ? null : w / 1000, inverterAcceso: inv.inverter_state === 512,
    oggi: { prodotto: num(st.day_power), consumato: num(st.day_use_energy), immesso: num(st.day_on_grid_energy) } };
}

// Curva di un giorno ogni 5 minuti: [ts, kW fotovoltaico, kW contatore]. Due chiamate.
async function curva(acc, imp, inizioGiorno) {
  const serie = async (id, tipo) => new Map(((await chiama(acc, '/thirdData/getDevFiveMinutes', { devIds: id, devTypeId: tipo, collectTime: inizioGiorno })) || [])
    .map(x => [x.collectTime, num(x.dataItemMap?.active_power)]));
  const fv = await serie(imp.inverter.id, TIPO.inverter), met = imp.contatore ? await serie(imp.contatore.id, TIPO.contatore) : new Map();
  return [...new Set([...fv.keys(), ...met.keys()])].sort((a, b) => a - b)
    .map(ts => [ts, fv.get(ts) ?? null, met.get(ts) == null ? null : met.get(ts) / 1000]);
}

// Totali in kWh per giorno del mese, mese dell'anno o anno: [ts inizio periodo, {prodotto, consumato, immesso, autoconsumo, comprato}].
const KPI = { giorno: '/thirdData/getKpiStationDay', mese: '/thirdData/getKpiStationMonth', anno: '/thirdData/getKpiStationYear' };
async function totali(acc, imp, tipo, quando) {
  return ((await chiama(acc, KPI[tipo], { stationCodes: imp.codice, collectTime: quando })) || []).map(x => {
    const m = x.dataItemMap || {};
    return [x.collectTime, { prodotto: num(m.inverter_power ?? m.PVYield), consumato: num(m.use_power), immesso: num(m.ongrid_power), autoconsumo: num(m.selfUsePower), comprato: num(m.buyPower) }];
  });
}

module.exports = { validaServer, prova, adesso, curva, totali };
