// Meteo: condizione dal codice WMO, lettura della risposta di Open-Meteo, vista per la Home e indirizzo delle richieste.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clima-meteo-'));
Object.assign(process.env, { MOCK: 'on', CONFIG_ESEMPIO: 'on', DB_PATH: path.join(dir, 'test.db'), CHIAVE_SEGRETI: path.join(dir, 'segreti', 'chiave'), MOCK_OFFLINE: 'off' });

const test = require('node:test'), assert = require('node:assert/strict');
const M = require('../src/engine/meteo');
const meteo = require('../src/meteo');

test('condizione: le sei del disegno, nebbia e temporale col loro testo, vento sopra i 30 km/h', () => {
  const c = (k, r = 0) => M.condizione(k, r);
  assert.equal(c(0).c, 'sereno');
  assert.equal(c(2).c, 'poco');
  assert.equal(c(3).c, 'nuvoloso');
  assert.deepEqual(c(45), { c: 'nebbia', icona: 'nuvoloso', testo: 'Nebbia' });
  assert.equal(c(61).c, 'pioggia'); assert.equal(c(81).c, 'pioggia');
  assert.equal(c(73).c, 'neve'); assert.equal(c(86).c, 'neve');
  assert.deepEqual(c(95), { c: 'temporale', icona: 'pioggia', testo: 'Temporale' });
  assert.equal(c(1, 38).c, 'vento');
  assert.equal(c(1, 30).c, 'poco');      // soglia: oltre 30, non 30
  assert.equal(c(61, 50).c, 'pioggia');  // con pioggia o neve vince la precipitazione
  assert.equal(c(null), null); assert.equal(c(4), null);
});

// Risposta finta di Open-Meteo (timeformat=unixtime): due giorni, un'ora ogni ora, alba 7:40 e tramonto 16:45.
const G0 = Date.UTC(2026, 11, 17, 23) / 1000;   // mezzanotte del 18/12 a Roma
function risposta({ codice = () => 1, nuvole = (h) => h * 2 } = {}) {
  const ore = Array.from({ length: 48 }, (_, h) => h);
  return {
    current: { time: G0 + 14 * 3600 + 900, temperature_2m: 8.2, weather_code: 2, wind_gusts_10m: 12 },
    hourly: { time: ore.map(h => G0 + h * 3600), temperature_2m: ore.map(h => 3 + (h % 24) / 3), weather_code: ore.map(codice),
      cloud_cover: ore.map(nuvole), precipitation_probability: ore.map(() => 10), wind_gusts_10m: ore.map(() => 10) },
    daily: { time: [G0, G0 + 86400], temperature_2m_max: [11, 9], temperature_2m_min: [3, 2], precipitation_probability_max: [10, 40],
      sunrise: [G0 + 7 * 3600 + 2400, G0 + 86400 + 7 * 3600 + 2400], sunset: [G0 + 16 * 3600 + 2700, G0 + 86400 + 16 * 3600 + 2700] },
  };
}
const ORA = (G0 + 14 * 3600 + 1200) * 1000;   // 14:20

test('leggi: risposta incompleta o rotta = nessun meteo', () => {
  assert.equal(M.leggi(null), null);
  assert.equal(M.leggi({}), null);
  assert.equal(M.leggi({ hourly: { time: [] }, daily: { time: [G0] } }), null);
  const m = M.leggi(risposta());
  assert.equal(m.ore.length, 48); assert.equal(m.giorni.length, 2);
  assert.equal(m.giorni[0].alba, (G0 + 7 * 3600 + 2400) * 1000);
});

test('vista: adesso, oggi, striscia Cielo con la notte piena e le prossime ore', () => {
  const v = M.vista(M.leggi(risposta()), ORA);
  assert.equal(v.adesso.temp, 8.2);
  assert.deepEqual(v.adesso.cond, { c: 'poco', icona: 'poco', testo: 'Poco nuvoloso', notte: false });
  assert.equal(v.oggi.max, 11); assert.equal(v.oggi.min, 3); assert.equal(v.oggi.pioggia, 10);
  assert.equal(v.cielo.length, 24);
  assert.equal(v.cielo[3].notte, true);                          // 3:30 è notte
  assert.deepEqual(v.cielo[12], { nuvole: 24, notte: false });   // a mezzogiorno segue la nuvolosità
  assert.equal(v.cielo[17].notte, true);                         // 17:30, dopo il tramonto delle 16:45
  assert.equal(v.prossime.length, 8);
  assert.equal(v.prossime[0].ts, (G0 + 15 * 3600) * 1000);       // dalla prossima ora piena
  assert.equal(v.prossime[2].cond.notte, true);                  // 17:00
  assert.equal(v.prossime[2].cond.testo, 'Poco nuvoloso');       // di notte la luna, ma il testo resta
});

test('vista: senza la lettura «current» usa l\'ora in corso; ore senza nuvolosità sono buchi', () => {
  const r = risposta({ nuvole: (h) => (h === 12 ? null : 50) }); delete r.current;
  const v = M.vista(M.leggi(r), ORA);
  assert.equal(v.adesso.temp, 3 + 14 / 3);
  assert.equal(v.cielo[12], null);
  assert.equal(M.vista(null, ORA), null);
});

test('richiesta a Open-Meteo: solo coordinate arrotondate, fuso del luogo e orari in secondi', () => {
  const u = new URL(meteo._indirizzo({ lat: 45.001239, lon: 8.426026 }));
  assert.equal(u.origin + u.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.equal(u.searchParams.get('latitude'), '45.00'); assert.equal(u.searchParams.get('longitude'), '8.43');
  assert.equal(u.searchParams.get('timezone'), 'auto'); assert.equal(u.searchParams.get('timeformat'), 'unixtime');
  assert.match(u.searchParams.get('hourly'), /cloud_cover/);
});

test('senza fotovoltaico collegato niente meteo, e l\'interruttore vuole un sì o un no', () => {
  assert.equal(meteo.dati(), null);
  assert.throws(() => meteo.imposta({ attivo: 'si' }), /mostrare o nascondere/);
  assert.equal(meteo.imposta({ attivo: false }).attivo, false);
  assert.equal(meteo.dati(), null);
});
