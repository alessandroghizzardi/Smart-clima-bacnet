// Orologio dell'app: data/ora nel fuso dell'impianto (Europe/Rome), iniettabile nei test.
const cfg = require('./config');
const GIORNI = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
function adesso(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: cfg.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(d).map(x => [x.type, x.value]));
  return { data: `${p.year}-${p.month}-${p.day}`, ora: `${p.hour}:${p.minute}`, giorno: GIORNI[p.weekday] };
}
const giorniDa = (d) => Math.floor(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);
// Minuto assoluto (ora locale dell'impianto) di un istante di adesso(): per misurare durate tra un controllo e l'altro.
const minutoDi = (n) => giorniDa(n.data) * 1440 + Number(n.ora.slice(0, 2)) * 60 + Number(n.ora.slice(3, 5));
module.exports = { adesso, giorniDa, minutoDi };
