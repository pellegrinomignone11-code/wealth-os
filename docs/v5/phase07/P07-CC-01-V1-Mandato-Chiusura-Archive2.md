# WEALTH OS — V5
## Phase 07 · P07-CC-01-V1 — Targeted Archive 2 Closure

**Mandato operativo per Claude Code, da attivare con l'invio del Product Owner.**

### 1. Decisione e riferimenti

Direttiva permanente: **PRODUCT FIRST — EXCELLENCE LATER**.

Il rapporto indipendente V1 ha stabilito:
- M1 / Archive 2 / F003-1 / G1: **NO-GO**, limitatamente a V1-01 e V1-02.
- M2: **GO tecnico su Chromium**; G2 resta condizionato alle prove sugli ambienti ammessi e alle verifiche fisiche M7. Non riaprire M2.
- M3–M4: sviluppo indipendente ammissibile su QA sintetico previa autorizzazione del PO. Per evitare nuove dipendenze su un backup ancora non affidabile, questo mandato autorizza **solo la chiusura M1**; la preparazione progettuale indipendente di M3–M4 è ammessa, non la loro implementazione o integrazione sul candidato V1.
- Produzione e beta con dati reali: **NO-GO**.

Repository: pellegrinomignone11-code/wealth-os.
Branch di lavoro: `claude/phase07`, Draft PR #28 verso `codex/phase07`.
Baseline della correzione: `8f01d0d4a3a314a41d5c2f8ed44d338da352c647`.
Baseline M0 accettata: `83571c1819244db2bf7cf8122e1837f5d90c883a`.
QA V1 SHA-256: `29c95ad3caa4e9b68e0eb6e8f981bdc9df39fe10c46e64ec76e99af70ec78ec7`.

Fonti allegate: Master Specification definitiva 1.1; consegna originale M1–M2; rapporto V1 e sue sonde originali. Leggerle integralmente prima di modificare il codice. Verificare SHA remoto, ground truth del candidato, worktree e assenza di altri scrittori. Non duplicare M0. Se lo SHA remoto è cambiato, fermarsi e documentare il conflitto.

L'obiettivo è una sola correzione strutturale e un solo candidato per il retest V1. Non è richiesta una nuova certificazione generale.

### 2. V1-01 (P1) — Backup effettivamente recuperabile

Riprodurre senza alterazioni il caso originale Codex (`probe.mjs`) sulla baseline:
- ripristinare il corpus sintetico Phase 06 valido;
- controllare il roundtrip esatto;
- alterare esclusivamente il valore minor di un claim occurrence persistito, come nella sonda;
- osservare l'esportazione di un file che un destinatario indipendente rifiuta con ARCHIVE_PARITY_MISMATCH prima dello staging.

La divergenza è iniettata a scopo di test: non è stata dimostrata una sua generazione durante normali scritture. Il rischio concreto è tuttavia promettere una copia utilizzabile quando il lettore la rifiuta.

Implementare un unico percorso coerente di classificazione:
- backup ordinario/recuperabile: validazione completa del contenuto effettivamente esportato e prova di recuperabilità coerente con il percorso di restore supportato, senza mutare il libro attivo; verificare i byte da consegnare, non una revisione differente;
- copia di conservazione/diagnostica: se la copia è producibile ma il libro non è recuperabile secondo le regole applicabili, l'utente deve saperlo esplicitamente **prima** del download; la copia diagnostica non può essere presentata come backup verificato. Se la copia non è producibile, rifiuto esplicito senza perdita o riparazione automatica;
- niente aggiornamento della data di ultimo backup verificato, stato di recuperabilità, promemoria o indicazione di successo in seguito alla sola esportazione diagnostica. Se tali indicatori saranno introdotti in M3, registrare subito questo contratto di integrazione;
- preservare il libro e l'archivio originale; nessuna correzione silenziosa dei claim, dei saldi o del journal;
- rifiutare i libri incoerenti/incompatibili prima di staging o attivazione; D83 e D87 invariati.

Verificare il flusso reale UI sullo ZIP candidato, non solo il nuovo helper. Coprire un libro valido, il claim divergente e un caso D83; l'esportazione di conservazione è distinta da un backup ordinario e non rende il libro scrivibile. Testare anche l'identità di libro/generazione/revisione, il cambio concorrente e l'assenza di mutazioni. Non definire un hash valido come prova sufficiente di recuperabilità.

### 3. V1-02 (P2) — Recupero indipendente dal planner corrente

D142–D143 e ADR-001 restano vincolanti. Il solo export senza planner non chiude F003-1. Riprodurre il caso A2-05 osservato da Codex: archivio valido con le regole storiche, stesse bytes esportate con un planner che restringe la composizione di un dividendo, restore rifiutato con INVALID_DIVIDEND.

Definire e implementare un percorso **supportato** di verifica e recupero dei libri storici validi, che non dipenda accidentalmente dalle regole operative dell'ultima build:
- usare il kernel e, dove necessario a garantire la parità, regole/decoder storici congelati, con selezione deterministica, esplicita, verificabile e limitata alle versioni/capacità supportate;
- non selezionare un verificatore soltanto sulla base di un'affermazione non verificata nel file; non provare in cascata regole sempre più permissive fino a ottenere un successo;
- separare verifica strutturale ed economica, recuperabilità e autorizzazione di attivazione/scrittura. Un vecchio contratto esplicitamente incompatibile ai sensi di D83 non diventa valido per il solo fatto che il suo replay storico riesce. Nessun bypass, fallback permissivo o rimozione della protezione;
- rendere esplicito l'instradamento di Archive 1/2 e involucri 1–4, secondo la specifica. Il decoder congelato M0 non deve rimanere una semplice fixture se necessario per il percorso supportato;
- mantenere il replay a fini diagnostici e di parità; distinguere il percorso storico di validazione dalle regole del planner corrente; documentare con precisione come `verify()`, export, preview, stage e activate applicano la distinzione;
- mantenere la parità di saldi, journal, posting, claim, extra store, proiezioni e viste finanziarie con i percorsi certificati; controllare valori dei claim storici, non soltanto forma e riferimenti;
- testare su un target vuoto il recupero del libro valido dopo la modifica simulata al planner. Se la nuova regola rappresenta invece una incompatibilità economica intenzionale, evidenziare e conservare senza consentire attivazione o scritture non autorizzate.

Non è autorizzata una modifica del significato di D142/D143/D83, né una nuova politica di compatibilità che riduca le garanzie approvate. Se l'implementazione richiedesse una decisione nuova (es. identificazione non univoca delle regole storiche, cambi di formato/schema, oppure file protetti aggiuntivi), presentare la prova e il minimo perimetro necessario al PO prima di intervenire. Non mascherare il blocco con un semplice avviso, una disattivazione generica del backup o una esclusione dei libri Phase 03–06.

### 4. Perimetro e invarianti

- File protetto E1: `engine/application/engine.js` soltanto per instradamento, verifica, export, preview/stage/activate secondo la tabella §7 della Master Specification.
- E2 `engine/persistence/indexed-db.js`: invariato in questo mandato; preservare il GO tecnico M2 e D51/D144. E3 `journal.js`: escluso.
- File non protetti ammessi: moduli di compatibilità/kernel/archivio, nuovi test/fixture e manifest, UI backup, documenti, script di build/evidenza nel perimetro della specifica. Non modificare i decoder e corpus congelati esistenti: eventuali nuovi decoder devono essere generati e identificati in modo riproducibile, non adattati a mano per far passare i test.
- Nessun nuovo schema IndexedDB, dataset, formato, capacità finanziaria o modifica ai comandi e alle formule Phase 01–06; nessuna migrazione V4.2 → V5. Non modificare D101 o M0-01 in questo lavoro.
- Nessuna scrittura prima della verifica completa, CAS, scope, D83, D87, atomicità, idempotenza, replay e protezione delle revisioni. Conservare tutti i libri; niente cancellazioni.
- Non dichiarare F003-1/G1 chiusi per il solo fatto che il nuovo QA è verde: attesa del retest indipendente. Non rimuovere anticipatamente blocchi di produzione.

### 5. Verifica e chiusura

1. Conservare le sonde originali di Codex e i log prima/dopo. Aggiungere assert permanenti e, se necessario, retest con attesi corretti e motivazione esplicita. Eseguire i due scenari della baseline (fallimento atteso) e del candidato (successo funzionale atteso; rifiuto sicuro nei casi sfavorevoli).
2. Corpus storico immutato + D83/D87/D101, parità e roundtrip byte per byte; rifiuto atomico di claim divergenti, dati ostili, capacità sconosciute, manomissione e troncamento (anche quando il digest è ricalcolato). Controllare libri validi e casi negativi: non basta rifiutare ogni archivio.
3. Provare gli archivi 1/2, involucri 1–4, dati Phase 03–06 e dataset 1–3. Verificare la copertura del registro capacità senza confondere le 20 osservate nello sweep con una prova di ogni combinazione; mantenere D36 e le fixture legacy. Per i 12 errori setup già classificati, non riaprire una campagna generale salvo effetti concreti del delta.
4. Su IndexedDB nativo: anteprima, staging, attivazione, riapertura, rifiuto senza mutazioni e scope originale; prova di rifiuto atomico di formati nuovi da parte della build precedente. Sullo ZIP QA ufficiale ricostruito: backup ordinario, diagnostico, restore e offline. Dove una prova non è eseguita: NOT RUN.
5. Le regressioni obbligatorie E1 e la CI completa rimangono richieste dalla specifica. Non ripetere indiscriminatamente campagne generative o certificazioni delle fasi precedenti; usare le evidenze valide. Una modifica a un test esistente richiede motivazione e conservazione della garanzia verificata.
6. Retest mirato M2: strict richiesta e osservata nei percorsi modificati, assenza di fallback permissivo, conferma dopo complete. Nessuna garanzia fisica dedotta da Chromium.
7. FLAKY-P07-01 / FC03-UI-2 resta tracciato: l'osservazione analizzata non prova scritture nel libro sbagliato. Eseguire la regressione D87 pertinente e documentare eventuali insuccessi. Non indebolire le asserzioni; nessun refactoring estetico. Correggere una race solo se concretamente dimostrata e direttamente necessaria alla sicurezza del delta.

### 6. Elementi da non riaprire

- M2 già accettata tecnicamente; Safari/WebKit, iPhone fisico, VoiceOver, P01–P05 e T31 non sono implicitamente PASS.
- Prestazioni 50.000 eventi (3,203 s, circa 507 MB) restano M5/M7, salvo nuovo effetto concreto su integrità o impossibilità d'uso. Non ottimizzare ora.
- M0-01: prima della beta reale, correggere o sospendere esplicitamente la stima Budget interessata; M0-02/03 restano EB.
- Nessun nuovo requisito di prodotto e nessuna iniziativa commerciale in questa correzione.

### 7. Consegna

Un solo candidato sulla Draft PR #28, discendente da 8f01d0d. CI verde sullo SHA esatto. Un unico ZIP contenente:
- SHA completo, branch, PR, CI, matrice V1-01/V1-02 e decisioni/scostamenti;
- inventario dei file modificati e motivazione del perimetro E1;
- sonde e test baseline FAIL/candidato PASS, risultati UI e IndexedDB, regressioni e limiti;
- pacchetto QA riproducibile byte per byte, checksum e log di ricostruzione;
- esiti distinti: M1/F003-1/G1, mantenimento M2 tecnico, prerequisiti M3–M4, produzione.

Fermarsi a V1 per il retest indipendente di Codex. Dopo la sua accettazione, il PO potrà attivare M3–M4 con il relativo SHA esatto; nel frattempo è ammessa preparazione non applicativa, senza sovrapposizioni di sessioni scriventi.

Solo dati sintetici. Nessuna autocertificazione. Nessun merge, deploy, release o apertura della beta reale. Nessuna modifica di produzione.
