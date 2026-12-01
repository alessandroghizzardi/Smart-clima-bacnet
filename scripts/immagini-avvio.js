// Genera le immagini di avvio per iPhone (apple-touch-startup-image) in public/avvio/, una per misura di schermo e tema.
// Disegna la vera schermata di caricamento (public/style.css, classe .boot) ferma e senza testi, così il logo è nello stesso
// punto e il passaggio all'app non salta. Chrome headless non scende sotto una certa larghezza di finestra: la schermata è
// larga quanto il telefono, centrata in una finestra più larga, e poi ritagliata al centro. Fondo pieno (--bg), come la
// schermata. Servono Google Chrome e `sips` (macOS). Uso: node scripts/immagini-avvio.js
// Le righe <link> da mettere in index.html sono stampate alla fine (e generate qui sotto da IPHONE).
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { execFileSync } = require('node:child_process');

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const pub = path.join(__dirname, '..', 'public'), out = path.join(pub, 'avvio');
// Misure in punti (verticale) e densità: tutti gli iPhone con Face ID, più SE/8.
const IPHONE = [
  [375, 667, 2],   // SE (2ª e 3ª gen.), 8
  [375, 812, 3],   // X, XS, 11 Pro, 12 mini, 13 mini
  [390, 844, 3],   // 12, 12 Pro, 13, 13 Pro, 14, 16e
  [393, 852, 3],   // 14 Pro, 15, 15 Pro, 16
  [402, 874, 3],   // 16 Pro, 17, 17 Pro
  [414, 896, 2],   // XR, 11
  [414, 896, 3],   // XS Max, 11 Pro Max
  [420, 912, 3],   // Air
  [428, 926, 3],   // 12 Pro Max, 13 Pro Max, 14 Plus
  [430, 932, 3],   // 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
  [440, 956, 3],   // 16 Pro Max, 17 Pro Max
];
const TEMI = ['dark', 'light'];

const nome = (w, h, r, t) => `iphone-${w * r}x${h * r}-${t}.png`, LARGA = 800;
const pagina = (tema, w) => `<!doctype html><html data-theme="${tema}"><head><meta charset="utf-8"><link rel="stylesheet" href="file://${pub}/style.css">
<style>.boot{left:50%;right:auto;width:${w}px;margin-left:-${w / 2}px}.boot *{animation:none!important}.boot .wv i,.boot b,.boot span,.boot .ver{visibility:hidden}</style></head><body>
<div class="boot"><div class="wv"><i></i><i></i><i></i><img class="blogo" src="file://${pub}/icon.svg" width="96" height="96" alt=""></div>
<b>Smart Clima</b><span><em></em>Collegamento</span><div class="ver">Lettura</div></div></body></html>`;

if (require.main === module) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'avvio-'));
  fs.mkdirSync(out, { recursive: true });
  for (const t of TEMI) for (const [w, h, r] of IPHONE) {
    const html = path.join(tmp, `${t}-${w}.html`), png = path.join(tmp, 'shot.png'), file = path.join(out, nome(w, h, r, t));
    fs.writeFileSync(html, pagina(t, w));
    execFileSync(CHROME, ['--headless', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', `--window-size=${LARGA},${h}`,
      `--force-device-scale-factor=${r}`, `--screenshot=${png}`, `file://${html}`], { stdio: 'ignore' });
    execFileSync('sips', ['-c', String(h * r), String(w * r), png, '--out', file], { stdio: 'ignore' });
    console.log('scritta', path.relative(process.cwd(), file));
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\nRighe per index.html:\n' + linkAvvio());
}

// Righe <link rel="apple-touch-startup-image"> per index.html (una per misura e tema).
function linkAvvio() {
  return TEMI.flatMap(t => IPHONE.map(([w, h, r]) => `<link rel="apple-touch-startup-image" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait) and (prefers-color-scheme: ${t})" href="/avvio/${nome(w, h, r, t)}">`)).join('\n');
}
module.exports = { IPHONE, TEMI, linkAvvio };
