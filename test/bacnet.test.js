// Letture in più di bacnet.js (umidità e ThermoStatus): oggetti ricavati dalla mappa e valori validati. Nessun socket.
Object.assign(process.env, { CONFIG_ESEMPIO: 'on' });
const test = require('node:test'), assert = require('node:assert/strict');
const { _oggettoExtra: ogg, _valoriExtra: val } = require('../src/bacnet');

test('oggetti di umidità e thermo: dalla mappa se ci sono, altrimenti a passo fisso da StartStopCommand', () => {
  const m = { startStopCmd: { type: 4, instance: 4609 } };
  assert.deepEqual(ogg(m, 'thermo'), { type: 3, instance: 4657 });
  assert.deepEqual(ogg(m, 'umidita'), { type: 0, instance: 4665 });
  assert.deepEqual(ogg({ ...m, umidita: { type: 0, instance: 1 } }, 'umidita'), { type: 0, instance: 1 });
  assert.equal(ogg({}, 'thermo'), null);
});

test('valori di umidità e thermo: fuori forma = lettura mancante', () => {
  assert.deepEqual(val(1, 63.4), { thermo: true, umidita: 63 });
  assert.deepEqual(val(0, 100), { thermo: false, umidita: 100 });
  assert.deepEqual(val(null, null), { thermo: null, umidita: null });
  assert.deepEqual(val(2, 0), { thermo: null, umidita: null });
  assert.deepEqual(val('x', 140), { thermo: null, umidita: null });
});
