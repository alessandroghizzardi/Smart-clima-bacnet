// Storico per i grafici: letture singole o medie per intervallo (passo), con il passo validato al bordo.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clima-storico-'));
Object.assign(process.env, { MOCK: 'on', CONFIG_ESEMPIO: 'on', DB_PATH: path.join(dir, 'test.db'), MOCK_OFFLINE: 'off' });

const test = require('node:test'), assert = require('node:assert/strict');
const accesso = require('../src/accesso');
const { db } = require('../src/db');
const { app } = require('../src/server');

const M = 60e3, T0 = 1_000 * 60 * M;   // inizio di un'ora
let base, server, cookie;
test.before(async () => {
  server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`;
  const s = await accesso.primo('27419038', 'test'); cookie = `${accesso.COOKIE}=${s.token}`;
  const ins = db.prepare('INSERT INTO readings (ts,unit,temp,setpoint,acceso,modo,allarme) VALUES (?,?,?,?,?,4,0)');
  // Unità 11: 4 letture ogni 5 minuti a 12, 13, 14, 15 gradi (le prime due spenta); unità 12: una lettura senza temperatura.
  [12, 13, 14, 15].forEach((t, i) => ins.run(T0 + i * 5 * M, '11', t, 20, i >= 2 ? 1 : 0));
  ins.run(T0, '12', null, 20, 0);
});
test.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const storico = async (q) => { const r = await fetch(`${base}/api/history?from=${T0}&to=${T0 + 3600e3}&units=11,12${q}`, { headers: { Cookie: cookie } }); return { stato: r.status, json: await r.json() }; };

test('storico: senza passo restano le singole letture', async () => {
  const { stato, json } = await storico('');
  assert.equal(stato, 200);
  assert.deepEqual(json.serie['11'].map(r => r[1]), [12, 13, 14, 15]);
});
test('storico: con il passo una media per intervallo, acceso se lo era almeno una volta, e quante letture', async () => {
  const { json } = await storico(`&passo=${10 * M}`);
  assert.deepEqual(json.serie['11'], [[T0, 12.5, 20, 0, 2], [T0 + 10 * M, 14.5, 20, 1, 2]]);
  assert.deepEqual(json.serie['12'], [[T0, null, 20, 0, 0]]);
});
test('storico: passo fuori misura o non numerico rifiutato con un messaggio chiaro', async () => {
  for (const p of ['1000', 'abc', String(2 * 86400e3)]) {
    const { stato, json } = await storico(`&passo=${p}`);
    assert.equal(stato, 400, p);
    assert.match(json.errore, /Intervallo del grafico/);
  }
});
