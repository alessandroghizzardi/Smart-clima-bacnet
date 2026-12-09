// Adattatore Shelly: dispositivi veri oppure simulati (MOCK=on). Il resto dell'app dipende solo da questo modulo.
const cfg = require('./config');
module.exports = cfg.mock ? require('./mock-shelly') : require('./shelly-reale');
