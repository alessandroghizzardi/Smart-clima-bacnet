const test = require('node:test'), assert = require('node:assert/strict');
const { riempiSlot } = require('../src/engine/connessione');

const M = 60e3;
test('riempiSlot: con letture ogni 5 minuti e slot da 4 lo slot saltato non è un buco', () => {
  assert.deepEqual(riempiSlot(['ok', 'ok', 'ok', 'ok', null, 'ok'], 4 * M, 5 * M), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
});
test('riempiSlot: lo slot saltato durante un guasto resta un errore', () => {
  assert.deepEqual(riempiSlot(['ok', 'ko', null, 'ko'], 4 * M, 5 * M), ['ok', 'ko', 'ko', 'ko']);
});
test('riempiSlot: oltre un intervallo di lettura senza tentativi è un buco vero (server spento)', () => {
  assert.deepEqual(riempiSlot(['ok', null, null, null, 'ok'], 4 * M, 5 * M), ['ok', 'ok', null, null, 'ok']);
});
test('riempiSlot: prima del primo tentativo non si inventa nulla', () => {
  assert.deepEqual(riempiSlot([null, null, 'ok'], 4 * M, 5 * M), [null, null, 'ok']);
});
test('riempiSlot: con letture ogni 30 minuti gli slot in mezzo prendono l\'ultimo esito', () => {
  const s = ['ok', ...Array(7).fill(null), 'ok'];
  assert.deepEqual(riempiSlot(s, 4 * M, 30 * M), Array(9).fill('ok'));
});
