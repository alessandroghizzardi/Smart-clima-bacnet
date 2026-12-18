// Casa (Shelly): logica pura di engine/casa.js e lettura dello stato Shelly (shelly-reale.js, senza rete).
const test = require('node:test'), assert = require('node:assert/strict');
const C = require('../src/engine/casa');
const reale = require('../src/shelly-reale');

const ambienti = [{ id: '1', nome: 'Soggiorno' }, { id: '2', nome: 'Esterno' }];
const disp = [
  { id: 'p1', modello: 'Plug S Gen3', tipo: 'presa', nome: 'Stufetta', ambiente_id: 1, uscite: [{ canale: 0, nome: null, tipo: 'presa', mai_spegnere: 0 }] },
  { id: 'r2', modello: 'Plus 2PM', tipo: 'luce', nome: 'Luci esterne', ambiente_id: 2, uscite: [
    { canale: 0, nome: 'Portico', tipo: 'luce', mai_spegnere: 0 }, { canale: 1, nome: 'Giardino', tipo: 'luce', mai_spegnere: 1 }] },
  { id: 'nuovo', modello: 'Plug S Gen3', tipo: 'presa', nome: null, uscite: [{ canale: 0, tipo: 'presa' }] },
  { id: 'via', modello: 'Plug S Gen3', tipo: 'presa', nome: 'Lavanderia', assente: true, uscite: [{ canale: 0, tipo: 'presa' }] },
  { id: 'ht', modello: 'H&T', tipo: 'temperatura', nome: 'H&T esterno', ambiente_id: 2, uscite: [] },
];
const ORA = 1_800_000_000_000;
const stati = {
  p1: { raggiungibile: true, via: 'locale', canali: { 0: { on: true, watt: 1250.4 } } },
  r2: { raggiungibile: true, via: 'cloud', canali: { 0: { on: true, watt: 24 }, 1: { on: true, watt: 9 } } },
  ht: { temp: 6.8, um: 78, bat: 82, misurato: ORA - 2 * 3600e3, raggiungibile: true },
};

test('uscite: solo dispositivi con un nome e presenti; nome del canale o del dispositivo, stanza', () => {
  const u = C.uscite(disp, stati, ambienti);
  assert.deepEqual(u.map(x => [x.chiave, x.nome, x.stanza, x.on]), [['p1:0', 'Stufetta', 'Soggiorno', true], ['r2:0', 'Portico', 'Esterno', true], ['r2:1', 'Giardino', 'Esterno', true]]);
  assert.equal(u[1].dispositivo, 'Luci esterne');
  assert.equal(u[1].piu, true);
});

test('riepilogo e «Spegni tutto»: chi è segnato «non spegnere mai» resta acceso', () => {
  const u = C.uscite(disp, stati, ambienti), s = C.sensori(disp, stati, ambienti, ORA);
  assert.deepEqual(C.riepilogo(u, s), { accesi: 3, watt: 1283, daControllare: 0, totale: 4 });
  const p = C.pianoSpegni(u);
  assert.deepEqual(p.spegni.map(x => x.chiave), ['p1:0', 'r2:0']);
  assert.deepEqual(p.restano.map(x => x.chiave), ['r2:1']);
});

test('da controllare: comando non arrivato, dispositivo che non risponde, dato vecchio, batteria', () => {
  const st = { ...stati, p1: { ...stati.p1, raggiungibile: false, letto_il: ORA - 600e3 }, ht: { ...stati.ht, misurato: ORA - 7 * 3600e3 } };
  const u = C.uscite(disp, st, ambienti, { 'r2:0': { ok: false, il: ORA, on: false } }), s = C.sensori(disp, st, ambienti, ORA);
  assert.deepEqual(C.daControllare(u, s).map(x => [x.chiave, x.problema, x.azione]),
    [['p1:0', 'irraggiungibile', 'rileggi'], ['r2:0', 'comando', 'riprova'], ['ht', 'vecchio', undefined]]);
  const s2 = C.sensori(disp, { ht: { ...stati.ht, bat: 12 } }, ambienti, ORA);
  assert.equal(C.daControllare([], s2)[0].problema, 'batteria');
});

test('consumo di oggi dal contatore di energia', () => {
  assert.equal(C.kwhOggi({ wh_inizio: 1000, wh_ultimo: 2234 }), 1.2);
  assert.equal(C.kwhOggi(null), null);
});

test('validazione del foglio di configurazione', () => {
  const v = C.validaDispositivo({ nome: '  Luci   esterne ', ambiente: '2', uscite: [{ canale: 0, nome: 'Portico' }, { canale: 1, nome: 'Giardino', maiSpegnere: true }] }, disp[1], ambienti);
  assert.deepEqual(v, { nome: 'Luci esterne', ambiente_id: 2, uscite: [{ canale: 0, nome: 'Portico', tipo: 'luce', mai_spegnere: 0, nascosta: 0 }, { canale: 1, nome: 'Giardino', tipo: 'luce', mai_spegnere: 1, nascosta: 0 }] });
  assert.equal(C.validaDispositivo({ nome: 'Stufetta', ambiente: 'nessuna' }, disp[0], ambienti).ambiente_id, null);
  assert.throws(() => C.validaDispositivo({ nome: '' }, disp[0], ambienti), /Dai un nome/);
  assert.throws(() => C.validaDispositivo({ nome: 'x', ambiente: '9' }, disp[0], ambienti), /Stanza non trovata/);
  assert.throws(() => C.validaDispositivo({ nome: 'x', uscite: [{ canale: 0, tipo: 'frigo' }] }, disp[0], ambienti), /luce o una presa/);
});

test('validazione di comandi e chiave del cloud', () => {
  assert.deepEqual(C.validaComando({ id: 'p1', on: true, minuti: 60 }), { id: 'p1', canale: 0, on: true, durata: 3600 });
  assert.throws(() => C.validaComando({ id: 'p1', on: 'si' }), /Comando non valido/);
  assert.throws(() => C.validaComando({ id: 'p1', on: true, minuti: 45 }), /Durata/);
  assert.throws(() => C.validaComando({ id: 'p1', on: false, minuti: 30 }), /Durata/);
  assert.deepEqual(C.validaCloud({ chiave: ' abc ', server: 'https://SHELLY-12-eu.shelly.cloud/' }), { chiave: 'abc', server: 'shelly-12-eu.shelly.cloud' });
  assert.throws(() => C.validaCloud({ chiave: 'a b', server: 'shelly-12-eu.shelly.cloud' }), /senza spazi/);
  assert.throws(() => C.validaCloud({ chiave: 'abc', server: 'esempio.com' }), /server/);
});

test('stato Shelly: uscite, timer, sensori Gen1 e Gen2+, indirizzi da cercare', () => {
  const g = reale._daStatoGen2({ 'switch:0': { output: true, apower: 24.5, aenergy: { total: 1200 }, timer_started_at: 100, timer_duration: 60 }, 'switch:1': { output: false }, wifi: { rssi: -70 } });
  assert.deepEqual(g.canali, { 0: { on: true, watt: 24.5, wh: 1200, timerFine: 160000 }, 1: { on: false, watt: null, wh: null, timerFine: null } });
  assert.equal(g.rssi, -70);
  assert.deepEqual(reale._daSensore({ tmp: { tC: 6.8 }, hum: { value: 78 }, bat: { value: 82 }, _updated: '2026-12-09 10:00:00' }),
    { temp: 6.8, um: 78, bat: 82, misurato: Date.UTC(2026, 11, 9, 10), rssi: null });
  assert.equal(reale._daSensore({ 'temperature:0': { tC: 21 }, 'humidity:0': { rh: 50 }, 'devicepower:0': { battery: { percent: 60 } } }).bat, 60);
  const ip = reale._indirizzi('192.0.2.77/24');
  assert.equal(ip.length, 254); assert.equal(ip[0], '192.0.2.1'); assert.equal(ip.at(-1), '192.0.2.254');
  assert.equal(reale._indirizzi('10.0.0.5/16').length, 1022);   // al massimo una /22
});

test('sensore esterno: scelta salvata, poi «estern» nel nome o nella stanza, poi l\'unico sensore', () => {
  const a = { id: 'a', nome: 'Sensore soggiorno', stanza: 'Soggiorno' }, b = { id: 'b', nome: 'Giardino', stanza: 'Esterno' };
  assert.equal(C.esterno([a], undefined), 'a');
  assert.equal(C.esterno([a, b], undefined), 'b');
  assert.equal(C.esterno([a, { ...b, stanza: null }], undefined), null);
  assert.equal(C.esterno([a, b], { id: 'a' }), 'a');
  assert.equal(C.esterno([a, b], { id: null }), null);
  assert.equal(C.esterno([b], { id: 'sparito' }), null);
});

test('uscite: canali senza nome di un dispositivo a più canali prendono «· canale N»', () => {
  const d = { id: 'x', nome: 'Luci', tipo: 'luce', uscite: [{ canale: 0, nome: null, tipo: 'luce' }, { canale: 1, nome: 'Giardino', tipo: 'luce' }] };
  assert.deepEqual(C.uscite([d], {}, [], {}).map(u => u.nome), ['Luci · canale 1', 'Giardino']);
});

test('canale nascosto: non compare in Casa; non si possono nascondere tutti', () => {
  const d = { id: 'x', nome: 'Luci', tipo: 'luce', uscite: [{ canale: 0, nome: 'Portico', tipo: 'luce' }, { canale: 1, nome: null, tipo: 'luce', nascosta: 1 }] };
  assert.deepEqual(C.uscite([d], {}, [], {}).map(u => u.nome), ['Portico']);
  assert.equal(C.validaDispositivo({ nome: 'Luci', uscite: [{ canale: 1, nascosta: false }] }, d, []).uscite[1].nascosta, 0);
  assert.throws(() => C.validaDispositivo({ nome: 'Luci', uscite: [{ canale: 0, nascosta: true }] }, d, []), /Almeno un canale/);
});

// Il cloud risponde al comando /set/switch con 200 e corpo vuoto: il comando è arrivato, non va segnato come non arrivato.
test('comando dal cloud: risposta 200 vuota = comando arrivato', async () => {
  const fetchVero = global.fetch, chiamate = [];
  global.fetch = async (url) => { chiamate.push(String(url)); return new Response('', { status: 200 }); };
  try {
    const r = await reale.imposta({ id: 'abc', soloCloud: true }, 0, true, 0, { chiave: 'k', server: 'esempio.invalid' });
    assert.equal(r.via, 'cloud');
    assert.equal(chiamate.length, 1);
    assert.match(chiamate[0], /\/v2\/devices\/api\/set\/switch/);
  } finally { global.fetch = fetchVero; }
});

test('con il cloud configurato letture e comandi non usano mai la rete locale', async () => {
  const fetchVero = global.fetch, chiamate = [];
  global.fetch = async (url) => {
    chiamate.push(String(url));
    return new Response(/api\/get/.test(url) ? JSON.stringify([{ id: 'aa', online: true, status: { 'switch:0': { output: true, apower: 5 } } }]) : '', { status: 200 });
  };
  try {
    const acc = { chiave: 'k', server: 'esempio.invalid' }, d = { id: 'aa', ip: '192.0.2.9', modello: 'Plus 2PM' };
    await reale.imposta(d, 0, true, 0, acc);
    const molti = await reale.leggiMolti([d, { id: 'bb', ip: '192.0.2.10', modello: 'Plug S Gen3' }], acc);
    assert.equal(molti.aa.via, 'cloud');
    assert.equal(molti.aa.canali[0].on, true);
    assert.ok(molti.bb.errore);
    assert.ok(chiamate.every(u => u.startsWith('https://esempio.invalid/')), chiamate.join(' '));
    assert.equal(chiamate.length, 2);   // un comando + una lettura per entrambi
  } finally { global.fetch = fetchVero; }
});

test('con il cloud configurato la ricerca non scandisce la rete locale', async () => {
  const fetchVero = global.fetch, chiamate = [];
  global.fetch = async (url) => {
    chiamate.push(String(url));
    return new Response(JSON.stringify({ isok: true, data: { devices_status: { aa: { _dev_info: { code: 'S3PL-00112EU' }, 'switch:0': { output: false }, wifi: { sta_ip: '192.0.2.5' } } } } }), { status: 200 });
  };
  try {
    const trovati = await reale.cerca({ chiave: 'k', server: 'esempio.invalid' });
    assert.equal(trovati.length, 1);
    assert.equal(trovati[0].soloCloud, true);
    assert.ok(chiamate.every(u => u.startsWith('https://esempio.invalid/')), chiamate.join(' '));
  } finally { global.fetch = fetchVero; }
});
