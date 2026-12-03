// TEMPORANEO: diagnosi di tutti gli oggetti (src/diagnosi.js) contro l'impianto simulato: solo registro, nessun comando.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clima-test-'));
Object.assign(process.env, { MOCK: 'on', CONFIG_ESEMPIO: 'on', DB_PATH: path.join(dir, 'test.db'), MOCK_OFFLINE: 'off' });

const test = require('node:test'), assert = require('node:assert/strict');
const plant = require('../src/mock-plant');
const { db } = require('../src/db');
const dg = require('../src/diagnosi');

const righe = () => db.prepare("SELECT testo FROM log WHERE testo LIKE 'Oggetti%' ORDER BY rowid").all().map(x => x.testo);

test('prima lettura con i valori fuori dalle unità interne, poi solo i cambi', async () => {
  await dg.controlla();
  assert.match(righe()[0], /^Oggetti \(diagnosi\): prima lettura, \d+ di \d+ letti; fuori dalle unità interne diversi da 0: general PeakCurrentStatus 6$/);
  assert.ok(fs.existsSync(path.join(dir, 'diagnosi-oggetti.json')));
  plant._sbrina(1, true);
  await dg.controlla();
  plant._sbrina(1, false);
  assert.match(righe()[1], /^Oggetti \(diagnosi\): \d+ cambiati: .*outdoor DEFROST 1 0→1/);
});

test('cambi: un oggetto non letto non conta', () => {
  const prec = new Map([['a', 0], ['b', 14.5], ['c', 1]]);
  assert.deepEqual(dg._cambi(prec, new Map([['a', 0], ['b', 14], ['c', null]])), [['b', 14.5, 14]]);
});
