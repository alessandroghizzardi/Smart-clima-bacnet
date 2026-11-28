// Migrazioni dello schema (PRAGMA user_version) e copie giornaliere del database.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clima-migra-'));
Object.assign(process.env, { MOCK: 'on', CONFIG_ESEMPIO: 'on', DB_PATH: path.join(dir, 'test.db') });

const test = require('node:test'), assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { migra, backupGiornaliero, CARTELLA_BACKUP, BACKUP_GIORNALIERI } = require('../src/db');

const nuovoDb = () => { const d = new DatabaseSync(':memory:'); d.exec('CREATE TABLE t (a INTEGER)'); return d; };
const versione = (d) => d.prepare('PRAGMA user_version').get().user_version;
const colonne = (d) => d.prepare('PRAGMA table_info(t)').all().map(c => c.name);
const M = [
  (d) => d.exec('ALTER TABLE t ADD COLUMN b INTEGER'),
  (d) => d.exec('ALTER TABLE t ADD COLUMN c TEXT'),
];

test('applica le migrazioni in ordine, una volta sola, con copia prima', () => {
  const d = nuovoDb(), copie = [];
  assert.equal(migra(d, M, (v) => copie.push(v)), 2);
  assert.equal(versione(d), 2);
  assert.deepEqual(colonne(d), ['a', 'b', 'c']);
  assert.deepEqual(copie, [0]);
  assert.equal(migra(d, M, (v) => copie.push(v)), 0);   // già aggiornato: niente, nemmeno la copia
  assert.deepEqual(copie, [0]);
});

test('applica solo quelle che mancano', () => {
  const d = nuovoDb();
  migra(d, M.slice(0, 1));
  assert.equal(migra(d, M), 1);
  assert.deepEqual(colonne(d), ['a', 'b', 'c']);
});

test('una migrazione che fallisce non cambia nulla e ferma l\'avvio', () => {
  const d = nuovoDb();
  const rotta = [M[0], (x) => { x.exec('ALTER TABLE t ADD COLUMN c TEXT'); throw new Error('boom'); }];
  assert.throws(() => migra(d, rotta), /migrazione 2 non riuscita.*versione 1/);
  assert.equal(versione(d), 1);
  assert.deepEqual(colonne(d), ['a', 'b']);   // la colonna c della migrazione fallita non resta
});

test('database più recente del codice: nessuna migrazione', () => {
  const d = nuovoDb(); d.exec('PRAGMA user_version = 5');
  assert.equal(migra(d, M), 0);
  assert.equal(versione(d), 5);
});

test('copia giornaliera: una al giorno, tiene le ultime', () => {
  for (let g = 1; g <= BACKUP_GIORNALIERI + 2; g++) {
    const giorno = `2026-01-${String(g).padStart(2, '0')}`;
    assert.equal(backupGiornaliero(giorno).fatto, true);
  }
  assert.equal(backupGiornaliero('2026-01-09').fatto, false);   // già fatta oggi
  const file = fs.readdirSync(CARTELLA_BACKUP).sort();
  assert.equal(file.length, BACKUP_GIORNALIERI);
  assert.equal(file[0], 'giornaliero-2026-01-03.db');
  const copia = new DatabaseSync(path.join(CARTELLA_BACKUP, file.at(-1)));
  assert.ok(copia.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='readings'").get().n);
  copia.close();
});
