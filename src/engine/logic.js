// Logica pura del motore scenari: nessun I/O, nessun orologio implicito → facile da testare.
const { nonValido } = require('../errori');
const { MODO_FASE, TIPO_MODO, ventola: VENTOLA } = require('./nomi');
// Modo: 5 = riscaldamento, 1 = raffrescamento. "Meglio" = più caldo in riscaldamento, più freddo in raffrescamento.

const RISC = 5;
const minuti = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmm = (m) => { m = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const arrotonda = (v) => Math.round(v * 2) / 2;

// L'unico limite del setpoint di tutta l'app (scenari, comandi diretti, BACnet e simulatore): numero finito,
// dentro {min,max} di cfg.setpoint, a passi di 0,5 °C. Un valore non numerico non arriva mai all'impianto.
function limita(t, { min, max }) {
  const n = typeof t === 'string' && t.trim() === '' ? NaN : Number(t);
  if (!Number.isFinite(n)) throw nonValido('Temperatura non valida: scegli un valore in gradi, per esempio 20,5');
  return arrotonda(Math.min(max, Math.max(min, n)));
}

// Due tipi di valori negli scenari:
// - setpoint inviati all'impianto (temperatura della fase, temperatura di mantenimento): dentro i limiti letti
//   dall'impianto (TempRange…LimitStatus, sola lettura), vedi limitiDi;
// - soglie confrontate con la temperatura della stanza (target del mantenimento, ritorno al programma): mai inviate
//   all'impianto, quindi libere entro SOGLIA (es. inverno 16 °C con «si spegne» e ritorno a 13 °C).
const SOGLIA = { min: 10, max: 30, step: 0.5 };

// Limiti del setpoint per un insieme di unità: intersezione dei limiti letti dall'impianto (stato[u].tmin/tmax)
// con quelli dell'app (base = cfg.setpoint), che restano l'ultima difesa. Un'unità senza limiti letti (mappa senza
// quegli oggetti, lettura mancante o valori assurdi) conta solo con la base. Mai un intervallo vuoto: in quel caso la base.
function limitiDi(stato, ids, base) {
  let min = base.min, max = base.max;
  for (const u of ids) {
    const s = stato?.[u], a = Number(s?.tmin), b = Number(s?.tmax);
    if (s?.tmin == null || s?.tmax == null || !Number.isFinite(a) || !Number.isFinite(b) || a >= b || a < 5 || b > 35) continue;
    min = Math.max(min, a); max = Math.min(max, b);
  }
  return min < max ? { min, max } : { min: base.min, max: base.max };
}

// Confini delle fasi in minuti dalla mezzanotte. Ogni "fino" è dopo il precedente (se no, giorno dopo: fine > 1440).
// Le fasi 'vent' e 'deum' (solo ventilazione / deumidificazione) hanno orario ma nessuna temperatura.
// L'ultima fase di tipo 'off' («Spegni impianto») non ha orario proprio: va dalla fine della precedente fino alla
// prima fase del giorno dopo (la giornata è ciclica: le fasi durano in tutto al massimo 24 ore).
function confini(scenario) {
  const out = [], primo = minuti(scenario.fasi[0].inizio); let t = primo;
  for (const f of scenario.fasi) {
    const inizio = t;
    if (f.tipo === 'off') { out.push({ inizio, fine: primo + 1440 }); continue; }
    let fine = minuti(f.fino); while (fine <= t) fine += 1440; t = fine;
    out.push({ inizio, fine });
  }
  return out;
}

// Giornata ciclica: indice della fase attiva al minuto `minOggi` (0–1439) di un giorno in cui lo scenario gira,
// o -1 se nessuna fase copre quell'ora (nessun comando). Conta anche la coda notturna di una fase che passa
// la mezzanotte (es. 00:00–06:30 della fase 23:00–06:30): vale anche il primo giorno in cui lo scenario gira.
function faseCiclica(scenario, minOggi) {
  const c = confini(scenario);
  for (const m of [minOggi, minOggi + 1440]) {
    const i = c.findIndex(x => m >= x.inizio && m < x.fine);
    if (i !== -1) return i;
  }
  return -1;
}
// Minuto della giornata dello scenario che corrisponde a `minOggi` per la fase i (stessa scala di confini).
const minutoInFase = (scenario, i, minOggi) => { const c = confini(scenario)[i]; return minOggi >= c.inizio && minOggi < c.fine ? minOggi : minOggi + 1440; };
// Durata complessiva delle fasi con orario, in minuti.
const durata = (scenario) => { const c = confini(scenario).filter((x, i) => scenario.fasi[i].tipo !== 'off'); return c.length ? c.at(-1).fine - c[0].inizio : 0; };

// Unità che due scenari hanno in comune (un'unità può stare in un solo scenario al giorno).
const unitaComuni = (a, b) => a.unita.filter(u => b.unita.includes(u));

const raggiunto = (modo, temp, obiettivo) => modo === RISC ? temp >= obiettivo : temp <= obiettivo;

// "Mantieni temperatura" (fase.mant = {target, temp, ritorno}): quando la stanza raggiunge `target` le unità passano al setpoint
// di mantenimento `temp` e lo tengono finché la stanza non arriva a `ritorno`; allora tornano al programma (fase.target).
// Riscaldamento: temp ≤ ritorno < target. Raffrescamento: target < ritorno ≤ temp. Una mant senza queste soglie (vecchio formato) è ignorata.
// Con mant.spegni = true, invece del setpoint di mantenimento l'unità si spegne e si riaccende al ritorno (temp non serve).
// Tutto è per singola unità: ogni unità usa la temperatura della propria stanza, le altre non cambiano.
const mantenimento = (fase) => fase.mant && fase.mant.target != null && fase.mant.ritorno != null ? fase.mant : null;

// «Evita sbrinamento» (fase.gradini, solo riscaldamento): l'unità sale a gradini di `passo` invece di chiedere subito il target
// (compressore più calmo, meno sbrinamenti dell'unità esterna). Al primo ciclo dell'unità nella fase il primo gradino è
// max(minimo, stanza + scarto) arrotondato al grado sopra: 13° e 14° → 16°, 15° → 17°. Se arriva al target non ci sono gradini.
// Si sale al gradino dopo quando la stanza arriva a `anticipo` dal gradino (19,5° col gradino a 20°), oppure quando la stanza
// è ferma: da `fermo` minuti non supera la temperatura più alta raggiunta su quel gradino. Un calo (uno sbrinamento) non
// azzera il conteggio: 30 minuti a 15°, 2 a 14° e di nuovo 15° fanno 32 minuti. Il primo gradino sale solo con l'anticipo,
// così una stanza molto fredda non arriva al target a forza di attese. L'ultimo gradino è il target: lì si torna al programma.
const GRADINI = { scarto: 2, minimo: 16, passo: 1, anticipo: 0.5, fermo: 60 };
// «Consenti boost» (fase.boost, gradi oltre il target, 0 = no): con l'unità già al target e la stanza ferma da `fermo` minuti
// (stessa regola dei gradini, verso il freddo in raffrescamento) il setpoint va oltre il target di `passo` alla volta, fino a
// target ± boost. Quando la stanza raggiunge il target il setpoint torna al target.
const BOOST = { max: 5, passo: 1 };

// «Partenza differita» (fase.differita = {minuti, unita}, riscaldamento e raffrescamento): le unità spente all'inizio della fase
// partono a gruppi di `unita`, dalla stanza più lontana dal target (più fredda in riscaldamento, più calda in raffrescamento).
// Il gruppo dopo parte dopo `minuti` dalla partenza del gruppo prima, o prima se ogni stanza di quel gruppo ha fatto `salita` gradi
// verso il target (o lo ha raggiunto). Le unità già accese passano subito alla fase. Indipendente dai gradini: un'unità in attesa
// non ha stato, quindi quando parte è il suo primo ciclo (prev = null) e i gradini partono da lì.
const DIFFERITA = { minuti: 30, unita: 3, salita: 1, min: 5, max: 60, passo: 5 };
const tempDi = (stato, u) => { const t = stato?.[u]?.temp; return t === null || t === undefined || !Number.isFinite(Number(t)) ? null : Number(t); };
const basi = (ids, stato) => Object.fromEntries(ids.map(u => [u, tempDi(stato, u)]));

// «Collega a fotovoltaico» (fase.fv = {soglia: kW, sotto: 'spegni'|'precedente'}): la fase vale solo se il fotovoltaico produce
// almeno `soglia` kW. Soglia 0 = sempre attiva. Lo stato cambia solo dopo `conferma` minuti di fila dall'altra parte della soglia,
// con il dato valido; al primo dato della fase vale quello che si legge. Senza dato (vecchio, Huawei giù) lo stato resta com'è
// e il conto riparte; senza collegamento la fase va come con soglia 0. Alla ripresa le unità ripartono a gruppi (`ripresa`,
// se la fase non ha già la sua partenza differita).
const FV = { max: 10, passo: 0.5, conferma: 15, ripresa: { minuti: 10, unita: 3 } };
// lettura = {collegato, ok, kw}; prev = stato salvato nel run (r.fv) o null; ora = minuto assoluto (clock.minutoDi).
// Ritorna {attiva: true|false|null (null = nessun dato dall'inizio della fase), contro: minuto da cui la produzione sta
// dall'altra parte o null, dal: minuto dell'ultimo cambio, dato: false se il dato non arriva, senza: true se non collegato,
// cambio: 'inizio'|'spenta'|'ripresa'|null}.
function decidiFv(fase, lettura, prev, ora) {
  const f = fase?.fv, base = { attiva: prev?.attiva ?? null, contro: null, dal: prev?.dal ?? null, dato: true, senza: false, cambio: null };
  if (!f || !f.soglia) return { ...base, attiva: true };
  if (!lettura?.collegato) return { ...base, attiva: true, senza: true };
  if (!lettura.ok || !Number.isFinite(lettura.kw)) return { ...base, dato: false };
  const sopra = lettura.kw >= f.soglia;
  if (base.attiva === null) return { ...base, attiva: sopra, dal: ora, cambio: sopra ? 'inizio' : 'spenta' };
  if (sopra === base.attiva) return base;
  const contro = prev.contro ?? ora;
  if (ora - contro >= FV.conferma) return { ...base, attiva: sopra, dal: ora, cambio: sopra ? 'ripresa' : 'spenta' };
  return { ...base, contro };
}

// Coda al primo ciclo della fase: {gruppi: [[id,…],…], corrente, dal, base: {id: temp alla partenza del gruppo}},
// oppure null se non serve (opzione spenta o tutte le unità spente stanno in un gruppo). `ora`: minuto assoluto (clock.minutoDi).
// In coda vanno le unità spente o non lette; prima quelle con lettura, dalla più lontana dal target; a parità l'ordine di `unita`.
function codaDifferita(fase, modo, unita, stato, ora) {
  const d = fase.differita; if (!d) return null;
  const ferme = unita.filter(u => !stato?.[u]?.acceso);
  if (ferme.length <= d.unita) return null;
  const verso = modo === RISC ? 1 : -1, t = (u) => tempDi(stato, u);
  const ord = [...ferme].sort((a, b) => (t(a) === null) - (t(b) === null) || (t(a) === null ? 0 : verso * (t(a) - t(b))));
  const gruppi = [];
  for (let k = 0; k < ord.length; k += d.unita) gruppi.push(ord.slice(k, k + d.unita));
  return { gruppi, corrente: 0, dal: ora, base: basi(gruppi[0], stato) };
}
// Gruppo (da 1) in cui l'unità aspetta, 0 se non aspetta.
const gruppoInAttesa = (coda, u) => { if (!coda) return 0; const k = coda.gruppi.findIndex((g, i) => i > coda.corrente && g.includes(u)); return k + 1; };
const inAttesa = (coda, u) => gruppoInAttesa(coda, u) > 0;
const ultimoGruppo = (coda) => !coda || coda.corrente >= coda.gruppi.length - 1;

// Cicli dopo il primo. Ritorna {coda, uscite, partito}: `uscite` sono le unità in attesa che qualcuno ha acceso (passano subito
// alla fase), `partito` = {gruppo (da 1), di, unita, motivo: 'salita'|'tempo'} se è partito un gruppo. Una stanza senza lettura
// non è «arrivata» (vale solo il timer); un'unità spenta a mano (`mano`) sì. Al più un gruppo per ciclo.
function avanzaDifferita(coda, fase, modo, stato, ora, mano = new Set()) {
  if (!coda) return { coda: null, uscite: [], partito: null };
  const c = { ...coda, base: { ...coda.base } }, uscite = [];
  c.gruppi = coda.gruppi.map((g, i) => i <= coda.corrente ? g : g.filter(u => { if (stato?.[u]?.acceso) { uscite.push(u); return false; } return true; }))
    .filter((g, i) => i <= coda.corrente || g.length);
  if (ultimoGruppo(c)) return { coda: c, uscite, partito: null };
  const arrivata = (u) => {
    if (mano.has(u)) return true;
    const t = tempDi(stato, u), b = c.base[u];
    if (t === null) return false;
    if (raggiunto(modo, t, fase.target)) return true;
    return b !== null && b !== undefined && (modo === RISC ? t >= b + DIFFERITA.salita : t <= b - DIFFERITA.salita);
  };
  const tempo = ora - c.dal >= fase.differita.minuti, salita = c.gruppi[c.corrente].every(arrivata);
  if (!tempo && !salita) return { coda: c, uscite, partito: null };
  c.corrente += 1; c.dal = ora;
  const g = c.gruppi[c.corrente]; Object.assign(c.base, basi(g, stato));
  return { coda: c, uscite, partito: { gruppo: c.corrente + 1, di: c.gruppi.length, unita: g, motivo: salita ? 'salita' : 'tempo' } };
}

// Decide setpoint e stato di UNA unità in una fase 'temp'.
// prev: stato precedente (null all'inizio della fase). ora: minuto assoluto (clock.minutoDi), serve a gradini e boost.
// Ritorna {stato:'salita'|'target'|'mant'|'gradino'|'boost', setpoint}; in mantenimento con "si spegne"
// {stato:'mant', setpoint:null, spento:true}. Gradini, boost e salita col boost tengono anche `top` (temperatura migliore
// raggiunta, la più alta in riscaldamento) e `da` (minuto in cui è stata raggiunta): la stanza è ferma se `ora - da >= fermo`.
// Il primo gradino ha `primo: true`.
function decidiUnita(fase, modo, temp, prev, ora) {
  const t = fase.target, m = mantenimento(fase), G = GRADINI, risc = modo === RISC, verso = risc ? 1 : -1;
  const boost = Number(fase.boost) || 0;
  const mant = () => m.spegni ? { stato: 'mant', setpoint: null, spento: true } : { stato: 'mant', setpoint: m.temp };
  const aGradini = fase.gradini && risc, inGradino = aGradini && prev?.stato === 'gradino';
  const traccia = prev && (prev.stato === 'gradino' || prev.stato === 'boost' || (prev.stato === 'salita' && prev.da != null));
  if (temp === null || temp === undefined) {                                   // lettura mancante: stato invariato
    if (prev?.stato === 'mant' && m) return mant();
    if (inGradino || (traccia && prev.stato !== 'gradino')) {                   // gradino o boost: stesso setpoint, il tempo da fermo corre
      const { stato, setpoint, top, da, primo } = prev;
      return { stato, setpoint, ...(top != null ? { top, da } : {}), ...(primo ? { primo } : {}) };
    }
    return { stato: prev?.stato === 'gradino' || prev?.stato === 'boost' ? 'salita' : prev?.stato || 'salita', setpoint: t };
  }
  if (m) {
    const tornato = risc ? temp <= m.ritorno : temp >= m.ritorno;
    const inMant = prev?.stato === 'mant' ? !tornato : raggiunto(modo, temp, m.target);
    if (inMant) return mant();                                                // il mantenimento vince anche sui gradini e sul boost
  }
  // Progresso della stanza: nuovo `top` se supera il migliore (verso il caldo o il freddo), altrimenti resta e il tempo corre.
  const meglio = traccia && prev.top != null && prev.da != null && (temp - prev.top) * verso <= 0
    ? { top: prev.top, da: prev.da } : { top: temp, da: ora };
  const fermo = ora - meglio.da >= G.fermo;
  if (aGradini && (!prev || inGradino)) {
    let g;
    if (!prev) g = Math.max(G.minimo, Math.ceil(temp + G.scarto - 1e-9));    // primo ciclo: almeno `scarto` sopra la stanza
    else {
      g = prev.setpoint;
      const sale = temp >= g - G.anticipo || (!prev.primo && fermo);
      if (!sale) return { stato: 'gradino', setpoint: g, ...meglio, ...(prev.primo ? { primo: true } : {}) };
      g += G.passo;
      while (temp >= g - G.anticipo && g < t) g += G.passo;                  // stanza corsa avanti: salta i gradini già raggiunti
    }
    if (g < t) return { stato: 'gradino', setpoint: g, top: temp, da: ora, ...(!prev ? { primo: true } : {}) };
    if (boost && !raggiunto(modo, temp, t)) return { stato: 'salita', setpoint: t, top: temp, da: ora };   // fine gradini: conta da qui
  }
  if (raggiunto(modo, temp, t)) return { stato: 'target', setpoint: t };   // al target il boost finisce
  if (!boost) return { stato: 'salita', setpoint: t };
  if (!traccia) return { stato: 'salita', setpoint: t, top: temp, da: ora };
  const sp = prev.stato === 'boost' ? prev.setpoint : t;
  if (fermo && (sp - t) * verso < boost) {
    const nuovo = arrotonda(Math.min(boost, (sp - t) * verso + BOOST.passo) * verso + t);
    return { stato: 'boost', setpoint: nuovo, top: temp, da: ora };
  }
  return { stato: sp === t ? 'salita' : 'boost', setpoint: sp, ...meglio };
}

// «Velocità durante il boost» (fase.boostVentola, codice ventola; assente = invariata) per UNA unità, dopo decidiUnita.
// prev: stato precedente dell'unità, d: decisione di questo ciclo, letta: velocità letta ora dall'impianto.
// - Ingresso nel boost: salva la velocità letta (`ventolaPrima`, mai ricalcolata) e scrive quella del boost
//   (`ventolaScritta`: il runner la rimette al valore di prima se il comando non è riuscito).
// - Uscita dal boost (target o mantenimento) o opzione tolta a boost in corso: rimette `ventolaPrima`.
// - Velocità cambiata a mano durante il boost (app, comando a muro, AC Smart): `ventolaMano`, nessuna scrittura di velocità
//   fino al cambio di fase (lo stato delle unità riparte vuoto). Il mantenimento che vince sul boost non tocca la velocità.
// Ritorna { ventola: codice da scrivere o undefined, campi: da tenere nello stato dell'unità, mano: true se appena cambiata a mano }.
function ventolaBoost(fase, prev, d, letta) {
  if (prev?.ventolaMano) return { campi: { ventolaMano: true } };
  const v = fase.boostVentola, eraBoost = prev?.stato === 'boost', salvata = eraBoost ? prev.ventolaPrima : undefined;
  const cambiata = salvata !== undefined && prev.ventolaScritta === prev.ventolaBoost && letta !== prev.ventolaBoost;
  if (cambiata) return { mano: true, campi: { ventolaMano: true } };
  if (d.stato === 'boost' && v !== undefined) {
    const prima = salvata !== undefined ? salvata : letta;
    if (!Object.hasOwn(VENTOLA, prima)) return { campi: {} };              // velocità di partenza sconosciuta: non si tocca
    return { ventola: v, campi: { ventolaPrima: prima, ventolaBoost: v, ventolaScritta: v } };
  }
  if (salvata !== undefined) return { ventola: salvata, campi: {} };      // fine boost (o opzione tolta): quella di prima
  return { campi: {} };
}

// Confronta stato letto e desiderato → lista comandi minimi (isteresi: nessuna scrittura se già giusto).
function comandi(unitaId, letto, voluto) {
  const out = [];
  if (voluto.modo !== undefined && letto.modo !== voluto.modo) out.push({ unita: unitaId, cosa: 'modo', da: letto.modo, a: voluto.modo });
  if (voluto.setpoint !== undefined && letto.setpoint !== voluto.setpoint) out.push({ unita: unitaId, cosa: 'setpoint', da: letto.setpoint, a: voluto.setpoint });
  if (voluto.power === 'on' && !letto.acceso) out.push({ unita: unitaId, cosa: 'power', da: 'off', a: 'on' });
  if (voluto.power === 'off' && letto.acceso) out.push({ unita: unitaId, cosa: 'power', da: 'on', a: 'off' });
  return out;
}

// Validazione di uno scenario ricevuto dall'API. Ritorna lo scenario normalizzato o lancia Error.
// `limiti`: {min,max} dei setpoint, oppure una funzione (unità dello scenario) → {min,max}.
// «Collega a fotovoltaico»: soglia 0–10 kW a passi di 0,5 (0 = sempre attiva, si salva lo stesso) e cosa fare sotto soglia.
// Assente o null = fase non collegata. Le fasi «Spegni impianto» non lo hanno (si scarta).
function validaFv(fv, i) {
  if (fv === undefined || fv === null || fv === false) return null;
  const s = Number(fv.soglia);
  if (typeof fv.soglia !== 'number' || !Number.isFinite(s) || s < 0 || s > FV.max || Math.round(s / FV.passo) * FV.passo !== s)
    throw nonValido(`Fase ${i + 1}: la soglia del fotovoltaico va da 0 a ${FV.max} kW, a passi di 0,5`);
  if (!['spegni', 'precedente'].includes(fv.sotto)) throw nonValido(`Fase ${i + 1}: scegli cosa fare quando la produzione non basta`);
  return { soglia: s, sotto: fv.sotto };
}
function valida(b, unitaNote, limiti = { min: 16, max: 26 }) {
  const nome = String(b.nome || '').trim(); if (!nome) throw nonValido('Dai un nome allo scenario');
  const modo = Number(b.modo); if (![1, 2, 3, 5].includes(modo)) throw nonValido('Scegli la modalità dello scenario: riscaldamento, raffrescamento, ventilazione o deumidificazione');
  const unita = [...new Set((b.unita || []).map(String))]; if (!unita.length) throw nonValido('Scegli almeno un\'unità');
  unita.forEach(u => { if (!unitaNote[u]) throw nonValido(`L'unità ${u} non fa parte dell'impianto: ricarica la pagina e riprova`); });
  if (!Array.isArray(b.fasi) || !b.fasi.length) throw nonValido('Aggiungi almeno una fase');
  const ora = (v, c) => { if (!/^\d\d:\d\d$/.test(v || '') || minuti(v) > 1439) throw nonValido(`Orario non valido (${c}): usa il formato ore:minuti, per esempio 07:30`); return v; };
  const lim = typeof limiti === 'function' ? limiti(unita) : limiti;
  const gradi = (x) => String(x).replace('.', ',');
  const entro = (r, perche) => (v, c) => { const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v); if (v === null || typeof v === 'boolean' || !(n >= r.min && n <= r.max)) throw nonValido(`${c[0].toUpperCase() + c.slice(1)}: ${perche} tra ${gradi(r.min)}–${gradi(r.max)} °C`); return arrotonda(n); };
  const num = entro(lim, 'la temperatura deve stare nei limiti dell\'impianto,'), soglia = entro(SOGLIA, 'la soglia deve stare');
  if (b.fasi[0].tipo === 'off') throw nonValido('La prima fase non può essere solo «Spegni impianto»');
  const fisso = TIPO_MODO[modo];                           // scenario Vent./Deum.: le fasi sono solo vent, deum o off (di default il tipo dello scenario)
  const fasi = b.fasi.map((f, i) => {
    if (f.tipo === 'off') { if (i !== b.fasi.length - 1) throw nonValido('«Spegni impianto» può essere solo l\'ultima fase'); return { tipo: 'off', ...(i === 0 ? { inizio: ora(f.inizio, 'inizio') } : {}) }; }
    if (fisso || f.tipo === 'vent' || f.tipo === 'deum') {      // ventilazione / deumidificazione: nessuna temperatura
      const v = { tipo: f.tipo === 'vent' || f.tipo === 'deum' ? f.tipo : fisso, nome: String(f.nome || `Fase ${i + 1}`), fino: ora(f.fino, `fase ${i + 1}`) };
      if (i === 0) v.inizio = ora(f.inizio, 'inizio');
      const fv = validaFv(f.fv, i); if (fv) v.fv = fv;
      return v;
    }
    const o = { tipo: 'temp', nome: String(f.nome || `Fase ${i + 1}`), fino: ora(f.fino, `fase ${i + 1}`), target: num(f.target, `fase ${i + 1}`) };
    if (i === 0) o.inizio = ora(f.inizio, 'inizio');
    if (f.oscillazione !== undefined && f.oscillazione !== null) o.oscillazione = !!f.oscillazione;
    if (f.ventola !== undefined && f.ventola !== null) {                        // facoltativa: le fasi salvate prima non ce l'hanno
      if (!Number.isInteger(f.ventola) || !Object.hasOwn(VENTOLA, f.ventola)) throw nonValido(`Fase ${i + 1}: velocità del ventilatore non valida`);
      o.ventola = f.ventola;
    }
    if (f.gradini && modo === RISC) o.gradini = true;        // «Evita sbrinamento»: solo riscaldamento, negli altri modi si scarta
    if (f.boost !== undefined && f.boost !== null && Number(f.boost) !== 0) {           // «Consenti boost»: gradi oltre il target (0 = no)
      const b = Number(f.boost);
      if (!Number.isInteger(b) || b < 0 || b > BOOST.max) throw nonValido(`Fase ${i + 1}: il boost va da 0 a ${BOOST.max} gradi`);
      o.boost = b;
      if (f.boostVentola !== undefined && f.boostVentola !== null) {          // «Velocità durante il boost»: uguale a quella della fase = non la tocca
        if (!Number.isInteger(f.boostVentola) || !Object.hasOwn(VENTOLA, f.boostVentola)) throw nonValido(`Fase ${i + 1}: velocità durante il boost non valida`);
        if (f.boostVentola !== o.ventola) o.boostVentola = f.boostVentola;
      }
    }
    if (f.differita) {                                       // «Partenza differita»: riscaldamento e raffrescamento (le sole fasi a temperatura)
      const D = DIFFERITA, min = Number(f.differita.minuti), n = Number(f.differita.unita), max = Object.keys(unitaNote).length;
      if (!Number.isInteger(min) || min < D.min || min > D.max || min % D.passo) throw nonValido(`Fase ${i + 1}: l'intervallo della partenza differita va da ${D.min} a ${D.max} minuti, a passi di ${D.passo}`);
      if (!Number.isInteger(n) || n < 1 || n > max) throw nonValido(`Fase ${i + 1}: le unità da avviare alla volta vanno da 1 a ${max}`);
      o.differita = { minuti: min, unita: n };
    }
    if (f.mant) {
      const spegni = !!f.mant.spegni;                                                   // "si spegne": nessun setpoint di mantenimento
      // target e ritorno sono soglie (10–30 °C); temp è un setpoint (limiti dell'impianto). Il target può anche
      // stare prima della temperatura della fase (es. fase 20 °C, mantenimento da 19,5 °C).
      const m = spegni ? { target: soglia(f.mant.target, 'target mantenimento'), spegni: true, ritorno: soglia(f.mant.ritorno, 'ritorno al programma') }
        : { target: soglia(f.mant.target, 'target mantenimento'), temp: num(f.mant.temp, 'temperatura di mantenimento'), ritorno: soglia(f.mant.ritorno, 'ritorno al programma') };
      const risc = modo === RISC, oltre = (x, y) => risc ? x > y : x < y;                  // "x è più verso il caldo/freddo di y"
      if (!oltre(m.target, m.ritorno)) throw nonValido('Il ritorno al programma deve essere ' + (risc ? 'sotto' : 'sopra') + ' il target');
      if (!spegni && oltre(m.temp, m.ritorno)) throw nonValido('La temperatura di mantenimento non può essere ' + (risc ? 'sopra' : 'sotto') + ' il ritorno');
      o.mant = m;
    }
    const fv = validaFv(f.fv, i); if (fv) o.fv = fv;
    return o;
  });
  const v = { nome, modo, gruppo: b.gruppo ? String(b.gruppo) : null, unita, fasi };
  if (durata(v) > 1440) throw nonValido('Le fasi superano le 24 ore: la giornata si ripete, quindi l\'ultima fase deve finire entro l\'inizio della prima');
  return v;
}

module.exports = { FV, decidiFv, mantenimento, GRADINI, BOOST, ventolaBoost, DIFFERITA, codaDifferita, avanzaDifferita, inAttesa, gruppoInAttesa, ultimoGruppo, MODO_FASE, TIPO_MODO, RISC, SOGLIA, limitiDi, minuti, hhmm, arrotonda, limita, confini, faseCiclica, minutoInFase, durata, unitaComuni, decidiUnita, comandi, valida, raggiunto };
