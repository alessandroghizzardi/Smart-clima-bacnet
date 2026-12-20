// Adattatore della centrale d'allarme: vera (lettore Python ITv2) oppure simulata (MOCK=on).
// Interfaccia: leggi(acc) e i comandi inserisci/disinserisci(acc, {settore}), escludi/includi(acc, {zona}).
// Sulla centrale vera i comandi NON sono implementati (rispondono «non_implementato», niente rete): per ora sola lettura.
const cfg = require('./config');
module.exports = cfg.mock ? require('./mock-centrale') : require('./centrale-reale');
