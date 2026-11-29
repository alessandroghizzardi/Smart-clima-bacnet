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

// Decide setpoint e stato di UNA unità in una fase 'temp'.
// prev: stato precedente {stato:'salita'|'target'|'mant'} (per isteresi). Ritorna {stato, setpoint} e, se in mantenimento
// con "si spegne", {stato:'mant', setpoint:null, spento:true}.
function decidiUnita(fase, modo, temp, prev) {
  const t = fase.target, m = mantenimento(fase);
  const mant = () => m.spegni ? { stato: 'mant', setpoint: null, spento: true } : { stato: 'mant', setpoint: m.temp };
  if (temp === null || temp === undefined) return prev?.stato === 'mant' && m ? mant() : { stato: prev?.stato || 'salita', setpoint: t };   // lettura mancante: stato invariato
  if (m) {
    const tornato = modo === RISC ? temp <= m.ritorno : temp >= m.ritorno;
    const inMant = prev?.stato === 'mant' ? !tornato : raggiunto(modo, temp, m.target);
    if (inMant) return mant();
  }
  return { stato: raggiunto(modo, temp, t) ? 'target' : 'salita', setpoint: t };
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
function valida(b, unitaNote, lim = { min: 16, max: 26 }) {
  const nome = String(b.nome || '').trim(); if (!nome) throw nonValido('Dai un nome allo scenario');
  const modo = Number(b.modo); if (![1, 2, 3, 5].includes(modo)) throw nonValido('Scegli la modalità dello scenario: riscaldamento, raffrescamento, ventilazione o deumidificazione');
  const unita = [...new Set((b.unita || []).map(String))]; if (!unita.length) throw nonValido('Scegli almeno un\'unità');
  unita.forEach(u => { if (!unitaNote[u]) throw nonValido(`L'unità ${u} non fa parte dell'impianto: ricarica la pagina e riprova`); });
  if (!Array.isArray(b.fasi) || !b.fasi.length) throw nonValido('Aggiungi almeno una fase');
  const ora = (v, c) => { if (!/^\d\d:\d\d$/.test(v || '') || minuti(v) > 1439) throw nonValido(`Orario non valido (${c}): usa il formato ore:minuti, per esempio 07:30`); return v; };
  const num = (v, c) => { const n = Number(v); if (!(n >= lim.min && n <= lim.max)) throw nonValido(`${c[0].toUpperCase() + c.slice(1)}: la temperatura deve stare tra ${lim.min}–${lim.max} °C`); return arrotonda(n); };
  if (b.fasi[0].tipo === 'off') throw nonValido('La prima fase non può essere solo «Spegni impianto»');
  const fisso = TIPO_MODO[modo];                           // scenario Vent./Deum.: le fasi sono solo vent, deum o off (di default il tipo dello scenario)
  const fasi = b.fasi.map((f, i) => {
    if (f.tipo === 'off') { if (i !== b.fasi.length - 1) throw nonValido('«Spegni impianto» può essere solo l\'ultima fase'); return { tipo: 'off', ...(i === 0 ? { inizio: ora(f.inizio, 'inizio') } : {}) }; }
    if (fisso || f.tipo === 'vent' || f.tipo === 'deum') {      // ventilazione / deumidificazione: nessuna temperatura
      const v = { tipo: f.tipo === 'vent' || f.tipo === 'deum' ? f.tipo : fisso, nome: String(f.nome || `Fase ${i + 1}`), fino: ora(f.fino, `fase ${i + 1}`) };
      if (i === 0) v.inizio = ora(f.inizio, 'inizio');
      return v;
    }
    const o = { tipo: 'temp', nome: String(f.nome || `Fase ${i + 1}`), fino: ora(f.fino, `fase ${i + 1}`), target: num(f.target, `fase ${i + 1}`) };
    if (i === 0) o.inizio = ora(f.inizio, 'inizio');
    if (f.oscillazione !== undefined && f.oscillazione !== null) o.oscillazione = !!f.oscillazione;
    if (f.ventola !== undefined && f.ventola !== null) {                        // facoltativa: le fasi salvate prima non ce l'hanno
      if (!Number.isInteger(f.ventola) || !Object.hasOwn(VENTOLA, f.ventola)) throw nonValido(`Fase ${i + 1}: velocità del ventilatore non valida`);
      o.ventola = f.ventola;
    }
    if (f.mant) {
      const spegni = !!f.mant.spegni;                                                   // "si spegne": nessun setpoint di mantenimento
      const m = spegni ? { target: num(f.mant.target, 'target mantenimento'), spegni: true, ritorno: num(f.mant.ritorno, 'ritorno al programma') }
        : { target: num(f.mant.target, 'target mantenimento'), temp: num(f.mant.temp, 'temperatura di mantenimento'), ritorno: num(f.mant.ritorno, 'ritorno al programma') };
      const risc = modo === RISC, oltre = (x, y) => risc ? x > y : x < y;                  // "x è più verso il caldo/freddo di y"
      if (oltre(o.target, m.target)) throw nonValido('Il target del mantenimento non può essere ' + (risc ? 'sotto' : 'sopra') + ' la temperatura della fase');
      if (!oltre(m.target, m.ritorno)) throw nonValido('Il ritorno al programma deve essere ' + (risc ? 'sotto' : 'sopra') + ' il target');
      if (!spegni && oltre(m.temp, m.ritorno)) throw nonValido('La temperatura di mantenimento non può essere ' + (risc ? 'sopra' : 'sotto') + ' il ritorno');
      o.mant = m;
    }
    return o;
  });
  const v = { nome, modo, gruppo: b.gruppo ? String(b.gruppo) : null, unita, fasi };
  if (durata(v) > 1440) throw nonValido('Le fasi superano le 24 ore: la giornata si ripete, quindi l\'ultima fase deve finire entro l\'inizio della prima');
  return v;
}

module.exports = { MODO_FASE, TIPO_MODO, RISC, minuti, hhmm, arrotonda, limita, confini, faseCiclica, minutoInFase, durata, unitaComuni, decidiUnita, comandi, valida, raggiunto };
