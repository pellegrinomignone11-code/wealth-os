# Unified Foundation — rapporto di integrazione

Branch `claude/unified-foundation`, base `019b0c2` (QA Center, Draft PR #19). Nessun merge, nessun deploy.
Decisioni del Founder applicate: D45–D51; D55–D58 (QA Center, Certification 007 e 008) sono registrate in `QA-CENTER.md`. F003-1 resta un blocco di produzione aperto.

## Esito in breve

| Milestone | Commit | Stato |
|---|---|---|
| UF1 · Architettura unificata (passi 0–1) | `f16fcc5`, `d6a761e` | completata, gate automatici PASS |
| UF2 · Esperienza finanziaria unificata (passi 2–4) | `c5cfc6e` | completata, gate automatici PASS |
| UF3 · Certificazione unificata (passi 5–6) | questo documento, pacchetto QA | pronta per la revisione Codex |

La certificazione resta a Codex. Questo documento non dichiara il candidato sicuro né certificato.

## Architettura

- **Un'unica app** in `app/` (D45): spostata con `git mv`, la storia git è conservata.
- **Un motore e un libro:** un'istanza del motore e un solo database IndexedDB, `wealth-os-v5` (D46, `app/src/app/database.js`). Tutte le schermate scrivono e leggono attraverso questa istanza.
- **Archivi precedenti** (`wealth-os-experience`, `wealth-os-v5-accounts-qa`, …): conservati intatti, segnalati dall'avviso F002-2, mai migrati. La migrazione V4.2 resta separata.
- **Due build dagli stessi sorgenti** (`__QA_BUILD__`):
  - **normale:** si apre su un libro vuoto, crea solo il piano dei conti (patrimonio iniziale, categorie Signature, conto delle differenze) e non inserisce dati dimostrativi. Il QA Center è assente.
  - **QA:** libro dimostrativo sintetico, QA Center da Altro, pacchetto verificabile.
- **Navigazione** a cinque icone senza etichette:
  - Home;
  - Conti: Conti e Carte della Phase 02;
  - Nuovo: Quick Entry Spesa · Entrata (D47);
  - Patrimonio: segnaposto (D48);
  - Altro: Backup e ripristino, più QA Center e dati dimostrativi nella sola build QA.
- **Conti e Carte** (`app/src/accounts/conti.js`):
  - Sono le viste della Phase 02, con gli stessi `forms.js`, `signature.js` e `qa.css`, montate in uno Shadow DOM: i due sistemi di stile non si toccano.
  - Rispetto alla shell Phase 02 cambiano solo due adattamenti, entrambi motivati dal montaggio nell'app:
    - i rem valgono 15 px, come la radice Phase 02;
    - il percorso del font.
  - Sono stati rimossi gli strumenti QA della Phase 02 (prestazioni, certificazione, diagnostica, fixture Phase 01): li sostituisce il QA Center.
  - Trasferimenti, ricariche, addebiti, saldi carta, storni e rimborsi restano in Conti (D47).
- **Sincronizzazione:**
  - Ogni commit del motore invalida l'indice derivato e le scelte di Quick Entry; anche ripristino e attivazione li invalidano.
  - Ogni vista ricostruisce prima di leggere, quindi una spesa registrata in qualunque schermata è vista subito da tutte le altre.
  - Tra schede diverse vale il BroadcastChannel esistente.

## Esperienza finanziaria (UF2)

- **Metodi e categorie dal libro:**
  - Quick Entry offre le carte attive e i conti di Conti e Carte, e le categorie del libro nell'ordine di creazione.
  - Una carta aggiunta in Conti è subito un metodo; una archiviata non lo è più.
  - "Registra spesa" su una carta apre Quick Entry con quella carta.
  - Le entrate vanno solo sui conti.
- **D49:** l'indice dei suggerimenti comprende ogni `money.record` di tipo spesa o entrata del libro, qualunque schermata l'abbia registrato.
  - Sono esclusi per costruzione: trasferimenti, rimborsi, saldi carta, rettifiche e differenze (sono altri tipi o altri comandi) e i movimenti stornati.
  - C'è una riga per id di comando, quindi nessun doppio conteggio.
- **D50:** una preautorizzazione si mostra con carta, importo e scadenza. Il comando `hold.create` non ha un esercente e non è stato aggiunto alcun campo.
  - Le etichette esercente non vengono più salvate nelle preferenze locali.
  - L'esercente dei movimenti resta in `reason`.
- **Riconciliazione:** da Home (differenze da classificare, D36) e da Conti ("Verifica saldo"), sullo stesso libro.
- **Signature Compact Flat Edition** per le schermate secondarie (dettagli, editor, storico, backup):
  - pannelli piatti separati da un filo;
  - ritmo più compatto;
  - stessi token.
  - Le regole non toccano la schermata Conti approvata.

## Confronti visivi deterministici

Tutti i confronti sono eseguiti in Chromium, viewport 390×844 a 3× (iPhone 13), con lo stesso libro e lo stesso istante.

| Schermata | Riferimento | Esito |
|---|---|---|
| Conti e Carte | shell Phase 02 approvata, stesso libro ripristinato nell'app | **0 pixel diversi** |
| Quick Entry · Spesa | prototipo approvato `404640f` | **0 pixel diversi** |
| Home: intestazione, patrimonio, disponibilità prudenziale, mese, navigazione | `404640f` | **0 pixel diversi** |
| Quick Entry · Entrata: selettore, conto e data, tastierino | `404640f` | **0 pixel diversi** |
| Home · Da verificare | `404640f` | testo cambiato per D50, verificato dal test |
| Quick Entry · Entrata: proposta | `404640f` | contenuto cambiato per D49, verificato dal test |

Test: `app/conti.test.mjs`, `app/visual.test.mjs`. Gli screenshot sono in `docs/v5/screens/unified/`.

## Test e gate

| Suite | Contenuto | Esito |
|---|---|---|
| `engine/integration/candidate.test.js`, `app/bundle.test.mjs` | moduli fissati, dist byte per byte | PASS |
| `app/experience.test.mjs` | 9 scenari: D35 durabilità, idempotenza, quota, annullamento, concorrenza, F002-2 | PASS |
| `app/unified.test.mjs` | metodi e categorie dal libro, regola D49, D50, metodo inesistente rifiutato | PASS |
| `app/conti.test.mjs` | pixel Conti; spesa in Quick Entry che arriva una sola volta a Home, Conti e storico; backup e ripristino dell'intero libro su un secondo dispositivo | PASS |
| `app/visual.test.mjs` | schermate approvate | PASS |
| `app/qa-package.test.mjs` | URL canonici, offline, aggiornamento che protegge la bozza | PASS |
| `app/qa-center.test.mjs` | Quick Test isolato, checkpoint, report JSON | PASS |

Le suite del motore non sono cambiate: il motore non è stato modificato (D51).

## Final Refinement (D52–D54)

- **D52 · Commissioni.**
  - Ogni libro ha la categoria di spesa `fees` "Commissioni": i nuovi da `ensureStructure`, quelli precedenti (demo, copie ripristinate) all'apertura, una sola volta (`setup-fees`, idempotente).
  - Il campo "Commissione (facoltativa)" è di nuovo nei trasferimenti di Conti. La commissione è una spesa effettiva sulla categoria, registrata una sola volta dentro il comando di trasferimento: nessun comando in più, nessun nuovo contratto.
  - Il trasferimento resta un trasferimento: il mese registra come spesa la sola commissione e il patrimonio scende della sola commissione. Né il trasferimento né la commissione diventano suggerimenti di Quick Entry (D49).
  - Test: `unified.test` D52 (motore e Home), `conti.test` D52 (interfaccia: 100,00 € + 1,50 € escono, 100,00 € arrivano).
- **D53 · Nome del conto.**
  - Quick Entry mostra il nome effettivo, compreso quello rinominato in Conti (correzione: prima mostrava l'etichetta originale). Lo stesso vale per la Home.
  - I nomi lunghi:
    - nella pillola restano su una riga con ellissi, il nome completo è nell'etichetta di accessibilità e la data non si sposta;
    - nel foglio di scelta vanno a capo dentro lo schermo.
  - Test: `conti.test` D53, con un nome di 72 caratteri.
- **D54 · Compact Flat.** Le regole sono consolidate in `DESIGN-SYSTEM.md` § 11. L'approvazione estetica delle schermate secondarie resta in sospeso. La tavola con gli screenshot reali è `docs/v5/screens/unified/board.jpg`.

## Signature Design Consolidation

Baseline `e0dba00`. D52 e D53 sono approvati. Home, Conti e Quick Entry sono il riferimento visivo ufficiale.

**Interventi:**
- **Schermate secondarie** (dettagli, editor, storico, verifiche, carte, backup), messaggi, stati vuoti, Altro e Patrimonio sono allineati alle regole permanenti di `DESIGN-SYSTEM.md` § 11–12.
- **Formattazione uniforme:**
  - importi nella forma "6.433,83 €";
  - date nella forma "Oggi", "Ieri", "10 dic";
  - scadenze nella forma "14 dic, 10:30".
- **Correzione autorizzata:** in Sposta denaro la destinazione non coincide mai con l'origine. Viene proposto un altro conto compatibile oppure, se non ce n'è, è richiesta una scelta esplicita. La regola Phase 02 "Scegli due conti distinti." resta.
- **Nessun cambiamento** a motore, contratti persistenti o funzionalità.

**Prove:**
- **Tavole:** `screens/unified/signature-board.jpg` contiene tutte le 32 schermate implementate, con screenshot reali. `screens/unified/signature-before-after.jpg` affianca prima e dopo per le 20 schermate cambiate.
- **Schermate approvate invariate:** Home, Quick Entry e Conti hanno 0 pixel diversi (`visual.test`, `conti.test`). L'unica eccezione è Conti con un libro vuoto, che ora mostra la riga "Nessun conto aggiunto.", come già accadeva per le carte.
- **Coerenza grafica automatica** (`design.test`) su 27 schermate:
  - sulla baseline: 120 problemi, cioè 72 date ISO e 48 importi con "€" davanti;
  - dopo l'intervento: 0.

## Targeted Closure (Certification 004)

Baseline `facf3bb`.

| Finding | Correzione | Regressione |
|---|---|---|
| **F004-1** | L'aggiornamento del service worker aspetta anche Conti e Carte: un'operazione in corso, un modulo compilato (anche solo in parte), una conferma sullo schermo, una copia scelta o in anteprima per il ripristino, una copia preparata da attivare. Quando Conti torna libero annuncia `wealth:idle`. Anche l'aggiornamento da un'altra scheda non ridisegna Conti mentre si scrive | `qa-package.test`: bozza in Sposta denaro e poi conferma, nuovo worker in attesa, nessun ricaricamento, valori intatti; poi Quick Entry. `conti.test`: selezione, anteprima e copia preparata di un ripristino bloccano l'aggiornamento; dopo l'attivazione no |
| **F004-2** (parte QA) | Ogni riga del QA Center ha un ascoltatore proprio, rimosso nel `finally`. Un errore asincrono non gestito rende la riga FAIL con asserzione esplicita ed evidenza. Lo ZIP del pacchetto è ora riproducibile byte per byte: chi ricostruisce il commit ottiene lo stesso checksum e `verify-qa-package.mjs` lo verifica | `qa-center.test`: N-D36 e N-F002 FAIL solo per `ABORTED` (1 e 2), sottotest tutti superati; ogni altra riga PASS; isolamento PASS |
| **F004-3** | `render()` non rigetta mai. Un errore di lettura durante la navigazione o il refresh da un'altra scheda mostra un messaggio Signature («Non riesco a leggere i dati», nessun dato modificato) con Riprova; la bozza resta in memoria | `conti.test` F004-3: abort iniettato sulla prima lettura di `control` aprendo Home; messaggio, Riprova, Home; nessuna rejection non gestita |
| **F004-4** | La build normale dice «Apro il libro…» e non nomina dati dimostrativi all'avvio, nell'avviso degli archivi precedenti o in Altro | `conti.test` F004-4 |

**Integrazione della correzione del motore (F004-2, D51).** La correzione di Claude Code (PR #21, `66ea205`, CI 26/26) è unita nel candidato (`f0f3018`).
- **Modifica:** `requests()` in `engine/application/engine.js`. Se l'accodamento di un gruppo di richieste fallisce, quelle già accodate vengono gestite e si propaga l'errore originale.
- **Invariati:** contratti, schema, formato dei dati e backup.
- **N-D36 e N-F002:** PASS senza rejection `ABORTED`, verificato in modo stretto (`ad19dc3`).
- **QA Center, pacchetto finale:** Quick Test, Full Certification e Stress Test eseguiti; esiti nella PR.
- **D54:** approvato dal Founder. Il Design System Signature è il riferimento permanente.

## Final Foundation Closure (Certification 005)

Baseline `6455717`. F004-1 e F004-4 sono FIXED e la correzione del motore è validata da Codex.

| Finding | Causa | Correzione | Prima → dopo (probe `probe005`, stesso script sui due pacchetti) |
|---|---|---|---|
| **005-A** QA Center | Il controllo intercettava solo `unhandledrejection` | Ascoltatori `unhandledrejection` ed `error` unici, attribuiti alla riga in corso. Errori tra le righe registrati a parte nel report. Evidenze conservate anche per una riga già fallita; nessun ascoltatore duplicato | S02 con un'eccezione asincrona: **PASS → FAIL** con evidenza `PROBE-ASYNC-ERROR`; nessun'altra riga coinvolta |
| **005-B** schede | Il messaggio BroadcastChannel ricostruiva l'indice prima di avvisare la UI e rigettava | Il messaggio segna l'indice da aggiornare e avvisa la UI. La rilettura avviene in `render()`, che mostra «Non riesco a leggere i dati» con Riprova. Un indice che non si ricostruisce resta da aggiornare | Home: **`ABORTED` non gestito, nessun messaggio → nessuna rejection, messaggio con Riprova, Home riaperta**. Bozza Conti: **rejection → nessuna**, 123 intatto, nessun ridisegno |
| **Riproducibilità** | Le icone PNG erano rasterizzate da Chromium a ogni build: il risultato dipende dalla versione del browser e dai caratteri di sistema (Playwright 1.63 qui, 1.65.2 da Codex). `BUILD.json` ne riporta gli hash | Icone versionate in `app/qa-icons` (rigenerabili con `render.mjs`); il pacchetto le copia senza rasterizzare | `qa-package.test`: icone identiche ai sorgenti; `verify-qa-package.mjs`: 42 file e ZIP identici |

Regressioni: `qa-center.test` (005-A su due collaudi consecutivi), `conti.test` (005-B, Home e bozza Conti).

## QA Center Final Reliability (Certification 006)

Baseline `111dd17`. 005-B e la riproducibilità del pacchetto sono confermati da Codex.

Restavano 006-A1 (un errore globale addebitato alla prova in corso senza prova della sua origine) e 006-A2 (errori tardivi o successivi al collaudo assenti dal risultato).

La correzione è strutturale, non incrementale: il risultato autorevole del collaudo è la **sessione** (`docs/v5/QA-CENTER.md`, «Sessione ed esito autorevole»), con errori di origine incerta registrati a livello di sessione. Il ciclo di vita è esplicito: chiusura, pulizia verificata, attività pendenti, timeout e separazione tra sessioni.

| Probe `scripts/probe006.mjs` | Baseline `111dd17` | Candidato |
|---|---|---|
| Errore estraneo durante S02 (A1) | S02 FAIL, addebitato senza prova | prove invariate; errore nella sessione con contesto «S02»; esito FAIL |
| Errore dopo il collaudo (A2) | ignorato, risultato pulito | errore «dopo la conclusione»; esito FAIL |

`qa-center.test` copre:
- errori durante una prova, tra due prove, tardivi in chiusura e dopo la conclusione;
- un'attività pendente (sessione non conclusa, FAIL, poi conclusa e ancora FAIL);
- una sessione successiva pulita.

## Aperti (requisiti di produzione)

1. **F003-1:** blocco di produzione aperto.
2. **Durabilità IndexedDB strict:** da valutare prima della produzione (D51).
3. **ABORTED su WebKit e iPhone:** corretto e integrato (PR #21); il comportamento delle richieste abortite in Safari va confermato nel collaudo fisico.
4. **Verifiche fisiche su iPhone:** NOT RUN. Nessun test browser o iPhone dichiarato oltre a quelli automatici in Chromium.
5. **Patrimonio:** segnaposto (D48). Il campo esercente dedicato appartiene alla Phase 03 (D50).
