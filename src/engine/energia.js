// Fotovoltaico, logica pura (senza rete né database): alba e tramonto, stato del collegamento, buchi nella curva, totali.

const RAD = Math.PI / 180;
// Alba e tramonto (algoritmo NOAA semplificato, errore di un paio di minuti): ms del giorno di `ts`, nel fuso del sistema.
// null se il sole quel giorno non sorge o non tramonta (solo vicino ai poli).
function sole(lat, lon, ts) {
  const d = new Date(ts); d.setHours(12, 0, 0, 0);
  const giorno = Math.floor((d.getTime() - Date.UTC(d.getFullYear(), 0, 0)) / 86400e3);
  const g = 2 * Math.PI / 365 * (giorno - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const c = Math.cos(90.833 * RAD) / (Math.cos(lat * RAD) * Math.cos(decl)) - Math.tan(lat * RAD) * Math.tan(decl);
  if (c < -1 || c > 1) return null;
  const ha = Math.acos(c) / RAD;
  const mezzanotteUtc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return { alba: mezzanotteUtc + (720 - 4 * (lon + ha) - eq) * 60e3, tramonto: mezzanotteUtc + (720 - 4 * (lon - ha) - eq) * 60e3 };
}
// Notte = tra tramonto e alba del luogo dell'impianto. Senza posizione non si sa: null (la UI dice «Non produce»).
function notte(lat, lon, ts) {
  if (lat == null || lon == null) return null;
  const s = sole(lat, lon, ts);
  return s ? ts < s.alba || ts > s.tramonto : null;
}

// Stato del collegamento per Home, Sistema e Programma.
// `ultimo` = ms dell'ultima lettura riuscita; `errore` = tipo dell'ultimo errore (fv-reale.js) o null.
const VECCHIO_MS = 15 * 60e3;   // tre letture mancate
function stato({ attiva, configurato, errore, ultimo }, ora = Date.now()) {
  if (!attiva) return 'spento';
  if (!configurato) return 'da-compilare';
  if (errore === 'rifiutata') return 'rifiutata';
  if (!ultimo) return errore ? (errore === 'limite' ? 'limite' : 'irraggiungibile') : 'in-attesa';
  if (ora - ultimo <= VECCHIO_MS) return 'ok';
  return errore === 'limite' ? 'limite' : errore ? 'irraggiungibile' : 'vecchio';
}

// Potenza della casa e quota dal fotovoltaico (kW). Contatore: + = ceduta in rete, − = comprata.
function flussi(fv, rete) {
  if (fv == null || rete == null) return { casa: null, daFv: null };
  const casa = Math.max(0, fv - rete);
  return { casa, daFv: Math.min(casa, Math.max(0, fv - Math.max(0, rete))) };
}

// Buchi nella curva: tratti di almeno 15 minuti senza punti, dentro [inizio, fine). Punti ordinati per ts.
const PASSO = 5 * 60e3;
function buchi(punti, inizio, fine, minimo = 15 * 60e3) {
  const out = [];
  let atteso = inizio;
  for (const [ts] of punti) {
    if (ts < inizio || ts >= fine) continue;
    if (ts - atteso >= minimo) out.push([atteso, ts]);
    atteso = Math.max(atteso, ts + PASSO);
  }
  if (fine - atteso >= minimo) out.push([atteso, fine]);
  return out;
}

// Totali di un giorno dalla lettura «adesso» (contatori Huawei): autoconsumo e comprato si ricavano.
function totaliOggi(o) {
  if (!o || o.prodotto == null) return null;
  const autoconsumo = o.immesso == null ? null : Math.max(0, o.prodotto - o.immesso);
  const comprato = o.consumato == null || autoconsumo == null ? null : Math.max(0, o.consumato - autoconsumo);
  return { prodotto: o.prodotto, consumato: o.consumato, immesso: o.immesso, autoconsumo, comprato };
}

module.exports = { sole, notte, stato, flussi, buchi, totaliOggi, VECCHIO_MS };
