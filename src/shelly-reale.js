// Shelly veri: unico modulo che parla con prese, relè e sensori (CODE_POLICY §1).
// Con il cloud configurato, letture e comandi passano SEMPRE dal cloud: gli indirizzi in rete locale cambiano (DHCP) e un
// comando locale finirebbe a un altro dispositivo. Senza cloud si usa la rete locale (RPC dei Gen2+). La ricerca guarda
// comunque la rete locale, per trovare anche i dispositivi non collegati al cloud.
// Il cloud accetta circa una richiesta al secondo: le chiamate vanno in fila. La chiave non compare mai negli errori.
const os = require('node:os');

const ATTESA = { ricerca: 1200, presa: 3000, lento: 5000, cloud: 10000 };
const PARALLELE = 48;                       // richieste contemporanee durante la ricerca in rete locale
const MODELLI = {                           // `app` di /shelly (Gen2+) e `code` del cloud → nome leggibile
  PlugSG3: 'Plug S Gen3', PlugS: 'Plug S', Plus2PM: 'Plus 2PM', Plus1PM: 'Plus 1PM', Plus1: 'Plus 1', Pro2PM: 'Pro 2PM',
  'SHHT-1': 'H&T', HTG3: 'H&T Gen3', PlusHT: 'Plus H&T',
};
const nomeModello = (codice) => MODELLI[codice] || codice || 'Shelly';
// dispositivi a più uscite o lontani: un po' più di pazienza prima di passare al cloud
const attesaDi = (d) => (/2PM|Pro/.test(d.modello) ? ATTESA.lento : ATTESA.presa);

// ---- cloud
let coda = Promise.resolve(), ultima = 0;
const nascondi = (testo, chiave) => (chiave ? String(testo).replaceAll(chiave, '***') : String(testo));
function cloud(acc, percorso, corpo, json = false) {
  if (!acc?.chiave || !acc?.server) return Promise.reject(Object.assign(new Error('cloud non configurato'), { senzaCloud: true }));
  const esegui = async () => {
    const attesa = ultima + 1100 - Date.now(); if (attesa > 0) await new Promise(r => setTimeout(r, attesa));
    ultima = Date.now();
    const base = `https://${acc.server}`;
    try {
      const r = await fetch(base + percorso + (json ? '?auth_key=' + encodeURIComponent(acc.chiave) : ''), json
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(ATTESA.cloud) }
        : { method: 'POST', body: new URLSearchParams({ auth_key: acc.chiave, ...corpo }), signal: AbortSignal.timeout(ATTESA.cloud) });
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error('chiave rifiutata dal cloud'), { rifiutata: true });
      if (!r.ok) throw new Error('il cloud ha risposto ' + r.status);
      // Il comando /set/switch del cloud risponde 200 con il corpo vuoto: è un successo, non un errore.
      const t = (await r.text()).trim(), j = t ? JSON.parse(t) : null;
      if (j && j.isok === false) throw Object.assign(new Error('il cloud ha rifiutato la richiesta: ' + JSON.stringify(j.errors || {})), { rifiutata: !!j.errors?.wrong_auth_key || !!j.errors?.invalid_token });
      return j;
    } catch (e) { throw Object.assign(new Error(nascondi(e.name === 'TimeoutError' ? 'il cloud non risponde' : e.message, acc.chiave)), { rifiutata: e.rifiutata }); }
  };
  const p = coda.then(esegui, esegui); coda = p.catch(() => {}); return p;
}

// ---- rete locale
const rpc = (ip, metodo, attesaMs) => fetch(`http://${ip}/rpc/${metodo}`, { signal: AbortSignal.timeout(attesaMs) })
  .then(r => { if (!r.ok) throw new Error('il dispositivo ha risposto ' + r.status); return r.json(); });
const motivo = (e, ms) => (e.name === 'TimeoutError' ? `nessuna risposta (${Math.round(ms / 1000)} s)` : 'non raggiungibile');

// Indirizzi da provare: SHELLY_RETE (es. 192.168.1.0/24) oppure la rete della prima scheda IPv4. Al massimo 1024 indirizzi.
function indirizzi(rete = process.env.SHELLY_RETE) {
  let base, bit;
  if (rete) [base, bit] = rete.split('/');
  else {
    const s = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal);
    if (!s) return [];
    base = s.address; bit = s.cidr ? s.cidr.split('/')[1] : 24;
  }
  bit = Math.max(22, Math.min(30, Number(bit) || 24));
  const n = base.split('.').reduce((a, x) => a * 256 + Number(x), 0) >>> 0;
  const maschera = bit === 0 ? 0 : (0xffffffff << (32 - bit)) >>> 0, primo = (n & maschera) >>> 0, quanti = 2 ** (32 - bit);
  const out = [];
  for (let i = 1; i < quanti - 1; i++) { const x = primo + i; out.push([x >>> 24, (x >> 16) & 255, (x >> 8) & 255, x & 255].join('.')); }
  return out;
}

// Stato Gen2+ (uguale dalla rete locale e dal cloud v2) → { canali: {n: {on, watt, wh, timerFine}}, rssi, aggiornamento }
function daStatoGen2(s = {}) {
  const canali = {};
  for (const [k, v] of Object.entries(s)) {
    const m = k.match(/^switch:(\d+)$/); if (!m) continue;
    canali[m[1]] = { on: !!v.output, watt: typeof v.apower === 'number' ? v.apower : null, wh: v.aenergy?.total ?? null,
      timerFine: v.timer_started_at && v.timer_duration ? Math.round((v.timer_started_at + v.timer_duration) * 1000) : null };
  }
  return { canali, rssi: s.wifi?.rssi ?? null, aggiornamento: s.sys?.available_updates?.stable?.version || null };
}
// Sensore: Gen1 (tmp/hum/bat) o Gen2+ (temperature:0/humidity:0/devicepower:0) dal cloud.
function daSensore(s = {}) {
  const temp = s.tmp?.tC ?? s['temperature:0']?.tC ?? null, um = s.hum?.value ?? s['humidity:0']?.rh ?? null;
  const bat = s.bat?.value ?? s['devicepower:0']?.battery?.percent ?? null;
  const agg = s._updated ? Date.parse(s._updated.replace(' ', 'T') + 'Z') : null;
  return { temp, um, bat, misurato: Number.isFinite(agg) ? agg : null, rssi: s.wifi_sta?.rssi ?? s.wifi?.rssi ?? null };
}
const eSensore = (s) => s && (s.tmp || s['temperature:0']);

async function provaLocale(ip) {
  const info = await rpc(ip, 'Shelly.GetDeviceInfo', ATTESA.ricerca).catch(() => null);
  if (!info?.mac || !(info.gen >= 2)) return null;
  const st = await rpc(ip, 'Shelly.GetStatus', ATTESA.presa).catch(() => ({}));
  const g = daStatoGen2(st), canali = Object.keys(g.canali).map(Number);
  if (!canali.length) return null;                                   // solo prese e relè: gli altri non si comandano da qui
  return { id: info.mac.toLowerCase(), mac: info.mac, modello: nomeModello(info.app), ip, fw: info.ver || null,
    uscite: canali, tipo: canali.length > 1 ? 'luce' : 'presa', soloCloud: false, ...g };
}

// Ricerca: rete locale. Ogni dispositivo: `uscite` = numeri delle uscite, `canali` = loro stato (come leggi()).
// Ricerca: (Gen2+ con uscite) e, con la chiave, il cloud (sensori che dormono e dispositivi fuori rete locale).
// Con il cloud configurato la ricerca guarda SOLO il cloud: un dispositivo trovato solo in rete locale andrebbe comandato
// per indirizzo, che cambia a ogni riavvio (DHCP). Senza cloud, scansione della rete locale.
async function cerca(acc, avanzamento = () => {}) {
  if (usaCloud(acc)) return cercaCloud(acc, avanzamento);
  const ips = indirizzi(), trovati = new Map();
  let fatti = 0, i = 0;
  const lavora = async () => {
    while (i < ips.length) {
      const ip = ips[i++];
      const d = await provaLocale(ip).catch(() => null);
      if (d) trovati.set(d.id, d);
      avanzamento(++fatti / (ips.length + 1), trovati.size);
    }
  };
  await Promise.all(Array.from({ length: PARALLELE }, lavora));
  avanzamento(1, trovati.size);
  return [...trovati.values()];
}
// Tutti i dispositivi dell'account cloud. Se il cloud non risponde la ricerca fallisce: meglio di una lista vuota,
// che segnerebbe tutti come «non più trovati».
async function cercaCloud(acc, avanzamento) {
  avanzamento(0.1, 0);
  const r = await cloud(acc, '/device/all_status', {}), trovati = [];
  for (const [id, s] of Object.entries(r.data?.devices_status || {})) {
    const codice = s._dev_info?.code;
    if (eSensore(s)) trovati.push({ id, mac: s.mac || null, modello: nomeModello(codice || 'SHHT-1'), ip: null, fw: s.update?.old_version || null,
      uscite: [], tipo: 'temperatura', soloCloud: true, cloud: true, ...daSensore(s) });
    else {
      const g = daStatoGen2(s), canali = Object.keys(g.canali).map(Number);
      if (canali.length) trovati.push({ id, mac: s.sys?.mac || null, modello: nomeModello(codice), ip: s.wifi?.sta_ip || null, fw: null,
        uscite: canali, tipo: canali.length > 1 ? 'luce' : 'presa', soloCloud: true, cloud: true, ...g });
    }
  }
  avanzamento(1, trovati.length);
  return trovati;
}

const usaCloud = (acc) => !!(acc?.chiave && acc?.server);
const LOTTO = 10;   // il cloud v2 accetta al massimo 10 dispositivi per richiesta
// Stato di un dispositivo con uscite: cloud se configurato, altrimenti rete locale. Dice anche da dove e in quanto tempo.
async function leggi(d, acc) {
  const t0 = Date.now(), ms = attesaDi(d);
  if (!usaCloud(acc)) {
    if (!d.ip) throw Object.assign(new Error('cloud non configurato'), { senzaCloud: true });
    try { return { ...daStatoGen2(await rpc(d.ip, 'Shelly.GetStatus', ms)), via: 'locale', ms: Date.now() - t0 }; }
    catch (e) { throw Object.assign(new Error('non raggiungibile in rete locale'), { erroreLocale: motivo(e, ms), senzaCloud: true }); }
  }
  const r = await cloud(acc, '/v2/devices/api/get', { ids: [d.id], select: ['status'] }, true);
  const x = Array.isArray(r) ? r[0] : null;
  if (!x?.status || x.online === false) throw new Error('non raggiungibile dal cloud');
  return { ...daStatoGen2(x.status), via: 'cloud', ms: Date.now() - t0 };
}
// Stato di più dispositivi: dal cloud una richiesta ogni 10 (la fila del cloud resta libera per i comandi).
// Risposta: id -> stato come leggi(), oppure { errore } per chi non risponde.
async function leggiMolti(ds, acc) {
  const out = {};
  if (!usaCloud(acc)) {
    await Promise.all(ds.map(async d => { try { out[d.id] = await leggi(d, acc); } catch (e) { out[d.id] = { errore: e }; } }));
    return out;
  }
  for (let i = 0; i < ds.length; i += LOTTO) {
    const lotto = ds.slice(i, i + LOTTO), t0 = Date.now();
    let r = null, errore = null;
    try { r = await cloud(acc, '/v2/devices/api/get', { ids: lotto.map(d => d.id), select: ['status'] }, true); } catch (e) { errore = e; }
    const per = Object.fromEntries((Array.isArray(r) ? r : []).map(x => [String(x.id).toLowerCase(), x]));
    for (const d of lotto) {
      const x = per[String(d.id).toLowerCase()];
      out[d.id] = x?.status && x.online !== false ? { ...daStatoGen2(x.status), via: 'cloud', ms: Date.now() - t0 }
        : { errore: errore || new Error('non raggiungibile dal cloud') };
    }
  }
  return out;
}
// Comando su un'uscita. `durata` (secondi): si inverte da sola alla fine (toggle_after), anche senza l'app.
async function imposta(d, canale, on, durata, acc) {
  const t0 = Date.now(), ms = attesaDi(d);
  if (!usaCloud(acc)) {
    if (!d.ip) throw Object.assign(new Error('cloud non configurato'), { senzaCloud: true });
    try {
      await rpc(d.ip, `Switch.Set?id=${canale}&on=${on ? 'true' : 'false'}${durata ? `&toggle_after=${durata}` : ''}`, ms);
      return { via: 'locale', ms: Date.now() - t0 };
    } catch (e) { throw Object.assign(new Error('non raggiungibile in rete locale'), { erroreLocale: motivo(e, ms), senzaCloud: true }); }
  }
  await cloud(acc, '/v2/devices/api/set/switch', { id: d.id, channel: canale, on: !!on, ...(durata ? { toggle_after: durata } : {}) }, true);
  return { via: 'cloud', ms: Date.now() - t0 };
}
// Sensori (solo cloud): ultima misura di tutti in una chiamata.
async function sensori(acc) {
  const r = await cloud(acc, '/device/all_status', {});
  const out = {};
  for (const [id, s] of Object.entries(r.data?.devices_status || {})) if (eSensore(s)) out[id] = daSensore(s);
  return out;
}
// Storico del sensore: `giorno` (ore) o `settimana` (giorni), solo i punti con una misura. Ora in millisecondi UTC.
async function storico(id, intervallo, acc) {
  const r = await cloud(acc, '/statistics/sensor/values', { id, channel: 0, date_range: intervallo === 'settimana' ? 'week' : 'day' });
  return (r.data?.history || []).filter(h => h.available)
    .map(h => ({ t: Date.parse(h.datetime.replace(' ', 'T') + 'Z'), min: h.min_temperature, max: h.max_temperature }));
}
// Chiave e server: una chiamata leggera; `rifiutata` distingue la chiave sbagliata dal cloud che non risponde.
async function verifica(acc) {
  const r = await cloud(acc, '/device/all_status', {});
  return { dispositivi: Object.keys(r.data?.devices_status || {}).length };
}

module.exports = { cerca, leggi, leggiMolti, imposta, sensori, storico, verifica, _indirizzi: indirizzi, _daStatoGen2: daStatoGen2, _daSensore: daSensore };
