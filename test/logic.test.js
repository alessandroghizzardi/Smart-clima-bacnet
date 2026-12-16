const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../src/engine/logic');

const sc = { modo: 5, fasi: [
  { tipo: 'temp', inizio: '08:00', fino: '22:00', target: 20, mant: { target: 20.5, temp: 18, ritorno: 18.5 } },
  { tipo: 'temp', fino: '06:00', target: 16 },
  { tipo: 'off' }] };
const m = (h, mi = 0) => h * 60 + mi;

test('confini: la fase dopo mezzanotte finisce il giorno dopo', () => {
  const c = L.confini(sc);
  assert.deepEqual(c[0], { inizio: m(8), fine: m(22) });
  assert.deepEqual(c[1], { inizio: m(22), fine: 1440 + m(6) });
  assert.equal(c[2].inizio, 1440 + m(6));
});
test('faseCiclica: la giornata gira su 24 ore, la coda notturna vale anche il primo giorno', () => {
  assert.equal(L.confini(sc)[2].fine, 1440 + m(8));        // «Spegni impianto» dura fino alla prima fase del giorno dopo
  assert.equal(L.faseCiclica(sc, m(7)), 2);                // 07:00: ancora «Spegni impianto» del giro di ieri
  assert.equal(L.faseCiclica(sc, m(9)), 0);
  assert.equal(L.faseCiclica(sc, m(23)), 1);
  assert.equal(L.faseCiclica(sc, m(3)), 1);                // 03:00: coda notturna della fase 2
  const corto = { fasi: [{ tipo: 'temp', inizio: '07:00', fino: '12:00', target: 20 }] };
  assert.equal(L.faseCiclica(corto, m(6)), -1);
  assert.equal(L.faseCiclica(corto, m(13)), -1);
  assert.equal(L.minutoInFase(sc, 1, m(3)), 1440 + m(3));
  assert.equal(L.durata(sc), 1440 - 120);
  assert.deepEqual(L.unitaComuni({ unita: ['11', '12'] }, { unita: ['12', '13'] }), ['12']);
});
test('senza mantenimento: salita finché non raggiunge il target, poi target', () => {
  const f = { ...sc.fasi[0], mant: null };
  assert.deepEqual(L.decidiUnita(f, 5, 15, null), { stato: 'salita', setpoint: 20 });
  assert.deepEqual(L.decidiUnita(f, 5, 20, null), { stato: 'target', setpoint: 20 });
});
test('mantieni temperatura (riscaldamento 20 / target 20,5 / mant. 18 / ritorno 18,5)', () => {
  const f = sc.fasi[0], d = (t, prev) => L.decidiUnita(f, 5, t, prev);
  assert.deepEqual(d(20.4, null), { stato: 'target', setpoint: 20 });                       // sotto il target: programma
  assert.deepEqual(d(20.5, { stato: 'target' }), { stato: 'mant', setpoint: 18 });           // raggiunge il target: mantenimento
  assert.deepEqual(d(19, { stato: 'mant' }), { stato: 'mant', setpoint: 18 });               // scende ma sopra il ritorno: resta
  assert.deepEqual(d(18.6, { stato: 'mant' }), { stato: 'mant', setpoint: 18 });
  assert.deepEqual(d(18.5, { stato: 'mant' }), { stato: 'salita', setpoint: 20 });           // arriva al ritorno: programma
  assert.deepEqual(d(19.5, { stato: 'salita' }), { stato: 'salita', setpoint: 20 });         // risale, ma sotto il target: programma
  assert.equal(d(20.6, { stato: 'salita' }).stato, 'mant');                                  // di nuovo al target
  assert.equal(d(20.6, null).stato, 'mant');                                                 // primo controllo già oltre il target
});
test('mantieni temperatura (raffrescamento 24 / target 23,5 / mant. 26 / ritorno 25,5): segni invertiti', () => {
  const f = { tipo: 'temp', target: 24, mant: { target: 23.5, temp: 26, ritorno: 25.5 } }, d = (t, prev) => L.decidiUnita(f, 1, t, prev);
  assert.deepEqual(d(25, null), { stato: 'salita', setpoint: 24 });
  assert.deepEqual(d(23.5, { stato: 'salita' }), { stato: 'mant', setpoint: 26 });
  assert.equal(d(25, { stato: 'mant' }).stato, 'mant');
  assert.deepEqual(d(25.5, { stato: 'mant' }), { stato: 'salita', setpoint: 24 });
});
test('mantenimento "si spegne" (riscaldamento 20 / target 20,5 / ritorno 18,5): l\'unità si spegne e si riaccende', () => {
  const f = { tipo: 'temp', target: 20, mant: { target: 20.5, spegni: true, ritorno: 18.5 } }, d = (t, prev) => L.decidiUnita(f, 5, t, prev);
  const off = { stato: 'mant', setpoint: null, spento: true };
  assert.deepEqual(d(20, null), { stato: 'target', setpoint: 20 });
  assert.deepEqual(d(20.5, { stato: 'target' }), off);
  assert.deepEqual(d(19, { stato: 'mant' }), off);                                          // spenta finché non scende al ritorno
  assert.deepEqual(d(18.5, { stato: 'mant' }), { stato: 'salita', setpoint: 20 });           // ritorno: riaccende al programma
  assert.deepEqual(d(null, { stato: 'mant' }), off);                                         // lettura mancante: resta spenta
});
test('mantenimento "si spegne" (raffrescamento 24 / target 23,5 / ritorno 25,5)', () => {
  const f = { tipo: 'temp', target: 24, mant: { target: 23.5, spegni: true, ritorno: 25.5 } }, d = (t, prev) => L.decidiUnita(f, 1, t, prev);
  assert.equal(d(23.5, { stato: 'salita' }).spento, true);
  assert.equal(d(25, { stato: 'mant' }).spento, true);
  assert.deepEqual(d(25.5, { stato: 'mant' }), { stato: 'salita', setpoint: 24 });
});
test('mantenimento per singola unità: ogni unità segue la sua stanza', () => {
  const f = sc.fasi[0], prev = { '11': { stato: 'target' }, '12': { stato: 'target' } }, temp = { '11': 20.6, '12': 19.8 };
  const r = Object.fromEntries(Object.keys(temp).map(u => [u, L.decidiUnita(f, 5, temp[u], prev[u])]));
  assert.deepEqual(r['11'], { stato: 'mant', setpoint: 18 });                                // stanza arrivata: mantenimento
  assert.deepEqual(r['12'], { stato: 'salita', setpoint: 20 });                           // l'altra resta sul programma
});
test('mantenimento nel vecchio formato (senza target/ritorno) è ignorato', () => {
  assert.deepEqual(L.decidiUnita({ tipo: 'temp', target: 20, mant: { temp: 18, soglia: 18.5 } }, 5, 19, null), { stato: 'salita', setpoint: 20 });
});
test('lettura mancante: non cambia stato', () => {
  assert.equal(L.decidiUnita(sc.fasi[0], 5, null, { stato: 'mant' }, '11').stato, 'mant');
});
test('evita sbrinamento: primo gradino a stanza + 2°, almeno 16°, arrotondato al grado sopra', () => {
  const f = { tipo: 'temp', target: 20, gradini: true }, g = (temp) => L.decidiUnita(f, 5, temp, null, 0);
  assert.deepEqual(g(13), { stato: 'gradino', setpoint: 16, top: 13, da: 0, primo: true });
  assert.equal(g(14).setpoint, 16);
  assert.equal(g(15).setpoint, 17);
  assert.equal(g(14.5).setpoint, 17);
  assert.equal(g(17).setpoint, 19);
  assert.deepEqual(g(17.9), { stato: 'salita', setpoint: 20 });                               // 19,9 → 20 = target: niente gradini
});
test('evita sbrinamento: sale di 1° quando la stanza arriva a mezzo grado dal gradino; l\'ultimo gradino è il target', () => {
  const f = { tipo: 'temp', target: 20, gradini: true };
  let p = L.decidiUnita(f, 5, 14, null, 0);
  p = L.decidiUnita(f, 5, 15.5, p, 10);
  assert.deepEqual(p, { stato: 'gradino', setpoint: 17, top: 15.5, da: 10 });                // 16 − 0,5: sale a 17
  p = L.decidiUnita(f, 5, 16.5, p, 20);
  assert.deepEqual(p, { stato: 'gradino', setpoint: 18, top: 16.5, da: 20 });
  p = L.decidiUnita(f, 5, 17.5, p, 30);
  p = L.decidiUnita(f, 5, 18.5, p, 40);
  assert.deepEqual(p, { stato: 'salita', setpoint: 20 });                                     // gradino dopo = target: fine gradini
  assert.deepEqual(L.decidiUnita(f, 5, 14, p, 50), { stato: 'salita', setpoint: 20 });       // nella stessa fase non ripartono
  assert.deepEqual(L.decidiUnita(f, 5, 20, p, 60), { stato: 'target', setpoint: 20 });
  assert.equal(L.decidiUnita(f, 5, 18.2, { stato: 'gradino', setpoint: 16, top: 14, da: 0, primo: true }, 5).setpoint, 19);   // stanza corsa avanti: salta 17 e 18
});
test('evita sbrinamento: il primo gradino sale solo con l\'anticipo, anche dopo ore', () => {
  const f = { tipo: 'temp', target: 22, gradini: true }, p = L.decidiUnita(f, 5, 11, null, 0);
  assert.deepEqual(L.decidiUnita(f, 5, 11, p, 600), { stato: 'gradino', setpoint: 16, top: 11, da: 0, primo: true });   // dieci ore ferma: resta
  assert.equal(L.decidiUnita(f, 5, 15.5, p, 600).setpoint, 17);
});
test('evita sbrinamento: dal secondo gradino, stanza ferma da un\'ora → gradino dopo, i cali non azzerano', () => {
  const f = { tipo: 'temp', target: 20, gradini: true };
  let p = { stato: 'gradino', setpoint: 17, top: 15, da: 0 };
  p = L.decidiUnita(f, 5, 15, p, 30);                                                         // 30 minuti a 15°
  p = L.decidiUnita(f, 5, 14, p, 31);                                                         // sbrinamento: scende
  p = L.decidiUnita(f, 5, 13, p, 35);
  p = L.decidiUnita(f, 5, null, p, 40);                                                       // lettura mancante: invariato
  p = L.decidiUnita(f, 5, 15, p, 45);                                                         // torna a 15: non è un nuovo massimo
  assert.deepEqual(p, { stato: 'gradino', setpoint: 17, top: 15, da: 0 });
  assert.equal(L.decidiUnita(f, 5, 14.5, p, 59).setpoint, 17);
  assert.deepEqual(L.decidiUnita(f, 5, 14.5, p, 60), { stato: 'gradino', setpoint: 18, top: 14.5, da: 60 });   // un'ora senza salire: gradino dopo, anche più lontano
  const q = L.decidiUnita(f, 5, 15.5, p, 50);                                                 // nuovo massimo: l'ora riparte
  assert.deepEqual(q, { stato: 'gradino', setpoint: 17, top: 15.5, da: 50 });
  assert.equal(L.decidiUnita(f, 5, 15.5, q, 109).setpoint, 17);
  assert.deepEqual(L.decidiUnita(f, 5, 15.5, { stato: 'gradino', setpoint: 19, top: 15.5, da: 0 }, 60), { stato: 'salita', setpoint: 20 });   // dall'ultimo gradino: target
});
test('evita sbrinamento: stato salvato dalla versione prima (fascia) riparte a contare', () => {
  const f = { tipo: 'temp', target: 20, gradini: true };
  assert.deepEqual(L.decidiUnita(f, 5, 15.5, { stato: 'gradino', setpoint: 17, fascia: 0 }, 300), { stato: 'gradino', setpoint: 17, top: 15.5, da: 300 });
});
test('boost: al target con la stanza ferma da un\'ora il setpoint sale di 1° alla volta fino a target + boost, poi torna al target', () => {
  const f = { tipo: 'temp', target: 20, boost: 2 };
  let p = L.decidiUnita(f, 5, 15, null, 0);
  assert.deepEqual(p, { stato: 'salita', setpoint: 20, top: 15, da: 0 });
  p = L.decidiUnita(f, 5, 16, p, 30);                                                         // sale: l'ora riparte
  p = L.decidiUnita(f, 5, 15, p, 60);
  assert.deepEqual(p, { stato: 'salita', setpoint: 20, top: 16, da: 30 });
  p = L.decidiUnita(f, 5, 15.5, p, 90);
  assert.deepEqual(p, { stato: 'boost', setpoint: 21, top: 15.5, da: 90 });
  assert.deepEqual(L.decidiUnita(f, 5, null, p, 100), p);                                     // lettura mancante: tiene il boost
  p = L.decidiUnita(f, 5, 15.5, p, 150);
  assert.deepEqual(p, { stato: 'boost', setpoint: 22, top: 15.5, da: 150 });
  assert.deepEqual(L.decidiUnita(f, 5, 15.5, p, 300), { stato: 'boost', setpoint: 22, top: 15.5, da: 150 });   // al massimo: resta
  assert.deepEqual(L.decidiUnita(f, 5, 20, p, 310), { stato: 'target', setpoint: 20 });      // stanza al target: torna al target
});
test('boost: raffrescamento verso il basso; senza boost niente; dopo i gradini conta dalla fine; il mantenimento vince', () => {
  let p = L.decidiUnita({ tipo: 'temp', target: 24, boost: 1 }, 1, 28, { stato: 'salita', setpoint: 24, top: 27.5, da: 0 }, 60);
  assert.deepEqual(p, { stato: 'boost', setpoint: 23, top: 28, da: 60 });                     // 28 non è meglio di 27,5: un'ora ferma
  assert.deepEqual(L.decidiUnita({ tipo: 'temp', target: 20 }, 5, 15, { stato: 'salita', setpoint: 20 }, 600), { stato: 'salita', setpoint: 20 });
  const g = { tipo: 'temp', target: 18, gradini: true, boost: 2 };
  p = L.decidiUnita(g, 5, 15.5, { stato: 'gradino', setpoint: 17, top: 15.5, da: 0 }, 60);
  assert.deepEqual(p, { stato: 'salita', setpoint: 18, top: 15.5, da: 60 });                  // fine gradini: l'ora del boost parte qui
  assert.equal(L.decidiUnita(g, 5, 15.5, p, 119).setpoint, 18);
  assert.equal(L.decidiUnita(g, 5, 15.5, p, 120).setpoint, 19);
  const m = { tipo: 'temp', target: 20, boost: 3, mant: { target: 16, spegni: true, ritorno: 15 } };
  assert.deepEqual(L.decidiUnita(m, 5, 16, { stato: 'boost', setpoint: 22, top: 15.5, da: 0 }, 60), { stato: 'mant', setpoint: null, spento: true });
});
test('evita sbrinamento: stanza a meno di 2° dal target, raffrescamento o opzione spenta → subito il target', () => {
  assert.deepEqual(L.decidiUnita({ tipo: 'temp', target: 20, gradini: true }, 5, 18, null, 0), { stato: 'salita', setpoint: 20 });
  assert.deepEqual(L.decidiUnita({ tipo: 'temp', target: 20, gradini: true }, 5, 19, null, 0), { stato: 'salita', setpoint: 20 });
  assert.deepEqual(L.decidiUnita({ tipo: 'temp', target: 24, gradini: true }, 1, 30, null, 0), { stato: 'salita', setpoint: 24 });
  assert.deepEqual(L.decidiUnita({ tipo: 'temp', target: 20 }, 5, 13, null, 0), { stato: 'salita', setpoint: 20 });
});
test('evita sbrinamento con mantenimento: il mantenimento vince durante i gradini, dopo tutto come prima', () => {
  const f = { tipo: 'temp', target: 21, gradini: true, mant: { target: 17, temp: 16, ritorno: 15 } };
  const p = L.decidiUnita(f, 5, 13, null, 0);
  assert.equal(p.setpoint, 16);
  assert.deepEqual(L.decidiUnita(f, 5, 17, p, 5), { stato: 'mant', setpoint: 16 });           // stanza al target del mantenimento
  assert.deepEqual(L.decidiUnita(f, 5, 15, { stato: 'mant' }, 10), { stato: 'salita', setpoint: 21 });   // ritorno: programma, niente gradini
  const g = { tipo: 'temp', target: 20, gradini: true, mant: { target: 20.5, temp: 18, ritorno: 18.5 } };
  const q = L.decidiUnita(g, 5, 19.5, { stato: 'gradino', setpoint: 19, top: 19, da: 0 }, 5);
  assert.deepEqual(q, { stato: 'salita', setpoint: 20 });                                     // gradini finiti
  assert.deepEqual(L.decidiUnita(g, 5, 20.5, q, 10), { stato: 'mant', setpoint: 18 });
});
test('valida: «Consenti boost» intero da 0 a 5, lo 0 non si salva', () => {
  const note = { 11: 1 }, b = (modo, boost) => ({ nome: 'X', modo, unita: ['11'], fasi: [{ tipo: 'temp', inizio: '07:00', fino: '09:00', target: 20, boost }] });
  assert.equal(L.valida(b(5, 2), note).fasi[0].boost, 2);
  assert.equal(L.valida(b(1, 5), note).fasi[0].boost, 5);
  assert.equal('boost' in L.valida(b(5, 0), note).fasi[0], false);
  for (const v of [6, -1, 1.5, 'x']) assert.throws(() => L.valida(b(5, v), note), /boost va da 0 a 5/);
});
test('valida: «Evita sbrinamento» si salva solo in riscaldamento, le fasi vecchie restano valide', () => {
  const note = { 11: 1 }, b = (modo, extra = {}) => ({ nome: 'X', modo, unita: ['11'], fasi: [{ tipo: 'temp', inizio: '07:00', fino: '09:00', target: 20, ...extra }] });
  assert.equal(L.valida(b(5, { gradini: true }), note).fasi[0].gradini, true);
  assert.equal('gradini' in L.valida(b(1, { gradini: true }), note).fasi[0], false);
  assert.equal('gradini' in L.valida(b(5, { gradini: false }), note).fasi[0], false);
  assert.equal('gradini' in L.valida(b(5), note).fasi[0], false);
  for (const m of [2, 3]) assert.equal('gradini' in L.valida(b(m, { gradini: true }), note).fasi[0], false);
});
test('comandi: nessuna scrittura se già corretto', () => {
  const letto = { acceso: true, setpoint: 20, modo: 5 };
  assert.deepEqual(L.comandi('11', letto, { power: 'on', setpoint: 20, modo: 5 }), []);
  assert.equal(L.comandi('11', letto, { power: 'on', setpoint: 20.5, modo: 5 }).length, 1);
  assert.equal(L.comandi('11', { ...letto, acceso: false }, { power: 'on', setpoint: 20, modo: 1 }).length, 2);
});
test('valida: errori e normalizzazione', () => {
  const note = { 11: 1, 12: 1 };
  const ok = { nome: 'X', modo: 5, giorni: [5, 6], unita: ['11'], fasi: [{ tipo: 'temp', inizio: '08:00', fino: '22:00', target: 20 }, { tipo: 'off' }] };
  assert.equal(L.valida(ok, note).fasi.length, 2);
  assert.equal('giorni' in L.valida(ok, note), false);    // i giorni stanno nel calendario
  assert.throws(() => L.valida({ ...ok, fasi: [{ ...ok.fasi[0], fino: '07:00' }, { tipo: 'temp', fino: '09:00', target: 18 }] }, note), /24 ore/);
  assert.throws(() => L.valida({ ...ok, unita: ['99'] }, note), /non fa parte/);
  assert.throws(() => L.valida({ ...ok, fasi: [{ tipo: 'off' }] }, note), /prima fase/);
  assert.throws(() => L.valida({ ...ok, fasi: [{ ...ok.fasi[0], target: 30 }] }, note), /16–26/);
  const mant = (m, modo = 5, t = 20) => L.valida({ ...ok, modo, fasi: [{ ...ok.fasi[0], target: t, mant: m }, ok.fasi[1]] }, note);
  assert.deepEqual(mant({ target: 20.5, temp: 18, ritorno: 18.5 }).fasi[0].mant, { target: 20.5, temp: 18, ritorno: 18.5 });
  assert.deepEqual(mant({ target: 23.5, temp: 26, ritorno: 25.5 }, 1, 24).fasi[0].mant.temp, 26);
  // il target del mantenimento può stare prima della fase: fase 20 °C, mantenimento da 19,5 °C
  assert.deepEqual(mant({ target: 19.5, temp: 18, ritorno: 18.5 }).fasi[0].mant, { target: 19.5, temp: 18, ritorno: 18.5 });
  assert.throws(() => mant({ target: 20.5, temp: 18, ritorno: 20.5 }), /ritorno/);                      // ritorno non sotto il target
  assert.throws(() => mant({ target: 20.5, temp: 19, ritorno: 18.5 }), /mantenimento non può/);         // mantenimento sopra il ritorno
  assert.throws(() => mant({ target: 23.5, temp: 25, ritorno: 25.5 }, 1, 24), /mantenimento non può/);
  assert.deepEqual(mant({ target: 20.5, spegni: true, temp: 25, ritorno: 18.5 }).fasi[0].mant, { target: 20.5, spegni: true, ritorno: 18.5 });   // si spegne: temp ignorata
  assert.throws(() => mant({ target: 20.5, spegni: true, ritorno: 21 }), /ritorno/);
});
test('valida: velocità ventola della fase (facoltativa, solo codici noti)', () => {
  const note = { 11: 1 };
  const sc = (f) => ({ nome: 'V', modo: 5, giorni: [1], unita: ['11'], fasi: [{ tipo: 'temp', inizio: '08:00', fino: '17:00', target: 20, ...f }, { tipo: 'off' }] });
  assert.equal(L.valida(sc({ ventola: 2 }), note).fasi[0].ventola, 2);
  assert.equal('ventola' in L.valida(sc({}), note).fasi[0], false);    // fasi salvate prima: nessun comando ventola
  for (const v of [0, 5, '2', 2.5, true]) assert.throws(() => L.valida(sc({ ventola: v }), note), /ventilatore/);
  const vent = L.valida({ ...sc({}), modo: 3, fasi: [{ tipo: 'vent', inizio: '08:00', fino: '17:00', ventola: 3 }] }, note);
  assert.equal('ventola' in vent.fasi[0], false);                       // fasi senza temperatura: niente ventola
});
test('valida: fase notturna, oscillazione e limiti da config', () => {
  const note = { 11: 1 };
  const b = { nome: 'N', modo: 5, giorni: [1], unita: ['11'], fasi: [{ tipo: 'temp', inizio: '20:00', fino: '06:00', target: 20, oscillazione: true }, { tipo: 'off' }] };
  const v = L.valida(b, note);
  assert.equal(v.fasi[0].oscillazione, true);
  assert.deepEqual(L.confini(v).map(x => x.fine), [30 * 60, 44 * 60]);
  assert.equal(L.faseCiclica(v, 23 * 60), 0);
  assert.equal(L.faseCiclica(v, 7 * 60), 1);
  assert.throws(() => L.valida({ ...b, fasi: [{ ...b.fasi[0], target: 24 }] }, note, { min: 16, max: 22 }), /16–22/);
});

test('valida: fasi vent/deum senza temperatura', () => {
  const r = L.valida({ nome: 'x', modo: 5, giorni: [1], unita: ['11'], fasi: [{ tipo: 'vent', inizio: '08:00', fino: '10:00' }, { tipo: 'temp', fino: '12:00', target: 20 }, { tipo: 'deum', fino: '14:00' }, { tipo: 'off' }] }, { 11: 1 });
  assert.deepEqual(r.fasi.map(f => f.tipo), ['vent', 'temp', 'deum', 'off']);
  assert.equal(r.fasi[0].target, undefined);
  assert.equal(L.MODO_FASE.vent, 3); assert.equal(L.MODO_FASE.deum, 2);
});

test('valida: scenario solo ventilazione o deumidificazione', () => {
  const note = { 11: 1 };
  const b = (modo, tipo) => ({ nome: 'Deu', modo, giorni: [1], unita: ['11'], fasi: [{ tipo, inizio: '10:00', fino: '12:00' }, { tipo: 'off' }] });
  assert.equal(L.valida(b(2, 'temp'), note).fasi[0].tipo, 'deum');                 // il tipo segue la modalità dello scenario
  assert.equal(L.valida(b(3, 'deum'), note).fasi[0].tipo, 'deum');                 // in uno scenario Vent./Deum. le fasi possono essere dell'uno o dell'altro
  assert.equal(L.valida(b(2, 'vent'), note).fasi[0].tipo, 'vent');
  assert.equal(L.valida(b(2, 'deum'), note).fasi[0].target, undefined);
  assert.throws(() => L.valida(b(4, 'temp'), note), /modalità/);
});

test('valida (§k): soglie libere 10–30 °C, setpoint nei limiti dell\'impianto', () => {
  const note = { 11: true, 12: true };
  const sc = (modo, target, m) => ({ nome: 'X', modo, unita: ['11'], fasi: [{ tipo: 'temp', nome: 'A', inizio: '07:00', fino: '22:00', target, mant: m }] });
  // inverno 16 °C con «si spegne», ritorno a 13 °C; estate 26 °C con «si spegne», ritorno a 29 °C
  assert.deepEqual(L.valida(sc(5, 16, { target: 16, spegni: true, ritorno: 13 }), note).fasi[0].mant, { target: 16, spegni: true, ritorno: 13 });
  assert.deepEqual(L.valida(sc(1, 26, { target: 26, spegni: true, ritorno: 29 }), note).fasi[0].mant, { target: 26, spegni: true, ritorno: 29 });
  assert.throws(() => L.valida(sc(5, 16, { target: 16, spegni: true, ritorno: 9.5 }), note), /soglia deve stare tra 10–30/);
  assert.throws(() => L.valida(sc(1, 26, { target: 26, spegni: true, ritorno: 30.5 }), note), /10–30/);
  assert.throws(() => L.valida(sc(5, 20, { target: 21, temp: 15, ritorno: 18 }), note), /mantenimento: la temperatura deve stare nei limiti/);   // temp è un setpoint
  assert.throws(() => L.valida(sc(5, 20, { target: '', temp: 18, ritorno: 18.5 }), note), /target mantenimento/i);
  // limiti per unità (funzione): l'intersezione delle unità dello scenario
  const lim = (ids) => L.limitiDi({ 11: { tmin: 16, tmax: 26 }, 12: { tmin: 18, tmax: 24 } }, ids, { min: 16, max: 26 });
  assert.equal(L.valida(sc(5, 26, null), note, lim).fasi[0].target, 26);
  assert.throws(() => L.valida({ ...sc(5, 25, null), unita: ['11', '12'] }, note, lim), /18–24/);
});

test('limitiDi: intersezione con i limiti dell\'app, valori assurdi ignorati', () => {
  const base = { min: 16, max: 26 };
  assert.deepEqual(L.limitiDi({ 11: { tmin: 18, tmax: 30 } }, ['11'], base), { min: 18, max: 26 });
  assert.deepEqual(L.limitiDi({ 11: { tmin: null, tmax: null } }, ['11'], base), base);          // mappa senza gli oggetti
  assert.deepEqual(L.limitiDi(null, ['11'], base), base);                                         // nessuna lettura
  assert.deepEqual(L.limitiDi({ 11: { tmin: 25, tmax: 20 } }, ['11'], base), base);              // min ≥ max
  assert.deepEqual(L.limitiDi({ 11: { tmin: 0, tmax: 99 } }, ['11'], base), base);               // fuori scala
  assert.deepEqual(L.limitiDi({ 11: { tmin: 16, tmax: 18 }, 12: { tmin: 20, tmax: 26 } }, ['11', '12'], base), base);   // vuoto → base
});

// Partenza differita: stato {id: {acceso, temp}}, ora in minuti assoluti.
const st = (t, accese = []) => Object.fromEntries(Object.entries(t).map(([u, v]) => [u, { acceso: accese.includes(u), temp: v }]));
const fD = (minuti = 30, unita = 3, target = 20) => ({ tipo: 'temp', target, differita: { minuti, unita } });
const sette = ['1', '2', '3', '4', '5', '6', '7'];

test('partenza differita: 7 unità spente, 3 alla volta → gruppi 3-3-1 dalla stanza più fredda', () => {
  const s = st({ 1: 15, 2: 13, 3: 17, 4: 14, 5: 16, 6: 12, 7: 18 });
  const c = L.codaDifferita(fD(), 5, sette, s, 100);
  assert.deepEqual(c.gruppi, [['6', '2', '4'], ['1', '5', '3'], ['7']]);
  assert.deepEqual([c.corrente, c.dal, c.base], [0, 100, { 6: 12, 2: 13, 4: 14 }]);
  assert.equal(L.inAttesa(c, '6'), false);
  assert.deepEqual(['1', '7'].map(u => L.gruppoInAttesa(c, u)), [2, 3]);
  assert.deepEqual(L.codaDifferita(fD(30, 1), 5, sette, s, 0).gruppi.length, 7);
  assert.equal(L.codaDifferita(fD(30, 7), 5, sette, s, 0), null);                       // tutte in un gruppo: nessuna attesa
  assert.equal(L.codaDifferita({ tipo: 'temp', target: 20 }, 5, sette, s, 0), null);    // opzione spenta
});

test('partenza differita: raffrescamento dalla più calda; accese subito alla fase; senza lettura in fondo; parità nell\'ordine', () => {
  const s = st({ 1: 26, 2: 30, 3: null, 4: 28, 5: 30, 6: 27, 7: 29 }, ['7']);
  const c = L.codaDifferita(fD(30, 2, 24), 1, sette, s, 0);
  assert.deepEqual(c.gruppi, [['2', '5'], ['4', '6'], ['1', '3']]);                      // 7 accesa: fuori dalla coda; 3 senza lettura in fondo
  assert.equal(L.inAttesa(c, '7'), false);
  assert.equal(L.codaDifferita(fD(30, 3), 5, sette, st({ 1: 15, 2: 15, 3: 15, 4: 15 }, ['1', '2', '3', '4']), 0), null);   // restano 3 spente: un gruppo
});

test('partenza differita: il gruppo dopo parte per salita di 1° o allo scadere del tempo, uno per ciclo', () => {
  const f = fD(30, 3), c = L.codaDifferita(f, 5, sette, st({ 1: 15, 2: 13, 3: 17, 4: 14, 5: 16, 6: 12, 7: 18 }), 0);
  let a = L.avanzaDifferita(c, f, 5, st({ 6: 12.5, 2: 14, 4: 15 }), 10);                 // 6 non è ancora salita
  assert.equal(a.partito, null);
  a = L.avanzaDifferita(c, f, 5, st({ 6: 13, 2: 14, 4: 15, 1: 15.2, 5: 16, 3: 17 }), 15);
  assert.deepEqual(a.partito, { gruppo: 2, di: 3, unita: ['1', '5', '3'], motivo: 'salita' });
  assert.deepEqual([a.coda.corrente, a.coda.dal, a.coda.base['1']], [1, 15, 15.2]);
  assert.equal(L.ultimoGruppo(a.coda), false);
  const b = L.avanzaDifferita(a.coda, f, 5, st({ 1: 15.2, 5: 16, 3: 17 }), 44);          // 29 minuti: ancora no
  assert.equal(b.partito, null);
  const d = L.avanzaDifferita(a.coda, f, 5, st({ 1: 15.2, 5: 16, 3: 17 }), 45);          // 30 minuti: parte comunque
  assert.deepEqual([d.partito.gruppo, d.partito.motivo, L.ultimoGruppo(d.coda)], [3, 'tempo', true]);
  for (const min of [5, 60]) {
    const g = fD(min, 3), q = L.codaDifferita(g, 5, sette, st({ 1: 15, 2: 13, 3: 17, 4: 14, 5: 16, 6: 12, 7: 18 }), 0);
    assert.equal(L.avanzaDifferita(q, g, 5, {}, min - 1).partito, null);
    assert.equal(L.avanzaDifferita(q, g, 5, {}, min).partito.motivo, 'tempo');           // senza letture vale solo il timer
  }
});

test('partenza differita: target raggiunto, spenta a mano, raffrescamento, unità accesa durante l\'attesa', () => {
  const f = fD(30, 2, 20), c = L.codaDifferita(f, 5, ['1', '2', '3', '4'], st({ 1: 19.5, 2: 16, 3: 15, 4: 18 }), 0);
  assert.deepEqual(c.gruppi, [['3', '2'], ['4', '1']]);
  assert.equal(L.avanzaDifferita(c, f, 5, st({ 3: 20, 2: 16.5 }), 5).partito, null);
  assert.equal(L.avanzaDifferita(c, f, 5, st({ 3: 20, 2: 16.5 }), 5, new Set(['2'])).partito.motivo, 'salita');   // a mano: conta come arrivata
  const a = L.avanzaDifferita(c, f, 5, st({ 3: 15, 2: 16, 4: 18 }, ['4']), 5);
  assert.deepEqual([a.uscite, a.coda.gruppi], [['4'], [['3', '2'], ['1']]]);
  const r = fD(30, 1, 24), q = L.codaDifferita(r, 1, ['1', '2'], st({ 1: 27, 2: 29 }), 0);
  assert.deepEqual(q.gruppi, [['2'], ['1']]);
  assert.equal(L.avanzaDifferita(q, r, 1, st({ 2: 28.5 }), 5).partito, null);
  assert.equal(L.avanzaDifferita(q, r, 1, st({ 2: 28 }), 5).partito.motivo, 'salita');   // scesa di 1°
  const v = L.avanzaDifferita(q, r, 1, st({ 2: 29, 1: 27 }, ['1']), 5);                   // l'ultima in attesa accesa: nessuno aspetta
  assert.equal(L.ultimoGruppo(v.coda), true);
});

test('partenza differita con gradini: i gradini partono quando parte l\'unità', () => {
  const f = { tipo: 'temp', target: 20, gradini: true, differita: { minuti: 30, unita: 1 } };
  assert.deepEqual(L.decidiUnita(f, 5, 13, null, 90), { stato: 'gradino', setpoint: 16, top: 13, da: 90, primo: true });   // primo ciclo dell'unità, dopo 90 minuti
});

test('valida: partenza differita in riscaldamento e raffrescamento, scartata negli altri modi, limiti', () => {
  const note = Object.fromEntries(Array.from({ length: 13 }, (_, k) => [String(k + 1), 1]));
  const b = (modo, d) => ({ nome: 'X', modo, unita: ['1'], fasi: [{ tipo: 'temp', inizio: '07:00', fino: '09:00', target: 20, differita: d }] });
  for (const m of [5, 1]) assert.deepEqual(L.valida(b(m, { minuti: 30, unita: 3 }), note).fasi[0].differita, { minuti: 30, unita: 3 });
  for (const m of [2, 3]) assert.equal('differita' in L.valida(b(m, { minuti: 30, unita: 3 }), note).fasi[0], false);
  assert.equal('differita' in L.valida(b(5, null), note).fasi[0], false);
  assert.deepEqual(L.valida(b(5, { minuti: '5', unita: 13 }), note).fasi[0].differita, { minuti: 5, unita: 13 });
  for (const d of [{ minuti: 4, unita: 3 }, { minuti: 65, unita: 3 }, { minuti: 32, unita: 3 }, { minuti: 30, unita: 0 }, { minuti: 30, unita: 14 }, { minuti: 30, unita: 2.5 }, { minuti: 30 }])
    assert.throws(() => L.valida(b(5, d), note), /partenza differita|alla volta/);
  const off = L.valida({ nome: 'X', modo: 5, unita: ['1'], fasi: [{ tipo: 'temp', inizio: '07:00', fino: '09:00', target: 20 }, { tipo: 'off', differita: { minuti: 30, unita: 3 } }] }, note);
  assert.equal('differita' in off.fasi[1], false);
});

test('velocità durante il boost: salva quella di prima all\'ingresso, la rimette all\'uscita, rispetta il cambio a mano', () => {
  const f = { tipo: 'temp', target: 20, boost: 2, boostVentola: 3 }, boost = { stato: 'boost', setpoint: 21 };
  assert.deepEqual(L.ventolaBoost({ ...f, boostVentola: undefined }, null, boost, 4), { campi: {} });   // invariata: non si tocca
  let v = L.ventolaBoost(f, { stato: 'salita' }, boost, 4);                                   // ingresso: Auto salvata, scrive Max
  assert.deepEqual(v, { ventola: 3, campi: { ventolaPrima: 4, ventolaBoost: 3, ventolaScritta: 3 } });
  let p = { ...boost, ...v.campi };
  v = L.ventolaBoost(f, p, { stato: 'boost', setpoint: 22 }, 3); p = { ...boost, ...v.campi };
  assert.deepEqual(v.campi, { ventolaPrima: 4, ventolaBoost: 3, ventolaScritta: 3 });        // la velocità di prima non si ricalcola
  assert.deepEqual(L.ventolaBoost(f, p, { stato: 'target', setpoint: 20 }, 3), { ventola: 4, campi: {} });   // al target: torna Auto
  assert.deepEqual(L.ventolaBoost({ ...f, boostVentola: undefined }, p, boost, 3), { ventola: 4, campi: {} });   // opzione tolta
  // cambiata a mano durante il boost: nessuna scrittura fino al cambio di fase, neanche all'uscita
  v = L.ventolaBoost(f, p, boost, 1);
  assert.deepEqual(v, { mano: true, campi: { ventolaMano: true } });
  assert.deepEqual(L.ventolaBoost(f, { stato: 'boost', ...v.campi }, { stato: 'target', setpoint: 20 }, 1), { campi: { ventolaMano: true } });
  // comando non arrivato (il runner rimette ventolaScritta ad Auto): non è un cambio a mano, si riprova
  assert.equal(L.ventolaBoost(f, { ...boost, ventolaPrima: 4, ventolaBoost: 3, ventolaScritta: 4 }, boost, 4).ventola, 3);
  // il mantenimento che vince prima del boost non tocca la velocità; velocità di partenza sconosciuta: nemmeno
  assert.deepEqual(L.ventolaBoost(f, { stato: 'salita' }, { stato: 'mant', setpoint: 18 }, 4), { campi: {} });
  assert.deepEqual(L.ventolaBoost(f, { stato: 'salita' }, boost, null), { campi: {} });
});

test('velocità durante il boost: si salva solo con il boost, codici della ventola', () => {
  const b = (x) => ({ nome: 'X', modo: 5, unita: ['1'], fasi: [{ tipo: 'temp', inizio: '07:00', fino: '09:00', target: 20, ...x }] });
  const note = { 1: {} };
  assert.equal(L.valida(b({ boost: 2, boostVentola: 3 }), note).fasi[0].boostVentola, 3);
  assert.equal('boostVentola' in L.valida(b({ boost: 0, boostVentola: 3 }), note).fasi[0], false);
  assert.equal('boostVentola' in L.valida(b({ boost: 2 }), note).fasi[0], false);
  assert.equal('boostVentola' in L.valida(b({ boost: 2, ventola: 3, boostVentola: 3 }), note).fasi[0], false);   // uguale alla fase: non cambia nulla
  for (const v of [0, 5, '3', 2.5, 'max']) assert.throws(() => L.valida(b({ boost: 2, boostVentola: v }), note), /velocità durante il boost/);
});

test('fotovoltaico: decidiFv cambia solo dopo 15 minuti di fila; senza dato resta com\'è; senza collegamento o a 0 kW sempre attiva', () => {
  const f = { fv: { soglia: 3, sotto: 'spegni' } }, ok = (kw) => ({ collegato: true, ok: true, kw });
  let s = L.decidiFv(f, ok(4), null, 600);
  assert.deepEqual([s.attiva, s.cambio, s.dal], [true, 'inizio', 600]);
  s = L.decidiFv(f, ok(2.9), s, 610); assert.deepEqual([s.attiva, s.contro, s.cambio], [true, 610, null]);
  s = L.decidiFv(f, ok(2), s, 624); assert.deepEqual([s.attiva, s.contro], [true, 610]);
  s = L.decidiFv(f, ok(3), s, 625); assert.deepEqual([s.attiva, s.contro], [true, null]);      // torna sopra: il conto riparte
  s = L.decidiFv(f, ok(1), s, 630); s = L.decidiFv(f, ok(1), s, 645);
  assert.deepEqual([s.attiva, s.cambio, s.dal, s.contro], [false, 'spenta', 645, null]);
  s = L.decidiFv(f, { collegato: true, ok: false, kw: 5 }, s, 700);                               // dato vecchio: resta spenta
  assert.deepEqual([s.attiva, s.dato, s.cambio], [false, false, null]);
  s = L.decidiFv(f, ok(5), s, 701); s = L.decidiFv(f, ok(5), s, 716);
  assert.deepEqual([s.attiva, s.cambio], [true, 'ripresa']);
  assert.equal(L.decidiFv(f, { collegato: true, ok: false }, null, 600).attiva, null);           // nessun dato dall'inizio
  const senza = L.decidiFv(f, { collegato: false }, null, 600);
  assert.deepEqual([senza.attiva, senza.senza], [true, true]);
  assert.equal(L.decidiFv({ fv: { soglia: 0 } }, ok(0), null, 600).attiva, true);
  assert.equal(L.decidiFv({}, null, null, 600).attiva, true);
  assert.equal(L.decidiFv(f, ok(2), null, 600).cambio, 'spenta');                                 // sotto già all'inizio: subito
});

test('fotovoltaico: valida accetta soglia 0–10 a passi di 0,5 e la scelta sotto soglia, su temp, ventilazione e deumidificazione', () => {
  const note = { 11: 1 }, b = (fase) => ({ nome: 'X', modo: 5, unita: ['11'], fasi: [{ inizio: '07:00', fino: '09:00', ...fase }] });
  assert.deepEqual(L.valida(b({ tipo: 'temp', target: 20, fv: { soglia: 3.5, sotto: 'precedente', x: 1 } }), note).fasi[0].fv, { soglia: 3.5, sotto: 'precedente' });
  assert.deepEqual(L.valida(b({ tipo: 'vent', fv: { soglia: 0, sotto: 'spegni' } }), note).fasi[0].fv, { soglia: 0, sotto: 'spegni' });
  assert.deepEqual(L.valida(b({ tipo: 'deum', fv: { soglia: 10, sotto: 'spegni' } }), note).fasi[0].fv, { soglia: 10, sotto: 'spegni' });
  assert.equal('fv' in L.valida(b({ tipo: 'temp', target: 20 }), note).fasi[0], false);
  assert.equal('fv' in L.valida(b({ tipo: 'temp', target: 20, fv: null }), note).fasi[0], false);
  for (const s of [-0.5, 10.5, 3.2, '3', true, NaN]) assert.throws(() => L.valida(b({ tipo: 'temp', target: 20, fv: { soglia: s, sotto: 'spegni' } }), note), /soglia del fotovoltaico/);
  assert.throws(() => L.valida(b({ tipo: 'temp', target: 20, fv: { soglia: 3, sotto: 'boh' } }), note), /produzione non basta/);
});
