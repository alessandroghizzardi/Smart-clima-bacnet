// Colori delle serie del grafico (public/colori.js): quanti se ne vuole, mai uguali, stabili.
const test = require('node:test'), assert = require('node:assert/strict');
const Colori = require('../public/colori');

const scuro = { base: ['#7fc27a', '#5aa9d6', '#f0dc7a', '#a597e0', '#e0824f'], evita: ['#1fd35c', '#ff3b2f', '#6f7e94'], scuro: true };
const chiaro = { base: ['#3f8f4a', '#2d86b8', '#b39500', '#7467b8', '#b8502c'], evita: ['#1fd35c', '#ff3b2f', '#4a5568'], scuro: false };

test('si parte dai colori del design system, nello stesso ordine', () => {
  assert.deepEqual(Colori.sequenza(5, scuro), scuro.base);
  assert.deepEqual(Colori.sequenza(5, chiaro), chiaro.base);
});

test('nessun limite: 300 colori tutti diversi, nessuno uguale a quelli riservati', () => {
  for (const tema of [scuro, chiaro]) {
    const s = Colori.sequenza(300, tema);
    assert.equal(new Set(s).size, 300);
    for (const c of s) { assert.match(c, /^#[0-9a-f]{6}$/); for (const e of tema.evita) assert.ok(Colori.deltaE(c, e) >= 3); }
  }
});

test('i primi 40 sono ben distinti tra loro', () => {
  const s = Colori.sequenza(40, scuro);
  for (let i = 0; i < s.length; i++) for (let j = 0; j < i; j++) assert.ok(Colori.deltaE(s[i], s[j]) >= 14, `${s[i]} ~ ${s[j]}`);
});

test('stabile: chiedere più colori non cambia i primi', () => {
  assert.deepEqual(Colori.sequenza(60, scuro).slice(0, 20), Colori.sequenza(20, scuro));
});

test('ambienti e unità in posti diversi della sequenza', () => {
  const amb = [0, 1, 2, 3].map(i => Colori.posto('g', i)), uni = [0, 1, 2, 3].map(i => Colori.posto('u', i));
  assert.equal(new Set([...amb, ...uni]).size, 8);
});

test('tema scuro o chiaro dallo sfondo', () => {
  assert.ok(Colori.luce('#0f1a13') < 50);
  assert.ok(Colori.luce('#e9e7d6') > 50);
});
