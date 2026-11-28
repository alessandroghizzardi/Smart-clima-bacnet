// Errori con un codice che `wrap` (server.js) traduce nello stato HTTP giusto. Un Error senza codice è un imprevisto (500).
// Il messaggio è per l'utente: frase completa in italiano che dice cosa fare (CODE_POLICY §5).
const HTTP = { VALIDAZIONE: 400, NON_AUTORIZZATO: 401, VIETATO: 403, NON_TROVATO: 404, CONFLITTO: 409, BLOCCATO: 429, IMPIANTO: 503 };
// `dati`: campi in più nella risposta, accanto a `errore` (es. { restano: 3 } per un PIN errato).
const crea = (code) => (msg, dati) => Object.assign(new Error(msg), { code, dati });

module.exports = {
  HTTP,
  nonValido: crea('VALIDAZIONE'),      // dati ricevuti non validi
  nonAutorizzato: crea('NON_AUTORIZZATO'), // PIN errato o accesso scaduto
  vietato: crea('VIETATO'),           // azione riservata al PIN principale (un ospite non può farla)
  nonTrovato: crea('NON_TROVATO'),     // scenario, ambiente o unità che non esiste (più)
  conflitto: crea('CONFLITTO'),        // azione non possibile nello stato attuale (es. scenario già avviato)
  bloccato: crea('BLOCCATO'),          // troppi PIN errati: accesso bloccato per qualche minuto
  impianto: crea('IMPIANTO'),          // l'impianto non risponde o non accetta i comandi
};
