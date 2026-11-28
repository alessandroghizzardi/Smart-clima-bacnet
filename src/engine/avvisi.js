// Notifiche del motore scenari: regole pure (niente I/O), così si provano nei test. L'invio è in src/engine/runner.js.
// Si confronta il run prima e dopo un ciclo e si ricavano gli eventi da notificare a tutti i telefoni iscritti.
const L = require('./logic');

const gradi = (v) => `${String(v).replace('.', ',')} °C`;
const NOME_TIPO = { vent: 'ventilazione', deum: 'deumidificazione' };

// «Notte · 18 °C fino alle 07:00»
function descriviFase(sc, i) {
  const f = sc.fasi[i]; if (!f) return '';
  if (f.tipo === 'off') return 'Spegni impianto: unità spente';
  const c = L.confini(sc)[i], fino = Number.isFinite(c.fine) ? ` fino alle ${L.hhmm(c.fine)}` : '';
  return `${f.nome ? f.nome + ' · ' : ''}${NOME_TIPO[f.tipo] || gradi(f.target)}${fino}`;
}

const elenco = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} e ${a[a.length - 1]}`);

// prima/dopo: { fase, unita: { id: { stato, setpoint, spento } }, inAttesa }. nomeUnita(id) → nome leggibile.
// Ritorna [{ titolo, testo }]: al massimo una notifica per tipo di evento in un ciclo (le unità si raggruppano).
function eventi(sc, prima, dopo, nomeUnita) {
  const titolo = (t) => `«${sc.nome}» · ${t}`;
  if (!prima.inAttesa && dopo.inAttesa) {          // fine del ciclo (fase «Spegni impianto» o ultima fase finita)
    const spento = sc.fasi[dopo.fase]?.tipo === 'off';
    return [{ titolo: titolo('ciclo terminato'), testo: `${spento ? 'Unità spente · ' : ''}In attesa del prossimo avvio` }];
  }
  if (prima.fase < 0) return [];                   // avvio: lo segnala chi avvia (o la ripartenza)
  if (dopo.fase !== prima.fase) return [{ titolo: titolo(`fase ${dopo.fase + 1} di ${sc.fasi.length}`), testo: descriviFase(sc, dopo.fase) }];
  const fase = sc.fasi[dopo.fase], out = [], entrate = [], uscite = [];
  for (const [id, d] of Object.entries(dopo.unita || {})) {
    const p = prima.unita?.[id]; if (!p) continue;  // nessuno stato precedente (lettura mancante): niente da confrontare
    if (p.stato !== 'mant' && d.stato === 'mant') entrate.push(nomeUnita(id));
    if (p.stato === 'mant' && d.stato !== 'mant') uscite.push(nomeUnita(id));
  }
  const tante = (a, uno, piu) => (a.length === 1 ? uno : piu);
  if (entrate.length) {
    const sp = fase?.mant?.spegni;
    out.push({ titolo: titolo('mantenimento'), testo: `${elenco(entrate)} in mantenimento${sp ? `: ${tante(entrate, 'spenta', 'spente')} fino al ritorno` : fase?.mant?.temp != null ? ` a ${gradi(fase.mant.temp)}` : ''}` });
  }
  if (uscite.length) out.push({ titolo: titolo('di nuovo a regime'), testo: `${elenco(uscite)} ${tante(uscite, 'tornata', 'tornate')} a regime${fase?.target != null ? ` a ${gradi(fase.target)}` : ''}` });
  return out;
}

const ripartenza = (sc) => ({ titolo: `«${sc.nome}» · riparte`, testo: `Fase 1 di ${sc.fasi.length} · ${descriviFase(sc, 0)}` });

module.exports = { eventi, ripartenza, descriviFase };
