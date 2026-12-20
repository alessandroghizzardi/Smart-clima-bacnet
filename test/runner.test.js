// Motore del Programma (calendario, più scenari al giorno), validazioni del server e pulizia del DB contro l'impianto simulato
// (nessun socket BACnet). L'orologio è finto: ogni test dice che giorno e che ora sono.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clima-test-'));
Object.assign(process.env, { MOCK: 'on', CONFIG_ESEMPIO: 'on', DB_PATH: path.join(dir, 'test.db'), MOCK_OFFLINE: 'off' });

const test = require('node:test'), assert = require('node:assert/strict');
const clock = require('../src/clock');
const plant = require('../src/mock-plant');
const push = require('../src/push');
const repo = require('../src/repo/scenari');
const calendario = require('../src/repo/calendario');
const interruzioni = require('../src/repo/interruzioni');
const runner = require('../src/engine/runner');
const { db, addLog, pota, CONSERVA_GIORNI } = require('../src/db');
const { comandoValido } = require('../src/server');
const { pulisci } = require('../src/push');
const { limita } = require('../src/engine/logic');

// Orologio finto: «lunedì 30 novembre 2026, 08:12» → a('2026-11-30', '08:12').
let ora = null;
clock.adesso = () => ({ ...ora });
const a = (data, hhmm) => { ora = { data, ora: hhmm, giorno: new Date(data + 'T12:00:00Z').getUTCDay() }; };
const LUN = '2026-11-30', MAR = '2026-12-01', VEN = '2026-12-04', SAB = '2026-12-05', DOM = '2026-12-06', LUN2 = '2026-12-07';

// Comandi inviati all'impianto e notifiche, registrati per i controlli.
const inviati = [], notifiche = [];
for (const k of ['accendi', 'imposta', 'modo', 'ventola', 'oscillazione']) {
  const f = plant[k]; plant[k] = async (u, v) => { await f(u, v); inviati.push([k, u, v]); };
}
push.invia = async (...x) => { notifiche.push(x); return 0; };
const unitaComandate = () => [...new Set(inviati.map(c => c[1]))].sort();
const svuota = () => { inviati.length = 0; notifiche.length = 0; };

const temp = (inizio, fino, target, extra = {}) => ({ tipo: 'temp', ...(inizio ? { inizio } : {}), fino, target, ...extra });
const crea = (nome, unita, fasi, giorni = []) => {
  const id = repo.crea({ nome, modo: 5, gruppo: null, unita, fasi });
  if (giorni.length) calendario.attiva(id, giorni);
  return id;
};
// Giorno PT: 07:00–12:00 a 20°, 12:00–19:00 a 19°. Sera P1: 17:00–23:30 a 20°. Unità diverse.
const giornoPT = (giorni = [1, 2, 3, 4, 5]) => crea('Giorno PT', ['11', '12'], [temp('07:00', '12:00', 20), temp(null, '19:00', 19)], giorni);
const seraP1 = (giorni = [1, 2, 3, 4, 5]) => crea('Sera P1', ['13', '14'], [temp('17:00', '23:30', 20)], giorni);

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
test.beforeEach(async () => {
  db.exec("DELETE FROM calendario; DELETE FROM interruzioni; DELETE FROM scenari; DELETE FROM kv WHERE k LIKE 'run:%'");
  plant._offline(false);
  for (const u of plant.unita()) { await plant.accendi(u, false); await plant.imposta(u, 19); await plant.modo(u, 5); }
  a(LUN, '08:12'); svuota();
});

test('lunedì con due scenari: uno in corso, uno in attesa, poi tutti e due; comandi solo alle proprie unità', async () => {
  const pt = giornoPT(), p1 = seraP1();
  await runner.tick();
  assert.deepEqual(unitaComandate(), ['11', '12']);
  let s = runner.situazione();
  assert.deepEqual(s.inCorsoOggi.map(b => [b.nome, b.stato]), [['Giorno PT', 'in_corso'], ['Sera P1', 'attesa']]);
  assert.equal(s.inCorsoOggi[0].finoAlle, '12:00');
  assert.equal(s.inCorsoOggi[0].poi.target, 19);
  assert.equal(s.inCorsoOggi[1].parteAlle, '17:00');
  assert.deepEqual(s.libereOggi.length, 9);
  assert.equal(runner.run(p1).fase, -1);                    // in attesa: la run c'è, senza fase e senza comandi
  a(LUN, '12:30'); await runner.tick();                     // Giorno PT passa a 19°
  svuota(); a(LUN, '17:00'); await runner.tick();
  assert.deepEqual(unitaComandate(), ['13', '14']);
  s = runner.situazione();
  assert.deepEqual(s.inCorsoOggi.map(b => b.stato), ['in_corso', 'in_corso']);
  assert.equal(runner.run(pt).fase, 1);
  assert.deepEqual(s.settimana.totali, [0, 4, 4, 4, 4, 4, 0]);
});

test('giornata ciclica Ven–Dom: il primo giorno entra la coda notturna, a cavallo della mezzanotte la fase continua senza comandi', async () => {
  const fasi = [temp('06:30', '08:00', 16), temp(null, '20:00', 20), temp(null, '23:00', 16), { tipo: 'vent', nome: 'Notte', fino: '06:30' }];
  const id = crea('A', ['11', '12'], fasi, [5, 6, 0]);
  a(VEN, '00:00'); await runner.tick();
  assert.equal(runner.run(id).fase, 3);
  assert.ok(inviati.some(c => c[0] === 'modo' && c[2] === 3));     // ventilazione
  a(VEN, '23:00'); await runner.tick();
  const avviato = runner.run(id).avviato;
  svuota(); a(SAB, '00:05'); await runner.tick();
  assert.deepEqual(inviati, []);
  assert.deepEqual(notifiche, []);
  assert.equal(runner.run(id).avviato, avviato);                 // stessa run, nessuna ripartenza
  assert.equal(runner.run(id).data, SAB);
});

test('mezzanotte: lo scenario di ieri che oggi non gira spegne le sue unità; il nuovo comanda solo dalla sua prima fase', async () => {
  const sa = crea('A', ['11', '12'], [temp('08:00', '23:00', 20)], [0]);
  const sb = crea('B', ['11', '12'], [temp('07:00', '19:00', 21)], [1]);
  a(DOM, '22:00'); await runner.tick();
  assert.equal(plant._stato()['11'].acceso, true);
  svuota(); a(LUN2, '00:00'); await runner.tick();
  assert.equal(runner.run(sa), null);
  assert.deepEqual(inviati.map(c => c[0] + c[1] + c[2]), ['accendi11false', 'accendi12false']);
  assert.deepEqual(notifiche[0].slice(0, 2), ['«A» · finito', 'Oggi non è in calendario: 2 unità spente']);
  assert.equal(runner.run(sb).fase, -1);
  svuota(); a(LUN2, '07:00'); await runner.tick();
  assert.equal(plant._stato()['11'].acceso, true);
  assert.equal(plant._stato()['11'].setpoint, 21);
});

test('mezzanotte: un\'unità che passa da A a B riceve prima la fine di A, poi i comandi di B; le altre si spengono', async () => {
  crea('A', ['11', '12', '13'], [temp('08:00', '23:30', 20)], [0]);
  const c = crea('C', ['13'], [temp('22:00', '06:00', 18)], [1]);
  a(DOM, '23:00'); await runner.tick();
  svuota(); a(LUN2, '00:00'); await runner.tick();
  assert.equal(runner.run(c).fase, 0);                          // la coda 00:00–06:00 di C entra subito
  const spenti = inviati.filter(x => x[0] === 'accendi' && x[2] === false).map(x => x[1]);
  assert.deepEqual(spenti, ['11', '12']);                       // 13 non si spegne: la prende C
  assert.equal(plant._stato()['13'].acceso, true);
  assert.equal(plant._stato()['13'].setpoint, 18);
});

test('dopo l\'ultima fase la run resta senza fase e il giorno dopo riprende all\'orario, senza ripartenze', async () => {
  const id = giornoPT([1, 2]);
  await runner.tick();
  const avviato = runner.run(id).avviato;
  svuota(); a(LUN, '20:00'); await runner.tick();
  assert.equal(runner.run(id).fase, -1);
  assert.deepEqual(notifiche.map(x => x[0]), ['«Giorno PT» · fasi di oggi finite']);
  assert.equal(runner.situazione().inCorsoOggi[0].stato, 'finito');
  svuota(); a(MAR, '00:00'); await runner.tick();
  assert.deepEqual(inviati, []);                                // gira anche martedì: niente spegnimento a mezzanotte
  a(MAR, '07:05'); await runner.tick();
  assert.equal(runner.run(id).avviato, avviato);
  assert.deepEqual(notifiche.map(x => x[0]), ['«Giorno PT» · fase 1 di 2']);
  assert.equal(notifiche[0][2], `#/programma/${id}`);
});

test('Interrompi oggi: si fermano tutti, il calendario resta, domani si riparte; spegne solo se richiesto', async () => {
  const pt = giornoPT(), p1 = seraP1();
  await runner.tick(); svuota();
  assert.deepEqual(await runner.interrompiOggi({ spegni: false }), { avviso: null });
  assert.deepEqual(inviati, []);
  assert.deepEqual(runner.runs(), []);
  assert.deepEqual(calendario.giorniDi(pt), [1, 2, 3, 4, 5]);
  let s = runner.situazione();
  assert.deepEqual(s.inCorsoOggi, []);
  assert.deepEqual(s.interrottiOggi.map(x => [x.nome, x.ora]), [['Giorno PT', '08:12'], ['Sera P1', '08:12']]);
  a(LUN, '17:30'); await runner.tick();
  assert.deepEqual(runner.runs(), []);                           // un riavvio o il timer non li fanno ripartire
  a(MAR, '07:10'); await runner.tick();
  assert.deepEqual(runner.runs().map(r => r.scenario_id).sort(), [pt, p1].sort());
  assert.deepEqual(interruzioni.interrotti(LUN), []);           // righe dei giorni passati pulite
  svuota(); await runner.interrompiOggi({ spegni: true });
  assert.deepEqual(inviati.filter(c => c[0] === 'accendi').map(c => c[1]), ['11', '12']);   // 13 e 14 (in attesa) erano già spente
  s = runner.situazione();
  assert.equal(s.libereOggi.length, 13);
  assert.match(notifiche.at(-1)[1], /«Giorno PT» e «Sera P1» · unità spente/);
});

test('Interrompi oggi dal dettaglio: si ferma solo quello scenario', async () => {
  const pt = giornoPT(), p1 = seraP1();
  a(LUN, '18:00'); await runner.tick();
  await runner.interrompiOggi({ ids: [pt] });
  assert.deepEqual(runner.runs().map(r => r.scenario_id), [p1]);
  await assert.rejects(runner.interrompiOggi({ ids: [pt] }), e => e.code === 'CONFLITTO');   // già interrotto
});

test('Interrompi tutto: calendario vuoto, scenari salvati', async () => {
  giornoPT(); seraP1();
  await runner.tick(); svuota();
  await runner.interrompiTutto({ spegni: true });
  assert.deepEqual(calendario.leggi(), []);
  assert.equal(repo.elenco().length, 2);
  assert.deepEqual(runner.runs(), []);
  assert.equal(plant._stato()['11'].acceso, false);
});

test('Elimina scenario: in corso si ferma (e spegne solo se richiesto); le caselle si svuotano', async () => {
  const pt = giornoPT(), p1 = seraP1([3]);
  await runner.tick(); svuota();
  await runner.cancellaScenario(pt, { spegni: false });
  assert.deepEqual(inviati, []);
  assert.equal(runner.run(pt), null);
  assert.deepEqual(calendario.leggi().map(c => c.scenario_id), [p1]);
  await runner.cancellaScenario(p1, { spegni: true });          // non in corso oggi: nessun comando
  assert.deepEqual(inviati, []);
  assert.deepEqual(calendario.leggi(), []);
  await assert.rejects(runner.cancellaScenario(p1), e => e.code === 'NON_TROVATO');
});

test('casella di oggi: accendere fa partire subito, spegnere uno scenario in corso chiede che fare delle unità', async () => {
  const pt = giornoPT([2]);
  await runner.casella(pt, 1, true);
  assert.equal(runner.run(pt).fase, 0);
  assert.deepEqual(unitaComandate(), ['11', '12']);
  await assert.rejects(runner.casella(pt, 1, false), e => e.code === 'CONFLITTO' && e.dati.chiedi === 'ferma' && e.dati.unita === 2);
  svuota(); await runner.casella(pt, 1, false, { spegni: false });
  assert.deepEqual(inviati, []);
  assert.equal(runner.run(pt), null);
  assert.deepEqual(calendario.giorniDi(pt), [2]);
  await runner.casella(pt, 3, true);                            // un altro giorno: nessun comando ora
  assert.deepEqual(inviati, []);
  await assert.rejects(runner.casella(pt, 9, true), e => e.code === 'VALIDAZIONE');
});

test('casella con unità già usate: 409 «conflitto», poi «Metti nuovo» toglie il vecchio solo nei giorni scelti', async () => {
  const p1 = seraP1([1, 5]);
  const notte = crea('Notte camere', ['13', '15'], [temp('21:00', '07:00', 18)]);
  await assert.rejects(runner.casella(notte, 5, true), e => {
    assert.equal(e.dati.chiedi, 'conflitto');
    assert.deepEqual(e.dati.altri, [{ id: p1, nome: 'Sera P1', unita: ['13'] }]);
    assert.match(e.message, /venerdì un'unità di «Notte camere» è già in «Sera P1»/);
    return true;
  });
  assert.deepEqual(calendario.giorniDi(notte), []);
  assert.deepEqual((await runner.risolvi(notte, [5], 'vecchio')).tolti, []);
  const r = await runner.risolvi(notte, [5], 'nuovo');
  assert.deepEqual(r.tolti, [{ giorno: 5, scenario_id: p1, nome: 'Sera P1' }]);
  assert.deepEqual(calendario.giorniDi(p1), [1]);
  assert.deepEqual(calendario.giorniDi(notte), [5]);
  const riga = (id) => runner.situazione().settimana.righe.find(x => x.scenario_id === id).caselle;
  assert.deepEqual(riga(p1), ['lib', 'on', 'lib', 'lib', 'lib', 'occ', 'lib']);
});

test('modifica delle unità in conflitto col calendario: 409 «conflitto_unita», con togliDa salva e toglie quei giorni', async () => {
  const p1 = seraP1([1, 3]);
  crea('Deumidifica', ['25'], [{ tipo: 'deum', inizio: '22:00', fino: '06:30' }], [3]);
  const nuovo = { ...repo.trova(p1), unita: ['13', '14', '25'] };
  await assert.rejects(runner.aggiornaScenario(p1, nuovo), e => e.dati.chiedi === 'conflitto_unita' && e.dati.giorni.join() === '3');
  assert.deepEqual(repo.trova(p1).unita, ['13', '14']);
  assert.deepEqual((await runner.aggiornaScenario(p1, nuovo, [3])).tolti, [3]);
  assert.deepEqual(repo.trova(p1).unita, ['13', '14', '25']);
  assert.deepEqual(calendario.giorniDi(p1), [1]);
});

test('Salta alla fase: solo in avanti, solo per lo scenario indicato, poi l\'orario riprende', async () => {
  const pt = giornoPT();
  await assert.rejects(runner.salta(pt), e => e.code === 'CONFLITTO');     // non ancora partito
  await runner.tick();
  await runner.salta(pt);
  assert.equal(runner.run(pt).fase, 1);
  assert.equal(plant._stato()['11'].setpoint, 19);
  await assert.rejects(runner.salta(pt, 0), e => e.code === 'VALIDAZIONE');
  await assert.rejects(runner.salta(pt, 9), e => e.code === 'VALIDAZIONE');
  a(LUN, '13:00'); await runner.tick();
  assert.equal(runner.run(pt).salto, undefined);
});

test('impianto che non risponde: lo scenario non parte e riprova al controllo dopo', async () => {
  const pt = giornoPT(); plant._offline(true);
  const e = await runner.casella(pt, 1, false).catch(x => x);    // non è in corso: nessuna domanda
  assert.deepEqual(e, { avviso: null });
  const r = await runner.casella(pt, 1, true);
  assert.match(r.avviso, /non risponde/);
  assert.equal(runner.run(pt), null);
  assert.equal(runner.situazione().inCorsoOggi[0].stato, 'avvio');
  plant._offline(false); await runner.tick();
  assert.equal(runner.run(pt).fase, 0);
});

test('il ciclo riporta il setpoint dello scenario se qualcuno lo cambia a mano', async () => {
  giornoPT(); await runner.tick();
  await plant.imposta('11', 23);
  await runner.tick();
  assert.equal(plant._stato()['11'].setpoint, 20);
});

test('spenta a mano: resta spenta fino al cambio di fase; riaccesa a mano rientra nel programma', async () => {
  const id = giornoPT(); await runner.tick();
  assert.equal(plant._stato()['11'].acceso, true);
  await plant.accendi('11', false); svuota();
  a(LUN, '08:17'); await runner.tick();
  a(LUN, '08:22'); await runner.tick();
  assert.equal(plant._stato()['11'].acceso, false);
  assert.deepEqual(inviati.filter(c => c[1] === '11'), []);
  assert.equal(runner.situazione().inCorsoOggi[0].aMano, 1);
  a(LUN, '12:00'); await runner.tick();                         // cambio di fase: rientra
  assert.equal(plant._stato()['11'].acceso, true);
  assert.equal(plant._stato()['11'].setpoint, 19);
  assert.equal(runner.situazione().inCorsoOggi[0].aMano, 0);
  await plant.accendi('12', false);
  a(LUN, '12:05'); await runner.tick();
  assert.equal(plant._stato()['12'].acceso, false);
  await plant.accendi('12', true); await plant.imposta('12', 23);  // riaccesa a mano con un altro setpoint
  a(LUN, '12:10'); await runner.tick();
  assert.equal(plant._stato()['12'].setpoint, 19);
  assert.deepEqual(runner.run(id).mano, []);
});

test('spenta dal mantenimento «si spegne»: non conta come spenta a mano, si riaccende al ritorno', async () => {
  crea('M', ['11'], [temp('07:00', '19:00', 20, { mant: { target: 20, spegni: true, ritorno: 17 } })], [1]);
  plant._forza('11', 15); await runner.tick();
  assert.equal(plant._stato()['11'].acceso, true);
  plant._forza('11', 21); a(LUN, '08:17'); await runner.tick();
  assert.equal(plant._stato()['11'].acceso, false);
  a(LUN, '08:22'); await runner.tick();
  assert.equal(runner.situazione().inCorsoOggi[0].aMano, 0);
  plant._forza('11', 16); a(LUN, '08:27'); await runner.tick();
  assert.equal(plant._stato()['11'].acceso, true);
});

test('spegnimento in errore (timeout) ma arrivato: al controllo dopo non conta come spenta a mano', async () => {
  crea('M', ['11', '12'], [temp('07:00', '19:00', 20, { mant: { target: 18, spegni: true, ritorno: 16 } })], [1]);
  plant._forza('11', 15); plant._forza('12', 15); await runner.tick();
  const vero = plant.accendi;
  plant.accendi = async (u, on) => { await vero(u, on); if (u === '11' && !on) throw new Error('ERR_TIMEOUT'); };   // eseguito, ma senza risposta
  try { plant._forza('11', 18); a(LUN, '08:17'); await runner.tick(); } finally { plant.accendi = vero; }
  assert.equal(plant._stato()['11'].acceso, false);
  a(LUN, '08:22'); await runner.tick();
  assert.equal(runner.situazione().inCorsoOggi[0].aMano, 0);
  plant._forza('11', 16); a(LUN, '08:27'); await runner.tick();            // al ritorno si riaccende: è ancora nel programma
  assert.equal(plant._stato()['11'].acceso, true);
});

test('spegnimento in errore e non arrivato: al controllo dopo si ritenta, poi una spenta a mano resta a mano', async () => {
  crea('M', ['11'], [temp('07:00', '19:00', 20, { mant: { target: 18, spegni: true, ritorno: 16 } })], [1]);
  plant._forza('11', 15); await runner.tick();
  const vero = plant.accendi;
  plant.accendi = async (u, on) => { if (!on) throw new Error('ERR_TIMEOUT'); await vero(u, on); };   // non eseguito
  try { plant._forza('11', 18); a(LUN, '08:17'); await runner.tick(); } finally { plant.accendi = vero; }
  assert.equal(plant._stato()['11'].acceso, true);
  a(LUN, '08:22'); await runner.tick();                                     // ritenta e riesce
  assert.equal(plant._stato()['11'].acceso, false);
  plant._forza('11', 15); a(LUN, '08:27'); await runner.tick();            // ritorno: riaccesa dal programma
  assert.equal(plant._stato()['11'].acceso, true);
  await vero('11', false); a(LUN, '08:32'); await runner.tick();           // spenta davvero a mano
  assert.equal(runner.situazione().inCorsoOggi[0].aMano, 1);
  assert.equal(plant._stato()['11'].acceso, false);
});

test('evita sbrinamento: gradini per unità, saltata a mano non riparte, al cambio di fase ripartono', async () => {
  crea('G', ['11', '12'], [temp('07:00', '12:00', 21, { gradini: true }), temp(null, '19:00', 22, { gradini: true })], [1]);
  plant._forza('11', 13); plant._forza('12', 19); await runner.tick();
  assert.equal(plant._stato()['11'].setpoint, 16);                                           // stanza fredda: primo gradino
  assert.equal(plant._stato()['12'].setpoint, 21);                                           // quasi al target: subito il target
  plant._forza('11', 15.5); a(LUN, '08:17'); await runner.tick();
  assert.equal(plant._stato()['11'].setpoint, 17);                                           // mezzo grado dal gradino: +1
  plant._forza('11', 16.2); a(LUN, '08:22'); await runner.tick();                             // nuovo massimo: l'ora parte da qui
  plant._forza('11', 15.6); a(LUN, '08:40'); await runner.tick();                             // un calo non azzera
  plant._forza('11', 16.2); a(LUN, '09:17'); await runner.tick();
  assert.equal(plant._stato()['11'].setpoint, 17);
  a(LUN, '09:22'); await runner.tick();                                                       // un'ora senza superare 16,2°: gradino dopo
  assert.equal(plant._stato()['11'].setpoint, 18);
  await plant.accendi('11', false); a(LUN, '09:32'); await runner.tick();                     // spenta a mano: resta spenta
  await plant.accendi('11', true); plant._forza('11', 14); a(LUN, '09:37'); await runner.tick();
  assert.equal(plant._stato()['11'].setpoint, 18);                                           // riaccesa: tiene il suo gradino (una rampa da capo darebbe 16)
  plant._forza('11', 15); plant._forza('12', 15); a(LUN, '12:00'); await runner.tick();
  assert.deepEqual([plant._stato()['11'].setpoint, plant._stato()['12'].setpoint], [17, 17]);   // nuova fase: gradini da capo
  assert.equal(runner.situazione().inCorsoOggi[0].unita.find(u => u.id === '11').stato, 'gradino');
});

test('boost: oltre il target un grado all\'ora, dentro i limiti dell\'impianto, al target torna e lo scrive nel log', async () => {
  crea('B', ['11'], [temp('07:00', '19:00', 25, { boost: 3 })], [1]);
  plant._forza('11', 20); await runner.tick();
  assert.equal(plant._stato()['11'].setpoint, 25);
  a(LUN, '09:11'); await runner.tick();
  assert.equal(plant._stato()['11'].setpoint, 25);                                           // 59 minuti: non ancora
  a(LUN, '09:12'); await runner.tick();
  assert.equal(plant._stato()['11'].setpoint, 26);                                           // un'ora ferma: +1
  a(LUN, '10:12'); await runner.tick();
  assert.equal(plant._stato()['11'].setpoint, 26);                                           // 27 è oltre il massimo dell'impianto
  a(LUN, '10:15'); await runner.tick(); a(LUN, '11:12'); await runner.tick();                // il limite si scrive una volta
  assert.equal(runner.situazione().inCorsoOggi[0].unita.find(u => u.id === '11').stato, 'boost');
  plant._forza('11', 25); a(LUN, '11:17'); await runner.tick();
  assert.equal(plant._stato()['11'].setpoint, 25);                                           // stanza al target: torna al target
  const log = db.prepare("SELECT testo FROM log WHERE testo LIKE '%boost%' ORDER BY rowid").all().map(r => r.testo);
  assert.equal(log.length, 3);
  assert.match(log[1], /boost 26,0° .*27,0° è fuori dai limiti/);
  assert.match(log[2], /fine boost, torna a 25,0°/);
});

test('partenza differita: gruppi dalla stanza più fredda, il dopo per tempo o salita, accese subito, gradini dalla partenza', async () => {
  const sette = ['11', '12', '13', '14', '15', '16', '17'];
  crea('D', sette, [temp('07:00', '12:00', 20, { gradini: true, differita: { minuti: 30, unita: 3 } }), temp(null, '19:00', 20, { differita: { minuti: 15, unita: 3 } })], [1]);
  [15, 13, 17, 14, 16, 12, 18].forEach((t, k) => plant._forza(sette[k], t));
  await plant.accendi('17', true);                                                           // già accesa: passa subito alla fase
  await runner.tick();
  const accese = () => sette.filter(u => plant._stato()[u].acceso);
  assert.deepEqual(accese(), ['12', '14', '16', '17']);                                       // gruppo 1: 16 (12°), 12 (13°), 14 (14°)
  assert.equal(plant._stato()['16'].setpoint, 16);                                            // gradini insieme alla differita
  let b = runner.situazione().inCorsoOggi[0];
  assert.deepEqual([b.inAttesa, b.prossimoGruppo], [3, 30]);
  assert.deepEqual(b.unita.filter(u => u.attesa).map(u => [u.id, u.attesa]), [['11', 2], ['13', 2], ['15', 2]]);
  assert.equal(b.unita.find(u => u.id === '11').stato, undefined);                           // in attesa: nessuno stato
  svuota(); a(LUN, '08:32'); await runner.tick();
  assert.deepEqual(inviati, []);                                                              // 20 minuti, stanze ferme: nessun comando
  assert.equal(runner.situazione().inCorsoOggi[0].prossimoGruppo, 10);
  a(LUN, '08:42'); await runner.tick();                                                       // 30 minuti: parte il gruppo 2
  assert.deepEqual(accese(), sette);
  assert.equal(plant._stato()['11'].setpoint, 17);                                            // stanza a 15°: primo gradino da adesso
  assert.equal(runner.situazione().inCorsoOggi[0].unita.find(u => u.id === '11').stato, 'gradino');
  b = runner.situazione().inCorsoOggi[0];
  assert.deepEqual([b.inAttesa, b.prossimoGruppo], [0, null]);
  const log = db.prepare("SELECT testo FROM log WHERE testo LIKE '%gruppo%' ORDER BY rowid").all().map(r => r.testo);
  assert.match(log.at(-2), /6 unità in 2 gruppi · parte il gruppo 1/);
  assert.match(log.at(-1), /parte il gruppo 2 di 2 \(.*\) · passati 30 minuti/);
});

test('partenza differita: salita di 1° anticipa il gruppo; accesa durante l\'attesa entra; al cambio di fase la coda si rifà', async () => {
  crea('D', ['11', '12', '13'], [temp('07:00', '12:00', 21, { differita: { minuti: 60, unita: 1 } }), temp(null, '19:00', 21, { differita: { minuti: 60, unita: 1 } })], [1]);
  plant._forza('11', 14); plant._forza('12', 15); plant._forza('13', 16);
  await runner.tick();
  assert.deepEqual(['11', '12', '13'].map(u => plant._stato()[u].acceso), [true, false, false]);
  plant._forza('11', 15); a(LUN, '08:17'); await runner.tick();                              // 11 salita di 1°: parte 12
  assert.deepEqual(['11', '12', '13'].map(u => plant._stato()[u].acceso), [true, true, false]);
  await plant.accendi('13', true); await plant.imposta('13', 25); a(LUN, '08:22'); await runner.tick();   // accesa dall'app: passa alla fase
  assert.equal(plant._stato()['13'].setpoint, 21);
  assert.equal(runner.situazione().inCorsoOggi[0].inAttesa, 0);
  for (const u of ['11', '12']) await plant.accendi(u, false);
  a(LUN, '12:00'); await runner.tick();                                                       // fase 2: in coda le spente (11, 12), 13 subito
  assert.deepEqual(['11', '12', '13'].map(u => plant._stato()[u].acceso), [true, false, true]);
  assert.equal(runner.situazione().inCorsoOggi[0].unita.find(u => u.id === '12').attesa, 2);
});

test('partenza differita: 13 unità a gruppi di 4 → 4 gruppi, parte anche l\'ultima; se la sua stanza è già al target va in mantenimento', async () => {
  const tutte = plant.unita();
  crea('D13', tutte, [temp('07:00', '19:00', 20, { differita: { minuti: 15, unita: 4 }, mant: { target: 20, spegni: true, ritorno: 17 } })], [1]);
  tutte.forEach((u, k) => plant._forza(u, 12 + k * 0.5));                                       // l'ultima (più calda) a 18°
  plant._forza(tutte.at(-1), 20.5);                                                               // …anzi già al target
  await runner.tick();
  const b = () => runner.situazione().inCorsoOggi[0];
  assert.equal(b().inAttesa, 9);
  for (const [hhmm, attesa] of [['08:27', 5], ['08:42', 1], ['08:57', 0]]) { a(LUN, hhmm); await runner.tick(); assert.equal(b().inAttesa, attesa); }
  const ultima = b().unita.find(u => u.id === tutte.at(-1));
  assert.deepEqual([ultima.attesa, ultima.stato, ultima.spento], [undefined, 'mant', true]);      // è partita: stanza al target, «si spegne»
  assert.ok(tutte.slice(0, -1).every(u => plant._stato()[u].acceso));
  const log = db.prepare("SELECT testo FROM log WHERE testo LIKE '%gruppo%' ORDER BY rowid").all().map(r => r.testo);
  assert.match(log.at(-1), /parte il gruppo 4 di 4/);
});

test('fase «Spegni impianto»: spegne una volta all\'ingresso, poi lascia le unità come sono', async () => {
  const id = crea('S', ['11'], [temp('07:00', '19:00', 20), { tipo: 'off' }], [1]);
  await runner.tick();
  a(LUN, '19:00'); await runner.tick();
  assert.equal(plant._stato()['11'].acceso, false);
  assert.equal(runner.situazione().inCorsoOggi[0].nomeFase, 'Spegni impianto');
  await plant.accendi('11', true); svuota();
  a(LUN, '21:00'); await runner.tick();
  assert.deepEqual(inviati, []);
  assert.equal(runner.run(id).fase, 1);
});

// Fotovoltaico finto per le fasi collegate: FV.kw in kW, FV.ok = dato valido, FV.collegato.
const FV = { collegato: true, ok: true, kw: 5 };
runner._leggiFv(() => ({ ...FV, ts: Date.now() }));
const fv = (kw, ok = true, collegato = true) => Object.assign(FV, { kw, ok, collegato });
const tickAlle = async (...ore) => { for (const h of ore) { a(LUN, h); await runner.tick(); } };

test('fotovoltaico «Spegni impianto»: spegne dopo 15 minuti sotto soglia, accesa a mano resta, riparte a gruppi dopo 15 minuti sopra', async () => {
  fv(5);
  const cinque = ['11', '12', '13', '14', '15'];
  const id = crea('F', cinque, [temp('11:00', '14:00', 21, { fv: { soglia: 3, sotto: 'spegni' } })], [1]);
  await tickAlle('11:00');
  assert.ok(cinque.every(u => plant._stato()[u].acceso && plant._stato()[u].setpoint === 21));
  fv(2.5); await tickAlle('11:10', '11:24');
  assert.ok(plant._stato()['11'].acceso);                                         // 14 minuti: ancora accesa
  let b = runner.situazione().inCorsoOggi[0].fv;
  assert.deepEqual([b.soglia, b.attiva, b.kw, b.alle, b.da], [3, true, 2.5, '11:25', 14]);
  svuota(); await tickAlle('11:25');
  assert.ok(cinque.every(u => !plant._stato()[u].acceso));
  b = runner.situazione().inCorsoOggi[0].fv;
  assert.deepEqual([b.attiva, b.dalle], [false, '11:25']);
  assert.ok(notifiche.some(n => /fotovoltaico/.test(n[0]) && /impianto spento/.test(n[1])));
  await plant.accendi('12', true); svuota();
  await tickAlle('11:30', '11:40');
  assert.deepEqual(inviati, []);                                                   // spenta una volta; la 12 accesa a mano resta
  assert.deepEqual(runner.run(id).fv.mano, ['12']);
  fv(4); await tickAlle('11:50', '12:04');
  assert.ok(!plant._stato()['11'].acceso);
  await tickAlle('12:05');                                                         // 15 minuti sopra: riparte a gruppi di 3
  const accese = () => cinque.filter(u => u !== '12' && plant._stato()[u].acceso).length;
  assert.equal(accese(), 3);
  assert.equal(runner.situazione().inCorsoOggi[0].inAttesa, 1);
  assert.ok(!inviati.some(c => c[1] === '12'));                                    // a mano fino al cambio di fase
  await tickAlle('12:15');
  assert.equal(accese(), 4);
});

test('fotovoltaico «Mantieni fase precedente»: sotto soglia resta la fase prima, sopra parte questa; la prima fase non comanda', async () => {
  fv(1);
  const id = crea('P', ['11'], [temp('07:00', '11:00', 19, { nome: 'Mattina' }), temp(null, '14:00', 22, { nome: 'Sole', fv: { soglia: 3, sotto: 'precedente' } })], [1]);
  await tickAlle('10:00', '11:00', '11:10');
  assert.equal(plant._stato()['11'].setpoint, 19);
  const b = runner.situazione().inCorsoOggi[0];
  assert.deepEqual([b.nomeFase, b.fv.attiva, b.fv.precedente, b.fv.sotto], ['Sole', false, 'Mattina', 'precedente']);
  fv(3.5); await tickAlle('11:20', '11:35');
  assert.equal(plant._stato()['11'].setpoint, 22);
  assert.equal(runner.run(id).fv.attiva, true);
  // prima fase con «precedente» e produzione bassa: nessun comando
  db.exec("DELETE FROM calendario; DELETE FROM scenari; DELETE FROM kv WHERE k LIKE 'run:%'");
  await plant.accendi('11', false); svuota(); fv(1);
  crea('Q', ['11'], [temp('11:00', '14:00', 22, { fv: { soglia: 3, sotto: 'precedente' } })], [1]);
  await tickAlle('11:00', '11:30');
  assert.deepEqual(inviati, []);
});

const MANT = { target: 12, spegni: true, ritorno: 10.5 };
test('cambio di fase: il ciclo del mantenimento continua, chi è spento aspetta il ritorno', async () => {
  const quattro = ['11', '12', '13', '14'];
  crea('V', quattro, [temp('07:00', '11:00', 20, { mant: MANT }), temp(null, '14:00', 20, { mant: MANT })], [1]);
  quattro.forEach(u => plant._forza(u, 13));
  await tickAlle('07:00');                                                     // sopra i 12°: tutte in mantenimento, spente
  assert.deepEqual(quattro.filter(u => plant._stato()[u].acceso), []);
  quattro.forEach(u => plant._forza(u, 11));
  svuota(); await tickAlle('11:00');                                           // cambio di fase a 11°: non ripartono
  assert.deepEqual(quattro.filter(u => plant._stato()[u].acceso), []);
  plant._forza('12', 10); await tickAlle('11:05');                             // sotto il ritorno: riparte solo lei
  assert.deepEqual(quattro.filter(u => plant._stato()[u].acceso), ['12']);
});

test('fotovoltaico sotto soglia con «Mantieni fase precedente»: si torna alla fase prima con la sua partenza a gruppi', async () => {
  fv(1);
  const quattro = ['11', '12', '13', '14'];
  crea('G', quattro, [temp('07:00', '11:00', 20, { mant: MANT, differita: { minuti: 15, unita: 2 } }),
    temp(null, '14:00', 20, { mant: { target: 13, spegni: true, ritorno: 12 }, differita: { minuti: 15, unita: 2 }, fv: { soglia: 3, sotto: 'precedente' } })], [1]);
  quattro.forEach(u => plant._forza(u, 13));
  await tickAlle('07:00');
  quattro.forEach(u => plant._forza(u, 10));                                   // tutte sotto il ritorno
  await tickAlle('11:00');
  assert.equal(quattro.filter(u => plant._stato()[u].acceso).length, 2);       // gruppo 1 di 2
  assert.match(db.prepare("SELECT testo FROM log WHERE testo LIKE '%resta la fase%' ORDER BY rowid DESC").get().testo, /a gruppi di 2 ogni 15 minuti/);
  await tickAlle('11:05');
  assert.equal(quattro.filter(u => plant._stato()[u].acceso).length, 2);
  await tickAlle('11:15');                                                     // 15 minuti: gruppo 2
  assert.equal(quattro.filter(u => plant._stato()[u].acceso).length, 4);
});

test('fotovoltaico: senza dato lascia l\'impianto com\'è e lo dice; non collegato va come a 0 kW; il conto dei 15 minuti resta nel run', async () => {
  fv(null, false);
  const id = crea('N', ['11'], [temp('11:00', '14:00', 21, { fv: { soglia: 3, sotto: 'spegni' } })], [1]);
  await tickAlle('11:00');
  assert.deepEqual(inviati, []);
  let b = runner.situazione().inCorsoOggi[0].fv;
  assert.deepEqual([b.attiva, b.dato], [null, false]);
  fv(5); await tickAlle('11:05');
  assert.ok(plant._stato()['11'].acceso);
  fv(1); await tickAlle('11:10');
  assert.equal(runner.run(id).fv.contro, clock.minutoDi(clock.adesso()));       // salvato nel run (kv): vale anche dopo un riavvio
  fv(1, false); svuota(); await tickAlle('11:30');
  assert.deepEqual(inviati, []);                                                   // dato vecchio: niente cambi
  b = runner.situazione().inCorsoOggi[0].fv;
  assert.deepEqual([b.attiva, b.dato], [true, false]);
  db.exec("DELETE FROM calendario; DELETE FROM scenari; DELETE FROM kv WHERE k LIKE 'run:%'");
  await plant.accendi('11', false); fv(0, true, false);
  const id2 = crea('S', ['11'], [temp('11:00', '14:00', 21, { fv: { soglia: 3, sotto: 'spegni' } })], [1]);
  await tickAlle('11:00');
  assert.ok(plant._stato()['11'].acceso);
  assert.equal(runner.run(id2).fv.senza, true);
  assert.equal(runner.situazione().inCorsoOggi[0].fv.senza, true);
});

test('«Poi:» dopo l\'ultima fase: la fase 1 se la giornata ricomincia e lo scenario gira quel giorno, altrimenti fine', async () => {
  const id = crea('M', ['11'], [temp('08:00', '20:00', 19, { nome: 'Giorno' }), { tipo: 'off' }], [1, 2]);   // lunedì e martedì
  const poi = () => runner.situazione().inCorsoOggi.find(b => b.scenario_id === id).poi;
  a(LUN, '08:12'); await runner.tick();
  assert.equal(poi().nome, 'Spegni impianto');
  a(LUN, '21:00'); await runner.tick();                         // finisce martedì alle 08:00, martedì è in calendario
  assert.deepEqual(poi(), { nome: 'Giorno', tipo: 'temp', target: 19 });
  a(MAR, '07:40'); await runner.tick();                         // dopo mezzanotte: finisce oggi, riparte la fase 1
  assert.equal(runner.run(id).fase, 1);
  assert.equal(poi().nome, 'Giorno');
  a(MAR, '21:00'); await runner.tick();                         // mercoledì non è in calendario
  assert.equal(poi(), null);
  const id2 = crea('Sera', ['12'], [temp('08:00', '20:00', 19)], [1]);   // ultima fase a orario con un buco dopo: fine
  a(LUN, '10:00'); await runner.tick();
  assert.equal(runner.situazione().inCorsoOggi.find(b => b.scenario_id === id2).poi, null);
});

test('azioni in parallelo passano in coda, una alla volta', async () => {
  const ordine = [];
  await Promise.all([1, 2, 3].map(n => runner.esclusivo(async () => { ordine.push('in' + n); await new Promise(r => setTimeout(r, 5)); ordine.push('out' + n); })));
  assert.deepEqual(ordine, ['in1', 'out1', 'in2', 'out2', 'in3', 'out3']);
});

test('pulizia: registro, letture e curva del fotovoltaico più vecchi di 3 mesi', () => {
  assert.equal(CONSERVA_GIORNI, 90);
  const vecchio = Date.now() - 91 * 86400e3;
  db.prepare('INSERT INTO log (ts,tipo,testo) VALUES (?,?,?)').run(vecchio, 'info', 'vecchio');
  db.prepare('INSERT INTO readings (ts,unit,temp,setpoint,acceso,modo,allarme) VALUES (?,?,?,?,?,?,?)').run(vecchio, '11', 20, 20, 1, 5, 0);
  db.prepare('INSERT INTO fv_punti (ts, giorno, fv, rete) VALUES (?, ?, ?, ?)').run(vecchio, new Date(vecchio).toLocaleDateString('sv-SE'), 1, 0);
  db.prepare('INSERT INTO fv_punti (ts, giorno, fv, rete) VALUES (?, ?, ?, ?)').run(Date.now(), new Date().toLocaleDateString('sv-SE'), 1, 0);
  addLog('info', 'recente');
  const r = pota();
  assert.ok(r.log >= 1 && r.letture === 1 && r.fv === 1);
  assert.ok(db.prepare("SELECT COUNT(*) n FROM log WHERE testo='recente'").get().n === 1);
});

test('comando manuale: valori non validi rifiutati', () => {
  assert.throws(() => comandoValido({ power: 'on' }), /destinazione/);
  assert.throws(() => comandoValido({ target: '11', power: 'acceso' }), /accensione/);
  assert.throws(() => comandoValido({ target: '11', setpoint: NaN }));
  assert.throws(() => comandoValido({ target: '11', setpoint: 'abc' }));
  assert.throws(() => comandoValido({ target: '11', modo: 99 }), /Modalità/);
  for (const v of ['constructor', 'toString', '__proto__', true, [2], '', ' ', 1.5, '2.5', false])
    assert.throws(() => comandoValido({ target: '11', modo: v }), /Modalità/, String(v));
  assert.throws(() => comandoValido({ target: '11', ventola: 'constructor' }), /ventola/);
  assert.equal(comandoValido({ target: '11', modo: '3' }).modo, 3);
  assert.equal(comandoValido({ target: '11', ventola: 2 }).ventola, 2);
  assert.throws(() => comandoValido({ target: '11' }), /Nessun/);
  assert.throws(() => comandoValido({ target: '11', oscillazione: 'si' }));
  assert.equal(comandoValido({ target: '11', setpoint: '21.5' }).setpoint, 21.5);
});

test('iscrizione push: solo https e chiavi, nient\'altro', () => {
  const ok = { endpoint: 'https://push.example/x', keys: { p256dh: 'a', auth: 'b' }, extra: 1 };
  assert.deepEqual(pulisci(ok), { endpoint: ok.endpoint, keys: { p256dh: 'a', auth: 'b' } });
  assert.throws(() => pulisci({ ...ok, endpoint: 'http://push.example/x' }), /non valida/);
  assert.throws(() => pulisci({ endpoint: ok.endpoint }), /non valida/);
  assert.throws(() => pulisci(null), /non valida/);
});

test('limita: NaN e fuori scala', () => {
  const r = { min: 16, max: 30 };
  assert.equal(limita(40, r), 30); assert.equal(limita(10, r), 16);
  assert.throws(() => limita(NaN, r));
});

test('§k: il motore non scrive mai fuori dai limiti letti dall\'impianto per quell\'unità, e lo registra', async () => {
  const { daPiano } = require('../src/scenes');
  const u = Object.keys(plant._stato())[0];
  const stato = { [u]: { acceso: true, setpoint: 20, temp: 19, modo: 5, tmin: 18, tmax: 24 } };
  const prima = db.prepare("SELECT COUNT(*) n FROM log WHERE tipo='avviso' AND testo LIKE '%fuori dai limiti%'").get().n;
  assert.deepEqual(daPiano({ [u]: { power: 'on', setpoint: 26 } }, stato, false).find(c => c.cosa === 'setpoint').a, 24);
  assert.deepEqual(daPiano({ [u]: { power: 'on', setpoint: 15 } }, stato, false).find(c => c.cosa === 'setpoint').a, 18);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM log WHERE tipo='avviso' AND testo LIKE '%fuori dai limiti%'").get().n, prima + 2);
  // dentro i limiti, o senza limiti letti (vale cfg.setpoint): nessun avviso
  assert.equal(daPiano({ [u]: { setpoint: 22 } }, stato, false)[0].a, 22);
  assert.equal(daPiano({ [u]: { setpoint: 26 } }, { [u]: { ...stato[u], tmin: null, tmax: null } }, false)[0].a, 26);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM log WHERE tipo='avviso' AND testo LIKE '%fuori dai limiti%'").get().n, prima + 2);
  // il simulatore espone gli stessi limiti dell'impianto vero
  assert.deepEqual([plant._stato()[u].tmin, plant._stato()[u].tmax], [16, 26]);
});

test('velocità durante il boost: Max al primo gradino, al target torna quella di prima; cambiata a mano resta fino al cambio di fase', async () => {
  crea('BV', ['11', '12'], [temp('07:00', '12:00', 22, { boost: 2, boostVentola: 3, ventola: 4 }), temp(null, '19:00', 22)], [1]);
  for (const u of ['11', '12']) { await plant.ventola(u, 4); plant._forza(u, 18); }
  await runner.tick(); a(LUN, '09:12'); await runner.tick();                                  // un'ora ferma: boost e velocità Max
  assert.deepEqual(['11', '12'].map(u => [plant._stato()[u].setpoint, plant._stato()[u].ventola]), [[23, 3], [23, 3]]);
  await plant.ventola('12', 2); svuota();                                                    // 12: cambiata a mano a Med
  plant._forza('11', 22); plant._forza('12', 22); a(LUN, '09:15'); await runner.tick();      // stanze al target: fine boost
  assert.deepEqual(['11', '12'].map(u => [plant._stato()[u].setpoint, plant._stato()[u].ventola]), [[22, 4], [22, 2]]);
  a(LUN, '09:18'); await runner.tick();
  assert.equal(plant._stato()['12'].ventola, 2);                                             // la fase non la riporta ad Auto
  assert.equal(db.prepare("SELECT COUNT(*) n FROM log WHERE testo LIKE '%velocità cambiata a mano durante il boost%'").get().n, 1);
});

test('velocità durante il boost: al cambio di fase in pieno boost torna quella di prima', async () => {
  crea('BF', ['11'], [temp('07:00', '10:00', 22, { boost: 2, boostVentola: 1 }), { tipo: 'off' }], [1]);
  await plant.ventola('11', 4); plant._forza('11', 18);
  await runner.tick(); a(LUN, '09:12'); await runner.tick();
  assert.equal(plant._stato()['11'].ventola, 1);
  a(LUN, '10:00'); await runner.tick();
  assert.deepEqual([plant._stato()['11'].acceso, plant._stato()['11'].ventola], [false, 4]);
});

test('banner: arrivo = target del mantenimento se c\'è, altrimenti quello della fase', async () => {
  crea('Arrivo', ['11'], [temp('07:00', '12:00', 20, { gradini: true, mant: { target: 19, ritorno: 18, spegni: true } }), temp(null, '19:00', 21)], [1]);
  await runner.tick();
  let b = runner.situazione().inCorsoOggi[0];
  assert.deepEqual([b.target, b.arrivo], [20, 19]);
  a(LUN, '13:00');
  await runner.tick();
  b = runner.situazione().inCorsoOggi[0];
  assert.deepEqual([b.target, b.arrivo], [21, 21]);
});
