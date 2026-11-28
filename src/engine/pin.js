// Accesso con PIN: regole pure (niente I/O), così si provano nei test. DB e crittografia in src/accesso.js.
const { CIFRE, formato, semplice } = require('../../public/pin-regole');

const MAX_ERRORI = 5;            // per indirizzo: poi blocco
const MAX_ERRORI_TUTTI = 20;     // tetto per tutti gli indirizzi insieme (chi cambia indirizzo a ogni prova)
const BLOCCO_MS = 15 * 60e3;     // durata del blocco, e finestra dopo cui gli errori vecchi non contano più

// Un tentativo si conta PRIMA di verificare il PIN, così richieste in parallelo non superano il limite.
// `r`: riga di `tentativi` ({ errori, ultimo, bloccato_fino }) o null. Ritorna il blocco in corso (nessun conteggio)
// oppure la riga nuova e quanti tentativi restano dopo questo.
function conta(r, ora, max) {
  if (r && r.bloccato_fino > ora) return { bloccatoFino: r.bloccato_fino };
  const errori = (r && ora - r.ultimo < BLOCCO_MS ? r.errori : 0) + 1;
  return { riga: { errori, ultimo: ora, bloccato_fino: errori >= max ? ora + BLOCCO_MS : 0 }, restano: max - errori };
}

// Nome leggibile del dispositivo dallo User-Agent, per l'elenco dei dispositivi collegati («iPhone · Safari»).
function dispositivo(ua) {
  const s = String(ua || '');
  const so = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android' : /Macintosh/.test(s) ? 'Mac'
    : /Windows/.test(s) ? 'Windows' : /Linux/.test(s) ? 'Linux' : 'Dispositivo';
  const br = /Edg\//.test(s) ? 'Edge' : /Firefox\/|FxiOS/.test(s) ? 'Firefox' : /Chrome\/|CriOS/.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : '';
  return br ? `${so} · ${br}` : so;
}

// Valore di un cookie dall'intestazione Cookie (senza dipendenze).
function cookie(header, nome) {
  for (const parte of String(header || '').split(';')) {
    const i = parte.indexOf('=');
    if (i > 0 && parte.slice(0, i).trim() === nome) return decodeURIComponent(parte.slice(i + 1).trim());
  }
  return null;
}

module.exports = { CIFRE, formato, semplice, MAX_ERRORI, MAX_ERRORI_TUTTI, BLOCCO_MS, conta, dispositivo, cookie };
