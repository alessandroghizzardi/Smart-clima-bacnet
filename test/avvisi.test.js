// Notifiche del motore scenari (src/engine/avvisi.js): solo regole pure, nessun invio.
const test = require('node:test'), assert = require('node:assert/strict');
const { eventi, avvio, fineGiorno, interruzione, descriviFase } = require('../src/engine/avvisi');

const sc = {
  nome: 'Inverno', modo: 5,
  fasi: [
    { tipo: 'temp', nome: 'Giorno', inizio: '07:00', fino: '22:00', target: 20.5, mant: { target: 21, temp: 18, ritorno: 19 } },
    { tipo: 'vent', nome: 'Notte', fino: '06:30' },
    { tipo: 'off' },
  ],
};
const nomi = { 11: 'Camera 1', 12: 'Cucina', 13: 'Bagno' };
const n = (id) => nomi[id];
const run = (fase, unita = {}) => ({ fase, unita });

test('descrizione delle fasi', () => {
  assert.equal(descriviFase(sc, 0), 'Giorno · 20,5 °C fino alle 22:00');
  assert.equal(descriviFase(sc, 1), 'Notte · ventilazione fino alle 06:30');
  assert.equal(descriviFase(sc, 2), 'Spegni impianto: unità spente');
  assert.deepEqual(avvio(sc, 0), { titolo: '«Inverno» · partito', testo: 'Da calendario · Fase 1 di 3 · Giorno · 20,5 °C fino alle 22:00' });
  assert.deepEqual(fineGiorno(sc, 1), { titolo: '«Inverno» · finito', testo: 'Oggi non è in calendario: 1 unità spenta' });
});

test('cambio fase: una notifica, niente eventi per unità', () => {
  const ev = eventi(sc, run(0, { 11: { stato: 'salita' } }), run(1, {}), n);
  assert.deepEqual(ev, [{ titolo: '«Inverno» · fase 2 di 3', testo: 'Notte · ventilazione fino alle 06:30' }]);
});

test('prima fase della giornata (da nessuna fase): avvisa il cambio di fase', () => {
  assert.deepEqual(eventi(sc, run(-1), run(0, { 11: { stato: 'mant' } }), n), [{ titolo: '«Inverno» · fase 1 di 3', testo: 'Giorno · 20,5 °C fino alle 22:00' }]);
});

test('unità in mantenimento e di nuovo a regime, raggruppate', () => {
  const prima = run(0, { 11: { stato: 'salita' }, 12: { stato: 'target' }, 13: { stato: 'mant' } });
  const dopo = run(0, { 11: { stato: 'mant' }, 12: { stato: 'mant' }, 13: { stato: 'salita' } });
  assert.deepEqual(eventi(sc, prima, dopo, n), [
    { titolo: '«Inverno» · mantenimento', testo: 'Camera 1 e Cucina in mantenimento a 18 °C' },
    { titolo: '«Inverno» · di nuovo a regime', testo: 'Bagno tornata a regime a 20,5 °C' },
  ]);
});

test('mantenimento «si spegne» e nessun evento senza cambiamenti o senza stato precedente', () => {
  const sp = { ...sc, fasi: [{ ...sc.fasi[0], mant: { target: 21, spegni: true, ritorno: 19 } }, ...sc.fasi.slice(1)] };
  assert.equal(eventi(sp, run(0, { 11: { stato: 'target' } }), run(0, { 11: { stato: 'mant', spento: true } }), n)[0].testo, 'Camera 1 in mantenimento: spenta fino al ritorno');
  assert.deepEqual(eventi(sc, run(0, { 11: { stato: 'mant' } }), run(0, { 11: { stato: 'mant' } }), n), []);
  assert.deepEqual(eventi(sc, run(0, {}), run(0, { 11: { stato: 'mant' } }), n), []);
});

test('fasi di oggi finite: una notifica, ma non dopo «Spegni impianto» (già avvisato entrando)', () => {
  assert.deepEqual(eventi(sc, run(1), run(-1), n), [{ titolo: '«Inverno» · fasi di oggi finite', testo: 'Le unità restano come sono fino alla prossima fase' }]);
  assert.deepEqual(eventi(sc, run(2), run(-1), n), []);
  assert.deepEqual(eventi(sc, run(-1), run(-1), n), []);
});

test('interruzioni dall\'app', () => {
  assert.deepEqual(interruzione('oggi', ['A', 'B'], true), { titolo: 'Interrotto per oggi', testo: '«A» e «B» · unità spente. Domani si riparte come da calendario' });
  assert.deepEqual(interruzione('tutto', ['A'], false), { titolo: 'Calendario svuotato', testo: '«A» fermo · unità lasciate come sono' });
  assert.deepEqual(interruzione('cancellato', ['A'], false), { titolo: '«A» · cancellato', testo: 'Scenario eliminato' });
});
