// Letture in più di bacnet.js (umidità e ThermoStatus): oggetti ricavati dalla mappa e valori validati. Nessun socket.
Object.assign(process.env, { CONFIG_ESEMPIO: 'on' });
const test = require('node:test'), assert = require('node:assert/strict');
const { _oggettoExtra: ogg, _valoriExtra: val } = require('../src/bacnet');

test('oggetti in più: dalla mappa se ci sono, altrimenti a passo fisso da StartStopCommand', () => {
  const m = { startStopCmd: { type: 4, instance: 4609 } };
  assert.deepEqual(ogg(m, 'thermo'), { type: 3, instance: 4657 });
  assert.deepEqual(ogg(m, 'umidita'), { type: 0, instance: 4665 });
  assert.deepEqual(ogg({ ...m, umidita: { type: 0, instance: 1 } }, 'umidita'), { type: 0, instance: 1 });
  assert.deepEqual(ogg(m, 'filtro'), { type: 3, instance: 4613 });
  assert.deepEqual(ogg(m, 'codice'), { type: 0, instance: 4624 });
  assert.equal(ogg({}, 'thermo'), null);
});

test('valori in più: fuori forma = lettura mancante', () => {
  assert.deepEqual(val({ thermo: 1, umidita: 63.4, filtro: 0, codice: 5 }), { thermo: true, umidita: 63, filtro: false, codice: 5 });
  assert.deepEqual(val({ thermo: 0, umidita: 100, filtro: 1, codice: 0 }), { thermo: false, umidita: 100, filtro: true, codice: 0 });
  assert.deepEqual(val(), { thermo: null, umidita: null, filtro: null, codice: null });
  assert.deepEqual(val({ thermo: 2, umidita: 0, filtro: 'x', codice: -1 }), { thermo: null, umidita: null, filtro: null, codice: null });
  assert.deepEqual(val({ umidita: 140, codice: 4.5 }), { thermo: null, umidita: null, filtro: null, codice: null });
});
