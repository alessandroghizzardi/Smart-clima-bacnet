// TEMPORANEO: diagnosi fino al prossimo sbrinamento, poi si toglie (con leggiTutto in bacnet.js e mock-plant.js).
// Ogni 2 minuti, per DURATA_MS dall'avvio, legge TUTTI gli oggetti del gateway (unità interne, esterne, generali), SOLO lettura.
// Nel registro (Letture): alla prima lettura quanti oggetti sono letti e i valori diversi da 0 fuori dalle unità interne
// (la fotografia completa va in data/diagnosi-oggetti.json), poi a ogni lettura solo gli oggetti cambiati, vecchio → nuovo.
// Nessun comando verso l'impianto.
const fs = require('node:fs'), path = require('node:path');
const bac = require('./plant');
const cfg = require('./config');
const { addLog } = require('./db');

const OGNI_MS = 2 * 60e3, DURATA_MS = 8 * 3600e3, avvio = Date.now();
let prima = null, timer = null;

const fmt = (v) => v === null ? '—' : String(v).replace('.', ',');
const interna = (nome) => !/^(outdoor|slave\d|general) /.test(nome);

// Confronta con la lettura precedente: [[nome, vecchio, nuovo]]. Un oggetto non letto (null) non conta come cambio.
function cambi(prec, valori) {
  const out = [];
  for (const [nome, v] of valori) if (v !== null && prec.has(nome) && prec.get(nome) !== v) out.push([nome, prec.get(nome), v]);
  return out;
}

async function controlla() {
  if (Date.now() - avvio > DURATA_MS) { ferma(); return; }
  let r;
  try { r = await bac.leggiTutto(); } catch (e) { addLog('avviso', `Oggetti (diagnosi): lettura non riuscita (${e.message})`); return; }
  const { valori, ko } = r, nonLetti = ko ? ` (${ko} gruppi non letti)` : '';
  if (!prima) {
    const letti = [...valori.values()].filter(v => v !== null).length;
    const pieni = [...valori].filter(([n, v]) => !interna(n) && v !== null && v !== 0).map(([n, v]) => `${n} ${fmt(v)}`);
    addLog('lettura', `Oggetti (diagnosi): prima lettura, ${letti} di ${valori.size} letti${nonLetti}; fuori dalle unità interne diversi da 0: ${pieni.join(' · ') || 'nessuno'}`);
    try { fs.writeFileSync(path.join(path.dirname(cfg.dbPath), 'diagnosi-oggetti.json'), JSON.stringify({ t: new Date().toISOString(), valori: Object.fromEntries(valori) }, null, 1)); } catch { /* solo una copia in più */ }
    prima = new Map(valori);
    return;
  }
  const c = cambi(prima, valori);
  for (const [nome, , v] of c) prima.set(nome, v);
  addLog('lettura', `Oggetti (diagnosi): ${c.length ? `${c.length} cambiati: ` + c.map(([n, a, b]) => `${n} ${fmt(a)}→${fmt(b)}`).join(' · ') : 'nessun cambio'}${nonLetti}`);
}

function avvia() { timer = setInterval(() => controlla().catch(() => {}), OGNI_MS); timer.unref(); setTimeout(() => controlla().catch(() => {}), 30e3).unref(); }
function ferma() { clearInterval(timer); }

module.exports = { avvia, ferma, controlla, _cambi: cambi, _azzera: () => { prima = null; } };
