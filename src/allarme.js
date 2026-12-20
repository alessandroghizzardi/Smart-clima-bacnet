// Allarme (centrale Bentel Absoluta), SOLA LETTURA: ogni minuto una sessione breve (collega, legge, scollega) per
// ogni centrale salvata, una dopo l'altra, tramite centrale.js. Più centrali servono anche quando nessun codice vede
// tutto (es. un codice per area sulla stessa centrale): le letture si uniscono per numero di settore e di zona
// (engine/allarme.js → unisci). La centrale accetta una connessione alla volta: se l'app Bentel è aperta la lettura
// salta e resta l'ultimo stato noto. Un PIN rifiutato ferma solo la sua centrale finché non se ne salva uno nuovo,
// così i tentativi sbagliati non bloccano l'utente della centrale. Comandi (inserisci, disinserisci, escludi, includi):
// passano da `comanda`, che li gira a centrale.js; sulla centrale vera NON sono implementati, quindi nulla arriva alla centrale.
const cfg = require('./config');
const { db, addLog, kvGet, kvSet } = require('./db');
const centrale = require('./centrale');
const repoAmbienti = require('./repo/ambienti');
const A = require('./engine/allarme');
const { nonValido, conflitto, nonTrovato, impianto } = require('./errori');

const OGNI = 60e3, MAX_ACCESSI = 8;
const K = { attiva: 'allarme.attiva', accessi: 'allarme.accessi', letture: 'allarme.letture', nomi: 'allarme.nomi', ultimo: 'allarme.ultimo', dalle: 'allarme.dalle', visto: 'allarme.visto' };
const MSG = { pin: 'PIN rifiutato dalla centrale', occupata: 'la centrale è occupata (forse l\'app Bentel è aperta)', rete: 'la centrale non risponde', altro: 'lettura non riuscita' };

const q = {
  zone: db.prepare('SELECT zona, nome, ambiente_id FROM allarme_zone'),
  salva: db.prepare(`INSERT INTO allarme_zone (zona, nome, ambiente_id) VALUES (?,?,?)
    ON CONFLICT(zona) DO UPDATE SET nome=excluded.nome, ambiente_id=excluded.ambiente_id`),
};

const attiva = () => kvGet(K.attiva) === true;
const accessi = () => kvGet(K.accessi) || [];
const nomeAccesso = (a, i = accessi().findIndex(x => x.id === a.id)) => a.nome || `Centrale ${i < 0 ? accessi().length + 1 : i + 1}`;
// Esito dell'ultimo tentativo di ogni centrale (in memoria): id -> { il, ok, errore }. Al riavvio si riparte dalle letture salvate.
const tentativi = {};
let inCorso = null, timer = null;

// Stato unito di tutte le centrali: ricalcolato dopo ogni giro e quando una centrale cambia o viene tolta.
function ricalcola(ora = Date.now()) {
  const lt = kvGet(K.letture) || {}, lista = accessi();
  const { lettura, nomi } = A.unisci(lista.map(a => ({ id: a.id, ...lt[a.id] })));
  if (!lettura) { kvSet(K.ultimo, null); kvSet(K.nomi, null); kvSet(K.dalle, null); return; }
  kvSet(K.nomi, nomi);
  kvSet(K.dalle, A.aggiornaDalle(kvGet(K.dalle), lettura, ora));
  kvSet(K.ultimo, { il: Math.max(...lista.map(a => lt[a.id]?.il || 0)), lettura });
}

async function leggiUna(acc, caricaNomi) {
  let r;
  try { r = await centrale.leggi({ host: acc.host, porta: acc.porta, pin: acc.pin, nomi: caricaNomi }); }
  catch (e) { r = { ok: false, errore: 'altro', messaggio: e.message }; }
  const ora = Date.now(), prima = tentativi[acc.id], lista = accessi(), i = lista.findIndex(x => x.id === acc.id);
  if (i < 0) return;   // tolta mentre si leggeva
  const chi = `Allarme (${nomeAccesso(acc, i)})`;
  tentativi[acc.id] = { il: ora, ok: !!r.ok, errore: r.ok ? null : r.errore || 'altro' };
  if (r.ok) {
    const { nomi: n, ok, durata, ...lettura } = r; void ok; void durata;
    const lt = kvGet(K.letture) || {};
    lt[acc.id] = { il: ora, lettura, nomi: n || lt[acc.id]?.nomi || null };
    kvSet(K.letture, lt);
    lista[i] = { ...lista[i], esito: 'valida', verificata_il: ora };
    if (prima && !prima.ok) addLog('avviso', `${chi}: centrale di nuovo raggiungibile`);
  } else if (r.errore === 'pin') {
    lista[i] = { ...lista[i], esito: 'pin', verificata_il: ora };
    addLog('avviso', `${chi}: PIN rifiutato dalla centrale, letture sospese finché non si salva un PIN nuovo`);
  } else if (!prima || prima.ok) addLog('avviso', `${chi}: ${MSG[r.errore] || MSG.altro}${r.messaggio ? ` (${r.messaggio})` : ''}`);
  kvSet(K.accessi, lista);
}

// Un giro: le centrali una dopo l'altra (una connessione alla volta). `solo`: una centrale sola (appena salvata).
async function leggi({ nomi = false, solo = null } = {}) {
  while (inCorso) await inCorso.catch(() => {});
  inCorso = (async () => {
    const lt = kvGet(K.letture) || {};
    for (const a of accessi()) {
      if (solo != null ? a.id !== solo : a.esito === 'pin' || !a.pin) continue;
      await leggiUna(a, nomi || !lt[a.id]?.nomi);
    }
    ricalcola();
  })();
  try { return await inCorso; } finally { inCorso = null; }
}

const giro = () => { if (attiva() && accessi().some(a => a.esito !== 'pin')) leggi().catch(e => addLog('errore', 'Allarme: ' + e.message)); };
function avvia() { if (timer) return; giro(); timer = setInterval(giro, OGNI); timer.unref?.(); }
function ferma() { clearInterval(timer); timer = null; }

// ---- quadro per l'app (il PIN non esce mai)
function quadro() {
  const lista = accessi(), lt = kvGet(K.letture) || {}, u = kvGet(K.ultimo), ora = Date.now();
  const ambienti = repoAmbienti.elenco().map(a => ({ id: a.id, nome: a.nome }));
  const conf = Object.fromEntries(q.zone.all().map(z => [z.zona, z]));
  // Una centrale è aggiornata se l'ultimo tentativo è andato bene, oppure (appena riavviato) se la sua lettura salvata è recente.
  const aggiornata = (a) => (tentativi[a.id] ? tentativi[a.id].ok : !!lt[a.id] && ora - lt[a.id].il < A.DATO_VECCHIO_MS);
  const qd = A.quadro({ lettura: A.conProva(u?.lettura, centrale.prova), dalle: kvGet(K.dalle) || {}, nomi: kvGet(K.nomi), conf, ambienti, visto: kvGet(K.visto),
    vecchi: lista.filter(a => !aggiornata(a)).map(a => a.id) });
  // Tentativo complessivo: va bene se tutte le centrali sono andate bene; altrimenti il primo errore.
  const tt = lista.map(a => tentativi[a.id]).filter(Boolean), male = tt.find(t => !t.ok);
  return {
    // comandi: «mock» (centrale simulata) o «prova» (centrale vera, comandi finti: cambia solo quello che mostra l'app).
    attiva: attiva(), simulata: cfg.mock, comandi: cfg.mock ? 'mock' : 'prova', letta_il: u?.il || null, inLettura: !!inCorso,
    tentativo: tt.length ? { il: Math.max(...tt.map(t => t.il)), ok: !male, errore: male?.errore || null } : null,
    accesso: { configurato: lista.length > 0, esito: lista.length && lista.every(a => a.esito === 'pin') ? 'pin' : null },
    accessi: lista.map((a, i) => ({ id: a.id, nome: nomeAccesso(a, i), nomeScelto: a.nome || null, host: a.host, porta: a.porta,
      esito: a.esito || null, verificata_il: a.verificata_il || null, letta_il: lt[a.id]?.il || null, aggiornata: aggiornata(a),
      tentativo: tentativi[a.id] || null, settori: Object.keys(lt[a.id]?.lettura?.settori || {}).length })),
    riassunto: A.riassunto(qd, lista.some(aggiornata)),
    ...(qd || { settori: [], zone: [], problemi: [], memoria: { zone: [], daVedere: false }, senzaNome: 0, totaleZone: 0, centrale: {} }),
  };
}
// Zone per la Configurazione: tutte, anche quelle a riposo senza nome.
function zoneConf() {
  const u = kvGet(K.ultimo), nomi = kvGet(K.nomi), conf = Object.fromEntries(q.zone.all().map(z => [z.zona, z]));
  const ns = new Set([...Object.keys(u?.lettura?.zone || {}), ...Object.keys(nomi?.zone || {}), ...Object.keys(conf)].map(Number));
  return [...ns].sort((a, b) => a - b).map(n => ({ n, nome: conf[n]?.nome || null, nomeCentrale: nomi?.zone?.[n] || null, ambiente_id: conf[n]?.ambiente_id ?? null }));
}

// ---- impostazioni (solo PIN principale)
function imposta(body) {
  if (typeof body?.attiva !== 'boolean') throw nonValido('Valore non valido: ricarica la pagina e riprova');
  kvSet(K.attiva, body.attiva);
  addLog('impostazioni', `Allarme: integrazione ${body.attiva ? 'attivata' : 'spenta'}`);
  if (body.attiva) avvia(); else ferma();
  return quadro();
}
// Aggiunge (senza id) o cambia una centrale e la legge subito, con i nomi. Il PIN vuoto tiene quello salvato.
async function salvaAccesso(body) {
  const lista = accessi(), id = body?.id == null || body.id === '' ? null : Number(body.id);
  const prec = id == null ? null : lista.find(a => a.id === id);
  if (id != null && !prec) throw nonTrovato('Centrale non trovata: ricarica la pagina');
  if (!prec && lista.length >= MAX_ACCESSI) throw nonValido(`Si possono aggiungere al massimo ${MAX_ACCESSI} centrali`);
  const acc = A.validaAccesso(body, prec);
  if (lista.some(a => a.id !== id && a.host === acc.host && a.porta === acc.porta && a.pin === acc.pin)) throw nonValido('Questa centrale con questo PIN è già nell\'elenco');
  const cambia = !prec || prec.host !== acc.host || prec.porta !== acc.porta || prec.pin !== acc.pin;
  if (prec && !cambia && prec.esito === 'pin') throw nonValido('Questo PIN è già stato rifiutato: controlla le cifre');
  const nuova = { id: prec?.id ?? Math.max(0, ...lista.map(a => a.id)) + 1, ...acc,
    esito: cambia ? null : prec.esito || null, verificata_il: cambia ? null : prec.verificata_il || null };
  kvSet(K.accessi, prec ? lista.map(a => (a.id === id ? nuova : a)) : [...lista, nuova]);
  if (prec && prec.host !== acc.host) { const lt = kvGet(K.letture) || {}; delete lt[id]; kvSet(K.letture, lt); }   // altra centrale: si riparte da zero
  addLog('impostazioni', `Allarme: ${prec ? 'dati salvati di' : 'aggiunta'} «${nomeAccesso(nuova)}»`);
  if (cambia) { delete tentativi[nuova.id]; await leggi({ nomi: true, solo: nuova.id }); } else ricalcola();
  if (attiva()) avvia();
  return quadro();
}
async function eliminaAccesso(idTesto) {
  const id = Number(idTesto);
  while (inCorso) await inCorso.catch(() => {});   // non togliere una centrale a metà giro
  const lista = accessi(), i = lista.findIndex(x => x.id === id);
  if (i < 0) throw nonTrovato('Centrale non trovata: ricarica la pagina');
  kvSet(K.accessi, lista.filter(x => x.id !== id));
  const lt = kvGet(K.letture) || {}; delete lt[id]; kvSet(K.letture, lt);
  delete tentativi[id];
  addLog('impostazioni', `Allarme: tolta «${nomeAccesso(lista[i], i)}»`);
  ricalcola();
  return quadro();
}
// «Verifica» / «Riprova adesso»: una lettura subito di tutte le centrali (con i nomi se richiesto). Mai con un PIN già rifiutato.
async function rileggi(body) {
  const lista = accessi();
  if (!lista.length) throw conflitto('Prima inserisci indirizzo e PIN della centrale in Sistema → Integrazione allarme');
  if (lista.every(a => a.esito === 'pin')) throw conflitto('Il PIN salvato è stato rifiutato: inseriscine uno nuovo prima di riprovare');
  await leggi({ nomi: body?.nomi === true });
  return quadro();
}
function salvaZona(n, body) {
  const z = Number(n);
  if (!Number.isInteger(z) || z < 1 || z > 512) throw nonValido('Zona non valida: ricarica la pagina e riprova');
  const v = A.validaZona(body, repoAmbienti.elenco());
  q.salva.run(z, v.nome, v.ambiente_id);
  return { zone: zoneConf() };
}
// ---- comandi: la centrale giusta è quella che legge il settore (o il settore della zona). Si controlla lo stato attuale,
// si manda il comando tramite centrale.js e si rilegge subito quella centrale. Sulla centrale vera i comandi sono finti
// (centrale-reale.js): nessuna connessione, cambia solo lo stato di prova mostrato dall'app, e non si rilegge.
const COMANDI = {
  inserisci: { cosa: 'settore', ok: (s) => !s.inserito && s.pronto, no: 'Il settore non si può inserire adesso: è già inserito o ha zone aperte', fatto: 'inserito' },
  disinserisci: { cosa: 'settore', ok: (s) => s.inserito, no: 'Il settore è già disinserito', fatto: 'disinserito' },
  escludi: { cosa: 'zona', ok: (z, s) => z.stato === 'aperta' && !s.inserito, no: 'Si può escludere solo una zona aperta, a settore disinserito', fatto: 'esclusa' },
  includi: { cosa: 'zona', ok: (z, s) => z.stato === 'esclusa' && !s.inserito, no: 'Si può includere solo una zona esclusa, a settore disinserito', fatto: 'inclusa' },
};
async function comanda(tipo, body) {
  const c = COMANDI[tipo];
  if (!c) throw nonValido('Comando non valido: ricarica la pagina e riprova');
  const n = Number(body?.[c.cosa]);
  if (!Number.isInteger(n) || n < 1 || n > 512) throw nonValido(`${c.cosa === 'zona' ? 'Zona' : 'Settore'} non valido: ricarica la pagina e riprova`);
  const qd = quadro();
  const z = c.cosa === 'zona' ? qd.zone.find(x => x.n === n) : null;
  const s = qd.settori.find(x => x.n === (z ? z.settore : n));
  if ((c.cosa === 'zona' && !z) || !s) throw nonTrovato('Settore o zona non trovati: ricarica la pagina');
  if (s.vecchio) throw conflitto('Lo stato di questo settore non è aggiornato: aspetta la prossima lettura e riprova');
  if (!c.ok(z || s, s)) throw conflitto(c.no);
  const lt = kvGet(K.letture) || {};
  const acc = accessi().find(a => a.esito !== 'pin' && lt[a.id]?.lettura?.settori?.[s.n]);
  if (!acc) throw conflitto('Nessuna centrale salvata vede questo settore');
  while (inCorso) await inCorso.catch(() => {});   // una connessione alla volta
  let r;
  try { r = await centrale[tipo]({ host: acc.host, porta: acc.porta, pin: acc.pin }, { settore: s.n, zona: z?.n }); }
  catch (e) { r = { ok: false, errore: 'altro', messaggio: e.message }; }
  const chi = z ? `zona «${z.nome}»` : `settore «${s.nome}»`;
  if (r.errore === 'non_implementato') throw conflitto('Comando non ancora attivo: nessun comando inviato alla centrale');
  if (!r.ok) throw impianto(`Comando non riuscito: ${MSG[r.errore] || MSG.altro}`);
  addLog('comando', `Allarme: ${chi} ${c.fatto}${r.prova ? ' per prova (nessun comando inviato alla centrale)' : cfg.mock ? ' (centrale simulata)' : ''}`);
  if (!r.prova) await leggi({ solo: acc.id });
  return quadro();
}
function segnaVisto() { kvSet(K.visto, Date.now()); return quadro(); }

if (attiva()) setImmediate(avvia);
module.exports = { quadro, zoneConf, imposta, salvaAccesso, eliminaAccesso, rileggi, salvaZona, segnaVisto, comanda, avvia, ferma, attiva };
