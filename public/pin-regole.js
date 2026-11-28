// Regole del PIN condivise da server (src/engine/pin.js) e schermata PIN (app.js): una sola versione.
(function (radice) {
  const CIFRE = 8;
  const formato = (p) => typeof p === 'string' && new RegExp(`^\\d{${CIFRE}}$`).test(p);
  // Troppo semplice: cifre tutte uguali o in sequenza, crescente o decrescente (anche passando per lo 0: 89012345).
  function semplice(p) {
    const passi = [...p].slice(1).map((c, i) => (Number(c) - Number(p[i]) + 10) % 10);
    return [0, 1, 9].some(s => passi.every(x => x === s));
  }
  const PinRegole = { CIFRE, formato, semplice };
  if (typeof module !== 'undefined' && module.exports) module.exports = PinRegole; else radice.PinRegole = PinRegole;
})(typeof window !== 'undefined' ? window : globalThis);
