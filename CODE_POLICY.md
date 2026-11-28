# Code policy · Smart Clima

Regole per chi scrive codice in questo progetto (persone e Claude). Completano
[ARCHITETTURA.md](ARCHITETTURA.md), che descrive *com'è fatto* il sistema; qui
c'è *come si scrive*. In caso di dubbio vince la sicurezza dell'impianto.

## 1. Impianto e BACnet

- **Ogni comando verso l'impianto passa da un solo punto**: `src/plant.js` → `bacnet.js`
  (o `mock-plant.js`). Nessun altro modulo parla con BACnet.
- **Mai scrivere un valore non validato.** Prima di qualsiasi scrittura: numero finito,
  dentro i limiti di `cfg.setpoint`, arrotondato a 0,5 °C. Il limite si calcola con
  **una sola funzione condivisa**, mai riscritta a mano.
- **Rispettare la sola lettura**: ogni scrittura passa da `mode.richiedi()`.
- **Un solo ciclo di controllo alla volta**: tutto ciò che chiama `runner.controlla()`
  (timer, avvio, salto di fase, stop) passa dallo stesso blocco esclusivo: `runner.esclusivo()`.
- Le letture possono mancare o arrivare incomplete: il codice tratta `null`/`undefined`
  come "lettura mancante", non va in errore.

## 2. API (Express)

- **Validare l'input al bordo** (`server.js` o il modulo `valida` del dominio): tipi,
  intervalli, campi ammessi. Mai salvare un body così com'è.
- **Codici HTTP**: 400 dati non validi · 403 scrittura disattivata · 404 non trovato ·
  409 conflitto (es. scenario già attivo) · 503 impianto non raggiungibile · 500 solo per gli
  imprevisti. Gli errori si creano con gli helper di `src/errori.js`, che `wrap` riconosce.
- **Stato coerente anche se qualcosa fallisce**: si salva lo stato *dopo* che
  l'operazione è riuscita, oppure si chiude lo stato in un `finally` (es. una run
  interrotta non resta mai "attiva").
- Risposta d'errore sempre `{ errore: "<messaggio per l'utente>" }`.

## 3. Database (`node:sqlite`)

- Statement **preparati una volta** al caricamento del modulo, non a ogni chiamata.
- Più scritture che vanno insieme → **una transazione** (`BEGIN … COMMIT`, `ROLLBACK` in errore).
- Ogni tabella che cresce nel tempo ha una **potatura** (registro e letture: 3 mesi, `CONSERVA_GIORNI`).
- **Schema: solo migrazioni.** Lo schema di base in `db.js` (gli `CREATE TABLE`) non si modifica più. Ogni cambio
  (tabella, colonna, indice, dati da convertire) è una nuova funzione **in fondo** a `MIGRAZIONI`:
  - una migrazione rilasciata non si modifica, non si toglie e non si riordina (il database ricorda il numero, `PRAGMA user_version`);
  - deve funzionare sia su un database nuovo sia su uno con dati veri: colonne nuove con `DEFAULT`,
    niente `DROP`/rinomina di colonne usate dal codice ancora in giro;
  - ha un test in `test/migrazioni.test.js` o nel test del dominio;
  - all'avvio l'app fa una copia in `data/backup/` prima di applicarla; se fallisce non cambia nulla e l'app non parte.
- Copie: una al giorno in `data/backup/` (ultime 7, `BACKUP_GIORNALIERI`). Mai cancellarle a mano durante un intervento.

## 4. Client (`public/`)

- Ogni riferimento a dati che possono sparire (ambienti, scenari, unità) è difensivo:
  `grp(id)?.nome`, con ritorno a una vista valida.
- Le chiamate di rete hanno sempre un `catch` che mostra un messaggio all'utente.
- Niente lavoro costoso a ogni poll: il grafico si aggiorna (`chart.update`) e si ricrea solo se
  cambiano serie o periodo; lo scenario attivo non si rilegge con la pagina nascosta.
- Le costanti di dominio (modalità, ventola, limiti) arrivano da `/api/config`,
  non si copiano nel client.
- Icone solo da `IC`; testi e misure seguono il design (Claude Design + `NOTE_SCENARI.md`).
- La versione della cache in `sw.js` è automatica (impronta dei file calcolata dal server):
  non va toccata a mano.

## 5. Messaggi all'utente

- **Italiano, frase completa, dice cosa fare**: «Scegli almeno un giorno», non «giorni mancanti».
- Mai testo tecnico o in inglese a schermo («Failed to fetch», «unità sconosciuta 15»,
  stack trace). Il dettaglio tecnico va nel registro (`db.addLog`) o in console.
- Toast: `ok` per conferme, `warn` per azioni non fatte, `err` per errori.
- Il registro usa lo stesso tono: cosa è successo e su quale unità/scenario.

## 6. Riuso e semplicità

- Prima di scrivere una funzione, cercare se esiste già (`limita`, `minuti`, `hhmm`, `fmt`…).
- Logica pura (decisioni, validazioni, calcolo fasi) in `src/engine/`, senza I/O, così si testa.
- Due blocchi quasi uguali → una funzione con un parametro.
- Nessun codice morto: variabili inutilizzate e funzioni non chiamate si tolgono (ESLint le segnala).

## 7. Test e controlli

- `npm test` e `npm run lint` devono passare prima di ogni PR (lo controlla la CI).
- Ogni bug corretto in `runner`, `scenes` o nelle API ha un test che lo riproduce,
  usando `mock-plant` al posto dell'impianto.
- Nuova logica in `src/engine/` → nuovi test in `test/`.

## 8. Git

- Si lavora su branch (`feature/…`, `fix/…`, `chore/…`) e si entra in `main` solo con PR.
- Commit e PR in italiano, al presente, che dicono cosa cambia per l'utente.
- Mai committare `.env`, `data/`, `config/bacnet-map.json`.
- Il repository è pubblico: nessun dato dell'impianto o di chi lo usa (IP, nomi host, utenti, nomi delle stanze) in codice, documenti, commit o PR.

## 9. Rilascio

- Si prova in locale **solo in mock**; l'impianto vero lo comanda solo il server sul Raspberry.
- Il deploy (`scripts/deploy.sh` via `deploy.yml`) parte con un tag `v*` da `main` o a mano da *Actions → Deploy*:
  copia il codice, `npm ci --omit=dev`, riavvia il servizio utente e controlla che sia ripartito. Non tocca `.env`, `data/`, `config/bacnet-map.json`.
- Si lancia quando qualcuno può controllare subito l'app; se il job fallisce si legge il log del job prima di riprovare.
- Il deploy non rilancia i test: parte solo da `main` o da un tag `v*`, già verificati dalla CI. Mai deploy da altri branch.
- Non c'è ritorno automatico alla versione precedente. Per tornare indietro: *Actions → Deploy → Run workflow* scegliendo
  il tag precedente. Se la nuova versione aveva una migrazione, il codice vecchio parte lo stesso (avviso nel log);
  se serve anche il database di prima, si ripristina la copia `prima-della-migrazione-…` (README, «Copie del database»).
  Per questo le migrazioni restano additive: il codice della versione precedente deve funzionare sullo schema nuovo.- Mai approvare workflow di PR esterne: il runner è nella rete dell'impianto.
