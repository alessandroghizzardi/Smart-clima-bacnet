// Barra «Connessione»: l'esito delle letture per slot di tempo, dal più vecchio al più recente.
// L'impianto si legge ogni `pollMs` e gli slot possono essere più corti: uno slot senza tentativi perché la lettura
// successiva non era ancora dovuta non è un buco e prende l'esito dell'ultimo tentativo. Resta vuoto (null, grigio)
// solo quando dopo l'ultimo tentativo è passato più di un intervallo di lettura, per esempio con il server spento.
function riempiSlot(slot, slotMs, pollMs) {
  let ultimo = null, i0 = 0;
  return slot.map((x, i) => {
    if (x) { ultimo = x; i0 = i; return x; }
    return ultimo && (i - i0) * slotMs <= pollMs ? ultimo : null;
  });
}

// «Acceso dalle / Spento dalle»: da quando l'unità è nello stato che si legge adesso (ts della prima lettura che lo vede).
// `prec` = { acceso, ts } già noto; senza, `daStorico()` dà il ts dallo storico (prima lettura dopo l'ultima con stato
// diverso) o null se non c'è nulla: allora vale la lettura di adesso.
function aggiornaDal(prec, acceso, ts, daStorico) {
  if (prec && prec.acceso === acceso) return prec;
  return { acceso, ts: prec ? ts : daStorico() ?? ts };
}

module.exports = { riempiSlot, aggiornaDal };
