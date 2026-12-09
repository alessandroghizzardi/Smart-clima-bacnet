// Casa (Shelly): logica pura, senza rete né database. Da dispositivi salvati + ultimo stato letto ricava
// le «uscite» da mostrare (luci e prese), i sensori, il riepilogo, cosa c'è da controllare e cosa spegne «Spegni tutto».
const { nonValido } = require('../errori');

const DATO_VECCHIO_MS = 6 * 3600e3;          // sensore senza misure da più di 6 ore: valore grigio, «dato vecchio»
const BATTERIA_BASSA = 20;                   // %
const DURATE = [30, 60, 120];                // «Accendi per», minuti
const TIPI_USCITA = ['luce', 'presa'];

const nomeStanza = (ambienti, id) => (id == null ? null : ambienti.find(a => String(a.id) === String(id))?.nome || null);

// Uscite comandabili dei dispositivi configurati (con un nome). Il nome dell'uscita, se manca, è quello del dispositivo.
function uscite(dispositivi, stati, ambienti, comandi = {}) {
  const out = [];
  for (const d of dispositivi) {
    if (!d.nome || d.tipo === 'temperatura' || d.assente) continue;
    const s = stati[d.id] || {}, stanza = nomeStanza(ambienti, d.ambiente_id);
    for (const u of d.uscite) {
      if (u.nascosta) continue;
      const c = s.canali?.[u.canale] || {}, chiave = `${d.id}:${u.canale}`;
      out.push({
        chiave, id: d.id, canale: u.canale, nome: u.nome || (d.uscite.length > 1 ? `${d.nome} · canale ${u.canale + 1}` : d.nome), dispositivo: d.nome, piu: d.uscite.length > 1, tipo: u.tipo, stanza,
        maiSpegnere: !!u.mai_spegnere, on: c.on ?? null, watt: c.watt ?? null, timerFine: c.timerFine ?? null, kwhOggi: c.kwhOggi ?? null,
        raggiungibile: s.raggiungibile ?? null, via: s.via || null, ms: s.ms ?? null, erroreLocale: s.erroreLocale || null, ultimoContatto: s.letto_il || null,
        comandoFallito: comandi[chiave]?.ok === false ? comandi[chiave] : null,
      });
    }
  }
  return out;
}

function sensori(dispositivi, stati, ambienti, ora = Date.now()) {
  return dispositivi.filter(d => d.nome && d.tipo === 'temperatura' && !d.assente).map(d => {
    const s = stati[d.id] || {};
    return { chiave: d.id, id: d.id, nome: d.nome, tipo: 'temperatura', stanza: nomeStanza(ambienti, d.ambiente_id), modello: d.modello,
      temp: s.temp ?? null, um: s.um ?? null, bat: s.bat ?? null, misurato: s.misurato ?? null,
      vecchio: !s.misurato || ora - s.misurato > DATO_VECCHIO_MS, raggiungibile: s.raggiungibile ?? null };
  });
}

// Problemi da mostrare in «Da controllare», dal più grave. `azione`: 'riprova' (ripete il comando) o 'rileggi'.
function daControllare(usc, sens) {
  const out = [];
  for (const u of usc) {
    if (u.comandoFallito) out.push({ chiave: u.chiave, nome: u.nome, stanza: u.stanza, tipo: u.tipo, problema: 'comando', azione: 'riprova', il: u.comandoFallito.il, on: u.comandoFallito.on });
    else if (u.raggiungibile === false) out.push({ chiave: u.chiave, nome: u.nome, stanza: u.stanza, tipo: u.tipo, problema: 'irraggiungibile', azione: 'rileggi', il: u.ultimoContatto });
  }
  for (const s of sens) {
    if (s.raggiungibile === false || s.vecchio) out.push({ chiave: s.chiave, nome: s.nome, stanza: s.stanza, tipo: 'temperatura', problema: 'vecchio', il: s.misurato });
    else if (s.bat != null && s.bat < BATTERIA_BASSA) out.push({ chiave: s.chiave, nome: s.nome, stanza: s.stanza, tipo: 'temperatura', problema: 'batteria', bat: s.bat });
  }
  return out;
}

// Sensore esterno per la Home: quello scelto (se esiste ancora), altrimenti uno con «estern» nel nome o nella stanza,
// altrimenti l'unico sensore. `scelta` = { id } salvato in Sistema; { id: null } vuol dire «nessuno».
function esterno(sens, scelta) {
  if (scelta && 'id' in scelta) return sens.some(x => x.id === scelta.id) ? scelta.id : null;
  const e = sens.find(x => /estern/i.test(`${x.nome} ${x.stanza || ''}`));
  return e ? e.id : sens.length === 1 ? sens[0].id : null;
}
function riepilogo(usc, sens) {
  const accese = usc.filter(u => u.on);
  return { accesi: accese.length, watt: Math.round(accese.reduce((a, u) => a + (u.watt || 0), 0)), daControllare: daControllare(usc, sens).length,
    totale: usc.length + sens.length };
}

// «Spegni tutto»: le uscite accese si spengono, tranne quelle segnate «non spegnere mai».
function pianoSpegni(usc) {
  const accese = usc.filter(u => u.on);
  return { spegni: accese.filter(u => !u.maiSpegnere), restano: accese.filter(u => u.maiSpegnere) };
}

// Consumo di oggi (kWh) dal contatore di energia: ultimo valore meno il primo del giorno.
const kwhOggi = (riga) => (riga ? Math.max(0, Math.round((riga.wh_ultimo - riga.wh_inizio) / 100) / 10) : null);

const testo = (v, campo, max = 40) => {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ');
  if (s.length > max) throw nonValido(`${campo}: troppo lungo (max ${max} caratteri)`);
  return s;
};
// Nome, stanza e uscite di un dispositivo dal foglio di Configurazione.
function validaDispositivo(b, d, ambienti) {
  const nome = testo(b?.nome, 'Nome');
  if (!nome) throw nonValido('Dai un nome al dispositivo');
  let ambiente = b?.ambiente ?? null;
  if (ambiente === '' || ambiente === 'nessuna') ambiente = null;
  if (ambiente != null) {
    if (!ambienti.some(a => String(a.id) === String(ambiente))) throw nonValido('Stanza non trovata: forse è stata eliminata. Ricarica la pagina');
    ambiente = Number(ambiente);
  }
  const date = Array.isArray(b?.uscite) ? b.uscite : [];
  const uscite = d.uscite.map(u => {
    const x = date.find(y => Number(y?.canale) === u.canale) || {};
    const tipo = x.tipo ?? u.tipo;
    if (!TIPI_USCITA.includes(tipo)) throw nonValido('Scegli se è una luce o una presa');
    const nomeU = d.uscite.length > 1 ? testo(x.nome ?? u.nome, `Nome del canale ${u.canale + 1}`) || null : null;
    return { canale: u.canale, nome: nomeU, tipo, mai_spegnere: (x.maiSpegnere ?? !!u.mai_spegnere) ? 1 : 0, nascosta: (x.nascosta ?? !!u.nascosta) ? 1 : 0 };
  });
  if (uscite.every(u => u.nascosta)) throw nonValido('Almeno un canale deve restare visibile in Casa');
  return { nome, ambiente_id: ambiente, uscite };
}
function validaComando(b) {
  if (typeof b?.on !== 'boolean') throw nonValido('Comando non valido: ricarica la pagina e riprova');
  const canale = Number(b.canale ?? 0);
  if (!Number.isInteger(canale) || canale < 0 || canale > 3) throw nonValido('Uscita non valida: ricarica la pagina e riprova');
  let minuti = b.minuti == null ? null : Number(b.minuti);
  if (minuti != null && (!DURATE.includes(minuti) || !b.on)) throw nonValido('Durata non valida: scegli 30 minuti, 1 ora o 2 ore');
  return { id: String(b.id ?? ''), canale, on: b.on, durata: minuti ? minuti * 60 : null };
}
// Chiave e server del cloud come li mostra l'app Shelly (impostazioni utente → chiave di autorizzazione cloud).
function validaCloud(b) {
  const chiave = String(b?.chiave ?? '').trim();
  if (!chiave) throw nonValido('Incolla la chiave di accesso al cloud Shelly');
  if (chiave.length > 300 || /\s/.test(chiave)) throw nonValido('La chiave non sembra giusta: copiala di nuovo dall\'app Shelly, senza spazi');
  const server = String(b?.server ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^shelly-\d+-[a-z]+\.shelly\.cloud$/.test(server)) throw nonValido('Indirizzo del server non valido: copialo dall\'app Shelly, ad esempio shelly-12-eu.shelly.cloud');
  return { chiave, server };
}

module.exports = { uscite, sensori, esterno, daControllare, riepilogo, pianoSpegni, kwhOggi, validaDispositivo, validaComando, validaCloud, DURATE, DATO_VECCHIO_MS };
