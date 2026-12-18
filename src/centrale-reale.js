// Centrale Bentel Absoluta vera: una sessione breve con allarme/leggi.py (libreria ITv2), SOLA LETTURA.
// I comandi (inserisci, disinserisci, escludi, includi) hanno già la firma giusta ma NON sono implementati: rispondono
// subito «non_implementato» senza aprire connessioni né avviare processi. Nessun comando arriva alla centrale.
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
const nonImplementato = async () => ({ ok: false, errore: 'non_implementato' });
module.exports = { leggi, inserisci: nonImplementato, disinserisci: nonImplementato, escludi: nonImplementato, includi: nonImplementato };
