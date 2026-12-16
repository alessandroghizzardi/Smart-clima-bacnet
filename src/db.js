const fs = require('fs'), path = require('path');
const { DatabaseSync } = require('node:sqlite');
const cfg = require('./config');

fs.mkdirSync(path.dirname(cfg.dbPath), { recursive: true });
const nuovo = !fs.existsSync(cfg.dbPath);
const db = new DatabaseSync(cfg.dbPath);
// Schema di base (versione 0): NON si modifica più. Ogni cambio di schema è una migrazione in MIGRAZIONI, qui sotto.
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
PRAGMA busy_timeout=3000;
CREATE TABLE IF NOT EXISTS readings (ts INTEGER NOT NULL, unit TEXT NOT NULL, temp REAL, setpoint REAL, acceso INTEGER, modo INTEGER, allarme INTEGER);
CREATE INDEX IF NOT EXISTS idx_readings ON readings(unit, ts);
CREATE INDEX IF NOT EXISTS idx_readings_ts ON readings(ts);
-- scenari a fasi (modo: 1 raffrescamento, 5 riscaldamento; giorni/unita/fasi sono JSON; giorni dismessa dalla migrazione 3)
CREATE TABLE IF NOT EXISTS scenari (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, modo INTEGER NOT NULL, giorni TEXT NOT NULL, gruppo TEXT, unita TEXT NOT NULL, fasi TEXT NOT NULL, creato INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, sub TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS log (ts INTEGER NOT NULL, tipo TEXT, testo TEXT);
CREATE INDEX IF NOT EXISTS idx_log_ts ON log(ts);
-- ambienti: gruppi di unità definiti dall'utente (usati in Stato, Grafico e Scenari)
CREATE TABLE IF NOT EXISTS ambienti (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, ordine INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS ambienti_unita (ambiente INTEGER NOT NULL, unita TEXT NOT NULL, PRIMARY KEY (ambiente, unita));
-- unità interne dell'impianto: id = indirizzo sul gateway BACnet (chiave di bacnet-map), nome e ordine scelti dall'utente
CREATE TABLE IF NOT EXISTS unita (id TEXT PRIMARY KEY, nome TEXT NOT NULL, ordine INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
-- impostazioni modificabili dall'app (valori JSON, vedi impostazioni.js)
CREATE TABLE IF NOT EXISTS impostazioni (chiave TEXT PRIMARY KEY, valore TEXT NOT NULL, aggiornato INTEGER NOT NULL);
`);

// Più scritture che vanno insieme: tutte o nessuna.
const transazione = (d, fn) => { d.exec('BEGIN'); try { const r = fn(); d.exec('COMMIT'); return r; } catch (e) { d.exec('ROLLBACK'); throw e; } };
const tx = (fn) => transazione(db, fn);

// Copie del database in data/backup/ (VACUUM INTO: copia completa e coerente anche col server acceso).
const CARTELLA_BACKUP = path.join(path.dirname(cfg.dbPath), 'backup');
const BACKUP_GIORNALIERI = 7;
function copia(nome) {
  fs.mkdirSync(CARTELLA_BACKUP, { recursive: true });
  const file = path.join(CARTELLA_BACKUP, nome);
  fs.rmSync(file, { force: true });
  db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  return file;
}
const oggi = () => new Date().toLocaleDateString('sv-SE', { timeZone: cfg.timezone });   // AAAA-MM-GG
// Una copia al giorno (se manca), tenendo le ultime BACKUP_GIORNALIERI.
function backupGiornaliero(giorno = oggi()) {
  const nome = `giornaliero-${giorno}.db`;
  const fatto = !fs.existsSync(path.join(CARTELLA_BACKUP, nome));
  if (fatto) copia(nome);
  const vecchi = fs.readdirSync(CARTELLA_BACKUP).filter(f => /^giornaliero-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -BACKUP_GIORNALIERI);
  for (const f of vecchi) fs.rmSync(path.join(CARTELLA_BACKUP, f), { force: true });
  return { fatto, tolti: vecchi.length };
}

// Migrazioni dello schema, applicate all'avvio. Regole (vedi CODE_POLICY §3):
// - si aggiungono SOLO in fondo; una migrazione già rilasciata non si modifica, non si toglie, non si riordina;
// - il database ricorda quante ne ha applicate (PRAGMA user_version) e riceve solo quelle che mancano;
// - ognuna gira in una transazione: se fallisce non cambia nulla e l'app non parte;
// - prima di applicarle a un database esistente se ne fa una copia in data/backup/.
const MIGRAZIONI = [
  // es.: (d) => d.exec('ALTER TABLE unita ADD COLUMN nascosta INTEGER NOT NULL DEFAULT 0'),
  // 1 · niente più modalità sola lettura / scrittura: si toglie la chiave che la ricordava
  (d) => d.prepare("DELETE FROM kv WHERE k = 'scrittura'").run(),
  // 2 · accesso con PIN: PIN (principale e ospiti, solo hash e sale), sessioni dei dispositivi (solo l'hash del token),
  //     errori per indirizzo (il blocco regge anche a un riavvio). Tempi in millisecondi.
  (d) => d.exec(`
    CREATE TABLE pin (id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT NOT NULL CHECK (tipo IN ('principale','ospite')), nome TEXT,
      hash TEXT NOT NULL, sale TEXT NOT NULL, scade_il INTEGER, creato_il INTEGER NOT NULL, revocato_il INTEGER);
    CREATE TABLE sessioni (id INTEGER PRIMARY KEY AUTOINCREMENT, pin_id INTEGER NOT NULL, hash_token TEXT NOT NULL UNIQUE, dispositivo TEXT,
      creata_il INTEGER NOT NULL, ultimo_accesso INTEGER NOT NULL, scade_il INTEGER NOT NULL);
    CREATE INDEX idx_sessioni_pin ON sessioni(pin_id);
    CREATE TABLE tentativi (indirizzo TEXT PRIMARY KEY, errori INTEGER NOT NULL DEFAULT 0, ultimo INTEGER NOT NULL DEFAULT 0, bloccato_fino INTEGER NOT NULL DEFAULT 0);
  `),
  // 3 · Programma: i giorni passano dallo scenario al calendario settimanale; più scenari al giorno su unità diverse.
  //     In calendario va solo lo scenario della run attiva (gli altri non partivano da soli e restano senza caselle);
  //     la run unica `run` diventa `run:<id>`; scenari.giorni resta ma vale '[]'; via le vecchie chiavi `auto:<id>`.
  (d) => {
    d.exec(`
      CREATE TABLE calendario (scenario_id INTEGER NOT NULL REFERENCES scenari(id) ON DELETE CASCADE,
        giorno INTEGER NOT NULL CHECK (giorno BETWEEN 0 AND 6), PRIMARY KEY (scenario_id, giorno));
      CREATE TABLE interruzioni (scenario_id INTEGER NOT NULL REFERENCES scenari(id) ON DELETE CASCADE,
        data TEXT NOT NULL, ora TEXT, PRIMARY KEY (scenario_id, data));
    `);
    const riga = d.prepare("SELECT v FROM kv WHERE k = 'run'").get(), run = riga && JSON.parse(riga.v);
    const sc = run && !run.concluso && d.prepare('SELECT id, giorni FROM scenari WHERE id = ?').get(run.scenario_id);
    if (sc) {
      const giorni = JSON.parse(sc.giorni).map(Number).filter(g => Number.isInteger(g) && g >= 0 && g <= 6);
      for (const g of giorni) d.prepare('INSERT OR IGNORE INTO calendario (scenario_id, giorno) VALUES (?, ?)').run(sc.id, g);
      // data null: il motore riprende lo scenario se gira oggi, altrimenti lo chiude senza comandi
      const nuovo = { scenario_id: sc.id, nome: run.nome, data: null, fase: -1, unita: {}, avviato: run.avviato || Date.now(), ultimo_controllo: run.ultimo_controllo || null };
      d.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)').run('run:' + sc.id, JSON.stringify(nuovo));
    }
    d.prepare("DELETE FROM kv WHERE k = 'run' OR k LIKE 'auto:%'").run();
    d.prepare("UPDATE scenari SET giorni = '[]'").run();
  },
  // 4 · Casa (Shelly): dispositivi trovati dalla ricerca, le loro uscite (nome, luce o presa, «non spegnere mai»)
  //     e il contatore di energia a inizio e fine giorno per il consumo di oggi. La chiave del cloud sta in kv.
  (d) => d.exec(`
    CREATE TABLE shelly (id TEXT PRIMARY KEY, modello TEXT NOT NULL, tipo TEXT NOT NULL CHECK (tipo IN ('presa','luce','temperatura')),
      ip TEXT, mac TEXT, fw TEXT, solo_cloud INTEGER NOT NULL DEFAULT 0, nome TEXT, ambiente_id INTEGER,
      trovato_il INTEGER NOT NULL, visto_il INTEGER NOT NULL);
    CREATE TABLE shelly_uscite (dispositivo_id TEXT NOT NULL REFERENCES shelly(id) ON DELETE CASCADE, canale INTEGER NOT NULL,
      nome TEXT, tipo TEXT NOT NULL CHECK (tipo IN ('presa','luce')), mai_spegnere INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (dispositivo_id, canale));
    CREATE TABLE shelly_consumi (dispositivo_id TEXT NOT NULL, canale INTEGER NOT NULL, giorno TEXT NOT NULL,
      wh_inizio REAL NOT NULL, wh_ultimo REAL NOT NULL, PRIMARY KEY (dispositivo_id, canale, giorno));
  `),
  // 5 · Casa: un canale può essere nascosto (es. uscita del 2PM senza niente collegato): non compare in Casa né in «Spegni tutto».
  (d) => d.exec('ALTER TABLE shelly_uscite ADD COLUMN nascosta INTEGER NOT NULL DEFAULT 0'),
  // 6 · Allarme (sola lettura): nome e stanza di ogni zona, dati in Configurazione. Il nome vuoto usa quello della centrale.
  (d) => d.exec(`
    CREATE TABLE allarme_zone (
      zona INTEGER PRIMARY KEY,
      nome TEXT,
      ambiente_id INTEGER
    )`),
  // 7 · Allarme: più accessi alla centrale (es. un codice per area). L'accesso unico diventa il primo dell'elenco,
  // con la sua ultima lettura e i nomi; lo stato unito (allarme.ultimo, allarme.nomi) resta com'è.
  (d) => {
    const g = (k) => { const r = d.prepare('SELECT v FROM kv WHERE k=?').get(k); return r ? JSON.parse(r.v) : null; };
    const s = (k, v) => d.prepare('INSERT INTO kv (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v));
    const acc = g('allarme.accesso');
    if (!acc) return;
    s('allarme.accessi', [{ id: 1, nome: null, ...acc }]);
    const u = g('allarme.ultimo');
    if (u?.lettura) s('allarme.letture', { 1: { il: u.il, lettura: u.lettura, nomi: g('allarme.nomi') } });
    d.prepare('DELETE FROM kv WHERE k=?').run('allarme.accesso');
  },
  // 8 · Fotovoltaico (FusionSolar): curva ogni 5 minuti (kW del fotovoltaico e del contatore, + = ceduta in rete),
  // potata a 3 mesi come le letture, e totali di giorno/mese/anno in kWh, tenuti per sempre. La configurazione sta in kv.
  (d) => d.exec(`
    CREATE TABLE fv_punti (ts INTEGER PRIMARY KEY, giorno TEXT NOT NULL, fv REAL, rete REAL);
    CREATE INDEX fv_punti_giorno ON fv_punti(giorno);
    CREATE TABLE fv_totali (periodo TEXT PRIMARY KEY, prodotto REAL, consumato REAL, immesso REAL, autoconsumo REAL, comprato REAL, aggiornato INTEGER NOT NULL);`),
];
function migra(d, migrazioni, primaDi = () => {}) {
  const versione = d.prepare('PRAGMA user_version').get().user_version;
  if (versione > migrazioni.length) {
    console.warn(`[avvio] database alla versione ${versione}, più recente del codice (${migrazioni.length}): nessuna migrazione`);
    return 0;
  }
  if (versione === migrazioni.length) return 0;
  primaDi(versione);
  for (let i = versione; i < migrazioni.length; i++) {
    try { transazione(d, () => { migrazioni[i](d); d.exec(`PRAGMA user_version = ${i + 1}`); }); }
    catch (e) { throw new Error(`migrazione ${i + 1} non riuscita, database lasciato alla versione ${i}: ${e.message}`); }
  }
  return migrazioni.length - versione;
}
const applicate = migra(db, MIGRAZIONI, (v) => { if (!nuovo) console.log(`[avvio] copia prima delle migrazioni: ${copia(`prima-della-migrazione-${v + 1}-${oggi()}.db`)}`); });
if (applicate) console.log(`[avvio] database aggiornato alla versione ${MIGRAZIONI.length} (${applicate} migrazioni)`);

const impostazioni = require('./impostazioni');
impostazioni.applica(db, tx); impostazioni.ricordaAvvio();

// Statement preparati una volta sola (CODE_POLICY §3): stessi risultati, meno lavoro a ogni chiamata.
const q = {
  log: db.prepare('INSERT INTO log (ts,tipo,testo) VALUES (?,?,?)'),
  kvGet: db.prepare('SELECT v FROM kv WHERE k=?'),
  kvSet: db.prepare('INSERT INTO kv (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v'),
  potaLog: db.prepare('DELETE FROM log WHERE ts < ?'),
  potaLetture: db.prepare('DELETE FROM readings WHERE ts < ?'),
  potaConsumi: db.prepare('DELETE FROM shelly_consumi WHERE giorno < ?'),
  potaFv: db.prepare('DELETE FROM fv_punti WHERE giorno < ?'),
};
const addLog = (tipo, testo) => { q.log.run(Date.now(), tipo, testo); console.log(`[${tipo}] ${testo}`); };
const kvGet = (k) => { const r = q.kvGet.get(k); return r ? JSON.parse(r.v) : null; };
const kvSet = (k, v) => q.kvSet.run(k, JSON.stringify(v));

// Registro e letture storiche conservano gli ultimi 3 mesi (vedi ARCHITETTURA.md).
const CONSERVA_GIORNI = 90;
const pota = (ora = Date.now()) => {
  const limite = ora - CONSERVA_GIORNI * 86400e3;
  const giorno = new Date(limite).toLocaleDateString('sv-SE', { timeZone: cfg.timezone });
  return { log: Number(q.potaLog.run(limite).changes), letture: Number(q.potaLetture.run(limite).changes), consumi: Number(q.potaConsumi.run(giorno).changes), fv: Number(q.potaFv.run(giorno).changes) };
};

module.exports = { db, tx, addLog, kvGet, kvSet, pota, CONSERVA_GIORNI, migra, MIGRAZIONI, backupGiornaliero, CARTELLA_BACKUP, BACKUP_GIORNALIERI };
