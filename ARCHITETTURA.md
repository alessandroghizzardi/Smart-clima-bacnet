# Smart Clima — Architettura e scelte

PWA per controllare un impianto di climatizzazione LG VRF via BACnet/IP (testata con 13 unità interne). Pensata per l'uso da smartphone; gira su un PC o su un Raspberry Pi.

## 1. Principi guida
| Principio | Come è applicato |
|---|---|
| Divisione delle competenze | Ogni strato fa una cosa sola (vedi §2); la logica di decisione è pura e non conosce rete, database o orologio. |
| Stabilità | L'impianto è l'unica risorsa "pericolosa": scrive solo i comandi *necessari* (diff con lo stato letto), dentro i limiti di setpoint letti dall'impianto per ogni unità (intersecati con quelli dell'app, 16–26 °C). Un solo ciclo di controllo alla volta. Lo stato dello scenario è su disco e sopravvive ai riavvii. |
| Velocità | SQLite locale (WAL, `synchronous=NORMAL`, `busy_timeout`), query preparate, nessuna chiamata di rete nelle letture dell'app: la pagina legge l'ultima fotografia in memoria. |
| Scalabilità | Strati sostituibili: un altro impianto = un altro adapter con la stessa interfaccia; più scenari = solo righe nel DB. Non serve altro: è un'app personale a 13 unità. |
| Codice pulito | JS semplice senza framework né build, moduli piccoli, nomi in italiano coerenti col dominio, test sulla logica pura. |

## 2. Strati
```
public/ (PWA: HTML+CSS+JS)  ──HTTP/JSON──>  src/server.js (route Express, validazione input)
                                              │
        ┌─────────────────────────────────────┤
  engine/runner.js (ciclo 5 min)       scenes.js (pianifica + esegue)
        │  usa                               │ usa
  engine/logic.js (PURA)               plant.js ──> bacnet.js (reale)  |  mock-plant.js (simulato, MOCK=on)
        │                                     
  repo/scenari.js ─┐   poller.js ─┐   push.js ─┐
                   └──── db.js (node:sqlite, WAL) ────┘
```
- **plant.js** sceglie l'adapter: l'intero resto del codice parla con la stessa interfaccia (`leggiStato, accendi, imposta, modo, ventola`). Con `MOCK=on` non apre alcun socket: è la rete di sicurezza per provare tutto senza toccare l'impianto.
- **engine/logic.js** — funzioni pure: fasi a orario, "mantieni temperatura" con isteresi, lista minima di comandi, validazione. Testabile senza impianto (`npm test`).
- **engine/runner.js** — motore del Programma: più scenari in corso insieme, su unità diverse (un'unità in un solo scenario al giorno). Gli scenari partono solo dal calendario: a ogni controllo (`CONTROL_MINUTES`, 5) e dopo ogni cambio dall'app `decidi()` confronta le caselle di oggi (`repo/calendario.js`, meno le interruzioni di `repo/interruzioni.js`) con gli scenari in corso (`kv run:<id>`): prima chiude, poi avvia o prosegue. **Mezzanotte**: lo scenario di ieri che oggi non è in calendario si chiude e spegne le sue unità, tranne quelle già comandate da uno scenario di oggi. **Un'operazione alla volta**: timer, caselle, interruzioni, modifiche e salti passano da `esclusivo()` (coda di promesse); il timer salta il giro se c'è già qualcosa in corso. `situazione()` è la fotografia per l'app (`GET /api/run`: oggi, banner di oggi, interrotti, unità libere, griglia della settimana). L'orario di riferimento è quello del server.
- **errori.js** — errori con codice (`VALIDAZIONE` 400, `NON_AUTORIZZATO` 401, `NON_TROVATO` 404, `CONFLITTO` 409, `BLOCCATO` 429, `IMPIANTO` 503): `server.js` li traduce in risposta `{ errore, ...dati }` con un solo `rispondiErrore`.
- **accesso.js** — accesso con PIN (tabelle `pin`, `sessioni`, `tentativi`, migrazione 2). PIN solo come hash scrypt con sale; ogni dispositivo ha un token casuale nel cookie `sessione` (HttpOnly, SameSite=Strict, 30 giorni) e nel database c'è solo il suo SHA-256. Libere solo `/api/accesso/*` (`stato`, `primo`, `entra`, `esci`); ogni altra `/api/*` senza sessione risponde 401 `{ accesso: 'primo'|'pin' }` e il client apre la schermata PIN, poi ripete la richiesta. Blocco: 5 errori per indirizzo (20 in tutto) → 15 minuti; il tentativo si conta prima della verifica. `trust proxy` solo da loopback. Regole pure (formato, PIN semplice, conteggio) in `engine/pin.js` e `public/pin-regole.js` (condiviso col client). Reset: `npm run reset-pin` (toglie il principale, i PIN ospiti restano).
  Gestione, solo col PIN principale (guardia `soloPrincipale` in server.js, 403 agli ospiti): `GET /api/accesso` (dispositivi collegati, riepilogo ospiti), `POST /api/accesso/cambia` (verifica il PIN attuale contando i tentativi, nuovo sale, scollega gli altri dispositivi), `POST /api/accesso/scollega`, `GET|POST /api/accesso/ospiti`, `POST /api/accesso/ospiti/:id/revoca`, `DELETE /api/accesso/ospiti/:id`; anche `PUT /api/impostazioni`. PIN ospiti: stesse regole, nome e scadenza (al massimo un anno), diversi da ogni PIN valido; alla scadenza o alla revoca le loro sessioni spariscono. Gli accessi riusciti azzerano gli errori dell'indirizzo e ne tolgono uno dal tetto globale. Gli eventi vanno nel registro (`accesso`, `accesso-errore`); `/api/log?tipi=a,b` filtra per tipo.
- **engine/nomi.js** — nomi di modalità, ventola e tipi di fase: unica fonte, il client li riceve da `/api/config` (`nomi`).
- **scenes.js** — traduce "voluto" in comandi minimi e li invia uno alla volta, scrivendo nel registro.
- **clock.js** — data/ora nel fuso dell'impianto (Europe/Rome); unica fonte di "adesso".
- **poller.js** — lettura periodica per lo storico (grafico) e avvisi (gelo, allarmi) con notifiche push. Salva in `kv` l'esito dei tentativi delle ultime 2 ore (`connessione()`: tentativi falliti di fila, da quando, 30 slot da 4 min) e l'ultima lettura riuscita (`ultimaLettura`, al più una volta al minuto; se manca si usa l'ultima riga di `readings`): dopo un riavvio con l'impianto fermo la schermata offline mostra ancora l'ultimo valore noto e i tentativi di prima, e non si ripete la notifica "non raggiungibile". Un timeout di lettura si ritenta una volta, ma non se anche la lettura precedente era fallita (impianto giù: l'esito arriva in un solo timeout). Una lettura alla volta: le letture "vive" dell'app si agganciano a quella in corso (anche al poll periodico). Finché il primo tentativo dopo l'avvio non si conclude, `/api/state` risponde `inVerifica: true` e l'app mostra «Collegamento all'impianto…» invece dei valori salvati.
- **Avvio e chiusura** — su SIGTERM/SIGINT il server smette di accettare richieste, aspetta il ciclo dello scenario in corso (`fermaTimer()`), chiude BACnet e il database. Porta occupata → messaggio chiaro ed uscita; `unhandledRejection` finisce nel registro invece di far cadere il processo.
- **public/app.js** — interfaccia senza framework: lo stato della vista (`TAB`, `SUB`, `SHEET`) si traduce in una rotta con hash (`#/stato`, `#/grafico`, `#/programma`, `#/programma/<id>`, `#/ambienti`, `#/altro`, `#/unita/<id>`). Ricaricando si torna alla stessa pagina; avanti/indietro del browser e il tasto ← dell'app usano la cronologia. Gli editor (scenario, fase, ambiente) non hanno rotta propria: ricaricando si torna alla pagina di partenza.

## 3. Dati (SQLite)
Tabelle: `readings` (storico), `scenari` (nome, modo, unità, fasi come JSON; `giorni` dismessa), `calendario` (scenario, giorno), `interruzioni` (scenario, data, ora), `push_subs`, `log`, `kv` (stato di ogni scenario in corso, `run:<id>`). Le fasi sono JSON dentro lo scenario perché si leggono e scrivono sempre insieme: una tabella per fase darebbe solo join inutili. WAL = letture non bloccate dalle scritture; un solo processo scrive, quindi nessun conflitto.

## 4. Comportamento dello scenario
- Fase corrente dall'ora (`faseCorrente`); l'avanzamento può essere forzato ("Salta qui").
- Una fase è `{tipo:'temp', nome, fino, target, [inizio solo la prima], [mant:{target,temp,ritorno} oppure {target,spegni:true,ritorno}], [oscillazione]}` oppure `{tipo:'off'}`. **Spegnimento = fase** (una sola, ultima, senza orario proprio): spegne le unità dello scenario e per oggi lo scenario ha finito; domani riparte solo se è in calendario. Le fasi possono **attraversare la mezzanotte** (sera → mattina): `confini()` aggiunge 24 h finché la fine non è dopo l'inizio. L'**oscillazione lamelle** (ferma / su–giù) è per fase; se assente non viene toccata.
- Modalità dello scenario: Raffrescamento o Riscaldamento (il motore ragiona su una temperatura da raggiungere). Le singole fasi possono essere anche `vent` o `deum` (a tempo, senza temperatura: accende e imposta la modalità, nessun setpoint) oppure `off`. Auto è esclusa. Auto resta nei comandi manuali.
- Per unità: **salita** (programma, sotto il target), **target**, **mantenimento** (raggiunto `mant.target` tiene `mant.temp`, oppure con `mant.spegni` spegne solo quell'unità; torna al programma, riaccesa, quando la stanza arriva a `mant.ritorno`). Tutto per singola unità, con la temperatura della sua stanza. Temperatura mancante = nessuna modifica.
- **Avvio**: uno scenario di oggi risulta partito solo dopo il primo comando riuscito; se l'impianto non risponde o rifiuta tutto si riprova al controllo successivo (banner «avvio»). Se solo alcuni comandi falliscono parte comunque con un avviso.
- Interrompi oggi / Interrompi tutto / togliere la casella di oggi / eliminare: chiedono se spegnere (le unità dello scenario) o lasciare così. Lo scenario si chiude **sempre**, anche se l'impianto non risponde: in quel caso la risposta contiene un avviso ("le unità potrebbero essere ancora accese").
- Conflitti di unità (409 con `chiedi`): `conflitto` (casella, foglio [03], risolto con `POST /api/calendario/risolvi`), `ferma` (togliere la casella di oggi a uno scenario in corso, [30]), `conflitto_unita` (modifica, [31], risolto con `togliDa`).

## 5. Sicurezza
- L'app **non ha login**: prima di esporla con un tunnel o un reverse proxy va protetta (autenticazione del proxy, OAuth o basic auth).
- Input validati lato server (target, modalità 1–5, ventola 1–4, setpoint nei limiti dell'impianto a passi di 0,5, soglie del mantenimento 10–30 °C, struttura scenari).

## 6. Limiti noti / scelte
- **Oscillazione lamelle**: punto BACnet presente (`config/bacnet-map.json`), ma solo binario: Ferma / Su–giù. "Auto" di AC Smart non è esposto via BACnet.
- L'ora in alto viene dal server (fuso impianto) + età dell'ultima lettura; non è letta dall'orologio dell'impianto.
- Funzioni classiche (programmi, weekend, scene) rimosse. "Altro" contiene notifiche push, registro eventi e stato impianto (ok / non raggiungibile).
- Unità interne nel database: tabella `unita` (id = chiave di `bacnet-map`, nome, ordine), letta all'avvio da `src/units.js`. A tabella vuota si riempie da `bacnet-map` con nomi provvisori. La gestione (rinomina/ordine) dall'app è da fare.
- Ambienti (gruppi di unità) nel database: tabelle `ambienti` e `ambienti_unita`, gestiti dalla scheda «Ambienti» (API `/api/ambienti`, repo `src/repo/ambienti.js`, validazione `src/engine/ambienti.js`; ordine manuale col trascinamento (tocco prolungato), colonna `ordine`, `PUT /api/ambienti/ordine`). Non c'è codice di importazione: i gruppi storici sono stati inseriti nel database una volta a mano. Stato, Grafico e Programma leggono l'elenco da `/api/config`. BACnet non espone i gruppi di AC Smart.
- **Aggiornamento dell'app**: con l'app aperta lo stato si rilegge dall'impianto ogni `POLL_S` secondi (solo se la pagina è visibile) tramite `/api/state?live=1`, che riusa una lettura recente (< 4 s) per non martellare l'impianto. "Aggiorna ora" forza la lettura e mostra una rotellina almeno 0,7 s.
- **Risposta immediata dei comandi**: dopo un comando l'interfaccia mostra subito il nuovo valore (stato `ATTESA`, max 25 s); le letture più vecchie non lo sovrascrivono finché l'impianto non conferma. Se il comando fallisce si torna al valore precedente e compare un avviso (toast).
- **Schema e copie**: lo schema di base (versione 0) è in `db.js`; i cambi successivi sono migrazioni numerate (`MIGRAZIONI`, `PRAGMA user_version`), applicate all'avvio una alla volta in transazione, con una copia del database in `data/backup/` prima (solo se il database esisteva già). Copia giornaliera in `data/backup/giornaliero-AAAA-MM-GG.db` all'avvio e ogni ora se manca, ultime 7 (`VACUUM INTO`, coerente col server acceso).
- **Registro e letture**: tengono gli ultimi 3 mesi (90 giorni, `CONSERVA_GIORNI` in `db.js`; potatura all'avvio e ogni 6 ore), `/api/log` paginato a cursore con ricerca.
- **Impianto offline**: `/api/state` risponde 200 anche quando la lettura fallisce, con `errore`, `connessione` (vedi poller) ed `erroriRecenti` (ultimi errori/avvisi del registro). La home passa alla schermata "Nessuna comunicazione" (design B/L-StatoOffline): ultimo valore noto, tempo senza risposta, barra delle ultime 2 ore, ultimi errori e unità in sola consultazione con i valori dell'ultima lettura. Se non risponde nemmeno il server l'app mostra "App non raggiungibile" e riprova da sola.
- **Cache dell'app (service worker)**: la versione è un'impronta dei file di `public/` calcolata all'avvio del server, quindi cambia da sola a ogni modifica. I file dell'app si servono prima dalla cache (l'app si apre subito anche col Raspberry lento), le `/api/` sempre dalla rete; quando arriva un service worker nuovo la pagina si ricarica una volta. Nell'impronta entrano anche il nome e il numero di unità, che sono scritti nella pagina. Le immagini di avvio per iPhone sono in `public/avvio/`, generate da `scripts/immagini-avvio.js`; iOS le legge solo quando l'app viene aggiunta alla Home. Toccando una notifica si porta in primo piano l'app già aperta.
- La home mostra "unità accese" e "allarmi" (il setpoint medio è stato tolto: poco significativo con setpoint diversi).
- "Altro → Stato impianto": "Riprova" compare solo in caso di errore.

## 7. Test e prove
`npm test` (logica pura + motore scenari contro l'impianto simulato: avvio/stop offline, coda, potatura, validazioni) e `npm run lint` (ESLint). `npm run mock` avvia l'app completa su porta 3100 con impianto simulato e DB temporaneo; `MOCK_OFFLINE=on npm run mock` simula l'impianto che non risponde. `CONFIG_ESEMPIO=on` usa i file `config/*.example.json` (test e CI).

## 8. Notifiche push
`web-push` con chiavi VAPID generate una volta e salvate in `kv`. I dispositivi si iscrivono con `/api/push/subscribe` (tabella `push_subs`); `push.invia()` manda a tutti e cancella gli iscritti che rispondono 404/410. Il service worker `public/sw.js` le mostra. Le genera `poller.js`: allarme unità, temperatura sotto la soglia gelo (default 10 °C, impostazione `gelo`), impianto non raggiungibile / di nuovo raggiungibile. Lo stesso avviso (per chiave) non si ripete prima di 12 ore. "Invia prova" in Altro → `/api/push/test`. Servono HTTPS e, su iPhone, l'app installata come PWA.

## Impostazioni di sistema
Server, porta, IP/porta BACnet, intervalli di lettura e soglie sono in tabella SQLite `impostazioni` (chiave, valore JSON, aggiornato). All'avvio `src/impostazioni.js` li applica sopra i default di `config.js` (env). Etichette in italiano, raggruppate (Impianto, Cicli automatici, Avvisi e limiti). Il setpoint min/max è validato anche sulle fasi degli scenari. Si modificano da Altro → "Zona pericolo" (toggle di sblocco; l'API rifiuta la PUT senza `pericolo: true`, valida tipo/intervallo e registra le modifiche nel registro). I valori letti solo all'avvio richiedono il riavvio del server.
