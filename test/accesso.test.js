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

const UA_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';
const entraCome = async (pin, ip, ua) => { const r = await fetch(base + '/api/accesso/entra', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, ...(ua ? { 'User-Agent': ua } : {}) }, body: JSON.stringify({ pin }) }); return (r.headers.get('set-cookie') || '').split(';')[0]; };

test('dispositivi: elenco, «questo», scollega gli altri senza cambiare il PIN', async () => {
  db.prepare('DELETE FROM sessioni').run();
  const io = await entraCome(PIN, '10.1.0.1'), altro = await entraCome(PIN, '10.1.0.2', UA_MAC);
  const r = (await chiama('/api/accesso', { cookie: io })).json;
  assert.equal(r.dispositivi.length, 2);
  assert.equal(r.dispositivi.filter(d => d.questo).length, 1);
  assert.ok(r.dispositivi.some(d => d.dispositivo === 'Mac · Chrome'));
  assert.equal((await chiama('/api/accesso/scollega', { metodo: 'POST', cookie: io })).json.scollegati, 1);
  assert.equal((await chiama('/api/config', { cookie: altro })).stato, 401);
  assert.equal((await chiama('/api/config', { cookie: io })).stato, 200);
  assert.equal((await entra(PIN, '10.1.0.3')).stato, 200);             // il PIN è lo stesso
});

test('cambio PIN: serve quello attuale, rifiuta il semplice, scollega gli altri', async () => {
  db.prepare('DELETE FROM sessioni').run();
  const io = await entraCome(PIN, '10.2.0.1'), altro = await entraCome(PIN, '10.2.0.2');
  const cambia = (attuale, pin, ip = '10.2.0.1') => chiama('/api/accesso/cambia', { metodo: 'POST', cookie: io, body: { attuale, pin }, ip });
  const sbagliato = await cambia('11223344', '58203917');
  assert.equal(sbagliato.stato, 401);
  assert.equal(sbagliato.json.restano, 4);                               // conta come un PIN errato
  assert.equal((await cambia(PIN, '12345678')).json.semplice, true);
  assert.equal((await cambia(PIN, PIN)).stato, 400);
  const ok = await cambia(PIN, '58203917');
  assert.equal(ok.stato, 200);
  assert.equal(ok.json.scollegati, 1);
  assert.equal((await chiama('/api/config', { cookie: altro })).stato, 401);
  assert.equal((await chiama('/api/config', { cookie: io })).stato, 200);
  assert.equal((await entra(PIN, '10.2.0.3')).stato, 401);              // il vecchio non vale più
  assert.equal((await entra('58203917', '10.2.0.4')).stato, 200);
  assert.equal((await cambia('58203917', PIN)).stato, 200);             // si torna al PIN dei test
});

test('PIN ospiti: crea, entra, non gestisce l\'accesso, revoca e scade', async () => {
  const io = await entraCome(PIN, '10.3.0.1');
  const crea = (body) => chiama('/api/accesso/ospiti', { metodo: 'POST', cookie: io, body });
  const tra = (ms) => Date.now() + ms;
  assert.equal((await crea({ nome: 'Marco', pin: PIN, scade: tra(86400e3) })).json.usato, true);    // uguale al principale
  assert.equal((await crea({ nome: 'Marco', pin: '00000000', scade: tra(86400e3) })).json.semplice, true);
  assert.equal((await crea({ nome: '', pin: '61827394', scade: tra(86400e3) })).stato, 400);
  assert.equal((await crea({ nome: 'Marco', pin: '61827394', scade: tra(-1) })).stato, 400);
  assert.equal((await crea({ nome: 'Marco', pin: '61827394', scade: tra(400 * 86400e3) })).stato, 400);
  const { id } = (await crea({ nome: 'Marco', pin: '61827394', scade: tra(86400e3) })).json;
  assert.equal((await crea({ nome: 'Pulizie', pin: '61827394', scade: tra(86400e3) })).json.usato, true);   // già di Marco
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM pin').all()).includes('61827394'));

  const ospite = await entraCome('61827394', '10.3.0.2');
  const st = (await chiama('/api/accesso/stato', { cookie: ospite })).json;
  assert.equal(st.tipo, 'ospite');
  assert.ok(st.scade <= tra(86400e3));                                          // collegato al massimo fino alla scadenza del PIN
  assert.equal((await chiama('/api/impostazioni', { metodo: 'PUT', cookie: ospite, body: { pericolo: true, valori: {} } })).stato, 403);
  assert.equal((await chiama('/api/state', { cookie: ospite })).stato, 200);
  assert.equal((await chiama('/api/accesso', { cookie: ospite })).stato, 403);
  assert.equal((await chiama('/api/accesso/ospiti', { cookie: ospite })).stato, 403);
  assert.equal((await chiama('/api/accesso/cambia', { metodo: 'POST', cookie: ospite, body: { attuale: '61827394', pin: '58203917' } })).stato, 403);
  let el = (await chiama('/api/accesso/ospiti', { cookie: io })).json;
  assert.deepEqual(el.map(o => [o.nome, o.stato, o.dispositivi]), [['Marco', 'attivo', 1]]);
  assert.equal((await chiama('/api/accesso', { cookie: io })).json.ospiti.attivi, 1);

  assert.equal((await chiama(`/api/accesso/ospiti/${id}/revoca`, { metodo: 'POST', cookie: io })).stato, 200);
  assert.equal((await chiama('/api/state', { cookie: ospite })).stato, 401);
  assert.equal((await entra('61827394', '10.3.0.3')).stato, 401);
  el = (await chiama('/api/accesso/ospiti', { cookie: io })).json;
  assert.equal(el[0].stato, 'revocato');
  assert.equal((await chiama(`/api/accesso/ospiti/${id}`, { metodo: 'DELETE', cookie: io })).stato, 200);
  assert.equal((await chiama(`/api/accesso/ospiti/${id}`, { metodo: 'DELETE', cookie: io })).stato, 404);

  // scadenza: il PIN non entra più e la potatura scollega i suoi dispositivi
  const b = (await crea({ nome: 'Weekend', pin: '61827394', scade: tra(86400e3) })).json;
  const o2 = await entraCome('61827394', '10.3.0.4');
  db.prepare('UPDATE pin SET scade_il = ? WHERE id = ?').run(Date.now() - 1, b.id);
  assert.equal((await chiama('/api/state', { cookie: o2 })).stato, 401);
  assert.equal((await chiama('/api/accesso/ospiti', { cookie: io })).json[0].stato, 'scaduto');
  assert.ok(accesso.pota().sessioni >= 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sessioni WHERE pin_id = ?').get(b.id).n, 0);
});

test('registro: accessi riusciti ed errati, filtro per tipo', async () => {
  const io = await entraCome(PIN, '10.4.0.1');
  await entra('11223344', '10.4.0.2');
  const acc = (await chiama('/api/log?tipi=accesso,accesso-errore', { cookie: io })).json;
  assert.ok(acc.length && acc.every(l => l.tipo.startsWith('accesso')));
  assert.ok(acc.some(l => l.testo.startsWith('PIN errato')));
  assert.ok(acc.some(l => l.testo.startsWith('Nuovo dispositivo collegato')));
  assert.ok(!JSON.stringify(db.prepare('SELECT testo FROM log').all()).includes(PIN));
});

test('accessi riusciti non contano nel tetto di tutti gli indirizzi', async () => {
  for (let i = 0; i < 25; i++) assert.equal((await entra(PIN, `10.5.0.${i}`)).stato, 200);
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
