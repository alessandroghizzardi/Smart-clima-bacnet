// Adattatore della centrale d'allarme: vera (lettore Python ITv2) oppure simulata (MOCK=on). SOLA LETTURA:
// l'interfaccia ha solo `leggi`, nessun comando verso la centrale.
const cfg = require('./config');
module.exports = cfg.mock ? require('./mock-centrale') : require('./centrale-reale');
