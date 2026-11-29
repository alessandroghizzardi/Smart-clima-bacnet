// «Interrompi oggi» (SQLite): lo scenario non gira nella data indicata, il calendario non cambia. Nessuna logica di run qui.
const { db, tx } = require('../db');

const q = {
  ins: db.prepare('INSERT OR IGNORE INTO interruzioni (scenario_id, data, ora) VALUES (?,?,?)'),
  del: db.prepare('SELECT scenario_id, ora FROM interruzioni WHERE data=? ORDER BY ora, scenario_id'),
  togli: db.prepare('DELETE FROM interruzioni WHERE scenario_id=? AND data=?'),
  pulisci: db.prepare('DELETE FROM interruzioni WHERE data < ?'),
  svuotaScenario: db.prepare('DELETE FROM interruzioni WHERE scenario_id=?'),
};

module.exports = {
  aggiungi: (ids, data, ora) => tx(() => ids.forEach(id => q.ins.run(id, data, ora))),
  interrotti: (data) => q.del.all(data).map(r => ({ scenario_id: r.scenario_id, ora: r.ora })),
  togli: (id, data) => q.togli.run(id, data),
  pulisci: (primaDi) => Number(q.pulisci.run(primaDi).changes),   // righe dei giorni passati (a mezzanotte)
  svuotaScenario: (id) => q.svuotaScenario.run(id),
};
