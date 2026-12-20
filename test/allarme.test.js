// Allarme (sola lettura): logica pura di engine/allarme.js e garanzia che il lettore non mandi comandi alla centrale.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const A = require('../src/engine/allarme');

const Z = (x = {}) => ({ open: false, tamper: false, fault: false, low_battery: false, alarm: false, alarm_in_memory: false, bypassed: false, ...x });
const S = (x = {}) => ({ armed: false, stay: false, away: false, night: false, exit_delay: false, entry_delay: false, ready: true, alarm: false, alarm_in_memory: false, ...x });
const lettura = (z = {}, s = {}) => ({ modello: 'Absoluta 48', firmware: '4.20',
  settori: { 1: S(s[1]), 2: S(s[2]) }, zone: { 1: Z(z[1]), 2: Z(z[2]), 3: Z(z[3]), 4: Z(z[4]) },
  settori_zone: { 1: [1, 2], 2: [3, 4] }, problemi: [] });
const nomi = { zone: { 1: 'Porta', 2: 'Finestra', 3: 'Camera' }, settori: { 1: 'Piano terra', 2: 'Piano primo' } };

test('stato di una zona: vince il più grave', () => {
  assert.equal(A.statoZona(Z()), 'chiusa');
  assert.equal(A.statoZona(Z({ open: true, low_battery: true })), 'aperta');
  assert.equal(A.statoZona(Z({ open: true, alarm: true })), 'allarme');
  assert.equal(A.statoZona(Z({ alarm_in_memory: true })), 'memoria');
  assert.equal(A.statoZona(Z({ bypassed: true, alarm_in_memory: true })), 'esclusa');
  assert.equal(A.statoZona(Z({ bypassed: true, open: true })), 'esclusa');
});

test('«dalle»: sconosciuto alla prima lettura, poi l\'ora in cui la condizione diventa vera e resta finché dura', () => {
  const l1 = lettura({ 2: { open: true } });
  const d1 = A.aggiornaDalle(null, l1, 1000);
  assert.deepEqual(d1, { 'z2.aperta': null });
  const d2 = A.aggiornaDalle(d1, lettura({ 2: { open: true }, 3: { open: true } }, { 2: { armed: true } }), 2000);
  assert.deepEqual(d2, { 'z2.aperta': null, 'z3.aperta': 2000, 's2.inserito': 2000 });
  const d3 = A.aggiornaDalle(d2, lettura({ 3: { open: true } }), 3000);
  assert.deepEqual(d3, { 'z3.aperta': 2000 });
});

test('quadro: nomi, settori, zone senza nome a riposo nascoste, stanza dalla configurazione', () => {
  const q = A.quadro({ lettura: lettura({ 2: { open: true } }), dalle: { 'z2.aperta': 500 }, nomi,
    conf: { 1: { nome: 'Ingresso', ambiente_id: 7 } }, ambienti: [{ id: 7, nome: 'Soggiorno' }] });
  assert.deepEqual(q.zone.map(z => z.nome), ['Ingresso', 'Finestra', 'Camera']);
  assert.equal(q.senzaNome, 1);
  assert.equal(q.zone[0].stanza, 'Soggiorno');
  assert.equal(q.zone[1].dalle, 500);
  assert.deepEqual(q.settori.map(s => [s.nome, s.aperte, s.chiuse]), [['Piano terra', 1, 1], ['Piano primo', 0, 1]]);
});

test('riassunto: allarme in corso > inserito > memoria da vedere > zone aperte > tutto chiuso', () => {
  const r = (l, visto, ragg = true) => A.riassunto(A.quadro({ lettura: l, nomi, dalle: { 'z1.memoria': 100, 's1.inserito': 50 }, visto }), ragg).livello;
  assert.equal(r(lettura({ 1: { alarm: true } }, { 1: { armed: true, away: true, alarm: true } })), 'in_corso');
  assert.equal(r(lettura({ 2: { open: true } }, { 1: { armed: true, away: true } })), 'inserito');
  assert.equal(r(lettura({ 1: { alarm_in_memory: true }, 2: { open: true } })), 'memoria');
  assert.equal(r(lettura({ 1: { alarm_in_memory: true }, 2: { open: true } }), 150), 'aperte');   // segnato come visto dopo lo scatto
  assert.equal(r(lettura()), 'chiuso');
  assert.equal(r(lettura(), null, false), 'non_raggiungibile');
  assert.equal(A.riassunto(null, false).livello, 'non_raggiungibile');
});

test('validazione dei dati della centrale: PIN di 4–6 cifre, il PIN vuoto tiene quello salvato', () => {
  assert.deepEqual(A.validaAccesso({ host: ' 192.168.1.50 ', pin: '1234' }), { nome: null, host: '192.168.1.50', porta: 3064, pin: '1234' });
  assert.deepEqual(A.validaAccesso({ nome: '  Area  ospiti ', host: 'centrale.local', porta: '3065', pin: '' }, { pin: '654321' }), { nome: 'Area ospiti', host: 'centrale.local', porta: 3065, pin: '654321' });
  assert.throws(() => A.validaAccesso({ nome: 'x'.repeat(31), host: '10.0.0.1', pin: '1234' }), /Nome troppo lungo/);
  assert.throws(() => A.validaAccesso({ host: 'http://x/y', pin: '1234' }), /Indirizzo/);
  assert.throws(() => A.validaAccesso({ host: '10.0.0.1', pin: '12a4' }), /4–6 cifre/);
  assert.throws(() => A.validaAccesso({ host: '10.0.0.1', pin: '' }), /PIN/);
  assert.throws(() => A.validaAccesso({ host: '10.0.0.1', porta: 70000, pin: '1234' }), /Porta/);
});

test('più centrali (un codice per area): settori, zone, nomi e problemi uniti per numero', () => {
  const a = { modello: 'Absoluta 48', firmware: '4.20', settori: { 1: S(), 2: S() }, zone: { 1: Z(), 2: Z({ open: true }), 16: Z() },
    settori_zone: { 1: [1], 2: [2] }, problemi: ['Comunicatore IP: Guasto comunicazioni'] };
  const b = { modello: 'Absoluta 48', firmware: '4.20', settori: { 3: S({ armed: true, away: true }), 4: S() }, zone: { 1: Z(), 2: Z({ open: true }), 16: Z() },
    settori_zone: { 3: [16, 17], 4: [] }, problemi: ['Comunicatore IP: Guasto comunicazioni'] };
  const u = A.unisci([{ id: 1, lettura: a, nomi: { zone: { 1: 'Porta', 2: 'Finestra' }, settori: { 1: 'Terra', 2: 'Primo' } } },
    { id: 2, lettura: b, nomi: { zone: { 16: 'Porta ospiti', 17: 'Fin. ospiti' }, settori: { 3: 'Ospiti' } } }, { id: 3 }]);
  assert.deepEqual(Object.keys(u.lettura.settori), ['1', '2', '3', '4']);
  assert.deepEqual(u.lettura.settori_da, { 1: 1, 2: 1, 3: 2, 4: 2 });
  assert.deepEqual(Object.keys(u.lettura.zone), ['1', '2', '16']);
  assert.deepEqual(u.lettura.problemi, ['Comunicatore IP: Guasto comunicazioni']);
  assert.deepEqual(u.nomi.zone, { 1: 'Porta', 2: 'Finestra', 16: 'Porta ospiti', 17: 'Fin. ospiti' });
  const q = A.quadro({ lettura: u.lettura, nomi: u.nomi, vecchi: [2] });
  assert.deepEqual(q.settori.map(s => [s.nome, s.inserito, s.vecchio]), [['Terra', false, false], ['Primo', false, false], ['Ospiti', true, true], ['Settore 4', false, true]]);
  assert.equal(q.zone.find(z => z.n === 16).settore, 3);
  assert.equal(A.riassunto(q, true).livello, 'inserito');
  assert.deepEqual(A.unisci([{ id: 1 }]), { lettura: null, nomi: null });
});

test('validazione di una zona: nome e stanza esistente', () => {
  const amb = [{ id: 3, nome: 'Cucina' }];
  assert.deepEqual(A.validaZona({ nome: '  Finestra   cucina ', ambiente_id: '3' }, amb), { nome: 'Finestra cucina', ambiente_id: 3 });
  assert.deepEqual(A.validaZona({ nome: '', ambiente_id: null }, amb), { nome: null, ambiente_id: null });
  assert.throws(() => A.validaZona({ ambiente_id: 9 }, amb), /Stanza/);
});

// Sola lettura: il lettore della centrale e gli adattatori non devono mai chiamare i comandi della libreria.
test('il lettore della centrale non contiene comandi', () => {
  const dir = path.join(__dirname, '..');
  for (const f of ['allarme/leggi.py', 'src/centrale-reale.js', 'src/mock-centrale.js', 'src/allarme.js']) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(s, /\.(arm|disarm|set_output|bypass\w*|send_command|remote_command)\s*\(/, f);
  }
});

test('leggi.py: i problemi diventano testi in italiano, non lo stato grezzo «trouble»', () => {
  const { execFileSync } = require('child_process');
  const dir = path.join(__dirname, '..', 'allarme');
  const py = 'import importlib.util,json,sys;sys.dont_write_bytecode=True;sys.path.insert(0,".");'
    + 's=importlib.util.spec_from_file_location("l","leggi.py");m=importlib.util.module_from_spec(s);s.loader.exec_module(m);'
    + 'print(json.dumps(m.problemi({(0xF2,0x22,0):"trouble",(0x01,0x03,5):"memory",(0x99,0x77,0):"trouble"})))';
  let out;
  try { out = execFileSync('python3', ['-I', '-B', '-c', py], { cwd: dir, encoding: 'utf8' }); } catch (e) { if (e.code === 'ENOENT') return; throw e; }   // solo senza python3 il test non si applica
  assert.deepEqual(JSON.parse(out), ['Comunicatore IP: Guasto comunicazioni', 'Dispositivo 0x99: Guasto 0x77', 'Dispositivo di zona 5: Batteria dispositivo scarica (in memoria)']);
});

test('zone senza stato (oltre la 16): si mostrano col nome, il settore non pronto dice che una è aperta', () => {
  const l = { ...lettura(), settori: { 1: S(), 3: S({ ready: false }) }, settori_zone: { 1: [1, 2], 3: [4, 17, 18] } };
  const n = { zone: { ...nomi.zone, 17: 'Fin. ospiti', 18: 'Porta ospiti' }, settori: { 1: 'Piano terra', 3: 'Ospiti' } };
  const q = A.quadro({ lettura: l, nomi: n, dalle: { 's3.nonpronto': 900 } });
  assert.deepEqual(q.zone.filter(z => z.stato === 'senza_stato').map(z => [z.n, z.nome, z.settore]), [[17, 'Fin. ospiti', 3], [18, 'Porta ospiti', 3]]);
  const s3 = q.settori.find(s => s.n === 3);
  assert.equal(s3.senzaStato, 2);
  assert.equal(s3.apertaSenzaStato, true);
  assert.equal(s3.nonProntoDalle, 900);
  assert.deepEqual(A.riassunto(q, true), { livello: 'aperte', aperte: 0, nonPronti: ['Ospiti'], attenzione: 0, inseriti: 0, settori: 2 });
  assert.ok(A.condizioni(l).includes('s3.nonpronto'));
  // Una zona nota aperta spiega già il «non pronto»: niente «una aperta, non si sa quale».
  const l2 = { ...l, zone: { ...l.zone, 4: Z({ open: true }) } };
  assert.equal(A.quadro({ lettura: l2, nomi: n }).settori.find(s => s.n === 3).apertaSenzaStato, false);
  // Settore pronto: niente avviso; zona senza stato e senza nome: nascosta come gli ingressi non usati.
  const l3 = { ...l, settori: { 1: S(), 3: S() }, settori_zone: { 1: [1, 2], 3: [17, 19] } };
  const q3 = A.quadro({ lettura: l3, nomi: n });
  assert.equal(q3.settori.find(s => s.n === 3).apertaSenzaStato, false);
  assert.ok(!q3.zone.some(z => z.n === 19));
  assert.equal(A.riassunto(q3, true).livello, 'chiuso');
});

// Comandi: sulla centrale vera hanno la firma giusta ma sono finti (niente processi, niente rete): cambiano solo lo stato di prova.
test('centrale vera: i comandi sono finti, senza processi né rete, e cambiano solo lo stato di prova', async () => {
  const cp = require('child_process'), net = require('net'), spawn = cp.spawn, connect = net.connect, Socket = net.Socket.prototype.connect;
  let avviati = 0, connessioni = 0;
  cp.spawn = (...a) => { avviati++; return spawn(...a); };
  net.connect = (...a) => { connessioni++; return connect(...a); };
  net.Socket.prototype.connect = function (...a) { connessioni++; return Socket.apply(this, a); };
  delete require.cache[require.resolve('../src/centrale-reale')];
  try {
    const C = require('../src/centrale-reale'), acc = { host: '192.0.2.1', porta: 3064, pin: '1234' };
    for (const [f, arg] of [['inserisci', { settore: 1 }], ['escludi', { zona: 2 }]]) assert.deepEqual(await C[f](acc, arg), { ok: true, prova: true }, f);
    assert.deepEqual(C.prova, { settori: { 1: true }, zone: { 2: true } });
    await C.disinserisci(acc, { settore: 1 }); await C.includi(acc, { zona: 2 });
    assert.deepEqual(C.prova, { settori: { 1: false }, zone: { 2: false } });
    assert.equal(avviati, 0); assert.equal(connessioni, 0);
  } finally { cp.spawn = spawn; net.connect = connect; net.Socket.prototype.connect = Socket; delete require.cache[require.resolve('../src/centrale-reale')]; }
});

test('stato di prova: si vede sopra la lettura vera, segnato «prova», senza cambiarla', () => {
  const l = lettura({ 1: Z(), 2: Z({ open: true }) }, { 1: S({ ready: false }), 2: S() });
  l.settori_zone = { 1: [1, 2], 2: [3] };
  const copia = JSON.parse(JSON.stringify(l));
  assert.equal(A.conProva(l, { settori: {}, zone: {} }), l);
  const p = A.conProva(l, { settori: { 2: true }, zone: { 2: true } });
  assert.deepEqual(l, copia, 'la lettura vera non cambia');
  const q = A.quadro({ lettura: p, nomi });
  const z2 = q.zone.find(z => z.n === 2), s1 = q.settori.find(s => s.n === 1), s2 = q.settori.find(s => s.n === 2);
  assert.equal(z2.stato, 'esclusa'); assert.equal(z2.prova, true);
  assert.equal(s1.pronto, true, 'esclusa l\'unica zona aperta, il settore è pronto'); assert.equal(s1.prova, false);
  assert.equal(s2.inserito, true); assert.equal(s2.prova, true);
  // Inclusa di nuovo: torna aperta e il settore non è pronto.
  const q2 = A.quadro({ lettura: A.conProva(l, { settori: {}, zone: { 2: false } }), nomi });
  assert.equal(q2.zone.find(z => z.n === 2).stato, 'aperta'); assert.equal(q2.settori.find(s => s.n === 1).pronto, false);
});

test('centrale simulata: inserisci, escludi e includi cambiano lo stato letto dopo', async () => {
  const M = require('../src/mock-centrale'), acc = { pin: '1234' };
  const prima = await M.leggi(acc);
  assert.equal(prima.settori[1].ready, false);   // zona 2 aperta
  assert.deepEqual(await M.escludi(acc, { zona: 2 }), { ok: true });
  let l = await M.leggi(acc);
  assert.equal(l.zone[2].bypassed, true);
  assert.equal(l.settori[1].ready, true);
  await M.inserisci(acc, { settore: 1 });
  l = await M.leggi(acc);
  assert.equal(l.settori[1].armed, true);
  await M.disinserisci(acc, { settore: 1 }); await M.includi(acc, { zona: 2 });
  l = await M.leggi(acc);
  assert.equal(l.settori[1].armed, false);
  assert.equal(l.zone[2].bypassed, false);
  assert.deepEqual(await M.inserisci({ pin: '0000' }, { settore: 1 }), { ok: false, errore: 'pin' });
});
