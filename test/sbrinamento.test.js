// Letture dello sbrinamento delle unità esterne (src/sbrinamento.js) contro l'impianto simulato: solo registro, nessun comando.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clima-test-'));
Object.assign(process.env, { MOCK: 'on', CONFIG_ESEMPIO: 'on', DB_PATH: path.join(dir, 'test.db'), MOCK_OFFLINE: 'off' });

const test = require('node:test'), assert = require('node:assert/strict');
const plant = require('../src/mock-plant');
const { db } = require('../src/db');
const sb = require('../src/sbrinamento');
const { _valoriEsterna: val } = require('../src/bacnet');

const log = () => db.prepare("SELECT tipo, testo FROM log WHERE testo LIKE 'Esterna%' AND testo NOT LIKE '%(diagnosi)%' ORDER BY rowid").all().map(x => `${x.tipo} ${x.testo}`);
const pulisci = () => { db.prepare('DELETE FROM log').run(); sb._azzera(); };

test('valori delle esterne: fuori forma = lettura mancante', () => {
  assert.deepEqual(val({ sbrinamento: 1, aria: 3.14, modo: 4 }), { sbrinamento: true, aria: 3.1, modo: 4 });
  assert.deepEqual(val({ sbrinamento: 0, aria: -2, modo: 0 }), { sbrinamento: false, aria: -2, modo: 0 });
  assert.deepEqual(val(), { sbrinamento: null, aria: null, modo: null });
  assert.deepEqual(val({ sbrinamento: 2, aria: 'x', modo: 1.5 }), { sbrinamento: null, aria: null, modo: null });
});

test('fuori dalle fasi con «Evita sbrinamento» non registra sbrinamenti', async () => {
  pulisci();
  await sb.controlla(() => false);
  assert.deepEqual(log(), []);
});

test('prima lettura, inizio e fine sbrinamento con la durata', async () => {
  pulisci();
  await sb.controlla(() => true);
  assert.deepEqual(log(), ['lettura Esterna 1: sbrinamento no, aria 4,0°, modo 4 (prima lettura)', 'lettura Esterna 2: sbrinamento no, aria 4,0°, modo 4 (prima lettura)']);
  pulisci(); await sb.controlla(() => true);   // di nuovo la prima lettura, poi nulla se non cambia
  db.prepare('DELETE FROM log').run();
  await sb.controlla(() => true);
  assert.deepEqual(log(), []);
  const t = Date.now();
  sb.registra([{ n: 1, sbrinamento: true, aria: 2, modo: 4 }], t);
  sb.registra([{ n: 1, sbrinamento: true, aria: 2, modo: 4 }], t + 3 * 60e3);
  sb.registra([{ n: 1, sbrinamento: false, aria: 2.5, modo: 4 }], t + 7 * 60e3);
  assert.deepEqual(log(), ['lettura Esterna 1: inizio sbrinamento, aria 2,0°, modo 4', 'lettura Esterna 1: fine sbrinamento dopo 7 min, aria 2,5°, modo 4']);
});

test('impianto che non risponde: un solo avviso, poi di nuovo riuscite', async () => {
  pulisci();
  plant._offline(true);
  await sb.controlla(() => true); await sb.controlla(() => true);
  plant._offline(false);
  await sb.controlla(() => true);
  const testi = db.prepare("SELECT testo FROM log WHERE testo LIKE 'Esterne%'").all().map(x => x.testo);
  assert.equal(testi.length, 2);
  assert.match(testi[0], /non riuscita/);
  assert.equal(testi[1], 'Esterne: letture di nuovo riuscite');
});

test('il simulatore segnala lo sbrinamento quando richiesto', async () => {
  pulisci();
  await sb.controlla(() => true);
  plant._sbrina(2, true);
  await sb.controlla(() => true);
  plant._sbrina(2, false);
  assert.ok(log().includes('lettura Esterna 2: inizio sbrinamento, aria 4,0°, modo 4'));
});

test('diagnosi temporanea: una riga per esterna con tutti i valori', async () => {
  pulisci();
  await sb.controlla(() => false);   // nella mezz'ora dall'avvio legge anche fuori dalle fasi con «Evita sbrinamento»
  const righe = db.prepare("SELECT testo FROM log WHERE testo LIKE '%(diagnosi)%'").all().map(x => x.testo);
  assert.equal(righe.length, 3);
  assert.match(righe[2], /^Stanze \(diagnosi\): \d+ /);
  assert.equal(sb._rigaStanze({ 11: { temp: 16, acceso: true, thermo: true }, 12: { temp: 15.5, acceso: false, thermo: false }, 13: { temp: 15, acceso: true, thermo: null } }),
    'Stanze (diagnosi): 11 16 T · 12 15,5 sp · 13 15 t?');
  assert.equal(sb._rigaDiagnosi({ n: 1, sbrinamento: false, aria: 0, modo: 1, diagnosi: { compressore: 1, freq: 52.5, alta: null } }),
    'Esterna 1 (diagnosi): sbrinamento false, aria 0, modo 1, compressore 1, freq 52,5, alta —');
});
