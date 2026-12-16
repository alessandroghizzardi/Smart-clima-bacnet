// Fotovoltaico: logica pura (alba e tramonto, stato, buchi), cifratura della password, server ammessi e collegamento col mock.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clima-energia-'));
Object.assign(process.env, { MOCK: 'on', CONFIG_ESEMPIO: 'on', DB_PATH: path.join(dir, 'test.db'), CHIAVE_SEGRETI: path.join(dir, 'segreti', 'chiave'), MOCK_OFFLINE: 'off' });

const test = require('node:test'), assert = require('node:assert/strict');
const E = require('../src/engine/energia');
const segreti = require('../src/segreti');
const { validaServer } = require('../src/fv-reale');
const { db, kvGet } = require('../src/db');
const energia = require('../src/energia');

const ORA = new Date(2026, 11, 16, 12, 0).getTime();

test('alba e tramonto: Roma a dicembre e a giugno, notte solo fuori dal giorno', () => {
  const hm = (t) => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
  const d = E.sole(41.9, 12.5, ORA);
  assert.equal(hm(d.alba), '07:31'); assert.equal(hm(d.tramonto), '16:39');
  assert.equal(E.notte(41.9, 12.5, ORA), false);
  assert.equal(E.notte(41.9, 12.5, new Date(2026, 11, 16, 18, 0).getTime()), true);
  assert.equal(E.notte(null, null, ORA), null);   // senza posizione non si sa
});

test('stato: password rifiutata vince, dati vecchi dopo 15 minuti, limite e non raggiungibile', () => {
  const s = (o) => E.stato({ attiva: true, configurato: true, errore: null, ultimo: ORA - 60e3, ...o }, ORA);
  assert.equal(E.stato({ attiva: false }, ORA), 'spento');
  assert.equal(s({ configurato: false }), 'da-compilare');
  assert.equal(s({}), 'ok');
  assert.equal(s({ errore: 'rifiutata' }), 'rifiutata');
  assert.equal(s({ ultimo: ORA - 16 * 60e3 }), 'vecchio');
  assert.equal(s({ ultimo: ORA - 16 * 60e3, errore: 'limite' }), 'limite');
  assert.equal(s({ ultimo: ORA - 16 * 60e3, errore: 'irraggiungibile' }), 'irraggiungibile');
  assert.equal(s({ ultimo: ORA - 5 * 60e3, errore: 'irraggiungibile' }), 'ok');   // un giro saltato non è ancora un problema
  assert.equal(s({ ultimo: null }), 'in-attesa');
});

test('flussi: casa = fotovoltaico − contatore; quota dal fotovoltaico', () => {
  assert.deepEqual(E.flussi(2, -3), { casa: 5, daFv: 2 });     // compra 3 kW
  assert.deepEqual(E.flussi(4, 1.5), { casa: 2.5, daFv: 2.5 }); // cede 1,5 kW
  assert.deepEqual(E.flussi(null, 1), { casa: null, daFv: null });
});

test('buchi: tratti di almeno 15 minuti senza punti, anche in fondo', () => {
  const P = 5 * 60e3, i = 0;
  const punti = [0, 1, 2, 10, 11].map(n => [i + n * P]);
  assert.deepEqual(E.buchi(punti, i, i + 20 * P), [[3 * P, 10 * P], [12 * P, 20 * P]]);
  const pieni = Array.from({ length: 11 }, (_, n) => [n * P]);
  assert.deepEqual(E.buchi(pieni, i, i + 13 * P), []);   // 10 minuti mancanti in fondo non sono un buco
});

test('totali di oggi: autoconsumo e comprato ricavati dai contatori', () => {
  assert.deepEqual(E.totaliOggi({ prodotto: 13, consumato: 39, immesso: 4 }), { prodotto: 13, consumato: 39, immesso: 4, autoconsumo: 9, comprato: 30 });
  assert.equal(E.totaliOggi({ prodotto: null }), null);
});

test('segreti: cifra e decifra, testo diverso ogni volta, chiave con permessi 600 fuori dal database', () => {
  const a = segreti.cifra('esempio'), b = segreti.cifra('esempio');
  assert.notEqual(a, b); assert.ok(!a.includes('esempio'));
  assert.equal(segreti.decifra(a), 'esempio');
  assert.equal(segreti.decifra(a.slice(0, -4) + 'AAAA'), null);   // dato rovinato: null, non un'eccezione
  assert.equal(fs.statSync(process.env.CHIAVE_SEGRETI).mode & 0o777, 0o600);
});

test('server ammessi: solo https e solo FusionSolar', () => {
  assert.equal(validaServer('https://eu5.fusionsolar.huawei.com'), 'https://eu5.fusionsolar.huawei.com');
  assert.equal(validaServer('https://eu5.fusionsolar.huawei.com/'), 'https://eu5.fusionsolar.huawei.com');
  for (const x of ['http://eu5.fusionsolar.huawei.com', 'https://fusionsolar.huawei.com.esempio.it', 'https://esempio.it/?x=.fusionsolar.huawei.com',
    'https://eu5.fusionsolar.huawei.com:8443', 'https://a@eu5.fusionsolar.huawei.com', 'https://eu5.fusionsolar.huawei.com/altro', 'eu5', '', null])
    assert.equal(validaServer(x), null, String(x));
});

test('collegamento col mock: prova, salva cifrata, la password non torna mai indietro', async () => {
  energia.ferma();
  assert.equal(energia.quadro().stato, 'spento');
  await assert.rejects(energia.prova({ utente: 'api', password: 'rifiutata' }), /non accetta/);
  await assert.rejects(energia.prova({ utente: 'api', password: 'x', server: 'https://esempio.it' }), /Server non valido/);
  const p = await energia.prova({ utente: 'api', password: 'segreta-di-prova' });
  assert.equal(p.impianto.contatore, true);
  const q = await energia.salva({ utente: 'api', password: 'segreta-di-prova' });
  energia.ferma();
  assert.equal(q.attiva, true); assert.equal(q.conto.password, true);
  assert.ok(!JSON.stringify(q).includes('segreta-di-prova'));
  assert.ok(!JSON.stringify(q).includes('41.9'));   // niente posizione dell'impianto verso il telefono
  const salvato = kvGet('fv.conto');
  assert.ok(salvato.password.startsWith('v1:') && !salvato.password.includes('segreta'));
  const righe = db.prepare("SELECT COUNT(*) n FROM log WHERE testo LIKE '%segreta-di-prova%'").get().n;
  assert.equal(righe, 0);
  // salvare di nuovo senza password tiene quella salvata
  await energia.salva({ utente: 'api' });
  energia.ferma();
  assert.ok(kvGet('fv.conto').password.startsWith('v1:'));
});

test('letture col mock: adesso, curva di oggi, totali; password rifiutata ferma le letture', async () => {
  await energia.giro();
  const q = energia.quadro();
  assert.equal(q.stato, 'ok');
  const g = energia.dati('giorno');
  assert.ok(Array.isArray(g.punti) && g.totali);
  assert.ok(energia.dati('anno').periodi.length >= 1);
  assert.throws(() => energia.dati('vita'), /Vista non valida/);
  // riepilogo della sezione: oggi, mese in corso, sempre 7 giorni (null dove manca il totale), primo anno con dati
  const r = energia.dati('riepilogo');
  assert.equal(r.ultimi.length, 7);
  assert.equal(r.ultimi[6].periodo, r.oggi);
  assert.ok(r.totali.aggiornato > 0 && r.mese.data === r.oggi.slice(0, 7) && /^\d{4}$/.test(r.primoAnno));
  assert.ok(energia.collegato());
  await energia.salva({ utente: 'api', password: 'limite' }).catch(() => {});   // prova fallita: niente salvato
  assert.equal(energia.quadro().stato, 'ok');
  const { kvSet } = require('../src/db');
  kvSet('fv.conto', { ...kvGet('fv.conto'), password: segreti.cifra('rifiutata') });
  await energia.giro();
  assert.equal(energia.quadro().stato, 'rifiutata');
  const prima = kvGet('fv.stato');
  await energia.giro();   // ferma: nessun nuovo tentativo
  assert.deepEqual(kvGet('fv.stato'), prima);
  energia.ferma();
});
