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

// prima/dopo: { fase, unita: { id: { stato, setpoint, spento } }, fv }; prima.fv = attiva prima del ciclo, dopo.fv = r.fv; fase -1 = nessuna fase in corso. nomeUnita(id) → nome leggibile.
// Ritorna [{ titolo, testo }]: al massimo una notifica per tipo di evento in un ciclo (le unità si raggruppano).
function eventi(sc, prima, dopo, nomeUnita) {
  const titolo = (t) => `«${sc.nome}» · ${t}`;
  if (dopo.fase !== prima.fase) {
    if (dopo.fase >= 0) return [{ titolo: titolo(`fase ${dopo.fase + 1} di ${sc.fasi.length}`), testo: descriviFase(sc, dopo.fase) }];
    if (prima.fase >= 0 && sc.fasi[prima.fase]?.tipo !== 'off') return [{ titolo: titolo('fasi di oggi finite'), testo: 'Le unità restano come sono fino alla prossima fase' }];
    return [];
  }
  if (dopo.fase < 0) return [];
  const fase = sc.fasi[dopo.fase], out = [], entrate = [], uscite = [];
  // Fase collegata al fotovoltaico: sotto soglia (spenta o fase precedente) e ripresa. dopo.fv = r.fv del run.
  const fv = dopo.fv?.attiva ?? null;
  if (fase?.fv?.soglia && fv !== null && fv !== prima.fv && !(prima.fv === null && fv)) {
    const prec = fase.fv.sotto === 'precedente' ? sc.fasi[dopo.fase - 1] : null, kw = (v) => String(v).replace('.', ',');
    const sotto = !prec ? (fase.fv.sotto === 'spegni' ? 'impianto spento' : 'unità lasciate come sono') : prec.tipo === 'off' ? 'impianto spento' : `resta la fase «${prec.nome}»`;
    out.push(fv ? { titolo: titolo('fotovoltaico'), testo: `Produzione sopra ${kw(fase.fv.soglia)} kW: riparte la fase «${fase.nome}»` }
      : { titolo: titolo('fotovoltaico'), testo: `Produzione sotto ${kw(fase.fv.soglia)} kW: ${sotto}` });
  }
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

// Partito da calendario (solo se c'è già una fase in corso: prima della prima fase avvisa il cambio di fase).
const avvio = (sc, i) => ({ titolo: `«${sc.nome}» · partito`, testo: `Da calendario · Fase ${i + 1} di ${sc.fasi.length} · ${descriviFase(sc, i)}` });
// Mezzanotte: lo scenario di ieri oggi non è in calendario e le sue unità si spengono.
const fineGiorno = (sc, spente) => ({ titolo: `«${sc.nome}» · finito`, testo: `Oggi non è in calendario: ${spente === 1 ? '1 unità spenta' : `${spente} unità spente`}` });
// Azioni dall'app che fermano scenari: 'oggi' (Interrompi oggi), 'tutto' (Interrompi tutto), 'cancellato'.
function interruzione(ambito, nomi, spento) {
  const chi = nomi.length ? elenco(nomi.map(x => `«${x}»`)) : 'Nessuno scenario';
  const unita = spento ? 'unità spente' : 'unità lasciate come sono';
  if (ambito === 'oggi') return { titolo: 'Interrotto per oggi', testo: `${chi} · ${unita}. Domani si riparte come da calendario` };
  if (ambito === 'tutto') return { titolo: 'Calendario svuotato', testo: `${chi} ${nomi.length > 1 ? 'fermati' : 'fermo'} · ${unita}` };
  return { titolo: `${chi} · eliminato`, testo: spento ? 'Scenario eliminato, unità spente' : 'Scenario eliminato' };
}

module.exports = { eventi, avvio, fineGiorno, interruzione, descriviFase };
