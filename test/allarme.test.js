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
  assert.deepEqual(A.validaAccesso({ host: ' 192.168.1.50 ', pin: '1234' }), { host: '192.168.1.50', porta: 3064, pin: '1234' });
  assert.deepEqual(A.validaAccesso({ host: 'centrale.local', porta: '3065', pin: '' }, { pin: '654321' }), { host: 'centrale.local', porta: 3065, pin: '654321' });
  assert.throws(() => A.validaAccesso({ host: 'http://x/y', pin: '1234' }), /Indirizzo/);
  assert.throws(() => A.validaAccesso({ host: '10.0.0.1', pin: '12a4' }), /4–6 cifre/);
  assert.throws(() => A.validaAccesso({ host: '10.0.0.1', pin: '' }), /PIN/);
  assert.throws(() => A.validaAccesso({ host: '10.0.0.1', porta: 70000, pin: '1234' }), /Porta/);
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
