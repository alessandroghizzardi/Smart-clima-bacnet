# Note per il codice · Scenari

> Questo file è il **riferimento unico** per la logica degli scenari. Le note sui canvas di Claude Design possono essere superate: in caso di differenza vale questo file.

## Programma: calendario settimanale (server)
Gli scenari partono **solo dal calendario**: nella scheda Programma c'è una griglia con una riga per scenario e una casella per giorno. Casella piena = lo scenario gira quel giorno. Uno scenario appena salvato non ha giorni: si mette in calendario toccando le sue caselle.
- **Più scenari nello stesso giorno**, su unità diverse: **un'unità sta in un solo scenario al giorno**. Toccare una casella con unità già usate quel giorno non scrive nulla e apre «unità già usate» [03]: «Metti <nuovo>» toglie gli altri scenari da quel giorno (e, a scelta, dagli altri giorni in conflitto: «Vale anche per»), «Tieni <vecchio>» non cambia nulla. Nella griglia queste caselle sono a righe.
- **La giornata è di mezzanotte in mezzanotte.** A mezzanotte parte lo scenario del giorno dopo; uno scenario di ieri che oggi non è in calendario si chiude e **spegne le sue unità**, tranne quelle che uno scenario di oggi sta già comandando. Senza scenario, quindi, l'impianto si spegne. Una fase che passa la mezzanotte continua se lo scenario è anche nel calendario di oggi.
- **Decisione del giorno**: a ogni controllo (ogni 5 minuti) e subito dopo ogni cambio dall'app il server confronta le caselle di oggi con gli scenari in corso: prima chiude quelli che non devono più girare, poi fa partire o prosegue quelli di oggi. Per ognuno legge le unità via BACnet, confronta con la fase corrente e scrive solo ciò che serve. Un'operazione alla volta.
- **Avvio**: uno scenario risulta partito solo se almeno un comando va a buon fine; se l'impianto non risponde o rifiuta tutto riprova al controllo successivo (nel banner «avvio»). Se falliscono solo alcuni comandi parte con un avviso e riprova.
- **Togliere la casella di oggi** a uno scenario in corso chiede se spegnere anche le sue unità [30]: lo scenario si ferma subito e non gira più in quel giorno della settimana.
- **Interrompi oggi** [04] (tutti gli scenari di oggi, o uno solo dal dettaglio): si fermano per oggi, il calendario non cambia, domani ripartono. **Interrompi tutto** [06]: si fermano gli scenari di oggi e si svuotano tutte le caselle; gli scenari restano salvati. Entrambi chiedono se spegnere le unità.
- **Elimina scenario** [07]: elimina lo scenario e le sue caselle; se è in corso chiede se spegnere.
- **Modifica** di uno scenario in calendario: se le nuove unità sono già usate da un altro scenario in uno dei suoi giorni, «unità già usate» [31] propone di togliere lo scenario da quei giorni oppure di tornare al passo Impianti.
- L'orario di riferimento è quello del server (fuso dell'impianto).

## Fasi a orario
Ogni fase ha: nome, temperatura target, 'fino a' (ora) e, a scelta, oscillazione lamelle; la modalità dello scenario è Raff., Risc., Vent. o Deum.; ogni fase può inoltre essere solo Vent. o solo Deum. (nome e orari, nessuna temperatura: le unità si accendono in quella modalità) oppure Spento.

**Selettore del tipo di fase** (stesse icone del selettore delle modalità; il server valida le stesse regole): in uno scenario Raff. o Risc. è attivo solo il tipo a temperatura dello scenario (l'altro è grigio), più Vent., Deum. e Spento. In uno scenario Vent. o Deum. sono attivi solo Deum., Vent. e Spento; Raff. e Risc. restano grigi (non esistono fasi a temperatura). Spento è disponibile solo dopo la prima fase. Passando a uno scenario Vent./Deum. le fasi a temperatura diventano del tipo dello scenario; tornando a Raff./Risc. diventano a temperatura con target di default. Auto non è disponibile. La prima fase ha anche l'ora di inizio (scelta nella fase, non nello scenario); ogni fase successiva parte quando finisce la precedente. Una fase può andare dalla sera alla mattina dopo (non serve che la fine sia 'dopo' l'inizio). I giorni non sono nello scenario: si scelgono nel calendario di Programma. Cambio di fase: il ciclo da 5 min vede che l'ora è passata e applica la nuova fase (ritardo max 5 min). 'Salta alla fase 2' forza l'avanzamento subito.

## Fase 'Spegni impianto'
È un tipo di fase (ON/OFF nell'editor): nessun orario di fine, nessun target. Può essere una sola e l'ultima; parte quando finisce la fase precedente e spegne tutte le unità dello scenario. Lo scenario resta «di oggi» con le fasi finite (banner «finito»); il giorno dopo riparte solo se è in calendario. Se l'ultima fase è a orario e finisce senza «Spegni impianto», le unità restano come sono fino a mezzanotte: lì vale la regola della giornata (senza scenario si spengono).

## Unità spente a mano
Nelle fasi a temperatura, Vent. e Deum. il ciclo da 5 minuti distingue **spenta a mano** da **spenta dal programma**. Se un'unità accesa in questa fase risulta spenta senza che l'abbia spenta il programma (dall'app, dal comando a muro o da AC Smart), resta spenta fino al **cambio di fase**: lì rientra con la fase nuova. Se qualcuno la riaccende prima, rientra subito nel programma (setpoint e modalità della fase). Le unità spente dal mantenimento «si spegne» o da «Spegni impianto» non contano come spente a mano. Nemmeno quelle per cui lo spegnimento del programma è finito in errore (timeout o altro) ma che al controllo dopo risultano spente: il comando era arrivato lo stesso (`sospesi` nella run). Nel dettaglio dello scenario compaiono in «Impianti» con il chip «A mano», nel banner come «N spente a mano»; ogni passaggio finisce nel registro. Lo stato (`accese`, `mano`) è nella run e sopravvive al riavvio. Le unità in attesa della «Partenza differita» non sono state accese dal programma, quindi non contano come spente a mano.

## Mantieni temperatura (opzionale, per fase)
Un solo flag nell'editor della fase, con tre soglie. Esempio riscaldamento, programma 20,0°: **target 20,5** · **mantenimento 18,0** · **ritorno 18,5**.
- Finché la stanza (temperatura letta dalla singola unità) è sotto il target, l'unità segue il programma (20,0°).
- Quando raggiunge il target (20,5) il setpoint dell'unità passa al mantenimento (18,0) e lì resta.
- Se la stanza scende fino al ritorno (18,5) l'unità torna al programma (20,0) finché non raggiunge di nuovo 20,5. Tra 18,5 e 20,5 nulla cambia (isteresi).
- Controllo per unità ogni 5 minuti; si scrive solo se il valore differisce.
- Variante **"si spegne"**: invece del setpoint di mantenimento, al target l'unità si spegne e si riaccende al ritorno (la temperatura di mantenimento non serve).
- Tutto è per singola unità: ognuna usa la temperatura della propria stanza, le altre non cambiano.
- **Cambio di fase:** il ciclo continua. Un'unità in mantenimento ci resta, con le soglie della fase nuova: se era spenta in attesa del ritorno, riparte solo quando la stanza torna davvero giù, non insieme alle altre all'inizio della fase. Vale anche quando il fotovoltaico fa cambiare fase. Se la fase nuova non ha il mantenimento, l'unità parte con la fase nuova come prima. Prima di dicembre 2026 lo stato si azzerava e al cambio di fase ogni stanza sotto il target del mantenimento ripartiva subito: picchi da 8–10 kW alle 11 e alle 14.

Raffreddamento: stessa logica con segni invertiti (programma 24 → target 23,5 · mantenimento 26,0 · ritorno 25,5).
Due tipi di valori:
- **setpoint** inviati all'impianto (temperatura della fase, temperatura di mantenimento): dentro i **limiti letti dall'impianto** (`TempRangeLower/UpperLimitStatus` di ogni unità, sola lettura, oggi 16–26 °C). Per uno scenario vale l'intersezione dei limiti delle sue unità; se l'impianto non li espone valgono quelli dell'app. Il motore non scrive mai fuori dai limiti: porta il valore al limite e lo segnala nel registro.
- **soglie** confrontate con la temperatura della stanza (target del mantenimento, ritorno al programma): mai inviate all'impianto, quindi libere tra **10 e 30 °C**. Esempi: inverno 16 °C con «si spegne» e ritorno a 13 °C; estate 26 °C con «si spegne» e ritorno a 29 °C.

Coerenza (validata da app e server): riscaldamento mantenimento ≤ ritorno < target; raffreddamento target < ritorno ≤ mantenimento. Con «si spegne» il mantenimento non serve. Il target **può stare prima** della temperatura della fase (fase 20 °C, mantenimento da 19,5 °C: l'unità si ferma in anticipo). Solo per Raffreddamento e Riscaldamento. Gli scenari salvati col vecchio formato (Spinta iniziale / Mantenimento con soglia) vanno riaperti e salvati di nuovo: il vecchio mantenimento viene ignorato.

## Evita sbrinamento (opzionale, per fase, solo riscaldamento)
Interruttore «Evita sbrinamento» nell'editor della fase, sopra «Partenza differita» e «Mantieni temperatura»; nelle fasi è il campo `gradini: true` (JSON delle fasi, nessuna migrazione). Esiste solo in riscaldamento: negli altri modi il server lo scarta senza errore. Le fasi salvate prima non lo hanno.

**Perché:** se la fase parte con la stanza fredda e un target alto, l'unità chiede il massimo. Il compressore va ad alta frequenza, la batteria esterna gela e l'impianto fa molti sbrinamenti. Salendo a gradini il compressore spinge meno; il prezzo è che il target arriva più tardi.

Regole (costanti `GRADINI` in `src/engine/logic.js`), per singola unità, a ogni ciclo, con la temperatura della sua stanza:
1. **Primo gradino:** alla prima decisione della fase per quell'unità, `max(16, stanza + 2)` arrotondato al grado sopra (stanza 13° o 14° → 16°, 15° → 17°, 14,5° → 17°). Se il primo gradino arriva al target, cioè la stanza è a meno di 2° dal target, niente gradini: l'unità va subito al target.
2. **Gradini di 1°:** si sale al gradino dopo quando la stanza arriva a `gradino − 0,5`. Se nel frattempo la stanza è corsa avanti, si saltano i gradini già superati.
3. **Stanza ferma:** dal **secondo** gradino, se per **60 minuti** la stanza non supera la temperatura più alta raggiunta su quel gradino, si sale comunque al gradino dopo, a qualunque distanza dal gradino. Un calo, per esempio durante uno sbrinamento, non azzera il conteggio, e tornare alla stessa temperatura non lo fa ripartire. Esempio: 30 minuti a 15°, 2 a 14°, poi di nuovo 15°: sono 32 minuti, e dopo altri 28 si sale. Solo una temperatura più alta fa ripartire l'ora, e a ogni cambio di gradino il conteggio riparte da capo. Il **primo** gradino non ha questa regola: sale solo quando la stanza arriva a mezzo grado. Così una stanza molto fredda, a 10°, non arriva al target a forza di attese, con sbrinamenti per tutta la salita. Nello stato dell'unità `top` è la temperatura più alta raggiunta sul gradino, `da` il minuto in cui è stata raggiunta e `primo: true` indica il primo gradino.
4. **Fine:** l'ultimo gradino è il target. Quando il gradino dopo sarebbe il target, l'unità torna al comportamento normale (programma e mantenimento). Nella stessa fase i gradini non ripartono, neanche per un'unità spenta a mano e riaccesa o rimasta un ciclo senza lettura: il suo stato resta nella run.
5. **Mantenimento:** ha la precedenza. Se durante i gradini la stanza raggiunge il target del mantenimento, l'unità passa al mantenimento come sempre.
6. **Lettura mancante:** il gradino resta e l'ora continua a scorrere.
7. **Cambio di fase:** lo stato delle unità si azzera, quindi i gradini possono ripartire con la fase nuova.

I setpoint dei gradini sono gradi interi, tenuti nei limiti dell'impianto. Ogni cambio di gradino va nel registro (`Cucina gradino 17,0° (stanza 15,5°)`). Nel dettaglio dello scenario l'unità mostra il chip «Gradino 17,0°»; le fasi con l'opzione hanno il chip «Evita sbrinamento».

Esempio, target 20°: stanza 13,0° → 16°; stanza 15,5° → 17°; stanza 16,5° → 18°; stanza che per un'ora non supera 17,2° → 19°; stanza 18,5° → 20° (target), poi tutto come prima.

Lo stato di sbrinamento dell'unità esterna **non si può leggere**. Il gateway non riceve i dati delle unità esterne: tutti gli `outdoor_*`, compreso `DEFROST`, valgono sempre 0, anche durante gli sbrinamenti veri (verificato leggendo ogni 2 minuti tutti gli oggetti del gateway durante uno sbrinamento). Nessun altro oggetto lo segnala: cambiano solo temperatura e umidità delle stanze. La logica usa quindi solo la temperatura delle stanze.

## Consenti boost (opzionale, per fase, riscaldamento e raffreddamento)
Riga «Consenti boost» con − e + nell'editor della fase, sotto «Evita sbrinamento» e sopra «Partenza differita». Nelle fasi è il campo `boost`: gradi interi da 0 a 5, e lo 0 non si salva (JSON delle fasi, nessuna migrazione). Si può usare con o senza gradini.

**Perché:** una stanza che non arriva al target con il setpoint al target (unità piccola, muri freddi) può arrivarci chiedendo all'unità un po' di più.

Regole (costanti `GRADINI.fermo` e `BOOST` in `src/engine/logic.js`), per singola unità:
1. **Quando:** l'unità è già al target (gradini finiti o mai partiti) e la stanza è ferma da **60 minuti**, con la stessa regola dei gradini: in riscaldamento non supera la sua temperatura più alta, in raffreddamento non scende sotto la sua più bassa. Con i gradini l'ora parte dalla fine dei gradini.
2. **Quanto:** il setpoint va a target ± 1°, poi un grado ogni ora di stanza ferma, fino a target ± boost (sopra in riscaldamento, sotto in raffreddamento).
3. **Fine:** quando la stanza raggiunge il target, il setpoint torna al target e la stanza è «al target».
4. **Mantenimento:** ha la precedenza, come per i gradini.
5. **Limiti:** il setpoint resta nei limiti dell'impianto. Se il boost li supera, il registro lo scrive una volta (`Cucina boost 26,0° (stanza 20,0°, 27,0° è fuori dai limiti dell'impianto)`).

Ogni cambio di boost e il ritorno al target vanno nel registro (`Cucina fine boost, torna a 25,0° (stanza 25,0°)`). Nel dettaglio dello scenario l'unità mostra il chip «Boost 21,0°»; le fasi con l'opzione hanno il chip «Boost +2°» (raffreddamento «Boost −2°»). Stato dell'unità: `stato: 'boost'`, con `top` e `da` come nei gradini; anche `salita` li tiene quando la fase ha il boost.

### Velocità durante il boost
Nel pannello del boost, visibile solo con boost > 0: Min, Med, Max, Auto, con preselezionata la velocità della fase (Ventilatore, di default Auto). Se resta quella, il boost non tocca la velocità; se se ne sceglie un'altra vale la regola sotto. Nelle fasi è il campo `boostVentola` (codice ventola 1–4): il server lo tiene solo se c'è il boost ed è diverso dalla velocità della fase. Riportando il boost a 0 l'app lo toglie. Regole in `logic.ventolaBoost`, per singola unità:
1. **Ingresso:** al primo gradino di boost salva la velocità letta (`ventolaPrima`, mai ricalcolata) e scrive quella scelta. Se la velocità letta è sconosciuta non tocca nulla.
2. **Uscita:** quando il boost finisce (stanza al target o mantenimento) rimette `ventolaPrima`. Lo stesso se l'opzione viene tolta a boost in corso o se la fase cambia in pieno boost (anche verso «Spegni impianto» o fuori orario).
3. **A mano:** se durante il boost la velocità cambia dall'app, dal comando a muro o da AC Smart, vale quella scelta a mano fino al cambio di fase: nessuna scrittura di velocità, neanche quella della fase, e niente ripristino. Il registro lo scrive una volta. Un comando di velocità non riuscito non conta come cambio a mano.
4. **Mantenimento:** se vince prima che il boost parta, la velocità non cambia.

Un'interruzione o un fermo dello scenario a boost in corso non rimette la velocità. Il chip della fase diventa «Boost +2° · Max».

## Partenza differita (opzionale, per fase, riscaldamento e raffreddamento)
Sezione «Partenza differita» nell'editor della fase, tra «Consenti boost» e «Mantieni temperatura»; nelle fasi è il campo `differita: {minuti, unita}` (JSON delle fasi, nessuna migrazione). Solo in riscaldamento e raffreddamento: negli altri modi il server lo scarta senza errore. È indipendente da «Evita sbrinamento» e si può accendere insieme.

**Perché:** non chiedere il massimo a tutte le unità nello stesso momento, per avere meno carico sulle unità esterne e sulla linea elettrica.

Controlli: **«Avvia nuove unità ogni»** da 5 a 60 minuti a passi di 5 (predefinito 30) e **«Avvia N unità alla volta»** da 1 al numero di unità dell'impianto (predefinito 3). Sotto, una riga calcolata sulle unità dello scenario: «Con 7 unità: **3 gruppi**, l'ultimo parte entro 1 h», oppure «partono tutte insieme».

Regole (funzioni `codaDifferita` e `avanzaDifferita` in `src/engine/logic.js`):
1. **Coda:** si calcola una volta, al primo ciclo della fase. Ci entrano le unità dello scenario **spente** in quel momento; quelle già accese passano subito alla fase. Se le spente sono al massimo `unita`, non serve coda.
2. **Ordine:** in riscaldamento dalla stanza più fredda, in raffreddamento dalla più calda; a parità l'ordine dello scenario; le unità senza lettura vanno in fondo.
3. **Gruppi** di `unita` unità. Il gruppo 1 parte subito.
4. **Gruppo dopo:** parte quando sono passati `minuti` dalla partenza del gruppo prima, oppure prima se tutte le stanze del gruppo prima sono **salite di 1°** (raffreddamento: **scese di 1°**) o hanno raggiunto il target. Un'unità senza lettura non conta come arrivata (resta il timer); un'unità spenta a mano conta come arrivata. Al massimo un gruppo per ciclo.
5. **Unità in attesa:** il programma non le accende e non le comanda. Se qualcuno la accende durante l'attesa, esce dalla coda e passa subito alla fase.
6. **Con «Evita sbrinamento»:** un'unità in attesa non ha stato, quindi quando parte i gradini si valutano con la stanza di quel momento.
7. **Cambio di fase:** la coda si azzera e, se la fase nuova ha l'opzione, si ricalcola. Fuori dalla coda le unità che restano in mantenimento (vedi «Mantieni temperatura»). La coda è nella run, quindi sopravvive al riavvio del server.

Registro: una riga quando si crea la coda e una per ogni gruppo che parte (`parte il gruppo 2 di 3 (…) · stanze del gruppo 1 salite di 1°`, oppure `· passati 30 minuti`). Nel dettaglio dello scenario il banner della fase mostra «Prossimo gruppo entro 18 min» e le unità in attesa il chip «In attesa · gruppo 2»; in Stato il banner dello scenario ha il chip «N in attesa»; le fasi con l'opzione hanno il chip «Partenza differita · 3 ogni 30 min».

## Collega a fotovoltaico (opzionale, per fase: temperatura, Vent. e Deum.)
Scheda «Collega a fotovoltaico» in «Opzionale» dell'editor della fase, la prima, spenta di default (tavole W3FFv). Si vede col fotovoltaico collegato, o se la fase lo ha già, per poterlo togliere. Nelle fasi è il campo `fv: { soglia, sotto }` (JSON delle fasi, nessuna migrazione): `soglia` in kW da 0 a 10 a passi di 0,5, `sotto` è `'spegni'` o `'precedente'`. Le fasi senza `fv` vanno come prima. «Spegni impianto» non lo ha: il server lo scarta.

- **Regola** (`logic.decidiFv`, pura): la fase vale solo se il fotovoltaico produce almeno `soglia` kW. Si controlla all'inizio e durante la fase. Al primo dato della fase vale quello che si legge. Poi lo stato cambia solo dopo **15 minuti di fila** dall'altra parte della soglia (`FV.conferma`). Se torna indietro prima, il conto riparte.
- **Soglia 0**: la fase vale sempre. Lo stesso **senza collegamento** (fotovoltaico spento in Configurazione o credenziali mancanti), più un avviso.
- **Dato che non arriva** (più vecchio di 15 minuti, Huawei irraggiungibile, limite di chiamate): l'impianto resta com'è e lo stato non cambia. Se manca dall'inizio della fase, nessun comando finché arriva.
- **Sotto soglia, «Spegni impianto»**: spegne le unità dello scenario una volta, ritentando quelle in errore. Un'unità accesa a mano dopo resta com'è fino al **cambio di fase** (`fv.mano`).
- **Sotto soglia, «Mantieni fase precedente»**: esegue le impostazioni della fase prima, con la sua partenza differita: le unità che devono partire lo fanno a gruppi, non tutte insieme. Se la fase prima è «Spegni impianto», spegne. Se è la prima fase della giornata, non manda comandi: resta quello che l'impianto sta già facendo.
- **Ripresa** dopo uno spegnimento: le unità ripartono **a gruppi**, con la partenza differita della fase se c'è, altrimenti 3 unità ogni 10 minuti (`FV.ripresa`). Le unità «a mano» restano fuori.
- **Stato** nella run (`r.fv`: attiva, contro, dal, dato, kw, spento, mano, ripresa), salvata nel kv `run:<id>`. Il conto dei 15 minuti sopravvive al riavvio. Si azzera al cambio di fase.
- **Lettura**: `energia.perProgramma()` legge l'ultimo dato salvato dal giro del fotovoltaico. Nessuna chiamata in più al cloud.
- **App**: `banner.fv` (soglia, sotto, attiva, kw, dato, senza, datoDal, da, alle, dalle, precedente). La scheda dello scenario (Home e Programma) e «Fase in corso» del dettaglio mostrano il chip «soglia X kW» e l'avviso delle tavole A-Stati-fv: in attesa di conferma, spento, fase precedente, dato che non arriva.
- **Registro e notifiche**: ogni cambio (sotto o sopra soglia, dato perso o tornato) finisce nel registro. Spegnimento e ripresa mandano anche una notifica «fotovoltaico».

## Notifiche
Dal ciclo di controllo, a tutti i telefoni iscritti (regole in `src/engine/avvisi.js`, invio in `runner.js`); toccandole si apre lo scenario.
- **Cambio fase** (anche con «Salta alla fase»): «Inverno · fase 2 di 3» / «Notte · ventilazione fino alle 06:30».
- **Mantenimento**: unità entrate in mantenimento («Camera 1 e Cucina in mantenimento a 18 °C», oppure «spente fino al ritorno») e unità **di nuovo a regime** («Bagno tornata a regime a 20,5 °C»). Una notifica per tipo e per ciclo, con le unità raggruppate; nel ciclo del cambio fase vale solo la notifica della fase.
- **Partenza da calendario** («Inverno · partito») e **fine giornata** a mezzanotte («Oggi non è in calendario: 3 unità spente»); fasi di oggi finite (non dopo «Spegni impianto», già avvisato entrando).
- **Interruzioni dall'app** (interrompi oggi, interrompi tutto, scenario eliminato), così le vedono anche gli altri telefoni.
- Nessuna notifica se l'impianto non risponde (lo segnala già il controllo delle letture).

## Impianti dello scenario
Scelta per ambiente (lista a scorrimento) oppure per singole unità; salvata come elenco di unità (id) più nome gruppo. Il conteggio unità nelle card è calcolato, non salvato.

## Programma e dettaglio (app)
- **Programma**: griglia della settimana (oggi sottolineato; in fondo, per ogni giorno, le unità usate su 13), «In corso oggi» con un banner per scenario di oggi, unità libere oggi, «Interrompi oggi» / «Interrompi tutto», elenco degli scenari con «Nuovo scenario». Casella appena accesa con bordo verde per qualche secondo; un secondo tocco la toglie.
- **Banner**: la stessa scheda (`schedaOggi`) in Home, in Programma e nel dettaglio. In corso: modalità, nome, fase X di Y, target, unità, barra fino alla fine della fase e «Poi:»; se servono, i chip «N spente a mano» e «N in attesa» (partenza differita). In attesa: «parte alle». Interrotto: la scheda resta fino a mezzanotte, «Interrotto per oggi» con l'ora (Home e Programma). Nessuno scenario: in Programma, riquadro tratteggiato con le unità libere.
- **Anello delle card unità**: per un'unità di uno scenario in corso in una fase a temperatura (non a mano, stesso modo) si riempie verso la temperatura di arrivo della fase (`arrivo` del banner: il target del mantenimento se c'è, altrimenti quello della fase), non verso il setpoint del gradino o del boost; vuoto a 10° o più di distanza. Card piena quando la stanza arriva lì o l'unità è in mantenimento. Le altre unità usano il setpoint letto.
- **Dettaglio**: fase in corso, con «Prossimo gruppo entro…» se ci sono unità in attesa della partenza differita (o «parte alle», «interrotto oggi alle…», «oggi non è in corso» con i giorni del calendario); se è in corso, «Oggi» con la barra delle 24 ore del passo 3 e la linea dell'ora attuale; fasi; «Impianti» ad accordion, chiuso di default: una riga per unità in ordine di id con nome, «Gruppo N», stato (dalla run se è in corso, altrimenti dalla lettura; «In attesa · gruppo N» per la partenza differita) e temperatura della stanza; cronologia; «Salta alla fase», «Modifica», «Duplica» ed «Elimina» (questi due solo se non è in corso), «Interrompi oggi».
- **Wizard**: nome e modalità, impianti, fasi, riepilogo; un solo «Salva». Lo scenario nasce senza giorni (anche una copia).

## Dati / persistenza
Tabella `scenari` (nome, modalità, unità, fasi come JSON; la colonna `giorni` è dismessa e vale `[]`), `calendario` (una riga per casella piena: scenario, giorno 0 = domenica … 6), `interruzioni` (scenario, data, ora: «Interrompi oggi»; si puliscono i giorni passati). Lo stato di ogni scenario in corso è in `kv` (`run:<id>`: data, fase, stato di ogni unità — salita, target, mantenimento o gradino con il suo inizio —, ultimo controllo) e sopravvive al riavvio: si riprende dal controllo successivo. Il vincolo «un'unità in un solo scenario al giorno» lo controlla il motore prima di scrivere (le unità sono JSON).

## Header data/ora impianto
In prova sulla home scura: data e ora lette dall'impianto (non dal telefono), con pallino verde se l'ultima lettura è recente. Se la lettura è più vecchia di 10 min il pallino diventa ambra/rosso.

## Registro
- Conserva gli ultimi 3 mesi, come lo storico delle letture (potatura all'avvio e ogni 6 ore, indice su `ts`).
- `/api/log` è paginato a cursore (`?before=<id>&limit=30&q=<testo>`); in "Altro" scorre in una finestra propria, 30 voci per volta.
- I comandi sono scritti in modo leggibile ("Camera 1: spenta", "Cucina: setpoint 19 → 21 °C").

## Navigazione
Rotte con hash: `#/stato`, `#/grafico`, `#/programma`, `#/programma/<id>` (i vecchi `#/scenari…` portano lì), `#/ambienti`, `#/altro`, `#/unita/<id>`. Ricaricando si resta sulla stessa pagina; funzionano avanti/indietro del browser e il gesto indietro del telefono. Gli editor non hanno rotta propria: ricaricando si torna alla pagina di partenza.
