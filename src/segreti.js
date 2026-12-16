// Password salvate nel database, cifrate con AES-256-GCM. La chiave (32 byte casuali) sta in un file fuori da data/
// (config.chiaveSegreti), creato al primo uso con permessi 600: il database o un suo backup da soli non bastano a leggerle.
// Testo cifrato: "v1:" + base64(iv 12 byte | tag 16 byte | dati). Mai nel registro, nelle risposte o negli errori.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const cfg = require('./config');

const ALGO = 'aes-256-gcm', PREFISSO = 'v1:';
let chiave = null;

function leggiChiave(file = cfg.chiaveSegreti) {
  if (chiave) return chiave;
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, crypto.randomBytes(32).toString('base64') + '\n', { mode: 0o600, flag: 'wx' });
  }
  const k = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
  if (k.length !== 32) throw new Error(`chiave dei segreti non valida in ${file}: va tolta e reinserite le password nell'app`);
  chiave = k;
  return k;
}

function cifra(testo) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv(ALGO, leggiChiave(), iv);
  const dati = Buffer.concat([c.update(String(testo), 'utf8'), c.final()]);
  return PREFISSO + Buffer.concat([iv, c.getAuthTag(), dati]).toString('base64');
}

// null se il testo non si decifra (chiave cambiata o persa, dato rovinato): chi chiama tratta la password come da reinserire.
function decifra(cifrato) {
  if (typeof cifrato !== 'string' || !cifrato.startsWith(PREFISSO)) return null;
  try {
    const b = Buffer.from(cifrato.slice(PREFISSO.length), 'base64');
    const d = crypto.createDecipheriv(ALGO, leggiChiave(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch { return null; }
}

module.exports = { cifra, decifra, _azzera: () => { chiave = null; } };
