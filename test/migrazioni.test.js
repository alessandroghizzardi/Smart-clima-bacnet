// Migrazioni dello schema (PRAGMA user_version) e copie giornaliere del database.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clima-migra-'));
Object.assign(process.env, { MOCK: 'on', CONFIG_ESEMPIO: 'on', DB_PATH: path.join(dir, 'test.db') });

const test = require('node:test'), assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { migra, MIGRAZIONI, backupGiornaliero, CARTELLA_BACKUP, BACKUP_GIORNALIERI } = require('../src/db');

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

test('migrazione 3 (Programma): la run attiva porta i suoi giorni in calendario, il resto si azzera', () => {
  const d = new DatabaseSync(':memory:');
  d.exec(`CREATE TABLE scenari (id INTEGER PRIMARY KEY, nome TEXT, giorni TEXT);
    CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT);
    INSERT INTO scenari VALUES (1, 'Attivo', '[1,3,9]'), (2, 'Altro', '[2]');`);
  const kv = (k, v) => d.prepare('INSERT INTO kv VALUES (?, ?)').run(k, JSON.stringify(v));
  kv('run', { scenario_id: 1, nome: 'Attivo', fase: 0, avviato: 123 }); kv('auto:2', { data: 'x' }); kv('altro', 1);
  MIGRAZIONI[2](d);
  assert.deepEqual(d.prepare('SELECT scenario_id, giorno FROM calendario ORDER BY giorno').all().map(r => [r.scenario_id, r.giorno]), [[1, 1], [1, 3]]);
  assert.deepEqual(d.prepare('SELECT k FROM kv ORDER BY k').all().map(r => r.k), ['altro', 'run:1']);
  const r = JSON.parse(d.prepare("SELECT v FROM kv WHERE k='run:1'").get().v);
  assert.deepEqual([r.data, r.fase, r.avviato], [null, -1, 123]);
  assert.deepEqual(d.prepare('SELECT DISTINCT giorni FROM scenari').all().map(x => x.giorni), ['[]']);
});

test('migrazione 3 senza run attiva: calendario vuoto', () => {
  const d = new DatabaseSync(':memory:');
  d.exec("CREATE TABLE scenari (id INTEGER PRIMARY KEY, nome TEXT, giorni TEXT); CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT); INSERT INTO scenari VALUES (1, 'A', '[1]');");
  d.prepare('INSERT INTO kv VALUES (?, ?)').run('run', JSON.stringify({ scenario_id: 1, concluso: true }));
  MIGRAZIONI[2](d);
  assert.equal(d.prepare('SELECT COUNT(*) n FROM calendario').get().n, 0);
  assert.equal(d.prepare("SELECT COUNT(*) n FROM kv").get().n, 0);
});

test('migrazione 4 (Casa): tabelle Shelly, uscite che spariscono col dispositivo', () => {
  const d = new DatabaseSync(':memory:'); d.exec('PRAGMA foreign_keys = ON');
  MIGRAZIONI[3](d);
  d.prepare("INSERT INTO shelly (id, modello, tipo, trovato_il, visto_il) VALUES ('a', 'Plus 2PM', 'luce', 1, 1)").run();
  d.prepare("INSERT INTO shelly_uscite (dispositivo_id, canale, tipo) VALUES ('a', 0, 'luce'), ('a', 1, 'luce')").run();
  assert.throws(() => d.prepare("INSERT INTO shelly (id, modello, tipo, trovato_il, visto_il) VALUES ('b', 'x', 'frigo', 1, 1)").run(), /CHECK/);
  d.prepare("DELETE FROM shelly WHERE id = 'a'").run();
  assert.equal(d.prepare('SELECT COUNT(*) n FROM shelly_uscite').get().n, 0);
  assert.equal(d.prepare('SELECT COUNT(*) n FROM shelly_consumi').get().n, 0);
});

test('migrazione 5 (Casa): canali nascosti, di base visibili', () => {
  const d = new DatabaseSync(':memory:'); d.exec('PRAGMA foreign_keys = ON');
  MIGRAZIONI[3](d);
  d.prepare("INSERT INTO shelly (id, modello, tipo, trovato_il, visto_il) VALUES ('a', 'Plus 2PM', 'luce', 1, 1)").run();
  d.prepare("INSERT INTO shelly_uscite (dispositivo_id, canale, tipo) VALUES ('a', 0, 'luce')").run();
  MIGRAZIONI[4](d);
  assert.equal(d.prepare('SELECT nascosta FROM shelly_uscite').get().nascosta, 0);
});

test('migrazione 6 (Allarme): tabella delle zone con nome e stanza', () => {
  const d = new DatabaseSync(':memory:');
  MIGRAZIONI[5](d);
  d.prepare('INSERT INTO allarme_zone (zona, nome, ambiente_id) VALUES (3, ?, NULL)').run('Finestra');
  assert.deepEqual({ ...d.prepare('SELECT * FROM allarme_zone').get() }, { zona: 3, nome: 'Finestra', ambiente_id: null });
});

test('migrazione 7: l\'accesso unico all\'allarme diventa la prima centrale dell\'elenco, con lettura e nomi', () => {
  const d = new DatabaseSync(':memory:');
  d.exec('CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT)');
  const set = (k, v) => d.prepare('INSERT INTO kv (k,v) VALUES (?,?)').run(k, JSON.stringify(v));
  const get = (k) => { const r = d.prepare('SELECT v FROM kv WHERE k=?').get(k); return r ? JSON.parse(r.v) : null; };
  set('allarme.accesso', { host: '10.0.0.9', porta: 3064, pin: '1234', esito: 'valida', verificata_il: 5 });
  set('allarme.ultimo', { il: 7, lettura: { settori: { 1: {} } } });
  set('allarme.nomi', { zone: { 1: 'Porta' }, settori: {} });
  MIGRAZIONI[6](d);
  assert.equal(get('allarme.accesso'), null);
  assert.deepEqual(get('allarme.accessi'), [{ id: 1, nome: null, host: '10.0.0.9', porta: 3064, pin: '1234', esito: 'valida', verificata_il: 5 }]);
  assert.deepEqual(get('allarme.letture'), { 1: { il: 7, lettura: { settori: { 1: {} } }, nomi: { zone: { 1: 'Porta' }, settori: {} } } });
  assert.deepEqual(get('allarme.ultimo'), { il: 7, lettura: { settori: { 1: {} } } });   // lo stato unito resta
  const vuoto = new DatabaseSync(':memory:'); vuoto.exec('CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT)');
  MIGRAZIONI[6](vuoto);   // allarme mai configurato: niente da fare
  assert.equal(vuoto.prepare('SELECT COUNT(*) n FROM kv').get().n, 0);
});

test('migrazione 8 (Fotovoltaico): curva a 5 minuti per giorno e totali per periodo', () => {
  const d = new DatabaseSync(':memory:');
  MIGRAZIONI[7](d);
  d.prepare('INSERT INTO fv_punti (ts, giorno, fv, rete) VALUES (?, ?, ?, ?)').run(1000, '2026-12-15', 2.7, -3.9);
  d.prepare('INSERT INTO fv_totali (periodo, prodotto, consumato, immesso, autoconsumo, comprato, aggiornato) VALUES (?, ?, ?, ?, ?, ?, ?)').run('2026-12', 205.4, 1244.5, 43.5, 162, 1082.6, 1);
  assert.deepEqual({ ...d.prepare('SELECT * FROM fv_punti').get() }, { ts: 1000, giorno: '2026-12-15', fv: 2.7, rete: -3.9 });
  assert.equal(d.prepare('SELECT prodotto FROM fv_totali WHERE periodo = ?').get('2026-12').prodotto, 205.4);
});
