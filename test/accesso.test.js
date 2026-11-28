// Accesso con PIN: regole, primo PIN, sessione nel cookie, blocco dopo troppi errori, reset dal server.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clima-accesso-'));
Object.assign(process.env, { MOCK: 'on', CONFIG_ESEMPIO: 'on', DB_PATH: path.join(dir, 'test.db'), MOCK_OFFLINE: 'off' });

const test = require('node:test'), assert = require('node:assert/strict');
const regole = require('../src/engine/pin');
const accesso = require('../src/accesso');
const { db } = require('../src/db');
const { app } = require('../src/server');

const PIN = '27419038';
let base, server;
test.before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

// Richiesta all'app; `ip` simula un client dietro il proxy locale (X-Forwarded-For, accettato solo da loopback).
async function chiama(url, { metodo = 'GET', body, cookie, ip } = {}) {
  const headers = { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(ip ? { 'X-Forwarded-For': ip } : {}) };
  const r = await fetch(base + url, { method: metodo, headers, body: body ? JSON.stringify(body) : undefined });
  return { stato: r.status, json: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0], setCookie: r.headers.get('set-cookie') || '' };
}
const entra = (pin, ip) => chiama('/api/accesso/entra', { metodo: 'POST', body: { pin }, ip });

test('regole del PIN: 8 cifre, niente cifre uguali o in sequenza', () => {
  for (const p of ['12345678', '00000000', '87654321', '89012345', '21098765']) assert.equal(regole.semplice(p), true, p);
  for (const p of ['27419038', '11112222', '13572468']) assert.equal(regole.semplice(p), false, p);
  assert.equal(regole.formato('1234567'), false);
  assert.equal(regole.formato('1234567a'), false);
  assert.equal(regole.formato(12345678), false);
});

test('blocco: si conta prima di verificare, 5 errori bloccano, la finestra scade', () => {
  let r = null, out;
  for (let i = 1; i <= 5; i++) { out = regole.conta(r, 1000, 5); r = out.riga; assert.equal(out.restano, 5 - i); }
  assert.ok(r.bloccato_fino > 1000);
  assert.equal(regole.conta(r, 2000, 5).bloccatoFino, r.bloccato_fino);           // bloccato: non si conta
  assert.equal(regole.conta({ errori: 3, ultimo: 0, bloccato_fino: 0 }, regole.BLOCCO_MS + 1, 5).restano, 4);   // errori vecchi
});

test('nome del dispositivo dallo User-Agent', () => {
  assert.equal(regole.dispositivo('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'), 'iPhone · Safari');
  assert.equal(regole.dispositivo('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36'), 'Mac · Chrome');
  assert.equal(regole.dispositivo(undefined), 'Dispositivo');
});

test('senza PIN: le API chiedono di crearlo, le rotte di accesso restano libere', async () => {
  const r = await chiama('/api/config');
  assert.equal(r.stato, 401);
  assert.equal(r.json.accesso, 'primo');
  assert.equal((await chiama('/api/accesso/stato')).json.primo, true);
  assert.equal((await entra(PIN)).stato, 409);
});

test('primo PIN: rifiuta quello semplice, poi crea la sessione', async () => {
  const semplice = await chiama('/api/accesso/primo', { metodo: 'POST', body: { pin: '12345678' } });
  assert.equal(semplice.stato, 400);
  assert.equal(semplice.json.semplice, true);
  const r = await chiama('/api/accesso/primo', { metodo: 'POST', body: { pin: PIN } });
  assert.equal(r.stato, 200);
  assert.match(r.setCookie, /HttpOnly/i);
  assert.match(r.setCookie, /SameSite=Strict/i);
  assert.doesNotMatch(r.setCookie, /Secure/i);                 // in HTTP semplice niente Secure, se no il telefono non lo rimanda
  assert.equal((await chiama('/api/config', { cookie: r.cookie })).stato, 200);
  const st = (await chiama('/api/accesso/stato', { cookie: r.cookie })).json;
  assert.equal(st.collegato, true);
  assert.equal(st.tipo, 'principale');
  // un secondo «primo PIN» non passa: il PIN c'è già
  assert.equal((await chiama('/api/accesso/primo', { metodo: 'POST', body: { pin: '93017264' } })).stato, 409);
  // nel database solo hash e sale, mai il PIN
  const riga = db.prepare('SELECT * FROM pin').get();
  assert.ok(!JSON.stringify(riga).includes(PIN));
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM sessioni').all()).includes(r.cookie.split('=')[1]));
});

test('Secure sul cookie quando la richiesta arriva in HTTPS dal proxy locale', async () => {
  const r = await fetch(base + '/api/accesso/entra', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '10.9.9.9' }, body: JSON.stringify({ pin: PIN }) });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /Secure/);
});

test('PIN errato: restano 4…1 tentativi, al quinto blocco; un altro indirizzo entra lo stesso', async () => {
  for (let restano = 4; restano >= 1; restano--) {
    const r = await entra('11223344', '10.0.0.7');
    assert.equal(r.stato, 401);
    assert.equal(r.json.restano, restano);
  }
  const blocco = await entra('11223344', '10.0.0.7');
  assert.equal(blocco.stato, 429);
  assert.ok(blocco.json.bloccatoFino > Date.now());
  assert.equal((await entra(PIN, '10.0.0.7')).stato, 429);             // bloccato anche col PIN giusto
  assert.ok((await chiama('/api/accesso/stato', { ip: '10.0.0.7' })).json.bloccatoFino);
  const altro = await entra(PIN, '10.0.0.8');
  assert.equal(altro.stato, 200);
  assert.equal((await chiama('/api/state', { cookie: altro.cookie })).stato, 200);
});

test('X-Forwarded-For da fuori non conta: il blocco resta sull\'indirizzo vero', () => {
  // il server ascolta su 127.0.0.1, quindi qui ogni richiesta viene da loopback: si controlla l'impostazione
  assert.equal(app.get('trust proxy fn')('203.0.113.5', 0), false);
  assert.equal(app.get('trust proxy fn')('127.0.0.1', 0), true);
});

test('uscita: la sessione non vale più', async () => {
  const { cookie } = await entra(PIN, '10.0.0.9');
  assert.equal((await chiama('/api/accesso/esci', { metodo: 'POST', cookie })).stato, 200);
  const r = await chiama('/api/config', { cookie });
  assert.equal(r.stato, 401);
  assert.equal(r.json.accesso, 'pin');
});

test('reset dal server: niente più PIN né sessioni, l\'app chiede di crearne uno nuovo', async () => {
  const { cookie } = await entra(PIN, '10.0.0.10');
  accesso.reset();
  assert.equal((await chiama('/api/config', { cookie })).json.accesso, 'primo');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sessioni').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM tentativi').get().n, 0);
});

test('potatura: via le sessioni scadute', () => {
  db.prepare('INSERT INTO sessioni (pin_id, hash_token, dispositivo, creata_il, ultimo_accesso, scade_il) VALUES (1, ?, ?, 0, 0, 1)').run('x', 'vecchio');
  assert.equal(accesso.pota().sessioni, 1);
});
