// Allarme (centrale Bentel Absoluta, SOLA LETTURA): logica pura. Nessun accesso a rete, database o orologio.
// `lettura` è quello che restituisce il lettore (allarme/leggi.py o la centrale simulata):
//   { modello, firmware, settori: { "1": {armed, stay, away, night, exit_delay, entry_delay, ready, alarm, alarm_in_memory, …} },
//     zone: { "1": {open, tamper, fault, low_battery, alarm, alarm_in_memory, bypassed} }, settori_zone: { "1": [1, 2] }, problemi: ["…"] }
const { nonValido } = require('../errori');

const DATO_VECCHIO_MS = 5 * 60e3;   // oltre questo l'ultimo stato letto non è più «adesso»

// Stato principale di una zona: conta il più grave quando ce n'è più di uno.
function statoZona(z) {
  if (z.alarm) return 'allarme';
  if (z.tamper) return 'manomessa';
  if (z.fault) return 'guasto';
  if (z.bypassed) return 'esclusa';   // esclusa vince su aperta: non blocca l'inserimento e si può solo includere
  if (z.open) return 'aperta';
  if (z.low_battery) return 'batteria';
  if (z.alarm_in_memory) return 'memoria';
  return 'chiusa';
}
const modoSettore = (s) => (!s.armed ? null : s.away ? 'totale' : s.stay ? 'parziale' : s.night ? 'notte' : 'inserito');

// Condizioni «attive» di una lettura, con chiave stabile: servono a sapere da quando ognuna è vera («dalle 18:42»).
function condizioni(l) {
  const k = [];
  for (const [n, s] of Object.entries(l.settori || {})) {
    if (s.armed) k.push(`s${n}.inserito`);
    if (s.alarm) k.push(`s${n}.allarme`);
    if (s.alarm_in_memory) k.push(`s${n}.memoria`);
    if (!s.armed && s.ready === false) k.push(`s${n}.nonpronto`);
  }
  for (const [n, z] of Object.entries(l.zone || {})) { const st = statoZona(z); if (st !== 'chiusa') k.push(`z${n}.${st}`); if (z.alarm_in_memory && st !== 'memoria') k.push(`z${n}.memoria`); }
  for (const p of l.problemi || []) k.push(`p.${p}`);
  return k;
}
// Da quando è vera ogni condizione. Alla prima lettura in assoluto non si sa: `null` (l'app non mostra l'ora).
function aggiornaDalle(prec, lettura, ora) {
  const primo = !prec, r = {};
  for (const k of condizioni(lettura)) r[k] = primo ? null : (k in prec ? prec[k] : ora);
  return r;
}

// Stato di prova dei comandi finti sopra una lettura vera (non la cambia): settori inseriti/disinseriti e zone escluse/incluse,
// segnati `prova`. Il «pronto» di un settore si ricalcola solo se una sua zona è stata esclusa o inclusa per prova.
function conProva(lettura, prova) {
  if (!lettura || !prova) return lettura;
  const ps = Object.entries(prova.settori || {}), pz = Object.entries(prova.zone || {});
  if (!ps.length && !pz.length) return lettura;
  const l = { ...lettura, zone: { ...lettura.zone }, settori: { ...lettura.settori } };
  for (const [n, v] of pz) if (l.zone[n]) l.zone[n] = { ...l.zone[n], bypassed: v, prova: true };
  for (const [n, zz] of Object.entries(l.settori_zone || {})) {
    if (!l.settori[n] || !zz.some(z => prova.zone?.[z] != null)) continue;
    const ignote = zz.some(z => !l.zone[z]), aperte = zz.some(z => l.zone[z]?.open && !l.zone[z].bypassed);
    l.settori[n] = { ...l.settori[n], ready: aperte ? false : ignote ? l.settori[n].ready : true };
  }
  for (const [n, v] of ps) if (l.settori[n]) l.settori[n] = { ...l.settori[n], armed: v, away: v, stay: false, night: false, prova: true };
  return l;
}

const nomeZona = (n, conf, nomi) => conf[n]?.nome || nomi?.zone?.[n] || `Zona ${n}`;
const nomeSettore = (n, nomi) => nomi?.settori?.[n] || `Settore ${n}`;

// Quadro per l'app. `conf`: { [zona]: { nome, ambiente_id } } dalla Configurazione; `ambienti`: [{ id, nome }].
// `visto`: quando l'utente ha segnato come visto l'allarme in memoria (cancella l'avviso solo nell'app).
// `vecchi`: accessi senza una lettura recente: i loro settori restano visibili ma in grigio.
function quadro({ lettura, dalle = {}, nomi, conf = {}, ambienti = [], visto = null, vecchi = [] }) {
  if (!lettura) return null;
  const stanza = (id) => ambienti.find(a => String(a.id) === String(id))?.nome || null;
  const settoreDi = {};
  for (const [s, zz] of Object.entries(lettura.settori_zone || {})) for (const z of zz) settoreDi[z] ??= Number(s);
  // Zone che la centrale conosce (nei settori o con un nome) ma di cui non manda lo stato: sull'Absoluta il modulo di
  // rete lo manda solo per le zone 1–16. Si mostrano lo stesso, con stato «senza_stato».
  const conosciute = new Set([...Object.keys(lettura.zone || {}), ...Object.keys(settoreDi), ...Object.keys(nomi?.zone || {})]);
  const zone = [...conosciute].map(n => {
    const z = lettura.zone?.[n], st = z ? statoZona(z) : 'senza_stato', id = conf[n]?.ambiente_id ?? null;
    return { n: Number(n), nome: nomeZona(n, conf, nomi), nomeCentrale: nomi?.zone?.[n] || null, settore: settoreDi[n] ?? null,
      ambiente_id: id, stanza: stanza(id), stato: st, dalle: dalle[`z${n}.${st}`] ?? null,
      memoria: !!z?.alarm_in_memory, memoriaDalle: dalle[`z${n}.memoria`] ?? null, prova: !!z?.prova,
      senzaNome: !conf[n]?.nome && !nomi?.zone?.[n] };
  }).sort((a, b) => a.n - b.n);
  // Ingressi senza nome e a riposo: non usati, non si mostrano (solo il conteggio).
  const usate = zone.filter(z => !(z.senzaNome && ['chiusa', 'senza_stato'].includes(z.stato)));
  const settori = Object.entries(lettura.settori || {}).map(([n, s]) => {
    const mie = usate.filter(z => z.settore === Number(n)), senzaStato = mie.filter(z => z.stato === 'senza_stato').length;
    // Non pronto e nessuna zona nota che lo spieghi: è aperta una di quelle senza stato (non si sa quale).
    const spiegato = mie.some(z => !['chiusa', 'senza_stato', 'memoria', 'esclusa'].includes(z.stato));
    return { n: Number(n), nome: nomeSettore(n, nomi), modo: modoSettore(s), inserito: !!s.armed, prova: !!s.prova, dalle: dalle[`s${n}.inserito`] ?? null,
      uscita: !!s.exit_delay, ingresso: !!s.entry_delay, pronto: !!s.ready, allarme: !!s.alarm || !!s.fire_alarm, incendio: !!s.fire_alarm,
      allarmeDalle: dalle[`s${n}.allarme`] ?? null, memoria: !!s.alarm_in_memory, vecchio: vecchi.includes(lettura.settori_da?.[n]),
      zoneAllarme: mie.filter(z => z.stato === 'allarme').map(z => ({ nome: z.nome, dalle: z.dalle })),
      aperte: mie.filter(z => z.stato === 'aperta').length, chiuse: mie.filter(z => z.stato === 'chiusa').length,
      senzaStato, apertaSenzaStato: !s.armed && s.ready === false && senzaStato > 0 && !spiegato, nonProntoDalle: dalle[`s${n}.nonpronto`] ?? null };
  }).sort((a, b) => a.n - b.n);
  const inMemoria = usate.filter(z => z.memoria);
  const memDalle = inMemoria.map(z => z.memoriaDalle).filter(Boolean);
  const ultimaMem = memDalle.length ? Math.max(...memDalle) : null;
  const memoria = { zone: inMemoria.map(z => ({ n: z.n, nome: z.nome, dalle: z.memoriaDalle, settore: z.settore })),
    dalle: ultimaMem, daVedere: (inMemoria.length > 0 || settori.some(s => s.memoria)) && !(visto && (ultimaMem == null || ultimaMem <= visto)) };
  return {
    centrale: { modello: lettura.modello || null, firmware: lettura.firmware || null },
    settori, zone: usate, senzaNome: zone.length - usate.length, totaleZone: zone.length,
    problemi: (lettura.problemi || []).map(p => ({ testo: p, dalle: dalle[`p.${p}`] ?? null })),
    memoria,
  };
}

// Riassunto di una riga per la Home e per la testata: il caso più importante vince.
function riassunto(q, raggiungibile) {
  if (!q) return { livello: raggiungibile ? 'attesa' : 'non_raggiungibile' };
  const inCorso = q.settori.filter(s => s.allarme), ins = q.settori.filter(s => s.inserito);
  const aperte = q.zone.filter(z => z.stato === 'aperta').length;
  const attenzione = q.zone.filter(z => ['manomessa', 'guasto', 'batteria'].includes(z.stato)).length + q.problemi.length;
  const nonPronti = q.settori.filter(s => s.apertaSenzaStato && !s.vecchio).map(s => s.nome);
  const base = { aperte, nonPronti, attenzione, inseriti: ins.length, settori: q.settori.length };
  if (!raggiungibile) return { livello: 'non_raggiungibile', ...base };
  if (inCorso.length) return { livello: 'in_corso', ...base, settore: inCorso[0].nome, dalle: inCorso[0].allarmeDalle, incendio: inCorso.some(s => s.incendio) };
  if (ins.length) return { livello: 'inserito', ...base, tutti: ins.length === q.settori.length, nomi: ins.map(s => s.nome), dalle: Math.min(...ins.map(s => s.dalle ?? Infinity)) };
  if (q.memoria.daVedere) return { livello: 'memoria', ...base };
  return { livello: aperte || nonPronti.length ? 'aperte' : 'chiuso', ...base };
}

// Più accessi (es. due codici utente, uno per area): ogni codice riceve lo stato dei suoi settori e i nomi delle sue
// zone. Si uniscono per numero: settori, zone, nomi e problemi di tutti. `parti`: [{ id, lettura, nomi }], nell'ordine
// degli accessi (a parità di numero vince il primo). `settori_da` dice da quale accesso arriva ogni settore.
function unisci(parti) {
  const ok = parti.filter(p => p?.lettura);
  if (!ok.length) return { lettura: null, nomi: null };
  const l = { modello: null, firmware: null, settori: {}, zone: {}, settori_zone: {}, problemi: [], settori_da: {} }, nomi = { zone: {}, settori: {} };
  for (const { id, lettura: x, nomi: n } of ok) {
    l.modello ??= x.modello || null; l.firmware ??= x.firmware || null;
    for (const [k, v] of Object.entries(x.settori || {})) if (!(k in l.settori)) { l.settori[k] = v; l.settori_da[k] = id; }
    for (const [k, v] of Object.entries(x.zone || {})) l.zone[k] ??= v;
    for (const [k, zz] of Object.entries(x.settori_zone || {})) l.settori_zone[k] = [...new Set([...(l.settori_zone[k] || []), ...zz])].sort((a, b) => a - b);
    l.problemi.push(...(x.problemi || []));
    for (const t of ['zone', 'settori']) for (const [k, v] of Object.entries(n?.[t] || {})) if (v) nomi[t][k] ??= v;
  }
  l.problemi = [...new Set(l.problemi)].sort();
  return { lettura: l, nomi };
}

// ---- validazione
function validaAccesso(b, prec) {
  const nome = String(b?.nome ?? '').trim().replace(/\s+/g, ' ');
  if (nome.length > 30) throw nonValido('Nome troppo lungo: massimo 30 caratteri');
  const host = String(b?.host ?? '').trim();
  if (!host) throw nonValido('Scrivi l\'indirizzo della centrale (quello del modulo di rete, ad esempio 192.168.1.50)');
  if (host.length > 100 || !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(host)) throw nonValido('Indirizzo della centrale non valido: scrivi solo l\'indirizzo IP o il nome, senza http e senza porta');
  const porta = b?.porta == null || b.porta === '' ? 3064 : Number(b.porta);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) throw nonValido('Porta non valida: di solito è 3064');
  const pin = String(b?.pin ?? '').trim();
  if (!pin && !prec?.pin) throw nonValido('Scrivi il PIN utente della centrale');
  if (pin && !/^\d{4,6}$/.test(pin)) throw nonValido('Il PIN della centrale è fatto di 4–6 cifre');
  return { nome: nome || null, host, porta, pin: pin || prec.pin };
}
function validaZona(b, ambienti) {
  const nome = b?.nome == null ? null : String(b.nome).trim().replace(/\s+/g, ' ');
  if (nome && nome.length > 40) throw nonValido('Nome troppo lungo: massimo 40 caratteri');
  const id = b?.ambiente_id == null || b.ambiente_id === '' ? null : String(b.ambiente_id);
  if (id != null && !ambienti.some(a => String(a.id) === id)) throw nonValido('Stanza non trovata: ricarica la pagina e riprova');
  return { nome: nome || null, ambiente_id: id == null ? null : Number(id) };
}

module.exports = { conProva, statoZona, modoSettore, condizioni, aggiornaDalle, quadro, unisci, riassunto, validaAccesso, validaZona, DATO_VECCHIO_MS };
