// Motore del Programma: più scenari attivi insieme, su unità diverse (un'unità sta in un solo scenario al giorno).
// Gli scenari partono solo dal calendario: a ogni controllo (CONTROL_MINUTES) la «decisione del giorno» confronta le caselle
// di oggi con gli scenari in corso, poi per ognuno legge l'impianto, decide per unità e scrive solo il necessario.
// Lo stato di ogni scenario sta in SQLite (kv 'run:<id>') e sopravvive al riavvio. La giornata di uno scenario è ciclica (logic.faseCiclica).
const cfg = require('../config');
const bac = require('../plant');
const clock = require('../clock');
const { db, addLog, kvGet, kvSet } = require('../db');
const { nonTrovato, conflitto, nonValido } = require('../errori');
const L = require('./logic');
const repo = require('../repo/scenari');
const calendario = require('../repo/calendario');
const interruzioni = require('../repo/interruzioni');
const { eseguiPiano } = require('../scenes');
const push = require('../push');
const units = require('../units');
const A = require('./avvisi');

const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
// «il lunedì», «dal lunedì» ma «la domenica», «dalla domenica».
const conArticolo = (p, g) => `${g === 0 ? { il: 'la', dal: 'dalla' }[p] : p} ${GIORNI[g]}`;
const chiave = (id) => 'run:' + id;
const q = {
  runs: db.prepare("SELECT v FROM kv WHERE k LIKE 'run:%' ORDER BY k"),
  togli: db.prepare('DELETE FROM kv WHERE k=?'),
};
const run = (id) => kvGet(chiave(id));
const runs = () => q.runs.all().map(r => JSON.parse(r.v)).filter(Boolean);
const salva = (r) => kvSet(chiave(r.scenario_id), r);
const chiudi = (r, motivo) => { q.togli.run(chiave(r.scenario_id)); addLog('comando', `scenario "${r.nome}" ${motivo}`); };

// Un solo ciclo alla volta (CODE_POLICY §1): timer, caselle, interruzioni e salti passano tutti da qui, in coda.
// Il timer salta il giro se c'è già qualcosa in corso, le azioni dall'app invece aspettano il loro turno.
let coda = Promise.resolve(), occupato = false;
function esclusivo(fn) {
  const r = coda.then(async () => { occupato = true; try { return await fn(); } finally { occupato = false; } });
  coda = r.catch(() => {});
  return r;
}

// Spegne le unità indicate (stato letto ora se non passato). Ritorna l'esito dei comandi.
const spegniUnita = async (ids, stato, etichetta) =>
  eseguiPiano(Object.fromEntries(ids.map(u => [u, { power: 'off' }])), stato || await bac.leggiStato(), etichetta);
// Spegnimento chiesto dall'app: non lancia, ritorna l'avviso da mostrare se qualcosa non è andato (null se tutto bene).
async function spegniConAvviso(ids, etichetta, fatto) {
  if (!ids.length) return null;
  try {
    const ko = (await spegniUnita(ids, null, etichetta)).comandi.filter(c => !c.ok).length;
    return ko ? `${fatto}, ma ${ko} unità non si sono spente: controllale dalla schermata Stato` : null;
  } catch (e) {
    addLog('errore', `${etichetta}: spegnimento non riuscito — ${e.message}`);
    return `${fatto}, ma l'impianto non risponde: le unità potrebbero essere ancora accese`;
  }
}

const scenarioSparito = () => nonTrovato('Scenario non trovato: forse è stato eliminato da un altro telefono');
const trova = (id) => { const sc = repo.trova(id); if (!sc) throw scenarioSparito(); return sc; };
const giornoValido = (g) => { const n = Number(g); if (!Number.isInteger(n) || n < 0 || n > 6) throw nonValido('Giorno non valido: ricarica la pagina e riprova'); return n; };

// Notifiche a tutti i telefoni iscritti: non si aspetta l'invio (il ciclo non deve rallentare) e un errore finisce nel registro.
const invia = (ev, vai) => { for (const e of ev) push.invia(e.titolo, e.testo, vai).catch(err => addLog('errore', 'push: ' + err.message)); };
const notifica = (ev, sc) => invia(ev, `#/programma/${sc.id}`);
const nomeUnita = (id) => units.byId[id]?.nome || id;
const gradi = (v) => v.toFixed(1).replace('.', ',');

// Fotovoltaico per le fasi collegate (src/energia.js: {collegato, ok, kw, ts}); nei test si sostituisce con _leggiFv.
let leggiFv = () => require('../energia').perProgramma();
const kw = (v) => (v == null ? '—' : (Math.round(v * 10) / 10).toFixed(1).replace('.', ','));

// Ciclo del mantenimento al cambio di fase (o quando il fotovoltaico fa cambiare fase): le unità in mantenimento lo restano,
// con le soglie della fase nuova. Una stanza spenta in attesa del ritorno non riparte insieme alle altre solo perché è cambiata
// la fase: riparte quando torna davvero giù. `ereditato`: vale solo se la fase nuova ha il mantenimento (vedi passoImpianto).
const ciclo = (unita) => Object.fromEntries(Object.entries(unita || {}).filter(([, p]) => p.stato === 'mant')
  .map(([u, p]) => [u, { stato: 'mant', setpoint: p.setpoint ?? null, ...(p.spento ? { spento: true } : {}), temp: p.temp, ereditato: true }]));
// Unità che partono davvero con la fase f (per la coda della partenza differita): fuori quelle che restano in mantenimento.
const partono = (f, sc, unita, eredita, stato, ora) => unita.filter(u => !eredita[u] || !L.mantenimento(f) || L.decidiUnita(f, sc.modo, stato[u]?.temp ?? null, eredita[u], ora).stato !== 'mant');

// Fase collegata al fotovoltaico (regole in logic.decidiFv): aggiorna r.fv e ritorna cosa fare in questo ciclo:
// {fase} = la fase da eseguire (questa, o la precedente sotto soglia), {spegni: true} = impianto spento sotto soglia,
// {fase: null} = nessun comando (nessun dato dall'inizio della fase, o prima fase della giornata con «mantieni fase precedente»).
// r.fv: {attiva, contro, dal, dato, senza, kw, ts, datoDal, spento, mano, ripresa}. `mano` = unità accese a mano mentre
// l'impianto era spento dal fotovoltaico: restano come sono fino al cambio di fase. `ripresa` = gruppi della ripartenza.
function passoFv(r, sc, i, stato, ora) {
  const f = sc.fasi[i], prev = r.fv || null, lett = leggiFv() || {};
  const d = L.decidiFv(f, lett, prev, ora), log = (s) => addLog('comando', `scenario "${sc.nome}": ${s}`);
  const precedente = f.fv.sotto === 'precedente' && i > 0 ? sc.fasi[i - 1] : null;
  r.fv = { attiva: d.attiva, contro: d.contro, dal: d.dal, dato: d.dato, senza: d.senza, kw: lett.kw ?? null, ts: lett.ts ?? null,
    datoDal: d.dato ? null : prev?.datoDal ?? lett.ts ?? Date.now(), spento: !d.cambio && !!prev?.spento, mano: prev?.mano || [],
    ...(prev?.ripresa && d.cambio !== 'spenta' ? { ripresa: prev.ripresa } : {}) };
  if (!d.dato && prev?.dato !== false) log('il dato del fotovoltaico non arriva, lascio l\'impianto com\'è');
  if (d.dato && prev?.dato === false) log('il dato del fotovoltaico è tornato');
  if (d.senza && !prev?.senza) log('fotovoltaico non collegato, la fase va come con soglia 0 kW');
  const sotto = `produzione ${kw(lett.kw)} kW, sotto i ${kw(f.fv.soglia)} kW`;
  const fvMano = new Set(r.fv.mano);
  if (d.cambio === 'spenta') {
    // si torna alla fase precedente: con la sua partenza differita, se ce l'ha (le unità non ripartono tutte insieme)
    r.unita = ciclo(r.unita);
    r.differita = precedente?.tipo === 'temp' && precedente.differita
      ? L.codaDifferita(precedente, sc.modo, partono(precedente, sc, sc.unita.filter(u => !fvMano.has(u)), r.unita, stato, ora), stato, ora) : null;
    log(`${sotto}${prev?.attiva ? ` da ${L.FV.conferma} minuti` : ''}: ${f.fv.sotto === 'spegni' || precedente?.tipo === 'off' ? 'impianto spento' : precedente ? `resta la fase «${precedente.nome}»` : 'unità lasciate come sono'}${r.differita ? `, a gruppi di ${precedente.differita.unita} ogni ${precedente.differita.minuti} minuti` : ''}`);
  } else if (d.cambio || (!prev && d.attiva)) {      // parte (anche senza collegamento) o riparte
    r.unita = ciclo(r.unita);
    const dd = d.cambio === 'ripresa' ? f.differita || L.FV.ripresa : f.differita;
    r.differita = f.tipo === 'temp' && dd ? L.codaDifferita({ ...f, differita: dd }, sc.modo, partono(f, sc, sc.unita.filter(u => !fvMano.has(u)), r.unita, stato, ora), stato, ora) : null;
    if (d.cambio === 'ripresa' && !f.differita && r.differita) r.fv.ripresa = dd;
    if (r.differita && !d.cambio) addLog('comando', `scenario "${sc.nome}": partenza differita, ${r.differita.gruppi.flat().length} unità in ${r.differita.gruppi.length} gruppi`);
    if (d.cambio) log(`produzione ${kw(lett.kw)} kW, sopra i ${kw(f.fv.soglia)} kW${d.cambio === 'ripresa' ? ` da ${L.FV.conferma} minuti: la fase riparte` : ': la fase parte'}${r.differita ? `, a gruppi di ${dd.unita} ogni ${dd.minuti} minuti` : ''}`);
  }
  if (d.attiva === null) return { fase: null };
  if (d.attiva) return { fase: f };
  if (f.fv.sotto === 'spegni' || precedente?.tipo === 'off') return { spegni: true };
  if (!precedente) return { fase: null };
  const p = { ...precedente }; delete p.fv;   // la fase precedente com'è, con la sua partenza differita (coda fatta sopra)
  return { fase: p };
}

// Fase da eseguire ora: quella della giornata ciclica, oppure quella scelta con «Salta alla fase» finché l'orario non la raggiunge
// (il salto vale solo per la data in cui è stato chiesto).
function faseDi(r, sc, n) {
  const i = L.faseCiclica(sc, L.minuti(n.ora)), s = r.salto;
  if (s && s.data === n.data && s.fase < sc.fasi.length && (i === -1 || i < s.fase)) return s.fase;
  delete r.salto;
  return i;
}

// Un passo su uno scenario: sceglie la fase e invia i comandi alle sue unità (run `r` modificato sul posto, non salvato).
// Senza fase (prima della prima o dopo l'ultima senza «Spegni impianto») non manda nulla: le unità restano come sono.
// «Spegni impianto» spegne una volta all'ingresso nella fase (ritenta solo i comandi non riusciti), poi lascia stare.
// Spenta a mano: un'unità che in questa fase era accesa e adesso risulta spenta, senza che l'abbia spenta il programma,
// resta spenta fino al cambio di fase; se qualcuno la riaccende rientra subito nel programma. Uno spegnimento del programma
// finito in errore (timeout o altro) resta «in sospeso» (r.sospesi): se al controllo dopo l'unità risulta spenta, il comando
// era arrivato lo stesso e non conta come spenta a mano.
async function passoImpianto(r, sc, n, stato) {
  const i = faseDi(r, sc, n);
  const ora = clock.minutoDi(n), rimetti = {};
  if (i !== r.fase) {
    addLog('comando', `scenario "${sc.nome}": ${i === -1 ? 'nessuna fase in corso' : `fase ${i + 1} di ${sc.fasi.length}`}`);
    // Boost con velocità propria interrotto dal cambio di fase: si rimette la velocità di prima (tranne se cambiata a mano).
    for (const [u, p] of Object.entries(r.unita || {})) if (p.stato === 'boost' && p.ventolaPrima !== undefined && !p.ventolaMano) rimetti[u] = p.ventolaPrima;
    r.fase = i; r.spento = false; r.accese = []; r.mano = []; r.sospesi = []; r.unita = ciclo(r.unita); r.fv = null;
    // Partenza differita: la coda si decide una volta sola, con lo stato letto all'inizio della fase, e senza le unità
    // che restano in mantenimento. (fase collegata al fotovoltaico: la coda si decide quando la fase parte davvero, in passoFv)
    const f = sc.fasi[i];
    r.differita = f?.tipo === 'temp' && !f.fv?.soglia ? L.codaDifferita(f, sc.modo, partono(f, sc, sc.unita, r.unita, stato, ora), stato, ora) : null;
    if (r.differita) addLog('comando', `scenario "${sc.nome}": partenza differita, ${r.differita.gruppi.flat().length} unità in ${r.differita.gruppi.length} gruppi · parte il gruppo 1 (${r.differita.gruppi[0].map(nomeUnita).join(', ')})`);
  }
  r.ultimo_controllo = Date.now();
  const ventolaDiPrima = (piano) => { for (const [u, v] of Object.entries(rimetti)) piano[u] = { ...piano[u], ventola: piano[u]?.ventola ?? v }; return piano; };
  if (i === -1) { r.unita = {}; return Object.keys(rimetti).length ? eseguiPiano(ventolaDiPrima({}), stato, `scenario "${sc.nome}": fine boost`) : { comandi: [] }; }
  let fase = sc.fasi[i];
  const piano = {};
  if (fase.tipo === 'off') {
    r.unita = {};
    if (r.spento) return { comandi: [] };
    const esito = await eseguiPiano(ventolaDiPrima(Object.fromEntries(sc.unita.map(u => [u, { power: 'off' }]))), stato, `scenario "${sc.nome}": spegni impianto`);
    r.spento = esito.comandi.every(c => c.ok);
    return esito;
  }
  const mano = aMano(r, sc, stato);
  const nulla = () => Object.keys(rimetti).length ? eseguiPiano(ventolaDiPrima({}), stato, `scenario "${sc.nome}": fine boost`) : { comandi: [] };
  let spegniFv = false;
  if (fase.fv) {
    const x = passoFv(r, sc, i, stato, ora);
    if (x.spegni) spegniFv = true; else if (!x.fase) return nulla(); else fase = x.fase;
  } else r.fv = null;                                // collegamento tolto a fase in corso
  const salta = new Set([...mano, ...(r.fv?.mano || [])]);
  const diff = fase.differita || (fase === sc.fasi[i] ? r.fv?.ripresa : null);   // ripartenza a gruppi dopo il fotovoltaico
  if (spegniFv) {                                  // sotto soglia con «Spegni impianto»: una volta, poi chi accende a mano resta acceso
    r.unita = {};
    if (r.fv.spento) { r.fv.mano = [...new Set([...r.fv.mano, ...sc.unita.filter(u => stato[u]?.acceso)])]; return nulla(); }
    for (const u of sc.unita) if (!salta.has(u)) piano[u] = { power: 'off' };
  } else if (L.MODO_FASE[fase.tipo]) {             // ventilazione / deumidificazione: accende e imposta la modalità, niente setpoint
    for (const u of sc.unita) if (stato[u] && !salta.has(u)) piano[u] = { power: 'on', modo: L.MODO_FASE[fase.tipo] };
    r.unita = {};
  } else {
    if (!diff) r.differita = null;                    // opzione tolta a fase in corso: partono tutte
    else if (r.differita) {
      const a = L.avanzaDifferita(r.differita, { ...fase, differita: diff }, sc.modo, stato, ora, salta);
      for (const u of a.uscite) addLog('comando', `scenario "${sc.nome}": ${nomeUnita(u)} accesa durante l'attesa, passa subito alla fase`);
      if (a.partito) { const p = a.partito, prima = p.gruppo - 1;
        addLog('comando', `scenario "${sc.nome}": parte il gruppo ${p.gruppo} di ${p.di} (${p.unita.map(nomeUnita).join(', ')}) · ${p.motivo === 'salita' ? `stanze del gruppo ${prima} ${sc.modo === L.RISC ? 'salite' : 'scese'} di ${L.DIFFERITA.salita}°` : `passati ${diff.minuti} minuti`}`); }
      r.differita = L.ultimoGruppo(a.coda) ? null : a.coda;   // partito l'ultimo gruppo: nessuno aspetta più
    }
    const nuoveUnita = {};
    for (const u of sc.unita) {
      if (L.inAttesa(r.differita, u)) continue;       // in attesa del suo gruppo: nessun comando e nessuno stato (i gradini partono quando parte)
      const s = stato[u], e = r.unita?.[u], prev = e?.ereditato && !L.mantenimento(fase) ? undefined : e;   // ciclo ereditato: solo se c'è il mantenimento
      if (!s || salta.has(u)) { if (prev) nuoveUnita[u] = prev; continue; }   // saltata: tiene il suo stato (i gradini non ripartono)
      const d = L.decidiUnita(fase, sc.modo, s.temp, prev, ora);
      const stanza = `stanza ${s.temp == null ? '—' : gradi(s.temp) + '°'}`;
      if (d.stato === 'gradino' || d.stato === 'boost') {
        const voluto = d.setpoint;
        d.setpoint = L.limita(d.setpoint, L.limitiDi({ [u]: s }, [u], cfg.setpoint));
        const limitato = d.setpoint !== voluto;                               // scritto una volta, non a ogni ciclo
        if (limitato || (prev?.limitato && prev.stato === d.stato && prev.setpoint === d.setpoint)) d.limitato = true;
        if (prev?.stato !== d.stato || prev.setpoint !== d.setpoint || (limitato && !prev.limitato)) addLog('comando', `scenario "${sc.nome}": ${nomeUnita(u)} ${d.stato} ${gradi(d.setpoint)}° (${stanza}${limitato ? `, ${gradi(voluto)}° è fuori dai limiti dell'impianto` : ''})`);
      } else if (prev?.stato === 'boost') addLog('comando', `scenario "${sc.nome}": ${nomeUnita(u)} fine boost, torna a ${gradi(fase.target)}° (${stanza})`);
      const vb = L.ventolaBoost(fase, prev, d, s.ventola);
      if (vb.mano) addLog('comando', `scenario "${sc.nome}": ${nomeUnita(u)} velocità cambiata a mano durante il boost, resta così fino al cambio di fase`);
      nuoveUnita[u] = { ...d, ...vb.campi, temp: s.temp };
      // velocità: quella del boost o di prima (vb), altrimenti quella della fase; nessuna se cambiata a mano durante il boost
      const ventola = vb.campi.ventolaMano ? undefined : vb.ventola ?? fase.ventola;
      piano[u] = d.spento ? { power: 'off', ...(vb.ventola !== undefined ? { ventola: vb.ventola } : {}) }   // mantenimento "si spegne": solo questa unità
        : { power: 'on', modo: sc.modo, setpoint: d.setpoint, ...(fase.oscillazione !== undefined ? { oscillazione: fase.oscillazione } : {}),
          ...(ventola !== undefined ? { ventola } : {}) };
    }
    r.unita = nuoveUnita;
  }
  const esito = await eseguiPiano(ventolaDiPrima(piano), stato, `scenario "${sc.nome}" fase ${i + 1}${spegniFv ? ': fotovoltaico sotto soglia, spegni' : ''}`);
  if (spegniFv) r.fv.spento = esito.comandi.every(c => c.ok);
  const accese = new Set(r.accese);                 // accese o spente dal programma: non contano come «a mano»
  for (const c of esito.comandi) if (c.cosa === 'power' && c.ok) { if (c.a === 'on') accese.add(c.unita); else accese.delete(c.unita); }
  r.accese = [...accese];
  for (const c of esito.comandi) if (c.cosa === 'ventola' && !c.ok && r.unita[c.unita]?.ventolaScritta === c.a) r.unita[c.unita].ventolaScritta = c.da;   // non arrivata: non è un cambio a mano
  r.sospesi = esito.comandi.filter(c => c.cosa === 'power' && c.a === 'off' && !c.ok).map(c => c.unita);   // spegnimenti non confermati
  return esito;
}

// Aggiorna r.accese / r.mano con lo stato letto e ritorna le unità spente a mano (da lasciare stare).
function aMano(r, sc, stato) {
  const accese = new Set(r.accese || []), mano = new Set(r.mano || []), sospesi = new Set(r.sospesi || []);
  for (const u of sc.unita) {
    const s = stato[u]; if (!s) continue;
    if (s.acceso) {
      accese.add(u);
      if (mano.delete(u)) addLog('comando', `scenario "${sc.nome}": ${nomeUnita(u)} riaccesa a mano, rientra nel programma`);
    } else if (accese.has(u) && sospesi.has(u)) {      // spenta dal programma: il comando dato per fallito era arrivato
      accese.delete(u);
      addLog('comando', `scenario "${sc.nome}": ${nomeUnita(u)} risulta spenta, lo spegnimento era arrivato nonostante l'errore`);
    } else if (accese.has(u)) {
      accese.delete(u); mano.add(u);
      addLog('comando', `scenario "${sc.nome}": ${nomeUnita(u)} spenta a mano, resta spenta fino al cambio di fase`);
    }
  }
  r.accese = [...accese]; r.mano = [...mano];
  return mano;
}

// Decisione del giorno (da chiamare solo dentro `esclusivo`). Prima le fermate, poi avvii e continuazioni:
// così un'unità che passa da uno scenario all'altro riceve per ultimi i comandi del nuovo.
// - scenario in corso che oggi non gira più (casella tolta, interrotto, eliminato): si chiude senza comandi;
// - mezzanotte: lo scenario di ieri che oggi non è in calendario si chiude e SPEGNE le sue unità, tranne quelle che uno
//   scenario di oggi comanda già adesso (regola del proprietario: la giornata finisce a mezzanotte, senza scenario l'impianto si spegne);
// - scenario di oggi senza run: parte con la fase della giornata ciclica (anche la coda notturna di una fase oltre la mezzanotte);
// - scenario di oggi già in corso (anche da ieri sera): stessa run, cambia solo la fase quando serve.
// Ritorna { problemi: { scenario_id: messaggio } } per gli scenari che non sono partiti.
async function decidi(n = clock.adesso()) {
  interruzioni.pulisci(n.data);
  const interrotti = new Set(interruzioni.interrotti(n.data).map(x => x.scenario_id));
  const voluti = calendario.scenariDel(n.giorno).filter(id => !interrotti.has(id)).map(id => repo.trova(id)).filter(Boolean);
  const idVoluti = new Set(voluti.map(s => s.id)), min = L.minuti(n.ora), problemi = {};
  let stato = null;
  const leggi = async () => stato || (stato = await bac.leggiStato());

  const prese = new Set(voluti.filter(s => L.faseCiclica(s, min) !== -1).flatMap(s => s.unita));
  for (const r of runs()) {
    if (idVoluti.has(r.scenario_id)) continue;
    const sc = repo.trova(r.scenario_id);
    if (!sc) { chiudi(r, 'interrotto: scenario eliminato'); continue; }
    if (!(r.data && r.data < n.data)) { chiudi(r, interrotti.has(sc.id) ? 'interrotto per oggi' : 'fermato: tolto dal calendario di oggi'); continue; }
    const via = sc.unita.filter(u => !prese.has(u));
    try {
      const esito = via.length ? await spegniUnita(via, await leggi(), `scenario "${sc.nome}": fine giornata, spegni le unità`) : { comandi: [] };
      const spente = esito.comandi.filter(c => c.ok).length, ko = esito.comandi.length - spente;
      chiudi(r, `finito: oggi non è in calendario (${spente} unità spente${ko ? `, ${ko} non riuscite` : ''})`);
      if (spente) { notifica([A.fineGiorno(sc, spente)], sc); stato = null; }   // unità cambiate: chi viene dopo rilegge
    } catch (e) { addLog('errore', `scenario "${sc.nome}": spegnimento di fine giornata non riuscito, riprovo — ${e.message}`); }
  }

  for (const sc of voluti) {
    const esistente = run(sc.id);
    const r = esistente || { scenario_id: sc.id, nome: sc.nome, data: n.data, fase: -1, unita: {}, avviato: Date.now(), ultimo_controllo: null };
    Object.assign(r, { nome: sc.nome, data: n.data });
    const prima = { fase: r.fase, unita: r.unita || {}, fv: r.fv?.attiva ?? null };
    try {
      const esito = await passoImpianto(r, sc, n, await leggi());
      const ko = esito.comandi.filter(c => !c.ok).length;
      if (!esistente && ko && ko === esito.comandi.length) {   // si salva solo dopo il primo comando riuscito: si riprova al prossimo controllo
        addLog('errore', `scenario "${sc.nome}" non partito: nessun comando accettato dall'impianto`);
        problemi[sc.id] = `«${sc.nome}» non è partito: l'impianto non ha accettato i comandi. Riprovo al prossimo controllo`;
        continue;
      }
      if (!esistente) { addLog('comando', `scenario "${sc.nome}" partito da calendario`); if (r.fase >= 0) notifica([A.avvio(sc, r.fase)], sc); }
      else notifica(A.eventi(sc, prima, r, nomeUnita), sc);
      if (ko) problemi[sc.id] = `«${sc.nome}»: ${ko} comandi su ${esito.comandi.length} non sono riusciti, riprovo al prossimo controllo`;
      salva(r);
    } catch (e) {
      addLog('errore', `scenario "${sc.nome}": ${e.message}`);
      if (esistente) salva(r);
      else problemi[sc.id] = `«${sc.nome}» non è partito: l'impianto non risponde. Riprovo al prossimo controllo`;
    }
  }
  return { problemi };
}

const tick = () => occupato ? Promise.resolve(null) : esclusivo(() => decidi());

// Casella del calendario. Accendere un giorno con unità già usate non scrive nulla e chiede (409 «conflitto», foglio [03]).
// Spegnere la casella di oggi di uno scenario in corso chiede se spegnere anche le unità (409 «ferma», foglio [30]);
// con `spegni` deciso lo scenario si ferma subito. Se il giorno è oggi la decisione del giorno si fa subito.
const casella = (id, giorno, attiva, { spegni } = {}) => esclusivo(async () => {
  const sc = trova(id), g = giornoValido(giorno), n = clock.adesso();
  let avviso = null;
  if (attiva) {
    const altri = calendario.conflitti(sc.id, g);
    if (altri.length) {
      const u = new Set(altri.flatMap(a => a.unita)).size;
      throw conflitto(`${conArticolo('il', g).replace(/^./, c => c.toUpperCase())} ${u === 1 ? 'un\'unità' : `${u} unità`} di «${sc.nome}» ${u === 1 ? 'è già' : 'sono già'} in «${altri.map(a => a.nome).join('», «')}»: un'unità può stare in un solo scenario al giorno`,
        { chiedi: 'conflitto', scenario: { id: sc.id, nome: sc.nome }, giorno: g, altri: altri.map(a => ({ id: a.scenario_id, nome: a.nome, unita: a.unita })) });
    }
    calendario.attiva(sc.id, [g]);
    if (g === n.giorno) interruzioni.togli(sc.id, n.data);          // toccare la casella di oggi vuol dire «fallo girare oggi»
  } else {
    const r = g === n.giorno ? run(sc.id) : null;
    if (r && r.fase >= 0 && spegni === undefined)
      throw conflitto(`«${sc.nome}» è in corso: vuoi fermare anche l'impianto?`, { chiedi: 'ferma', unita: sc.unita.length });
    calendario.disattiva(sc.id, [g]);
    if (r) {
      chiudi(r, `fermato: tolto ${conArticolo('dal', g)}${spegni ? ' (impianto spento)' : ' (unità lasciate come sono)'}`);
      if (spegni) avviso = await spegniConAvviso(sc.unita, `scenario "${sc.nome}": tolto da oggi, spegni le unità`, `«${sc.nome}» è fermo`);
    }
  }
  if (g === n.giorno) avviso = avviso || (await decidi(n)).problemi[sc.id] || null;
  return { avviso };
});

// Risposta al foglio [03]: «Metti <nuovo>» toglie dai giorni scelti gli scenari in conflitto; «Tieni <vecchio>» non cambia nulla.
const risolvi = (id, giorni, tieni) => esclusivo(async () => {
  const sc = trova(id);
  if (tieni === 'vecchio') return { tolti: [], avviso: null };
  if (tieni !== 'nuovo') throw nonValido('Scegli quale scenario tenere');
  const gg = Array.isArray(giorni) ? giorni.map(giornoValido) : [];
  if (!gg.length) throw nonValido('Scegli almeno un giorno');
  const tolti = calendario.sostituisci(sc.id, gg), n = clock.adesso();
  for (const t of tolti) addLog('comando', `calendario: «${t.nome}» tolto ${conArticolo('dal', t.giorno)} per far posto a «${sc.nome}»`);
  let avviso = null;
  if (gg.includes(n.giorno)) { interruzioni.togli(sc.id, n.data); avviso = (await decidi(n)).problemi[sc.id] || null; }
  return { tolti, avviso };
});

// Scenari che girano oggi (casella piena e non interrotti).
const diOggi = (n) => { const int = new Set(interruzioni.interrotti(n.data).map(x => x.scenario_id)); return calendario.scenariDel(n.giorno).filter(id => !int.has(id)); };
const unitaDi = (ids) => [...new Set(ids.flatMap(id => repo.trova(id)?.unita || []))];
const nomiDi = (ids) => ids.map(id => repo.trova(id)?.nome).filter(Boolean);

// «Interrompi oggi» [04]: ferma gli scenari di oggi (o solo `ids`, dal dettaglio). Il calendario non cambia: domani ripartono.
// Con `spegni` spegne le loro unità, anche quelle degli scenari che oggi non sono ancora partiti.
const interrompiOggi = ({ ids, spegni = false } = {}) => esclusivo(async () => {
  const n = clock.adesso(), oggi = diOggi(n);
  const quali = ids ? [...new Set(ids.map(Number))] : oggi;
  for (const id of quali) if (!oggi.includes(id)) throw conflitto(`«${trova(id).nome}» oggi non è in programma: ricarica la pagina`);
  if (!quali.length) throw conflitto('Oggi non ci sono scenari da interrompere');
  interruzioni.aggiungi(quali, n.data, n.ora);
  for (const id of quali) { const r = run(id); if (r) chiudi(r, `interrotto per oggi${spegni ? ' (impianto spento)' : ' (unità lasciate come sono)'}`); }
  const nomi = nomiDi(quali);
  const avviso = spegni ? await spegniConAvviso(unitaDi(quali), 'interrompi oggi: spegni le unità', 'Scenari interrotti') : null;
  invia([A.interruzione('oggi', nomi, spegni && !avviso)], quali.length === 1 ? `#/programma/${quali[0]}` : '#/programma');
  return { avviso };
});

// «Interrompi tutto» [06]: ferma gli scenari di oggi e svuota tutte le caselle. Gli scenari restano salvati.
const interrompiTutto = ({ spegni = false } = {}) => esclusivo(async () => {
  const n = clock.adesso(), quali = [...new Set([...diOggi(n), ...runs().map(r => r.scenario_id)])];
  for (const r of runs()) chiudi(r, `interrotto: calendario svuotato${spegni ? ' (impianto spento)' : ' (unità lasciate come sono)'}`);
  calendario.svuotaTutto(); addLog('comando', 'calendario svuotato');
  const avviso = spegni ? await spegniConAvviso(unitaDi(quali), 'interrompi tutto: spegni le unità', 'Calendario svuotato') : null;
  invia([A.interruzione('tutto', nomiDi(quali), spegni && !avviso)], '#/programma');
  return { avviso };
});

// «Elimina scenario» [07]: se è in corso si ferma (e spegne solo con `spegni`), poi si elimina con le sue caselle.
const cancellaScenario = (id, { spegni = false } = {}) => esclusivo(async () => {
  const sc = trova(id), r = run(sc.id);
  if (r) chiudi(r, 'interrotto: scenario eliminato');
  const avviso = r && spegni ? await spegniConAvviso(sc.unita, `scenario "${sc.nome}": eliminato, spegni le unità`, 'Scenario eliminato') : null;
  repo.elimina(sc.id); addLog('comando', `scenario "${sc.nome}" eliminato`);
  invia([A.interruzione('cancellato', [sc.nome], !!r && spegni && !avviso)], '#/programma');
  return { avviso };
});

// Modifica di uno scenario. Se le nuove unità sono già usate da un altro scenario in un giorno in cui questo gira,
// chiede (409 «conflitto_unita», foglio [31]); con `togliDa` toglie lo scenario da quei giorni e salva.
const aggiornaScenario = (id, v, togliDa) => esclusivo(async () => {
  const sc = trova(id), nuovo = { ...v, id: sc.id };
  const giorni = sc.giorni.map(g => ({ giorno: g, altri: calendario.conflitti(sc.id, g, nuovo) })).filter(x => x.altri.length);
  if (giorni.length) {
    const togli = new Set((Array.isArray(togliDa) ? togliDa : []).map(Number));
    if (!giorni.every(x => togli.has(x.giorno)))
      throw conflitto('Alcune unità sono già in un altro scenario negli stessi giorni: un\'unità può stare in un solo scenario al giorno',
        { chiedi: 'conflitto_unita', giorni: giorni.map(x => x.giorno), altri: giorni.flatMap(x => x.altri.map(a => ({ giorno: x.giorno, id: a.scenario_id, nome: a.nome, unita: a.unita }))) });
    calendario.disattiva(sc.id, giorni.map(x => x.giorno));
    addLog('comando', `calendario: «${sc.nome}» tolto da ${giorni.map(x => GIORNI[x.giorno]).join(', ')} (unità già usate)`);
  }
  repo.aggiorna(sc.id, v);
  if (run(sc.id)) await decidi();                 // in corso: la modifica vale subito
  return { tolti: giorni.map(x => x.giorno) };
});

// «Salta alla fase N» (dal dettaglio). Senza `fase` salta alla successiva.
const salta = (id, fase) => esclusivo(async () => {
  const sc = trova(id), r = run(sc.id);
  if (!r) throw conflitto(`«${sc.nome}» oggi non è in corso`);
  const f = fase === undefined || fase === null ? r.fase + 1 : fase;
  if (!Number.isInteger(f) || f < 0 || f >= sc.fasi.length) throw nonValido('Fase non valida: ricarica la pagina e riprova');
  if (f <= r.fase) throw nonValido('Puoi saltare solo a una fase successiva');
  const n = clock.adesso();
  r.salto = { fase: f, data: n.data }; salva(r);
  addLog('comando', `scenario "${sc.nome}": salto alla fase ${f + 1}`);
  await decidi(n);
});

// Fase collegata al fotovoltaico, per la scheda dello scenario: soglia, scelta sotto soglia e stato del run (null se non collegata).
// alle = ora in cui cambia se la produzione resta dall'altra parte; dalle = ora dell'ultimo cambio; precedente = nome della fase tenuta.
function fvBanner(sc, i, r, n) {
  const f = sc.fasi[i]; if (!f.fv?.soglia) return null;
  const x = r?.fv || {}, hh = (m) => (m == null ? null : L.hhmm(((m % 1440) + 1440) % 1440));
  return { soglia: f.fv.soglia, sotto: f.fv.sotto, attiva: x.attiva ?? null, kw: x.kw ?? null, dato: x.dato !== false, senza: !!x.senza, datoDal: x.datoDal || null,
    da: x.contro != null ? clock.minutoDi(n) - x.contro : null, alle: x.contro != null ? hh(x.contro + L.FV.conferma) : null, dalle: hh(x.dal),
    precedente: f.fv.sotto === 'precedente' && i > 0 ? sc.fasi[i - 1].nome || `Fase ${i}` : null };
}

// Banner di uno scenario di oggi (vedi situazione).
function banner(sc, r, n) {
  const min = L.minuti(n.ora), c = L.confini(sc);
  const coda = r?.differita || null, att = (id) => L.gruppoInAttesa(coda, id);
  const unita = sc.unita.map(id => ({ id, nome: nomeUnita(id), ...(r?.unita?.[id] || {}), ...(r?.mano?.includes(id) ? { aMano: true } : {}), ...(att(id) ? { attesa: att(id) } : {}) }));
  const inAttesa = unita.filter(u => u.attesa).length, fd = r && (sc.fasi[r.fase]?.differita || r.fv?.ripresa);
  // Minuti al prossimo gruppo della partenza differita (al più tardi: può partire prima se le stanze salgono).
  const prossimoGruppo = inAttesa && fd ? Math.max(0, fd.minuti - (clock.minutoDi(n) - coda.dal)) : null;
  const base = { scenario_id: sc.id, nome: sc.nome, modo: sc.modo, zona: sc.gruppo, nFasi: sc.fasi.length, nUnita: sc.unita.length,
    unita, inMantenimento: unita.filter(u => u.stato === 'mant' && !u.aMano).length, spente: unita.filter(u => u.spento && !u.aMano).length, aMano: unita.filter(u => u.aMano).length,
    inAttesa, prossimoGruppo,
    ultimo_controllo: r?.ultimo_controllo || null, avviato: r?.avviato || null };
  const i = r ? r.fase : -1;
  if (i >= 0 && i < sc.fasi.length) {
    const f = sc.fasi[i], m = L.minutoInFase(sc, i, min);
    // Dopo l'ultima fase: se finisce dove ricomincia la giornata (es. «Spegni impianto» fino alle 08:00) riparte la fase 1,
    // purché lo scenario giri il giorno in cui finisce: oggi se siamo dopo mezzanotte, altrimenti domani (calendario).
    const giro = i === sc.fasi.length - 1 && c[i].fine >= c[0].inizio + 1440 && (m >= 1440 || calendario.scenariDel((n.giorno + 1) % 7).includes(sc.id));
    const prossima = sc.fasi[i + 1] || (giro ? sc.fasi[0] : null);
    // arrivo: temperatura della stanza a cui l'unità smette di salire (o scendere) — il target del mantenimento se c'è,
    // altrimenti quello della fase. Serve all'anello delle card (i gradini e il boost sono tappe intermedie).
    const arrivo = f.tipo === 'temp' ? L.mantenimento(f)?.target ?? f.target ?? null : null;
    return { ...base, stato: 'in_corso', fase: i, fv: fvBanner(sc, i, r, n), nomeFase: f.tipo === 'off' ? 'Spegni impianto' : f.nome, faseTipo: f.tipo, target: f.target ?? null, arrivo,
      dalle: L.hhmm(c[i].inizio), finoAlle: L.hhmm(c[i].fine), progresso: Math.min(1, Math.max(0, (m - c[i].inizio) / (c[i].fine - c[i].inizio))),
      poi: prossima ? { nome: prossima.tipo === 'off' ? 'Spegni impianto' : prossima.nome, tipo: prossima.tipo, target: prossima.target ?? null } : null };
  }
  // Non ancora partito o fra un giro e l'altro: la prossima fase è sempre la prima della giornata.
  const parte = sc.fasi[0].inizio, oggi = L.minuti(parte) > min;
  const attesa = !r && L.faseCiclica(sc, min) !== -1 ? 'avvio' : oggi ? 'attesa' : 'finito';
  return { ...base, stato: attesa, fase: -1, target: sc.fasi[0].target ?? null, faseTipo: sc.fasi[0].tipo, parteAlle: parte };
}

// Fotografia per l'app (nessun I/O verso l'impianto).
// inCorsoOggi: un banner per ogni scenario di oggi; stato 'in_corso' (ha una fase), 'attesa' (parte più tardi, parteAlle),
// 'avvio' (dovrebbe girare ma non è ancora partito: impianto che non risponde) o 'finito' (fasi di oggi finite).
function situazione(n = clock.adesso()) {
  const interr = interruzioni.interrotti(n.data), idInt = new Set(interr.map(x => x.scenario_id));
  const voluti = calendario.scenariDel(n.giorno).filter(id => !idInt.has(id)).map(id => repo.trova(id)).filter(Boolean);
  const usate = new Set(voluti.flatMap(s => s.unita));
  return {
    oggi: { giorno: n.giorno, data: n.data, ora: n.ora },
    inCorsoOggi: voluti.map(sc => banner(sc, run(sc.id), n)),
    interrottiOggi: interr.map(x => ({ scenario_id: x.scenario_id, nome: repo.trova(x.scenario_id)?.nome, ora: x.ora })).filter(x => x.nome),
    libereOggi: units.unita.map(u => u.id).filter(id => !usate.has(id)),
    settimana: calendario.occupazione(units.unita.length),
  };
}


let timer = null;
const avviaTimer = () => {
  timer = setInterval(() => tick().catch(e => addLog('errore', 'motore scenari: ' + e.message)), cfg.controlMinutes * 60e3);
  setTimeout(() => tick().catch(() => {}), 10e3).unref();     // riprende dopo un riavvio
};
const fermaTimer = () => { clearInterval(timer); return coda; };   // per la chiusura: aspetta il ciclo in corso

module.exports = { tick, decidi, casella, risolvi, interrompiOggi, interrompiTutto, cancellaScenario, aggiornaScenario, salta,
  situazione, avviaTimer, fermaTimer, esclusivo, run, runs, _leggiFv: (fn) => { leggiFv = fn; } };
