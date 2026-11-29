// Accesso ai dati degli scenari a fasi (SQLite). Nessuna logica di business qui.
// I giorni non sono più dello scenario: stanno nel calendario (repo/calendario.js). `giorni` qui è calcolato, in sola lettura;
// la vecchia colonna scenari.giorni resta per prudenza (vale sempre '[]') e non si legge più.
const { db, tx } = require('../db');

const q = {
  tutti: db.prepare('SELECT * FROM scenari ORDER BY id'),
  uno: db.prepare('SELECT * FROM scenari WHERE id=?'),
  giorni: db.prepare('SELECT giorno FROM calendario WHERE scenario_id=? ORDER BY giorno'),
  ins: db.prepare("INSERT INTO scenari (nome,modo,giorni,gruppo,unita,fasi,creato) VALUES (?,?,'[]',?,?,?,?)"),
  upd: db.prepare('UPDATE scenari SET nome=?,modo=?,gruppo=?,unita=?,fasi=? WHERE id=?'),
  del: db.prepare('DELETE FROM scenari WHERE id=?'),
  delCal: db.prepare('DELETE FROM calendario WHERE scenario_id=?'),
  delInt: db.prepare('DELETE FROM interruzioni WHERE scenario_id=?'),
};
const leggi = (r) => r && ({ id: r.id, nome: r.nome, modo: r.modo, giorni: q.giorni.all(r.id).map(x => x.giorno),
  gruppo: r.gruppo, unita: JSON.parse(r.unita), fasi: JSON.parse(r.fasi) });
const args = (s) => [s.nome, s.modo, s.gruppo, JSON.stringify(s.unita), JSON.stringify(s.fasi)];

module.exports = {
  elenco: () => q.tutti.all().map(leggi),
  trova: (id) => leggi(q.uno.get(id)),
  crea: (s) => Number(q.ins.run(...args(s), Date.now()).lastInsertRowid),
  aggiorna: (id, s) => q.upd.run(...args(s), id),
  // Le sue caselle e interruzioni si tolgono qui: il CASCADE è solo una rete di sicurezza (foreign_keys può essere spento).
  elimina: (id) => tx(() => { q.delCal.run(id); q.delInt.run(id); q.del.run(id); }),
};
