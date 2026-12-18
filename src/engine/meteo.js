// Meteo, logica pura (senza rete né database): dalla risposta di Open-Meteo a quello che mostra la card Energia.
// Solo previsioni: il meteo non entra mai nelle decisioni del motore e non comanda l'impianto.

// Condizione dal codice WMO. Nebbia e temporale non hanno un disegno loro: usano nuvoloso e pioggia, col testo giusto.
// Vento quando la raffica supera la soglia e non piove né nevica.
const SOGLIA_VENTO = 30;   // km/h di raffica
const TESTO = { sereno: 'Sereno', poco: 'Poco nuvoloso', nuvoloso: 'Nuvoloso', nebbia: 'Nebbia', pioggia: 'Pioggia', temporale: 'Temporale', neve: 'Neve', vento: 'Ventoso' };
const ICONA = { nebbia: 'nuvoloso', temporale: 'pioggia' };
function condizione(codice, raffica) {
  let c = null;
  if (codice === 0) c = 'sereno';
  else if (codice === 1 || codice === 2) c = 'poco';
  else if (codice === 3) c = 'nuvoloso';
  else if (codice === 45 || codice === 48) c = 'nebbia';
  else if ((codice >= 51 && codice <= 67) || (codice >= 80 && codice <= 82)) c = 'pioggia';
  else if ((codice >= 71 && codice <= 77) || codice === 85 || codice === 86) c = 'neve';
  else if (codice >= 95 && codice <= 99) c = 'temporale';
  if (c == null) return null;
  if (raffica > SOGLIA_VENTO && !['pioggia', 'neve', 'temporale'].includes(c)) c = 'vento';
  return { c, icona: ICONA[c] || c, testo: TESTO[c] };
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const arr = (v) => (Array.isArray(v) ? v : null);

// Controlla la risposta di Open-Meteo (chiesta con timeformat=unixtime) e la riduce a quello che serve.
// Torna null se manca qualcosa di essenziale: meglio niente meteo che un meteo sbagliato.
function leggi(r) {
  const h = r?.hourly, d = r?.daily;
  const t = arr(h?.time), dt = arr(d?.time);
  if (!t?.length || !dt?.length) return null;
  const col = (o, k) => { const a = arr(o?.[k]); return (i) => num(a?.[i]); };
  const temp = col(h, 'temperature_2m'), cod = col(h, 'weather_code'), nuv = col(h, 'cloud_cover'), pio = col(h, 'precipitation_probability'),
    raf = col(h, 'wind_gusts_10m');
  const ore = t.map((s, i) => ({ ts: num(s) * 1000, temp: temp(i), codice: cod(i), nuvole: nuv(i), pioggia: pio(i), raffica: raf(i) })).filter(o => o.ts);
  const dmax = col(d, 'temperature_2m_max'), dmin = col(d, 'temperature_2m_min'), alba = col(d, 'sunrise'), tram = col(d, 'sunset'), dpio = col(d, 'precipitation_probability_max');
  const giorni = dt.map((s, i) => ({ ts: num(s) * 1000, max: dmax(i), min: dmin(i), alba: alba(i) && alba(i) * 1000, tramonto: tram(i) && tram(i) * 1000, pioggia: dpio(i) })).filter(g => g.ts);
  const c = r.current;
  const adesso = c && num(c.time) ? { ts: c.time * 1000, temp: num(c.temperature_2m), codice: num(c.weather_code), raffica: num(c.wind_gusts_10m) } : null;
  if (!ore.length || !giorni.length) return null;
  return { adesso, ore, giorni };
}

// Notte = prima dell'alba o dopo il tramonto del giorno in cui cade `ts`.
function eNotte(giorni, ts) {
  const g = [...giorni].reverse().find(x => x.ts <= ts);
  if (!g?.alba || !g?.tramonto) return null;
  return ts < g.alba || ts > g.tramonto;
}

// Quello che va al telefono. `ora` = adesso in ms; `ore` = quante ore prossime (8: il telefono ne mostra 6, il tablet 8).
// Striscia «Cielo»: le 24 ore del giorno di oggi del luogo; di notte piena, di giorno segue la nuvolosità; null = buco.
function vista(m, ora, ore = 8) {
  if (!m) return null;
  const oggi = [...m.giorni].reverse().find(g => g.ts <= ora) || m.giorni[0];
  const cond = (o) => { const k = condizione(o.codice, o.raffica); return k && { ...k, notte: eNotte(m.giorni, o.ts) === true }; };
  const corrente = m.ore.filter(o => o.ts <= ora).at(-1);
  const a = m.adesso && Math.abs(m.adesso.ts - ora) < 3 * 3600e3 ? m.adesso : corrente;
  const ca = a && condizione(a.codice, a.raffica);
  if (!a || a.temp == null || !ca) return null;
  const cielo = Array.from({ length: 24 }, (_, h) => {
    const o = m.ore.find(x => x.ts === oggi.ts + h * 3600e3);
    if (!o || o.nuvole == null) return null;
    return { nuvole: o.nuvole, notte: eNotte(m.giorni, o.ts + 30 * 60e3) === true };
  });
  const prossime = m.ore.filter(o => o.ts > ora).slice(0, ore).map(o => ({ ts: o.ts, temp: o.temp, pioggia: o.pioggia, raffica: o.raffica, cond: cond(o) }));
  return {
    adesso: { temp: a.temp, raffica: a.raffica, cond: { ...ca, notte: eNotte(m.giorni, ora) === true } },
    oggi: { inizio: oggi.ts, max: oggi.max, min: oggi.min, pioggia: oggi.pioggia, alba: oggi.alba, tramonto: oggi.tramonto },
    cielo, prossime,
  };
}

module.exports = { condizione, leggi, vista, eNotte, SOGLIA_VENTO, TESTO };
