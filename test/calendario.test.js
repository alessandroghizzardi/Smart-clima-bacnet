// Calendario settimanale e interruzioni (repo, solo SQLite): vincolo un'unità = uno scenario al giorno, griglia della settimana.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clima-cal-'));
Object.assign(process.env, { MOCK: 'on', CONFIG_ESEMPIO: 'on', DB_PATH: path.join(dir, 'test.db') });

const test = require('node:test'), assert = require('node:assert/strict');
const { db } = require('../src/db');
const repo = require('../src/repo/scenari');
const cal = require('../src/repo/calendario');
const int = require('../src/repo/interruzioni');

const crea = (nome, unita) => repo.crea({ nome, modo: 5, gruppo: null, unita, fasi: [{ tipo: 'temp', inizio: '07:00', fino: '12:00', target: 20 }] });
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
test.beforeEach(() => db.exec('DELETE FROM calendario; DELETE FROM interruzioni; DELETE FROM scenari'));

test('caselle, conflitti e sostituzione', () => {
  const a = crea('A', ['11', '12']), b = crea('B', ['12', '13']), c = crea('C', ['14']);
  cal.attiva(a, [1, 2, 9]);                                       // 9 ignorato
  assert.deepEqual(cal.giorniDi(a), [1, 2]);
  assert.deepEqual(repo.trova(a).giorni, [1, 2]);
  assert.deepEqual(cal.conflitti(b, 1), [{ scenario_id: a, nome: 'A', unita: ['12'] }]);
  assert.deepEqual(cal.conflitti(c, 1), []);
  assert.throws(() => cal.attiva(b, [1]), /unità già usate/);
  cal.attiva(c, [1]);
  assert.deepEqual(cal.scenariDel(1), [a, c]);
  assert.deepEqual(cal.sostituisci(b, [1]), [{ giorno: 1, scenario_id: a, nome: 'A' }]);
  assert.deepEqual(cal.scenariDel(1), [b, c]);
  const o = cal.occupazione(13);
  assert.deepEqual(o.righe.find(r => r.scenario_id === a).caselle, ['lib', 'occ', 'on', 'lib', 'lib', 'lib', 'lib']);
  assert.deepEqual(o.totali, [0, 3, 2, 0, 0, 0, 0]);
  cal.disattiva(a, [2]);
  assert.deepEqual(cal.giorniDi(a), []);
  cal.svuotaTutto();
  assert.deepEqual(cal.leggi(), []);
});

test('eliminare uno scenario toglie caselle e interruzioni', () => {
  const a = crea('A', ['11']);
  cal.attiva(a, [3]); int.aggiungi([a], '2026-12-02', '10:00');
  repo.elimina(a);
  assert.deepEqual(cal.leggi(), []);
  assert.deepEqual(int.interrotti('2026-12-02'), []);
});

test('interruzioni: valgono solo per la data, le vecchie si puliscono', () => {
  const a = crea('A', ['11']), b = crea('B', ['12']);
  int.aggiungi([a, b], '2026-12-01', '09:30');
  assert.deepEqual(int.interrotti('2026-12-01'), [{ scenario_id: a, ora: '09:30' }, { scenario_id: b, ora: '09:30' }]);
  assert.deepEqual(int.interrotti('2026-12-02'), []);
  int.togli(a, '2026-12-01');
  assert.deepEqual(int.interrotti('2026-12-01').map(x => x.scenario_id), [b]);
  int.pulisci('2026-12-02');
  assert.deepEqual(int.interrotti('2026-12-01'), []);
});
