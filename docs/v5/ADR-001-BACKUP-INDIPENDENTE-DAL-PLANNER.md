# ADR-001 — Backup indipendente dal planner

Stato: **direzione approvata (D19–D22, 11 dicembre 2026); integrazione subordinata alla revisione indipendente di Codex e ai test di compatibilità**.
Baseline: `245bf7e`. Mandato 001, Workstream A.

## Decisioni del Product Owner

| ID | Decisione |
|---|---|
| D19 | Architettura ibrida approvata come direzione. Il verificatore controlla quadratura, coerenza semantica, integrità referenziale, identità, sequenze, audit trail e compatibilità delle operazioni successive. |
| D20 | Raccolta permanente di backup sintetici con checksum e risultati attesi. Decoder legacy isolati, documentati, versionati e coperti da regressioni; il congelamento non impedisce correzioni di sicurezza. |
| D21 | Un solo file di backup principale nell'uso ordinario. Nessuna doppia esportazione obbligatoria. |
| D22 | Esportazione legacy opzionale durante la transizione, solo se senza perdita; altrimenti rifiuto esplicito. Nessuna conversione silenziosamente incompleta. |

## Decisione richiesta

Adottare un formato ibrido:

1. **Ledger Archive** per tutti i nuovi backup: contiene il libro come è salvato (journal, audit, claim, proiezioni) e si verifica con un kernel di invarianti strutturali, senza rieseguire le regole di business.
2. **Decoder congelati** per i backup legacy a log di comandi (`backupVersion` 1 e 2): una copia immutabile del codice di decodifica di ogni release che li ha prodotti.

Nessuna modifica al formato permanente è attiva finché la decisione non è approvata.

## Stato dei finding della revisione Codex (commit `e15fd65`)

Integrazione: **NO-GO confermato** fino alla nuova revisione indipendente. Ogni finding ha un test che lo riproduce sul commit corrente.

| Finding | Correzione | Test |
|---|---|---|
| F1 — dataset sconosciuto attivabile; timezone non riconosciuta | Dataset ammessi solo 1 e 2; timezone verificata con `Intl`; `lineageId` validato. Rifiuto prima dello staging | `F1`, `A9` |
| F2 — claim di rimborso mancante sfruttabile dal planner | Il kernel deriva l'insieme **completo** dei claim operativi da journal, audit e proiezioni e lo confronta con quello dell'archivio: un claim mancante, in più, alterato o di tipo sconosciuto viene rifiutato | `F2` (9 tipi rimossi uno per uno, valori alterati, tipo sconosciuto, exploit di Codex) |
| F3 — periodo chiuso omesso dalla proiezione | `meta` non è più fidata: contatori, ultima data e periodi chiusi vengono ricalcolati da chiusure e riaperture dell'audit e devono coincidere | `F3` |
| F4 — provenienza V4.2 ignorata (`guardLegacy: false` forzato) | Stessa regola dello staging del motore: con dati V4.2 locali, la sorgente dell'archivio deve coincidere, altrimenti `LEGACY_DIVERGED`; il libro attivato continua a sorvegliarla | `F4` |
| F5 — CAS mutabile durante il digest | La guardia (generazione, libro attivo, revisione) viene copiata e congelata prima di qualsiasi `await` | `F5` (contesto mutato durante il digest → `STALE_CONTEXT`) |
| F6 — contratto dei decoder legacy | Sezione "Decoder legacy" qui sotto | revisione documentale |
| F7 — risorse | Riconoscimento del formato per prefisso limitato, senza parse; una sola serializzazione in decodifica; chiusure verificate con un indice per mese in un unico passaggio | `F7`, `benchmark.mjs` |

## Seconda revisione Codex (commit `5414ab6`), numerazione del revisore

Regressioni in `engine/compat/review2.test.js`. Stato da riverificare da Codex sul commit corrente.

| Finding | Correzione | Test | Prima della correzione |
|---|---|---|---|
| R2-F1 timezone accettata, vista Conti bloccata | Controllo `Intl` di `93b8135`; ogni zona accettata deve lasciare leggibili `accountsView` e `query` dopo l'attivazione | `R2-F1` | già PASS su `93b8135` |
| R2-F2 claim card-event mancante su una cattura | Insieme completo dei claim di `93b8135`; ora provato rimuovendo **ogni** claim singolarmente | `R2-F2` | già PASS su `93b8135` |
| R2-F3 mese chiuso omesso | Chiusure derivate dall'audit (`93b8135`); provato per ogni mese chiuso | `R2-F3` | già PASS su `93b8135` |
| R2-F4 provenienza V4.2 | Stessa regola del motore; provato confrontando i due percorsi con la stessa fonte divergente | `R2-F4` | già PASS su `93b8135` |
| R2-F5 conferma non legata al contesto | `previewArchive` restituisce una conferma `SHA-256([checksum, contesto])`; `stageArchive` la richiede (`RESTORE_CONFIRMATION_MISMATCH`), come `stageRestore` | `R2-F5` | FAIL |
| R2-F6 `formatVersion` 0 e proiezione sconosciuta | Versione intera ≥ 1 (`INCOMPATIBLE_BACKUP`); proiezioni esattamente quelle note e vuote per il dataset 1 (`ARCHIVE_UNKNOWN_PROJECTION`) | `R2-F6` | FAIL |
| Residuo: export su schema nativo Phase 01 → `STORAGE_ERROR` | Perimetro esplicito: `exportArchive(port, { accounts: false })` per un database versione 1; su un libro dataset 2 → `ARCHIVE_SCHEMA_MISMATCH` | `R2 residual` | FAIL |

Restano aperti: misure su IndexedDB reale e iPhone, quote, e la segnalazione "claim cercati linearmente" (posizione nel codice da precisare dal revisore). Le prove R2 usano l'adattatore in memoria; la riproduzione su Chromium nativo non è stata ripetuta.

## Problema, riprodotto

Oggi `compileSnapshot` ricostruisce il libro rieseguendo ogni comando con il planner corrente, ed `exportBackup` verifica il libro con lo stesso replay. Il test `A2` di `engine/compat/compat.test.js` applica due modifiche plausibili a una copia del motore:

- filtro dei dati sensibili che blocca sequenze da 9 cifre in su (oggi 13);
- dividendi senza righe di ritenuta.

Risultato con la copia modificata: il backup `dataset2` viene rifiutato con `SENSITIVE_TEXT`, quello `dataset1` con `INVALID_DIVIDEND`, e l'**esportazione di un libro già presente** fallisce. Il libro salvato resta integro, ma l'utente non può più farne una copia.

## Alternative valutate

| Criterio | Planner versionati | Backup a eventi | **Ibrido (proposto)** |
|---|---|---|---|
| Backup legacy già in mano agli utenti | Sì | No, servono comunque i vecchi decoder | Sì, tramite decoder congelati |
| Correzioni future del planner | Ogni versione resta per sempre nel bundle | Nessun vincolo | Nessun vincolo per i nuovi backup |
| Verifica al ripristino | Replay completo con regole d'epoca | Invarianti strutturali | Invarianti strutturali; replay solo per legacy |
| Codice da mantenere | Cresce a ogni release | Kernel stabile | Kernel stabile + 1 copia congelata per release legacy |
| Dimensione backup (50.000 eventi) | 15,6 MB | 35,8 MB | 35,8 MB |
| Decodifica e verifica (50.000 eventi, Node) | 2.691 ms | 1.787 ms | 1.787 ms |
| Picco di memoria in decodifica (50.000 eventi, Node) | 199 MB | 268 MB | 268 MB |

Il formato a eventi da solo non basta, perché i backup v1/v2 già esportati devono restare leggibili. I planner versionati da soli costringono a conservare e caricare ogni versione del planner per sempre. L'ibrido limita i decoder congelati alle sole release che hanno prodotto backup a comandi: dopo l'adozione non ne nascono altri.

## Prototipo (isolato, non collegato al motore)

| File | Contenuto |
|---|---|
| `engine/compat/kernel.js` | Invarianti: sequenze contigue, quadratura per evento, riferimenti di conto, data di apertura, storni speculari, mesi chiusi, claim e proiezioni carte, totali ricalcolati. Non importa planner né regole di dominio. |
| `engine/compat/ledger-archive.js` | `exportArchive`, `decodeArchive`, `stageArchive`. Lo staging scrive le stesse righe dello staging del motore, così `activate()` e i comandi successivi funzionano invariati. |
| `engine/compat/frozen/r245bf7e/` | Copia byte per byte dei 22 moduli raggiunti da `decodeBackup`, con SHA-256 per file. Generata da `scripts/freeze-planner.mjs`. |
| `engine/compat/corpus/` | Raccolta permanente: 2 backup generati che coprono ogni famiglia di comandi (D16 e D17 inclusi) e 4 backup sintetici di Codex (Phase 01, migrazione V4.2, 1.000 eventi v1 e v2). Manifest con SHA-256 e totali attesi. |
| `engine/compat/compat.test.js` | A1 corpus immutabile · A2 riproduzione · A3 decoder congelato · A4 archivio sotto planner modificato · A5 nuovi comandi dopo il ripristino · A6 manomissione e troncamento · A7–A8 export legacy senza perdita (D22) · A9 incoerenze semantiche · A10 ripristino interrotto · A11 archivi ostili. |
| `engine/compat/benchmark.mjs` | Tempi e picco di memoria a 1.000, 10.000 e 50.000 eventi. |

### Cosa verifica il kernel

- **Struttura:** limiti di dimensione, sequenze contigue di eventi e audit, identificativi unici, quadratura e righe non nulle, conti esistenti e aperti alla data, contatori di `meta`.
- **Audit trail:** ogni evento appartiene a un solo comando, compare nel suo risultato, ha l'orario di creazione del comando e un ordine coerente con l'audit.
- **Semantica:** storni speculari e unici, mai di uno storno; rimborsi collegati a una spesa e mai oltre l'originale; un'apertura per conto alla sua data; preautorizzazioni con importi e stato coerenti; riconciliazioni con l'evento del tipo giusto.
- **Claim usati dai comandi successivi:** comandi, storni, rimborsi, aperture, conti movimentati, carte. Se un claim mancasse, un comando futuro potrebbe accettare un doppio storno o un rimborso eccessivo.
- **Totali:** ricalcolati e confrontati con quelli dichiarati.

### Esportazione legacy opzionale (D22)

`exportLegacyIfLossless` ricostruisce il log dei comandi dall'audit e lo fa rileggere al decoder congelato. Il file viene prodotto solo se il libro ricostruito è identico all'archivio; per i 6 membri del corpus coincide byte per byte con il backup originale (A7). Se un comando non è rappresentabile nel formato precedente il risultato è `LEGACY_EXPORT_LOSSY` con l'elenco delle differenze (A8).

A4 verifica, per ogni membro della raccolta, che journal, audit, claim, posting e saldi ripristinati dall'archivio siano **identici byte per byte** a quelli del ripristino legacy, e che l'archivio riesportato sia identico all'originale.

## Decoder legacy (F6)

**Instradamento.** Un file viene riconosciuto come archivio solo dal prefisso canonico. Ogni altro file con `backupVersion` 1 o 2 va al decoder legacy. Quando più release congelate condividono la stessa `backupVersion`:

1. il file legacy non dichiara la release che lo ha prodotto, quindi l'instradamento non può basarsi su di essa;
2. i decoder congelati vengono provati dal più recente al più vecchio, e il primo che decodifica senza errori ricostruisce il libro;
3. un nuovo decoder congelato si aggiunge solo se decodifica **tutto** il corpus con totali identici a quelli già registrati. Due decoder che accettano lo stesso file con risultati diversi sono un difetto bloccante del rilascio, verificato dalla regressione sul corpus.

Dopo l'adozione dell'archivio non nasceranno nuovi formati a comandi, quindi l'elenco dei decoder congelati resta corto.

**Correzioni di sicurezza.** Un decoder congelato non si modifica. Se serve una correzione di sicurezza:

- i controlli che precedono la decodifica (dimensione, profondità, limiti di cardinalità) vivono fuori dalla copia congelata e si possono rafforzare liberamente;
- se il difetto è dentro la copia, si crea un nuovo decoder `<release>-s<n>` con il diff documentato in `FROZEN.json` (campo `parent` e descrizione della patch). Deve decodificare il corpus con totali identici; quello vecchio viene ritirato dall'instradamento ma resta nel repository per le regressioni.

**Rollback dopo nuove scritture.** Dopo l'aggiornamento e nuovi movimenti, una release precedente non legge l'archivio. Il percorso è:

1. esportazione legacy opzionale (D22), se il libro è rappresentabile senza perdita: il file è leggibile dalla release precedente e include i nuovi movimenti;
2. se non lo è, l'app lo dichiara (`LEGACY_EXPORT_LOSSY`, con le differenze) e l'unica via è il backup legacy esportato prima dell'aggiornamento. I movimenti successivi vanno reinseriti, e l'utente viene avvisato esplicitamente prima di procedere.

## Integrazione proposta (dopo approvazione)

1. Aggiungere al motore un punto d'ingresso `stageCompiled` e far usare a `stageArchive` quello, eliminando la copia dello staging.
2. `exportBackup` produce un Ledger Archive. `verify()` usa il kernel, non il replay.
3. `previewRestore`/`stageRestore` riconoscono il formato: archivio → kernel; `backupVersion` 1/2 → decoder congelato `r245bf7e` (e i successivi, se altri release producono backup a comandi prima dell'adozione).
4. Il replay con il planner corrente resta disponibile come strumento diagnostico, non come cancello per export o ripristino.

## Migrazione e rollback

- **Nessuna migrazione dei dati in IndexedDB.** Il formato a riposo non cambia; cambia solo il file esportato.
- **Prima del rilascio:** l'app chiede di esportare un backup legacy con la release attuale e lo conserva accanto al primo archivio.
- **Rollback dell'app:** una release precedente non legge gli archivi. La procedura resta quella già documentata: ripristinare il backup legacy esportato prima dell'aggiornamento. Per ridurre il rischio si può esportare, per un periodo di transizione, **entrambi i formati**.
- **Lettura in avanti:** `formatVersion` superiore a quello conosciuto viene rifiutato con `BACKUP_FROM_NEWER_RELEASE`, senza toccare il libro attivo.

## Limiti e rischi residui

- Il kernel garantisce coerenza strutturale, non la correttezza di business di ogni evento: un archivio costruito a mano, coerente e con checksum ricalcolato, viene accettato. Con la cifratura autenticata (Workstream E) un archivio alterato senza passphrase non supera la verifica.
- Archivio circa 2,3 volte più grande del log di comandi e picco di memoria in decodifica più alto del 50% a 50.000 eventi. Entro il limite di 192 MB per file, ma da misurare su iPhone. Riduzione possibile in una versione successiva del formato omettendo campi ridondanti (`createdAt`, `commandId`, `result`), da valutare con la revisione.
- Le misure sono in Node senza storage; staging su IndexedDB e misure su iPhone sono ancora da eseguire.
- La compatibilità con il backup cifrato è progettata (l'archivio cifrato è un involucro attorno allo stesso testo canonico) e sarà provata nella PR del Workstream E.
- `stageArchive` duplica lo staging del motore solo nel prototipo (punto 1 dell'integrazione).

## Riproduzione

```bash
node --test engine/compat/compat.test.js
```
