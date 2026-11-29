// Calendario settimanale (SQLite): una riga per casella piena (scenario, giorno 0 = domenica … 6 = sabato).
// Vincolo: un'unità sta in un solo scenario al giorno. In SQL non si può dire (le unità sono JSON in scenari.unita):
// lo controlla chi scrive, con conflitti(), prima di attiva(). Nessuna logica di run qui.
const { db, tx } = require('../db');
const scenari = require('./scenari');
const { unitaComuni } = require('../engine/logic');

const q = {
  tutte: db.prepare('SELECT scenario_id, giorno FROM calendario ORDER BY giorno, scenario_id'),
  del: db.prepare('SELECT scenario_id FROM calendario WHERE giorno=? ORDER BY scenario_id'),
  ins: db.prepare('INSERT OR IGNORE INTO calendario (scenario_id, giorno) VALUES (?,?)'),
  togli: db.prepare('DELETE FROM calendario WHERE scenario_id=? AND giorno=?'),
  svuotaTutto: db.prepare('DELETE FROM calendario'),
  svuotaScenario: db.prepare('DELETE FROM calendario WHERE scenario_id=?'),
};
const giorniValidi = (giorni) => [...new Set(giorni.map(Number))].filter(g => Number.isInteger(g) && g >= 0 && g <= 6).sort();

const leggi = () => q.tutte.all().map(r => ({ scenario_id: r.scenario_id, giorno: r.giorno }));
const scenariDel = (giorno) => q.del.all(giorno).map(r => r.scenario_id);
const giorniDi = (id) => scenari.trova(id)?.giorni || [];

// Altri scenari di quel giorno con unità in comune con `sc` (di default lo scenario salvato; per una modifica, quello nuovo).
function conflitti(id, giorno, sc = scenari.trova(id)) {
  if (!sc) return [];
  const out = [];
  for (const altro of scenariDel(giorno)) {
    if (altro === Number(id)) continue;
    const a = scenari.trova(altro); if (!a) continue;
    const unita = unitaComuni(sc, a);
    if (unita.length) out.push({ scenario_id: a.id, nome: a.nome, unita });
  }
  return out;
}

// Accende le caselle. Chi chiama ha già controllato conflitti(): qui si rifiuta comunque, per sicurezza.
function attiva(id, giorni) {
  const gg = giorniValidi(giorni);
  if (gg.some(g => conflitti(id, g).length)) throw new Error('calendario: unità già usate in quel giorno');
  tx(() => gg.forEach(g => q.ins.run(id, g)));
}
const disattiva = (id, giorni) => tx(() => giorniValidi(giorni).forEach(g => q.togli.run(id, g)));
// «Metti <nuovo>»: nei giorni indicati toglie gli scenari in conflitto con id, poi accende le sue caselle. Ritorna chi è stato tolto.
function sostituisci(id, giorni) {
  const tolti = [];
  tx(() => {
    for (const g of giorniValidi(giorni)) {
      for (const c of conflitti(id, g)) { q.togli.run(c.scenario_id, g); tolti.push({ giorno: g, scenario_id: c.scenario_id, nome: c.nome }); }
      q.ins.run(id, g);
    }
  });
  return tolti;
}
const svuotaTutto = () => q.svuotaTutto.run();
const svuotaScenario = (id) => q.svuotaScenario.run(id);

// Griglia della settimana: per ogni scenario e giorno 'on' (gira), 'occ' (unità già in un altro scenario), 'lib' (si può aggiungere);
// per ogni giorno le unità usate. Si calcola in memoria da un'unica lettura.
function occupazione(unitaTotali) {
  const tutti = scenari.elenco(), cal = leggi();
  const del = (g) => tutti.filter(s => cal.some(c => c.giorno === g && c.scenario_id === s.id));
  const giorni = [0, 1, 2, 3, 4, 5, 6].map(del);
  const righe = tutti.map(s => ({ scenario_id: s.id, nome: s.nome, modo: s.modo, nUnita: s.unita.length,
    caselle: giorni.map(oggi => oggi.some(x => x.id === s.id) ? 'on' : oggi.some(x => unitaComuni(s, x).length) ? 'occ' : 'lib') }));
  const totali = giorni.map(oggi => new Set(oggi.flatMap(x => x.unita)).size);
  return { righe, totali, unitaTotali };
}

module.exports = { leggi, scenariDel, giorniDi, conflitti, attiva, disattiva, sostituisci, svuotaTutto, svuotaScenario, occupazione };
