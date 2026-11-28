// Colori delle serie del grafico: ogni ambiente e ogni unità ha un colore suo, sempre lo stesso, per quanti siano.
// Si parte dai colori del design system (m3, m1, m5, m4, m2), poi una versione più chiara e una più scura di ciascuno,
// poi tinte nuove con l'angolo d'oro. Si saltano i colori troppo simili a quelli già dati (ΔE) e a quelli di stato
// (--ok, --bad) e di «Tutto» (--warm). Nessun limite: se le tinte si esauriscono la soglia scende un poco alla volta,
// ma lo stesso colore non torna mai due volte.
// Puro (niente DOM): lo usano app.js nel browser e i test in Node.
(function (radice) {
  const SOGLIA = 14, ORO = 137.508, OFFSET_L = [0, -12, 12, -6, 6, -18, 18], SAT = [55, 40, 70];

  const daHex = (h) => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const aHex = (rgb) => '#' + rgb.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
  function hsl(rgb) {
    const [r, g, b] = rgb.map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, 0, l * 100];
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, s * 100, l * 100];
  }
  function daHsl(h, s, l) {
    s /= 100; l /= 100;
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return aHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
  }
  function lab(hex) {
    const lin = daHex(hex).map(v => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; });
    const [x, y, z] = [
      (lin[0] * 0.4124 + lin[1] * 0.3576 + lin[2] * 0.1805) / 0.95047,
      lin[0] * 0.2126 + lin[1] * 0.7152 + lin[2] * 0.0722,
      (lin[0] * 0.0193 + lin[1] * 0.1192 + lin[2] * 0.9505) / 1.08883,
    ].map(v => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  const deltaE = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
  const clampL = (l) => Math.min(82, Math.max(28, l));

  // Candidati in ordine, senza fine: base → sfumature → angolo d'oro (con luminosità che ruota a ogni giro).
  function* candidati(base, scuro) {
    yield* base;
    for (const b of base) { const [h, s, l] = hsl(daHex(b)); yield daHsl(h, s, clampL(l + 13)); yield daHsl(h, s, clampL(l - 13)); }
    const l0 = scuro ? 66 : 44;
    // ogni giro di 12 tinte cambia luminosità, ogni giro di luminosità cambia saturazione
    for (let k = 0; ; k++) { const g = Math.floor(k / 12); yield daHsl((20 + k * ORO) % 360, SAT[Math.floor(g / OFFSET_L.length) % SAT.length], clampL(l0 + OFFSET_L[g % OFFSET_L.length])); }
  }

  // I primi `n` colori della sequenza. `evita`: colori riservati (stato, «Tutto»), mai dati a una serie.
  function sequenza(n, { base, evita = [], scuro = true }) {
    const out = [], gen = candidati(base, scuro);
    let soglia = SOGLIA, scarti = 0;
    while (out.length < n) {
      const c = gen.next().value;
      const ok = !out.includes(c) && [...evita, ...out].every(x => deltaE(c, x) >= soglia);
      if (ok) { out.push(c); scarti = 0; }
      else if (++scarti > 60) { soglia = Math.max(0, soglia - 1); scarti = 0; }   // tinte esaurite: si accetta un po' meno distacco (mai uguali)
    }
    return out;
  }

  // Ambienti e unità usano posti alterni della stessa sequenza: ognuno resta stabile se l'altro elenco cambia,
  // e un ambiente non ha mai lo stesso colore di un'unità.
  const posto = (tipo, i) => 2 * i + (tipo === 'u' ? 1 : 0);

  // Luminosità percepita (0–100): per capire se il tema è scuro dal colore di sfondo.
  const luce = (hex) => lab(hex)[0];

  const Colori = { sequenza, posto, deltaE, luce };
  if (typeof module !== 'undefined' && module.exports) module.exports = Colori; else radice.Colori = Colori;
})(typeof window !== 'undefined' ? window : globalThis);
