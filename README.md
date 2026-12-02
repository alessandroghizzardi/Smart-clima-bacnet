# Smart Clima

App web (PWA) per controllare un impianto di climatizzazione **LG VRF via BACnet/IP** dal telefono: stato delle unità, comandi, grafico delle temperature, scenari a fasi con orari in un calendario settimanale (più scenari al giorno su unità diverse), notifiche push (gelo, allarmi, impianto non raggiungibile, eventi degli scenari).

- Backend Node.js (Express 5, `node:sqlite`, `node-bacnet`, `web-push`), frontend HTML/CSS/JS senza build, Chart.js.
- Tutto in locale: nessun servizio esterno, database SQLite in un solo file.
- Pensata per un impianto con più unità interne collegate a un gateway BACnet LG (testata con 13 unità).

Come funziona nel dettaglio: [ARCHITETTURA.md](ARCHITETTURA.md). Scenari e fasi: [NOTE_SCENARI.md](NOTE_SCENARI.md).

## Requisiti

- **Node.js 24 o superiore** (serve `node:sqlite`).
- Un computer o un Raspberry Pi nella stessa rete del gateway BACnet LG (UDP, porta 47808 dell'impianto).
- Per le notifiche push: l'app deve essere servita in **HTTPS** (vedi sotto).

## Installazione

```bash
git clone https://github.com/alessandroghizzardi/Smart-clima-bacnet.git
cd Smart-clima-bacnet
npm install
npm run setup
```

`npm run setup` prepara una installazione nuova e si può rilanciare senza rischi (non sovrascrive nulla):

| Crea | Da | Contenuto |
|---|---|---|
| `.env` | `.env.example` | nome del sito, IP del gateway, porta |
| `config/bacnet-map.json` | `config/bacnet-map.example.json` | indirizzi BACnet dei punti di ogni unità |
| `data/smart-clima.db` | – | **database** con lo schema già pronto, le chiavi VAPID per le notifiche e le unità dell'impianto (vedi sotto) |

Il database non fa parte del repository: viene creato dallo script (o al primo avvio, se non esiste).

## Configurazione

1. **`.env`**: imposta almeno `AC_IP` (IP del gateway BACnet). Opzionali: `SITE_NAME` (nome mostrato in app, titolo, icona PWA, notifiche), `PORT`, `HOST`, `TZ`, `DB_PATH`, `VAPID_SUBJECT`. Tutte le voci sono commentate in `.env.example`.
2. **Unità interne**: stanno nel database (tabella `unita`: id, nome, ordine). Al primo avvio se ne crea una per ogni `id` di `config/bacnet-map.json`, con nome provvisorio ("Unità 11").
3. **`config/bacnet-map.json`**: per ogni `id`, il tipo e l'istanza BACnet dei punti (accensione, setpoint, temperatura, modo, ventola, oscillazione, allarme…). Facoltativi `tempMin`/`tempMax`: i limiti del setpoint gestiti dal gateway (`TempRangeLower/UpperLimitStatus`, solo lettura); senza, valgono i limiti dell'app. Facoltativi anche `umidita`, `thermo`, `filtro` e `codice` (`HumidityStatus`, `ThermoStatus`, `FilterSign`, `MalfunctionCode`, solo lettura, mostrati sulla card dell'unità): se mancano, l'app li cerca al passo fisso di AC Smart 5 da `startStopCmd` (+56, +48, +4, +15); se il gateway non li dà, la card non li mostra. L'esempio usa la numerazione standard dei gateway LG; se il tuo impianto è diverso puoi rigenerare il file dall'elenco degli oggetti letto dal gateway:
   ```bash
   # metti l'elenco in scripts/oggetti-bacnet-letti.json, poi:
   node scripts/gen-map.js
   ```
   Il file è un array di coppie `["tipo,istanza", {"object-name": "ac_<Voce>_<id>", ...}]`.
4. Dopo l'avvio, **IP, porta locale UDP, timeout, intervalli e soglie** si possono cambiare anche dall'app (*Altro → Impostazioni*, protette da una conferma): quei valori sono salvati nel database e hanno la precedenza su `.env`.

I file `.env`, `config/bacnet-map.json` e `data/` sono nel `.gitignore`: la configurazione del tuo impianto resta sulla tua macchina.

## Avvio

```bash
npm start
```

Apri `http://<ip-del-computer>:3000` dal telefono (stessa rete). Dal browser del telefono puoi poi *Aggiungi a Home* per installarla come app.

### Provare senza impianto

```bash
npm run mock
```

Avvia l'app sulla porta 3100 con un **impianto simulato in memoria** e un database temporaneo: non apre alcun socket BACnet e non tocca l'impianto reale. Ideale per provare l'interfaccia e gli scenari.

Per vedere la schermata con l'impianto che non risponde:

```bash
MOCK_OFFLINE=on npm run mock
```

### Prima prova sull'impianto reale

Per controllare che la connessione funzioni senza inviare comandi, prima di avviare l'app:

```bash
node --env-file-if-exists=.env scripts/prova-lettura.js
```

Poi avvia l'app e prova i comandi con calma, uno alla volta. Ogni comando passa dal server, che lo valida e invia solo ciò che cambia rispetto allo stato letto.

## Notifiche push e accesso da fuori casa

- Le notifiche push richiedono **HTTPS** (con l'eccezione di `localhost`). Per usarle dal telefono serve un indirizzo HTTPS, per esempio tramite un reverse proxy o un tunnel con dominio fisso.
- **Accesso con PIN.** Al primo avvio l'app chiede di creare un PIN di 8 cifre: chi apre l'app per primo lo sceglie, quindi aprila subito dopo l'installazione. Ogni dispositivo resta collegato 30 giorni; dopo 5 PIN errati dallo stesso indirizzo i nuovi accessi si bloccano per 15 minuti. Il PIN si salva solo come hash (scrypt con sale).
- **Altro → Accesso** (solo col PIN principale): dispositivi collegati, «Scollega tutti gli altri», cambio PIN (gli altri dispositivi dovranno reinserirlo) e **PIN ospiti** con nome e scadenza: alla scadenza o alla revoca i dispositivi dell'ospite vengono scollegati. Gli ospiti usano l'app ma non vedono la sezione Accesso e non cambiano le impostazioni di sistema.
- **PIN dimenticato**: sul server dell'app `npm run reset-pin` toglie il PIN e scollega tutti i dispositivi; alla prossima apertura l'app ne chiede uno nuovo.
- Il PIN non sostituisce una VPN o un tunnel con autenticazione se esponi l'app su internet.
- Le chiavi VAPID vengono generate al primo avvio e salvate nel database. Se perdi il database, i telefoni dovranno riattivare le notifiche.

## Installazione su Raspberry Pi

Consigliato un utente dedicato senza `sudo` (qui `clima`): app e runner del deploy girano con lui, come servizi utente systemd.

```bash
# con un utente amministratore
sudo adduser --disabled-password --gecos "" clima
sudo loginctl enable-linger clima      # i servizi di clima partono all'accensione, senza login
```

Poi, come `clima`: installa Node 24 con [nvm](https://github.com/nvm-sh/nvm), ripeti i passi di installazione (`npm ci --omit=dev` al posto di `npm install`) e crea il servizio in `~/.config/systemd/user/smart-clima.service`:

```ini
[Unit]
Description=Smart Clima

[Service]
WorkingDirectory=%h/Smart-clima-bacnet
ExecStart=/bin/bash -c '. %h/.nvm/nvm.sh >/dev/null && exec node --env-file-if-exists=.env src/server.js'
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now smart-clima
journalctl --user -u smart-clima -f      # log dell'app
```

Un solo server alla volta verso lo stesso impianto: due istanze attive eseguirebbero gli scenari due volte.

### Copie del database

L'app salva una copia al giorno in `data/backup/` (ultime 7) e una prima di ogni aggiornamento dello schema. Per tornare a una copia:

```bash
systemctl --user stop smart-clima
cd ~/Smart-clima-bacnet/data
mv smart-clima.db smart-clima.db.prima && rm -f smart-clima.db-wal smart-clima.db-shm
cp backup/giornaliero-AAAA-MM-GG.db smart-clima.db
systemctl --user start smart-clima
```

Per tornare a una versione precedente dell'app: *Actions → Deploy → Run workflow* scegliendo il tag precedente (es. `v1.0.0`); se quella versione aveva aggiornato lo schema, il ripristino della copia `prima-della-migrazione-…` riporta anche il database a prima.

Le copie stanno sulla stessa scheda: ogni tanto portane una anche fuori dal Raspberry (es. `scp`).

## Aggiornare

```bash
git pull
npm install
```

Poi riavvia il server. Se l'app sembra non aggiornarsi, ricarica la pagina senza cache (Cmd/Ctrl+Shift+R): la PWA tiene una copia dei file.

## Deploy automatico (Raspberry)

`ci.yml` esegue i test su ogni PR. Il deploy parte **solo quando si pubblica un tag `v*`** da `main` (es. `git tag v1.0.0 && git push origin v1.0.0`) o a mano da *Actions → Deploy*: `deploy.yml` lancia `scripts/deploy.sh` su un runner GitHub self-hosted con label `smart-clima`, che copia il codice, esegue `npm ci --omit=dev`, riavvia il servizio con `systemctl --user` e controlla che sia ripartito. `.env`, `data/` e `config/bacnet-map.json` non vengono mai toccati.

1. **Prima del runner**, se il repository è pubblico: *Settings → Actions → General* → richiedi l'approvazione per i workflow delle PR esterne e non approvarli mai. Il runner gira sulla rete dell'impianto con un utente che può comandarlo.
2. Installa il runner come l'utente dell'app (es. in `~/actions-runner`) seguendo *Settings → Actions → Runners → New self-hosted runner*, aggiungendo a `./config.sh` `--labels smart-clima`. Invece di `./run.sh`, avvialo come servizio utente (`~/.config/systemd/user/actions-runner.service` con `ExecStart=%h/actions-runner/run.sh`, `Restart=always`, `KillMode=process`).
3. Variabili di repository (*Settings → Secrets and variables → Actions → Variables*): `DEPLOY_ENABLED=true`, `DEPLOY_DIR` (cartella dell'app sul Raspberry), `DEPLOY_SERVICE` (default `smart-clima`).

## Idee e roadmap

Cose non ancora fatte, in ordine sparso. Contributi benvenuti.

- **Gestione delle unità dall'app**: rinomina e ordine delle unità (oggi nel database, con nomi provvisori al primo avvio).
- **Setpoint su più unità scelte** in un solo comando (oggi: una unità alla volta, un ambiente o "Applica a tutte").
- **Accesso da fuori casa protetto**: l'app ha un PIN; per esporla fuori casa resta consigliato un tunnel con autenticazione o una VPN.
- **Gruppi di AC Smart**: non sono esposti via BACnet; si potrebbero importare dall'interfaccia web di AC Smart o da un file.
- **Prese smart** (es. Shelly) per carichi elettrici collegati al riscaldamento, come gli scaldasalviette.
- **Notifiche via email** in aggiunta alle push.
- **Modalità Auto negli scenari**: esclusa per ora (logica complessa); Ventilazione e Deumidificazione sono già fasi a tempo.

## Sviluppo

Si lavora su branch `feature/<nome>` e si porta in `main` con una pull request.

```bash
npm test        # test della logica e del motore scenari (impianto simulato)
npm run lint    # ESLint: da passare prima di ogni pull request
npm run mock    # app completa con impianto simulato
```

Struttura: `src/` (server, motore scenari, adattatori BACnet e simulato), `public/` (PWA), `config/` (esempi di configurazione), `scripts/` (setup e strumenti), `test/`.
