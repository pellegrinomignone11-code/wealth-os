# QA Center

Collaudo automatico sul telefono, presente **solo nelle build QA**: il modulo `qa/center.js` viene caricato dal pacchetto QA, mai dal bundle dell'app. Si apre da **Altro → QA Center**. Base: Foundation PR #18 @ `23ca9ad`. F003-1 resta **aperto come blocco di produzione** ed è riportato nel report.

## Riuso

| Componente | Origine | Uso |
|---|---|---|
| Runtime del runner | `engine/accounts/qa/runner/runtime.js` (Phase 02) | Profili, stati, database sintetici del runner e loro pulizia, blocco esclusivo (Web Locks), guardia sul cambio di build, stato riprendibile |
| Prove native | `engine/accounts/qa/runner/suites.js` (Phase 02) | 13 prove su IndexedDB reale (A02…K01); A-J01 è sostituita da S01, perché verifica la shell della Phase 02 |
| Suite Node | `engine/**/*.test.js`, invariate | Eseguite nel browser del telefono con `node:test`/`node:assert` sostituiti da `src/qa/shims/`; il loro `memoryStore()` diventa un database IndexedDB reale del runner (`memory-on-indexeddb.js`), con lo stesso hook di iniezione dei guasti |

Nessun test duplicato e nessuna modifica al motore. Tre file sono aggiunti solo nel bundle QA:
- gli adattatori in `src/qa/shims/`;
- la regola di risoluzione dei percorsi del runner;
- la regola che porta `memoryStore` dei test su IndexedDB.

## Profili

| Profilo | Contenuto | Durata in Chromium |
|---|---|---|
| Quick Test | S01, S02, A02, B01, D16, D17, F01, G01, N-D36 (7), N-F002 (8), N-REC (18) | ~15 s |
| Full Certification | Quick + B02, C01, C02, G02, H01, N-CARD (15), N-QE (6), N-ACC (14), N-HARD (6), N-BASE (6), N-CORE (16) | ~20 s |
| Stress Test | Full + I01 (320 passi generativi), K01 (benchmark 1.000 eventi), N-ADV (9) | ~25 s |

Su iPhone i tempi saranno maggiori.

## Prove

- **S01 Commit e service worker.**
  - `BUILD.json` del pacchetto: versione = pagina, albero pulito.
  - Worker controllante della stessa versione.
  - Cache della build presente, nessun `index.html` in cache.
  - Ogni file in cache con lo SHA-256 di `BUILD.json`.
  - Offline o senza `BUILD.json`: BLOCKED.
- **S02 Compatibilità.** La versione dell'archivio IndexedDB attivo non supera quella della build (nessun downgrade) e coincide con essa. Senza `indexedDB.databases()`: BLOCKED.
- **Persistenza, integrità finanziaria, backup, restore, annullamento:** prove Phase 02 (G01, F01, H01, B01…) e suite N-BASE, N-ACC, N-CORE.
- **Regressioni D35 e D36:** N-D36, N-F002, N-REC su IndexedDB reale, G02 (connessioni indipendenti, abort, quota iniettata).
- **Isolamento:** il verdetto vale solo per l'**intervallo certificato** tra due istantanee del libro attivo, una prima del collaudo e una al punto di certificazione (D57, sotto). Nel report escono solo l'esito, le due revisioni, i due istanti, booleani e conteggi, mai identificativi, digest o contenuti.

## Checkpoint (chiusura e riapertura)

| ID | Prova | PASS solo se |
|---|---|---|
| C01 | Chiusura completa e riapertura | nuova sessione del browser (un semplice ricaricamento non basta) e dati sintetici intatti |
| C02 | Riapertura offline | nuova sessione, rete assente (`BUILD.json` irraggiungibile) e dati intatti |
| C03 | Aggiornamento a una nuova build | versione cambiata e dati intatti |

**Prepara** crea un database sintetico del runner con un movimento. All'apertura successiva del QA Center la verifica è automatica; senza evidenza il checkpoint resta in attesa (NOT RUN nel report).

## Verifiche fisiche (mai simulate)

| ID | Stato | Motivo |
|---|---|---|
| P01 | BLOCKED | durabilità dopo interruzione improvvisa: non verificabile via software, durabilità strict non attiva |
| P02 | BLOCKED | saturazione reale della quota: il QA Center non satura il dispositivo |
| P03 | NOT RUN | due schede Safari reali: prova manuale |
| P04 | NOT RUN | VoiceOver, leggibilità e resa grafica: prova manuale |
| P05 | NOT RUN | riavvio fisico del telefono: prova manuale |

## Report JSON

**Esporta report JSON** usa il foglio di condivisione di iOS o, in sua assenza, lo scaricamento. Schema `wealth-os-qa-center-report-1`:
- **build:** versione, commit, worker, database, versione del backup con piani;
- **dispositivo:**
  - modello, indicato a mano perché Safari non lo espone;
  - versione iOS dallo user agent;
  - modalità Safari o standalone;
  - schermo e lingua;
- **archivio:** spazio usato/quota e persistenza;
- **collaudo:** profilo, inizio, fine e durata; riepilogo PASS/FAIL/BLOCKED/NOT RUN/SKIP; prove con asserzioni ed evidenze; isolamento;
- **altre voci:** checkpoint, verifiche fisiche, blocchi di produzione (F003-1) e limiti.

## Osservazione per il motore (non modificato)

Con i guasti iniettati nelle transazioni, l'adattatore IndexedDB lascia rifiuti di promesse non gestiti (`ABORTED`) per richieste ancora pendenti al momento dell'abort. La causa era nel motore ed è stata corretta da Claude Code (D51).

### Sessione ed esito autorevole (Certification 006)

Un errore globale non porta con sé la prova della sua origine. Può essere un `unhandledrejection` o un `error` nato da un'eccezione in una callback asincrona, e venire da un timer tardivo di una prova precedente, dall'app o da una pulizia. Per questo il QA Center non lo addebita mai alla prova in corso.

- **Errori:** sono registrati sulla **sessione**. La fase e la prova in corso compaiono solo come contesto.
- **Esito della sessione:** è il risultato autorevole del collaudo (`report.verdict`).
  - **FAIL:** con qualunque errore della sessione, in qualunque fase; con attività controllate ancora pendenti; con una prova FAIL; con il libro attivo modificato (isolamento FAIL).
  - **NON CONCLUSIVO** (D55): con errori di provenienza ambigua o con isolamento non conclusivo o non verificabile. Mai PASS, e mai presentato come difetto della build.
  - **BLOCKED:** se una prova selezionata non è stata eseguita.
  - **PASS:** solo se tutto è pulito. Una sessione con errori inattesi non è mai PASS.
- **Ciclo di vita:** «in corso» → «in chiusura» → «conclusa».
  - In chiusura il runner ha finito tutte le prove. Ogni prova è un'attività tracciata, anche quando ignora il proprio timeout: dopo una tolleranza di 3 s il runner prosegue (prova BLOCKED), ma il lavoro resta pendente.
  - I database sintetici creati vengono verificati come eliminati (un nuovo tentativo, poi errore di pulizia).
  - La sessione si conclude solo senza attività pendenti e dopo 400 ms senza errori.
  - Con attività ancora pendenti dopo 15 s la sessione è **non conclusa**: FAIL finché non terminano, poi conclusa ma sempre FAIL.
- **Errori tardivi e separazione tra sessioni:** un errore arrivato dopo la conclusione, prima della sessione successiva, appartiene ancora alla sessione (fase «dopo la conclusione») e ne rende l'esito FAIL. Un ricaricamento durante una sessione la lascia «interrotta» (FAIL). Fuori dalle sessioni non si registra nulla. Le regole della Certification 007 sono descritte sotto.
- **Ascoltatori:** un'unica coppia per pagina, installata una volta.
- **Report:** `session` (id, stato, errori con fase e contesto, attività pendenti) e `verdict` (esito e motivi). Il QA Center mostra «Esito della sessione».
- **Riproduzione:** `scripts/probe006.mjs` riproduce i due difetti senza modificare l'app. `qa-center.test` verifica errori durante una prova, tra due prove, tardivi in chiusura e dopo la conclusione, un'attività pendente e una sessione successiva pulita.

### Sessioni separate e isolamento alla conclusione (Certification 007, D55, D56)

- **Attività controllate** (prove, sonde, pulizia): appartengono alla sessione che le avvia, per identificativo. Una nuova sessione non parte finché la precedente ha attività pendenti («la sessione precedente ha attività ancora in corso»).
- **Errori globali:** nella prima sessione della pagina appartengono alla sessione (FAIL, come sopra). Se sulla pagina è già partita un'altra sessione, la provenienza non è dimostrabile: l'errore va in `session.ambiguousErrors` con le sessioni possibili (`possibleSessions`) e non è attribuito a nessuna, né a posteriori alla precedente.
- **Isolamento:** l'istantanea finale si prende alla conclusione effettiva della sessione, dopo che ogni attività controllata è terminata (anche per una sessione non conclusa che termina più tardi). Fino ad allora l'isolamento è «IN CORSO». Dalla Certification 008 l'istantanea segue il contratto D57.
- **Sincronizzazione dei test:** una sonda QA dormiente (`WEALTH_QA_FAULT('SESSION', fase, id)`) segnala le fasi reali (`draining`, `unsettled`, `concluded`); i test non usano attese temporali per le fasi della sessione.

**D55 — Certificazione non conclusiva (approvata dal PO, 14 dicembre 2026).** Un errore globale di provenienza ambigua rende la sessione **NON CONCLUSIVO**. Per ottenere una sessione certificabile occorre ricaricare la pagina; il QA Center lo indica nel motivo dell'esito.

**D56 — Isolamento conservativo (approvata dal PO, 14 dicembre 2026).**
- **PASS:** libro attivo identico.
- **FAIL:** creazione del primo libro, cambio del libro attivo, restore durante la sessione, libro che non si riproduce, qualunque altra differenza.
- **NON CONCLUSIVO:** stesso libro e generazione, solo comandi validi aggiunti in coda e libro che si riproduce. La presenza di comandi validi in coda non prova da sola la loro origine: nessuna responsabilità viene attribuita (`origin: 'NON DIMOSTRATA'`, `appendedCommands`).
- **EXTERNAL:** ammesso solo con una prova dimostrabile della provenienza esterna. Il QA Center oggi non dispone di tale prova, quindi non produce questo stato.

### Certificazione basata su istantanee (Certification 008, D57, D58)

**D57 — Snapshot-Based Certification (approvata dal PO, 15 dicembre 2026).**

- **Istantanea:** una **sola transazione IndexedDB readonly** su tutti gli store del database attivo (`wealth-os-v5`). Il control row (revisione, generazione, libro attivo) si legge nella stessa transazione dei dati.
- **Punto di linearizzazione:** IndexedDB serializza una transazione readonly rispetto a ogni transazione readwrite con ambito sovrapposto; quella transazione copre tutti gli store, quindi ogni scrittura. L'istantanea mostra il database esattamente com'era in un punto di quell'ordine. Il punto è identificato dalla revisione letta nell'istantanea e verificabile: una scrittura del motore avvenuta dopo porta la revisione oltre `toRevision`.
- **Intervallo certificato:** da S0 (prima della prima prova, dentro il lock esclusivo QA) a S1. S1 si acquisisce al **punto di certificazione**: dopo la fine di ogni attività controllata, del cleanup e della quiete di chiusura (fase `certifying`). Il report riporta `certifiedInterval` con `from`/`to` (istanti di acquisizione) e `fromRevision`/`toRevision`.
- **Copia congelata:** dopo la lettura ogni analisi (confronto, replay, classificazione) lavora su una copia in memoria (porta `memoryStore` del motore, che non viene modificato). Nessuna lettura successiva del database vivo può mescolare stati: il contratto non si basa su letture ripetute, timer o tentativi.
- **Verdetto:** riguarda solo l'intervallo certificato (`unchangedInInterval`). Il report non dichiara mai che il libro sia rimasto invariato dopo il punto di certificazione: il campo `activeBookUnchanged` non esiste più. Una scrittura successiva a S1 è fuori dall'intervallo e non è attestata in nessun senso.
- **Confronto:** S0 e S1 si confrontano store per store, riga per riga, in forma canonica.
- **Errori tardivi:** D55 resta separato. Un errore asincrono arrivato dopo il punto di certificazione si registra come errore della sessione o come errore ambiguo, secondo D55, e non modifica l'isolamento.

**D58 — Integrity Error Classification (approvata dal PO, 15 dicembre 2026).**
- **NON VERIFICABILE:** l'istantanea non è disponibile, per esempio database non apribile o transazione interrotta. Nulla è accertato e il verdetto è NON CONCLUSIVO.
- **FAIL con `integrity`:** errore d'integrità accertato. Il motore riproduce la copia congelata di S0 e di S1 (`exportBackup` → `verifiedSnapshot`, poi `decodeBackup`) e fallisce: per esempio `REPLAY_MISMATCH`. La copia non può cambiare durante la verifica, quindi l'errore non è una lettura instabile.
- **Classificazione dell'intervallo:**

| Esito | Condizione |
|---|---|
| PASS | S1 identico a S0 e S0/S1 integri |
| NON CONCLUSIVO (D56) | stesso libro e generazione, solo comandi validi in coda, S1 integro; origine non dimostrata |
| FAIL (D56) | creazione del primo libro, cambio del libro attivo, restore, righe riscritte, qualunque altra differenza |
| FAIL (D58) | errore d'integrità accertato in S0 o S1 |
| NON VERIFICABILE | istantanea non disponibile |

**Garanzie**
- Con PASS, ogni store del database attivo al punto S1 è identico, riga per riga, allo stato al punto S0. La modifica netta nell'intervallo è nulla.
- Ogni scrittura del motore che modifica il control row o il libro attivo incrementa la revisione. Con PASS quindi `fromRevision = toRevision`.
- La preparazione di un libro candidato (`stage`: restore, migrazione, libro vuoto) non incrementa la revisione. Aggiunge però righe agli store, quindi il confronto la rileva come FAIL (D56).
- Una modifica che non si riproduce non è mai NON CONCLUSIVO né PASS: è FAIL.

**Limiti**
- **Dopo il punto di certificazione:** nulla è attestato. Una scrittura con commit dopo S1, anche prima che il QA Center mostri «conclusa», è fuori dall'intervallo. Il probe 008-1 lo dimostra: l'esito è PASS con `toRevision` inferiore alla revisione viva successiva. Una verifica esterna può confrontare `toRevision` con la revisione corrente.
- **Scritture fuori dal motore:** una scrittura diretta su IndexedDB che non incrementa la revisione e viene poi annullata esattamente entro l'intervallo (A → B → A) non è osservabile da due istantanee. Lo stato netto certificato resta corretto.
- **Integrità limitata al replay:** l'integrità si accerta con il replay del motore. Un difetto che il replay non vede resta fuori da questa garanzia.
- **Nessuna attribuzione:** il contratto non attribuisce l'origine delle modifiche (D56).
- **Isolamento dell'esecuzione:** l'isolamento riguarda il libro attivo. I database sintetici del runner sono verificati dal cleanup.

Il report elenca come requisiti di produzione aperti F003-1 e la durabilità IndexedDB strict.

## Verifica automatica

`app/qa-center.test.mjs` (CI, job browser) usa il pacchetto QA reale:
- Quick Test con S01 veritiero;
- isolamento PASS sull'intervallo certificato (revisione iniziale = finale) e report con schema completo;
- Certification 007: errori della prima sessione (FAIL, nessuna prova addebitata); errore ereditato in una seconda sessione (ambiguo, NON CONCLUSIVO); attività pendente con nuovo avvio rifiutato, scrittura da un'altra scheda e isolamento NON CONCLUSIVO alla conclusione (la scrittura è dentro l'intervallo);
- Certification 008: istantanea di certificazione consegnata dopo il completamento della transazione e spesa registrata nel frattempo da un'altra scheda (PASS limitato a `toRevision`, scrittura successiva fuori dall'intervallo); proiezione alterata di un centesimo durante l'intervallo (FAIL `REPLAY_MISMATCH`);
- verifiche fisiche mai PASS;
- C01 resta in attesa dopo un ricaricamento e passa con una nuova sessione;
- C02 offline e C03 dopo un nuovo deployment;
- nessun database sintetico rimasto.
