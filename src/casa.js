// Casa (Shelly): dispositivi salvati, ultimo stato letto, comandi, ricerca e chiave del cloud.
// Parla con i dispositivi solo tramite shelly.js. Legge ogni 30 s le uscite (rete locale, poi cloud) e ogni 5 minuti i sensori.
const cfg = require('./config');
const { db, tx, addLog, kvGet, kvSet } = require('./db');
const shelly = require('./shelly');
const repoAmbienti = require('./repo/ambienti');
const C = require('./engine/casa');
const { nonValido, nonTrovato, conflitto, impianto } = require('./errori');

const OGNI_USCITE = 30e3, OGNI_SENSORI = 5 * 60e3, SENSORE_CACHE = 10 * 60e3;
const K = { attiva: 'shelly.attiva', cloud: 'shelly.cloud', ricerca: 'shelly.ricerca', esterno: 'shelly.esterno' };

const q = {
  tutti: db.prepare('SELECT * FROM shelly ORDER BY trovato_il, id'),
  uno: db.prepare('SELECT * FROM shelly WHERE id=?'),
  uscite: db.prepare('SELECT dispositivo_id, canale, nome, tipo, mai_spegnere, nascosta FROM shelly_uscite ORDER BY canale'),
  ins: db.prepare('INSERT INTO shelly (id, modello, tipo, ip, mac, fw, solo_cloud, trovato_il, visto_il) VALUES (?,?,?,?,?,?,?,?,?)'),
  vista: db.prepare('UPDATE shelly SET modello=?, ip=?, mac=COALESCE(?, mac), fw=COALESCE(?, fw), solo_cloud=?, visto_il=? WHERE id=?'),
  insU: db.prepare('INSERT OR IGNORE INTO shelly_uscite (dispositivo_id, canale, tipo) VALUES (?,?,?)'),
  nome: db.prepare('UPDATE shelly SET nome=?, ambiente_id=? WHERE id=?'),
  uscita: db.prepare('UPDATE shelly_uscite SET nome=?, tipo=?, mai_spegnere=?, nascosta=? WHERE dispositivo_id=? AND canale=?'),
  del: db.prepare('DELETE FROM shelly WHERE id=?'),
  delU: db.prepare('DELETE FROM shelly_uscite WHERE dispositivo_id=?'),
  delC: db.prepare('DELETE FROM shelly_consumi WHERE dispositivo_id=?'),
  consumo: db.prepare(`INSERT INTO shelly_consumi (dispositivo_id, canale, giorno, wh_inizio, wh_ultimo) VALUES (?,?,?,?,?)
    ON CONFLICT(dispositivo_id, canale, giorno) DO UPDATE SET wh_ultimo=excluded.wh_ultimo`),
  consumoOggi: db.prepare('SELECT wh_inizio, wh_ultimo FROM shelly_consumi WHERE dispositivo_id=? AND canale=? AND giorno=?'),
};

const attiva = () => kvGet(K.attiva) === true;
const accesso = () => { const c = kvGet(K.cloud); return c?.chiave && c.esito !== 'rifiutata' ? { chiave: c.chiave, server: c.server } : null; };
const oggi = () => new Date().toLocaleDateString('sv-SE', { timeZone: cfg.timezone });

// ---- dispositivi salvati
function dispositivi() {
  const per = {}; for (const u of q.uscite.all()) (per[u.dispositivo_id] ||= []).push(u);
  const r = kvGet(K.ricerca);
  return q.tutti.all().map(d => ({ ...d, solo_cloud: !!d.solo_cloud, uscite: per[d.id] || [], assente: !!(r?.fine && d.visto_il < r.il) }));
}
const trova = (id) => { const d = dispositivi().find(x => x.id === id); if (!d) throw nonTrovato('Dispositivo non trovato: forse è stato eliminato. Ricarica la pagina'); return d; };

// ---- stato in memoria (ultima lettura di ogni dispositivo) ed esito degli ultimi comandi
const stati = {}, comandi = {}, sensoreCache = {};
let aggiornato = null, timerU = null, timerS = null, inLettura = false;

function salvaLettura(d, s) {
  const giorno = oggi();
  for (const [n, c] of Object.entries(s.canali || {})) {
    if (typeof c.wh !== 'number') continue;
    q.consumo.run(d.id, Number(n), giorno, c.wh, c.wh);
    c.kwhOggi = C.kwhOggi(q.consumoOggi.get(d.id, Number(n), giorno));
  }
  stati[d.id] = { ...stati[d.id], ...s, raggiungibile: true, letto_il: Date.now() };
}
async function leggiUno(d, acc = accesso()) {
  try { salvaLettura(d, await shelly.leggi(d, acc)); }
  catch (e) { stati[d.id] = { ...stati[d.id], raggiungibile: false, erroreLocale: e.erroreLocale || null, via: null }; }
  return stati[d.id];
}
async function leggiUscite() {
  if (inLettura || !attiva()) return; inLettura = true;
  try {
    const acc = accesso();
    // Una lettura per tutti (dal cloud: una richiesta ogni 10 dispositivi), poi lo stato di ciascuno.
    const elenco = dispositivi().filter(d => d.tipo !== 'temperatura' && !d.assente), letti = await shelly.leggiMolti(elenco, acc);
    for (const d of elenco) {
      const r = letti[d.id];
      if (r && !r.errore) salvaLettura(d, r);
      else stati[d.id] = { ...stati[d.id], raggiungibile: false, erroreLocale: r?.errore?.erroreLocale || null, via: null };
    }
    aggiornato = Date.now();
  } finally { inLettura = false; }
}
async function leggiSensori() {
  const acc = accesso();
  if (!attiva() || !acc) return;
  const elenco = dispositivi().filter(d => d.tipo === 'temperatura');
  if (!elenco.length) return;
  try {
    const tutti = await shelly.sensori(acc);
    for (const d of elenco) {
      if (tutti[d.id]) stati[d.id] = { ...stati[d.id], ...tutti[d.id], raggiungibile: true, letto_il: Date.now() };
      else stati[d.id] = { ...stati[d.id], raggiungibile: false };
    }
  } catch { for (const d of elenco) stati[d.id] = { ...stati[d.id], raggiungibile: false }; }
}
function avvia() {
  if (timerU) return;
  const giro = () => { leggiUscite().catch(e => addLog('errore', 'Casa: lettura non riuscita: ' + e.message)); };
  const giroS = () => { leggiSensori().catch(() => {}); };
  giro(); giroS();
  timerU = setInterval(giro, OGNI_USCITE); timerU.unref?.();
  timerS = setInterval(giroS, OGNI_SENSORI); timerS.unref?.();
}
function ferma() { clearInterval(timerU); clearInterval(timerS); timerU = timerS = null; }

// ---- quadro per l'app: Casa (uscite, sensori, riepilogo) e Configurazione (tutti i dispositivi)
function quadro() {
  const ambienti = repoAmbienti.elenco().map(a => ({ id: a.id, nome: a.nome }));
  const disp = dispositivi(), usc = C.uscite(disp, stati, ambienti, comandi), sens = C.sensori(disp, stati, ambienti);
  const c = kvGet(K.cloud), r = kvGet(K.ricerca);
  return {
    attiva: attiva(), aggiornato,
    cloud: c ? { configurato: true, server: c.server, finale: c.chiave.slice(-4), verificata_il: c.verificata_il, esito: c.esito } : { configurato: false },
    ricerca: { ...(r || {}), in_corso: !!ricerca },
    esterno: C.esterno(sens, kvGet(K.esterno)), ambienti, uscite: usc, sensori: sens, daControllare: C.daControllare(usc, sens), riepilogo: C.riepilogo(usc, sens),
    dispositivi: disp.map(d => ({ id: d.id, modello: d.modello, tipo: d.tipo, ip: d.ip, mac: d.mac, fw: d.fw, soloCloud: d.solo_cloud, nome: d.nome,
      ambiente_id: d.ambiente_id == null ? null : String(d.ambiente_id), visto_il: d.visto_il, assente: d.assente,
      uscite: d.uscite.map(u => ({ canale: u.canale, nome: u.nome, tipo: u.tipo, maiSpegnere: !!u.mai_spegnere, nascosta: !!u.nascosta })), stato: stati[d.id] || null })),
  };
}

// ---- ricerca (in sottofondo: l'app ne segue l'avanzamento con quadro().ricerca)
let ricerca = null;
function cerca() {
  if (!attiva()) throw conflitto('Attiva prima l\'integrazione Shelly in Sistema');
  if (ricerca) return kvGet(K.ricerca);
  const il = Date.now();
  kvSet(K.ricerca, { il, fine: null, trovati: 0, avanzamento: 0, precedente: kvGet(K.ricerca) });
  ricerca = shelly.cerca(accesso(), (av, n) => kvSet(K.ricerca, { ...kvGet(K.ricerca), avanzamento: av, trovati: n }))
    .then(trovati => {
      const ora = Date.now();
      tx(() => {
        for (const t of trovati) {
          if (q.uno.get(t.id)) q.vista.run(t.modello, t.ip, t.mac, t.fw, t.soloCloud ? 1 : 0, ora, t.id);
          else q.ins.run(t.id, t.modello, t.tipo, t.ip, t.mac, t.fw, t.soloCloud ? 1 : 0, ora, ora);
          for (const n of t.uscite) q.insU.run(t.id, n, t.tipo === 'luce' ? 'luce' : 'presa');
        }
      });
      for (const t of trovati) if (t.tipo === 'temperatura') stati[t.id] = { ...stati[t.id], temp: t.temp, um: t.um, bat: t.bat, misurato: t.misurato, rssi: t.rssi, raggiungibile: true, letto_il: ora };
      else salvaLettura({ id: t.id }, { canali: t.canali, rssi: t.rssi, aggiornamento: t.aggiornamento, via: t.soloCloud ? 'cloud' : 'locale' });
      kvSet(K.ricerca, { il, fine: Date.now(), trovati: trovati.length, avanzamento: 1 });
      addLog('comando', `Casa: ricerca dei dispositivi Shelly, ${trovati.length} trovati`);
    })
    .catch(e => { kvSet(K.ricerca, { ...(kvGet(K.ricerca)?.precedente || {}), errore: 'La ricerca non è riuscita: riprova' }); addLog('avviso', 'Casa: ricerca non riuscita: ' + e.message); })
    .finally(() => { ricerca = null; });
  return kvGet(K.ricerca);
}

// ---- configurazione di un dispositivo
function salva(id, body) {
  const d = trova(id), v = C.validaDispositivo(body, d, repoAmbienti.elenco());
  tx(() => { q.nome.run(v.nome, v.ambiente_id, id); for (const u of v.uscite) q.uscita.run(u.nome, u.tipo, u.mai_spegnere, u.nascosta, id, u.canale); });
  addLog('comando', `Casa: dispositivo ${d.modello} chiamato «${v.nome}»`);
}
function elimina(id) {
  const d = trova(id);
  if (!d.assente) throw conflitto('Si possono eliminare solo i dispositivi che l\'ultima ricerca non ha trovato');
  tx(() => { q.delU.run(id); q.delC.run(id); q.del.run(id); });
  delete stati[id];
  addLog('comando', `Casa: eliminato ${d.nome || d.modello}`);
}

// ---- comandi
const nomeDi = (d, canale) => d.uscite.find(u => u.canale === canale)?.nome || d.nome || d.modello;
function uscitaDi(id, canale) {
  const d = trova(id);
  if (d.tipo === 'temperatura') throw nonValido('Un sensore non si accende e non si spegne');
  if (!d.uscite.some(u => u.canale === canale)) throw nonValido('Uscita non valida: ricarica la pagina e riprova');
  return d;
}
async function comanda(d, canale, on, durata) {
  const chiave = `${d.id}:${canale}`;
  try {
    const r = await shelly.imposta(d, canale, on, durata, accesso());
    comandi[chiave] = { ok: true, il: Date.now(), on, ...r };
    const c = stati[d.id]?.canali?.[canale];
    if (c) { c.on = on; if (!on) c.watt = 0; c.timerFine = durata ? Date.now() + durata * 1000 : null; }
    leggiUno(d).catch(() => {});
    return { ok: true, ...r };
  } catch (e) {
    comandi[chiave] = { ok: false, il: Date.now(), on, durata, erroreLocale: e.erroreLocale || null };
    addLog('avviso', `Casa: comando a ${nomeDi(d, canale)} non arrivato (${e.erroreLocale ? 'rete locale: ' + e.erroreLocale + ', ' : ''}${e.senzaCloud ? 'cloud non configurato' : e.message})`);
    return { ok: false, erroreLocale: e.erroreLocale || null, senzaCloud: !!e.senzaCloud };
  }
}
async function comando(body) {
  if (!attiva()) throw conflitto('L\'integrazione Shelly è spenta: attivala in Sistema');
  const v = C.validaComando(body), d = uscitaDi(v.id, v.canale);
  const r = await comanda(d, v.canale, v.on, v.durata);
  if (!r.ok) throw impianto(`Comando non arrivato: «${nomeDi(d, v.canale)}» non risponde${r.senzaCloud ? ' in rete locale e il cloud non è configurato' : ' dal cloud'}. Riprova tra poco`, { stato: stati[d.id] || null });
  addLog('comando', `Casa: ${nomeDi(d, v.canale)} ${v.on ? 'acceso' : 'spento'}${v.durata ? ` per ${v.durata / 60} min` : ''} (${r.via})`);
  return { ...r, stato: stati[d.id] };
}
// Ripete l'ultimo comando non arrivato, oppure rilegge un dispositivo che non risponde.
async function riprova(chiave) {
  const [id, n] = String(chiave).split(':'), d = trova(id);
  const c = n != null && comandi[chiave];
  if (c && c.ok === false) return comando({ id, canale: Number(n), on: c.on, minuti: c.durata ? c.durata / 60 : undefined });
  if (d.tipo === 'temperatura') { await leggiSensori(); return { stato: stati[id] }; }
  return { stato: await leggiUno(d) };
}
async function spegniTutto(body) {
  if (!attiva()) throw conflitto('L\'integrazione Shelly è spenta: attivala in Sistema');
  const quadroOra = quadro(), solo = Array.isArray(body?.chiavi) ? body.chiavi.map(String) : null;
  const piano = C.pianoSpegni(quadroOra.uscite);
  const daSpegnere = solo ? quadroOra.uscite.filter(u => solo.includes(u.chiave)) : piano.spegni;
  const disp = dispositivi();
  const esiti = await Promise.all(daSpegnere.map(async u => {
    const r = await comanda(disp.find(d => d.id === u.id), u.canale, false, null);
    return { chiave: u.chiave, nome: u.nome, stanza: u.stanza, tipo: u.tipo, esito: r.ok ? 'spento' : 'non arrivato', via: r.via || null };
  }));
  const saltati = solo ? [] : piano.restano.map(u => ({ chiave: u.chiave, nome: u.nome, stanza: u.stanza, tipo: u.tipo, esito: 'saltato' }));
  const spenti = esiti.filter(e => e.esito === 'spento').length;
  addLog('comando', `Casa: spegni tutto, ${spenti} spenti${esiti.length - spenti ? `, ${esiti.length - spenti} non arrivati` : ''}${saltati.length ? `, ${saltati.length} saltati` : ''}`);
  return { esiti: [...esiti, ...saltati] };
}
// «Identifica»: inverte l'uscita per 3 secondi, poi torna da sola com'era.
async function identifica(id, body) {
  const canale = Number(body?.canale ?? 0), d = uscitaDi(id, canale);
  const s = await leggiUno(d);
  if (!s.raggiungibile) throw impianto('Il dispositivo non risponde: controlla che sia collegato e riprova');
  const on = !!s.canali?.[canale]?.on;
  const r = await comanda(d, canale, !on, 3);
  if (!r.ok) throw impianto('Il dispositivo non ha ricevuto il comando: riprova');
  return { eraAcceso: on, via: r.via };
}

// ---- sensore: ultima misura + storico (dal cloud, tenuto 10 minuti)
async function sensore(id) {
  const d = trova(id);
  if (d.tipo !== 'temperatura') throw nonValido('Questo dispositivo non è un sensore');
  const acc = accesso();
  if (!acc) throw conflitto('Per i sensori serve la chiave del cloud Shelly: aggiungila in Sistema');
  const c = sensoreCache[id];
  if (c && Date.now() - c.il < SENSORE_CACHE) return { ...c.dati, ora: stati[id] || null };
  try {
    const giorno = await shelly.storico(id, 'giorno', acc), settimana = await shelly.storico(id, 'settimana', acc);
    sensoreCache[id] = { il: Date.now(), dati: { giorno, settimana } };
    return { giorno, settimana, ora: stati[id] || null };
  } catch { throw impianto('Il cloud Shelly non risponde: lo storico del sensore non è disponibile adesso. Riprova tra poco'); }
}

// ---- sensore esterno, mostrato nel grafico della Home: scelto in Sistema (null = nessuno)
function impostaEsterno(body) {
  const id = body?.id;
  if (id !== null && (typeof id !== 'string' || trova(id).tipo !== 'temperatura')) throw nonValido('Scegli uno dei sensori di temperatura');
  kvSet(K.esterno, { id });
  addLog('impostazioni', id ? `Casa: sensore esterno «${trova(id).nome || id}»` : 'Casa: nessun sensore esterno in Home');
  return { esterno: quadro().esterno };
}

// ---- integrazione: attiva/spenta e chiave del cloud (mai restituita)
function imposta(body) {
  if (typeof body?.attiva !== 'boolean') throw nonValido('Valore non valido: ricarica la pagina e riprova');
  kvSet(K.attiva, body.attiva);
  addLog('impostazioni', `Casa: integrazione Shelly ${body.attiva ? 'attivata' : 'spenta'}`);
  if (body.attiva) avvia(); else ferma();
  return { attiva: body.attiva };
}
async function verificaE(acc) {
  try { await shelly.verifica(acc); return 'valida'; }
  catch (e) { if (e.rifiutata) return 'rifiutata'; throw impianto('Il cloud Shelly non risponde: controlla la connessione di casa e riprova'); }
}
async function salvaCloud(body) {
  const acc = C.validaCloud(body);
  if (await verificaE(acc) === 'rifiutata') throw nonValido('Chiave rifiutata dal cloud Shelly: copiala di nuovo dall\'app Shelly (Impostazioni utente → Chiave di autorizzazione cloud)');
  kvSet(K.cloud, { ...acc, verificata_il: Date.now(), esito: 'valida' });
  addLog('impostazioni', 'Casa: chiave del cloud Shelly salvata e verificata');
  leggiSensori().catch(() => {});
  return quadro().cloud;
}
async function verificaCloud() {
  const c = kvGet(K.cloud);
  if (!c) throw conflitto('Nessuna chiave salvata: incollala e premi «Verifica e salva»');
  const esito = await verificaE(c);
  kvSet(K.cloud, { ...c, verificata_il: Date.now(), esito });
  if (esito === 'rifiutata') addLog('avviso', 'Casa: il cloud Shelly ha rifiutato la chiave salvata');
  return quadro().cloud;
}

if (attiva()) setImmediate(avvia);
module.exports = { quadro, cerca, salva, elimina, comando, riprova, spegniTutto, identifica, sensore, imposta, impostaEsterno, salvaCloud, verificaCloud, avvia, ferma, attiva };
