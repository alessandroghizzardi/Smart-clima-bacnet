// Migrazione 1: un database di prima (versione 0) con la modalità sola lettura / scrittura salvata.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clima-modalita-'));
Object.assign(process.env, { MOCK: 'on', CONFIG_ESEMPIO: 'on', DB_PATH: path.join(dir, 'test.db') });

const test = require('node:test'), assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const vecchio = new DatabaseSync(process.env.DB_PATH);
vecchio.exec("CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kv VALUES ('scrittura', 'false'), ('altro', '1')");
vecchio.close();
const { db, kvGet } = require('../src/db');   // all'apertura applica le migrazioni mancanti

test.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('la chiave della modalità sparisce, il resto del kv resta', () => {
  assert.ok(db.prepare('PRAGMA user_version').get().user_version >= 1);
  assert.equal(kvGet('scrittura'), null);
  assert.equal(kvGet('altro'), 1);
});
