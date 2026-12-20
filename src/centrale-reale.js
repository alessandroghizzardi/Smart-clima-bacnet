// Centrale Bentel Absoluta vera: una sessione breve con allarme/leggi.py (libreria ITv2), SOLA LETTURA.
// I comandi (inserisci, disinserisci, escludi, includi) hanno già la firma giusta ma sono FINTI: non aprono connessioni
// né avviano processi, cambiano solo lo stato «di prova» qui sotto, che l'app mostra sopra la lettura vera (segnato
// «prova»). Nessun comando arriva alla centrale. Lo stato di prova si perde al riavvio.
// Il PIN passa da stdin, mai tra gli argomenti del processo. Risposta: { ok: true, … } o { ok: false, errore }.
const { spawn } = require('child_process');
const path = require('path');

const SCRIPT = path.join(__dirname, '..', 'allarme', 'leggi.py');
const LIMITE_MS = 45e3;   // la sessione dura ~10 s (14 s con i nomi): oltre, il processo si ferma

function leggi({ host, porta, pin, nomi }) {
  return new Promise((resolve) => {
    let out = '', fatto = false;
    const fine = (r) => { if (!fatto) { fatto = true; resolve(r); } };
    let p;
    try { p = spawn('python3', ['-I', SCRIPT], { stdio: ['pipe', 'pipe', 'ignore'], timeout: LIMITE_MS }); }
    catch { return fine({ ok: false, errore: 'altro', messaggio: 'python3 non disponibile' }); }
    p.on('error', () => fine({ ok: false, errore: 'altro', messaggio: 'python3 non disponibile' }));
    p.stdout.on('data', (d) => { out += d; });
    p.on('close', (code, segnale) => {
      if (segnale) return fine({ ok: false, errore: 'rete', messaggio: 'lettura troppo lunga' });
      try { fine(JSON.parse(out.trim().split('\n').pop())); } catch { fine({ ok: false, errore: 'altro', messaggio: `lettore uscito con codice ${code}` }); }
    });
    p.stdin.end(JSON.stringify({ host, porta, pin, nomi: !!nomi }));
  });
}
// Stato di prova: settore -> inserito sì/no, zona -> esclusa sì/no. Solo in memoria.
const prova = { settori: {}, zone: {} };
const finto = (fai) => async () => { fai(); return { ok: true, prova: true }; };
const inserisci = (acc, { settore }) => finto(() => { prova.settori[settore] = true; })();
const disinserisci = (acc, { settore }) => finto(() => { prova.settori[settore] = false; })();
const escludi = (acc, { zona }) => finto(() => { prova.zone[zona] = true; })();
const includi = (acc, { zona }) => finto(() => { prova.zone[zona] = false; })();
module.exports = { leggi, inserisci, disinserisci, escludi, includi, prova };
