# Phase 03 · Consegna integrata M1 + M2 (candidato per il gate indipendente)

Mandato: «Implementazione integrata M1 + M2» e `Phase-03-Consolidated-Engineering-Gate.md`. Baseline verificata: Draft PR #23, `claude/phase03` = `5c0f70e04d6287592028ac5de1c96510c422d0ed` (remoto, PR #23 e checkout locale coincidenti, tree pulito). Foundation `9d408ff` invariata; PR #22 non integrata. Questo documento **non** certifica il candidato: la certificazione spetta al gate indipendente sullo SHA consegnato.

## 1. SHA remoto definitivo

Riportato nel commento di consegna sulla PR #23, insieme a CI e checksum del pacchetto QA: un documento versionato non può contenere lo SHA del commit che lo contiene.

## 2. Commit

| Commit | Contenuto |
|---|---|
| `81bfdd6` | A — M1: ricevuta idempotente dopo esito perso (`engine.receipt`, confronto canonico di id, payload, libro e generazione), filtri sugli importi (trasferito, non commissione; limiti non validi e intervalli invertiti mai applicati), CSV neutralizzato anche dopo spazi e caratteri di controllo; probe `Probe-M1-Retry` reso regressione permanente |
| `2928e47` | B (1/2) — registro monotono delle capacità, dataset 3 / busta 4, barriera IndexedDB v3, guardia Archive 1, store Phase 03 in staging/restore/verify/purge, hook del nucleo inerti senza il planner Phase 03 |
| `6269cd1` | C/D/E motore — planner C1, C2, D65, D70, D71, D72 con controlli indipendenti nel nucleo |
| `68be5f1` | B (2/2) — IndexedDB nativo: barriera, non-downgrade, upgrade/rollback, due connessioni, fault injection |
| `5ae8482` | D/E app — proiezione economica condivisa, D71 sostituisce la protezione temporanea M1, operazioni M2 nei fogli approvati |
| `7ab2ccd` | F — test generativi con seed, script di benchmark; correzione trovata dai test generativi (`CLOSED_ORIGINAL`) |
| successivi | F — correzione di prestazioni della proiezione (benchmark 10k), documentazione, pacchetto QA |

## 3. Matrice requisiti – implementazione – test

| Requisito (mandato / gate) | Implementazione | Test |
|---|---|---|
| A · ricevuta idempotente dopo commit con esito perso | `engine.receipt` (snapshot unico: libro, generazione, payload canonico); `data.commit` la consulta prima delle condizioni D68 | `history.test` «Gate M1: ricevuta…» (probe Codex), `P03-N3` (ricevuta dopo commit iniettato) |
| A · confronto canonico id/payload/libro/generazione | `receipt`, `openForWrite`, `COMMAND_PAYLOAD_MISMATCH`, `BOOK_CHANGED` | idem; `history.context` (restore durante rimborso/annullamento/Ripeti) |
| A · filtri importi, trasferimenti con commissione | `row.amount` (trasferito; reversal = importo dell'originale) | `history.test` «filtri sugli importi» |
| A · limiti numerici, intervalli invertiti | `filterProblems`, «Mostra» disattivato, `applyFilters` vuoto su filtro non valido | `history.test`, `history.context` P2 |
| A · CSV dopo whitespace e controlli | `FORMULA` con spazi Unicode, controlli, forme full-width | `history.test` «CSV…» |
| B · registro monotono delle capability | `engine/phase03/schema.js` (`CAPABILITIES`, mai riusate); dichiarate = dedotte | `phase03.test` D66 (marker omesso, falso, ignoto) |
| B · barriera IndexedDB | `openPhase03IndexedDB` (v3, additiva); `control.datasetVersion` = dataset del libro attivo | `P03-N1` |
| B · decoder e formati legacy | buste 1–3 invariate; libro senza capacità P03 = byte identici al motore Foundation | `phase03.test` «byte per byte», suite Foundation 172/172 |
| B · guardie Archive e backup | Archive 1 rifiuta dataset 3 (`ARCHIVE_UNSUPPORTED_CAPABILITY`); busta 4 rifiutata da lettori v2 | `phase03.test`, `P03-N1`, suite compat |
| B · restore/staging/purge nel perimetro transazionale | `EXTRA` store in `stage`, `readSnapshot`, `verifiedSnapshot`, purge | `phase03.test` D72 (round trip), `P03-N3` |
| B · downgrade e rollback senza perdita silenziosa | copia pre-upgrade verificata, upgrade additivo, rifiuto v2 prima di scrivere, ripristino esplicito in storage v2 | `P03-N1` |
| C1 · piega audit, metadati materializzati e versionati | store `records` prodotto solo dal replay del log; `meta.put/retire` tipizzati; `META_VERSION_CONFLICT`; alias e collisioni; I3 a ogni verify | `phase03.test` C1, backup corrotto con checksum ricalcolato |
| C2 · ripartizione BigInt, resto maggiore deterministico | `engine/phase03/allocation.js` (k = 0 con resti nulli; parità resto → residuo → ordine) | test esaustivo su vettori, esempi del contratto |
| C2 · conferme vincolate a revisione, scope, residui e ripartizione | `confirmed { version, residuals, parts }` nel motore; `data.commit(command, scope, confirmed)` lato app | `phase03.test` C2, `P03-N2` (due connessioni), generativo (stale) |
| C2 · `money.correct` atomico (D70) | correzione con sostituzione del nucleo, validatore in 5 regole, claim `replacement`, record di correzione | `phase03.test` D70, `P03-N3`, generativo |
| C2 · semantica append-only | nessuna riscrittura: storni, sostituzioni e riclassificazioni sono eventi nuovi | verify (replay = stato) in ogni test |
| C2 · aggregazioni categorie e tag (D69) | `projection.js` (`projectMonth`, `spendingInput`) | `history.test` D71/D72; Home = proiezione |
| D65 · inversione esatta, claim atomici e netti | `phase03Claims` nel nucleo (una volta, `{}` canonico); guardia carta chiusa, hold, riconciliazioni | `phase03.test` D65 (×2), `P03-N3`, generativo |
| D71 · classificazione storica fissata alla registrazione | `adjustment` esplicito + claim `historical-adjustment`; le voci legacy si riproducono come erano | `phase03.test` D71, `history.test` D71 |
| D71 · proiezioni separate; rimozione della protezione M1 | Movimenti e Home escludono le rettifiche storiche e le mostrano a parte; protezione temporanea rimossa dopo i test | `history.test` D71 (chiusura iniettata tra controllo e invio) |
| D72 · evento a somma zero, storno tipizzato, capienza effettiva, riconferma simmetrica | `reclassification` + claim (versione, parti effettive); `RECLASSIFICATION_*` | `phase03.test` D72, `history.test` D72, generativo |
| D72 · rendiconti storici a cutoff; neutralità | vista «storica» (eventi del periodo) e «aggiornata»; totali invariati | `phase03.test` D72 (totali), `history.test` D72 |
| D72 · contratti d'ingresso Budget/SI | `spendingInput` (consumo per categoria e tag, deduplicato, rettifiche a parte) | `history.test` (proiezione) |
| Identità visiva | solo componenti esistenti (`quick flow`, `history-field`, `history-lines`, chip); nessuna modifica a Home/Quick Entry/Conti | `design.test`, `visual.test`, D63 |
| Build normale senza codice Phase 03 (D64) | estensione passata solo dalla build P03 | `history.ui` D64, `grep` sul bundle normale |

## 4. Risultati CI

Riportati nel commento di consegna sulla PR #23 per lo SHA definitivo.

## 5. Evidenze dei test

Ambiente locale: Node v22.23.5, Linux x64, 2 core; Chromium Playwright (headless). Esiti effettivi:

| Suite | Esito |
|---|---|
| Motore V5 + integrazione + compat + prototipi + Phase 03 (`phase03.test`, `generative.test`) | 182/182 PASS (+ generativi 4/4 seed) |
| IndexedDB nativo Phase 03 (`engine/phase03/qa/native.test.mjs`) | 3/3 PASS |
| App M1/M2 (`history`, `history.ui`, `history.context`, `history.p03`) | PASS |
| Foundation app (`unified`, `experience`, `conti`, `qa-package`, `qa-center`, `bundle`, `visual`, `design`) | PASS |
| iPhone / Safari fisico | **NOT RUN** (nessun dispositivo) |

Seed generativi: 1, 7, 42, 2026 × 120 passi (riproducibili con `P03_SEEDS`, `P03_STEPS`). Esiti per seed nel log della suite (diagnostica `#`).

## 6. Benchmark

Ambiente: Intel(R) Xeon(R) Processor @ 2.10GHz, 2 core, 7.8 GB, Node v22.23.5; IndexedDB: Chromium 158.0.8127.107 headless. Valori in ms, «p50 / p95 (campioni)». **PC: non attesta prestazioni iPhone/Safari.** Libri sintetici: 60% spese, 20% spese divise, 10% rimborsi vincolati all’anteprima, 10% metadati; date non decrescenti.

**Calcolo (Node, motore Phase 03)**

| Operazione | 1.000 | 10.000 | 50.000 |
|---|---|---|---|
| Piega (replay del log) | 67.8 / 95 (10) | 464 / 471.9 (5) | 2607.8 / 2651.7 (3) |
| Decodifica + piega | 82.3 / 89.1 (10) | 717.6 / 759.4 (5) | 3473 / 3545.2 (3) |
| Codifica backup | 13.8 / 15.7 (10) | 153.9 / 184.6 (5) | 911.9 / 932.9 (3) |
| Proiezione Movimenti | 2.8 / 4.5 (10) | 41.2 / 79.1 (5) | 138.7 / 142.9 (3) |
| Filtro combinato | 1.4 / 2.6 (10) | 13.4 / 27.6 (5) | 37.6 / 52.7 (3) |
| CSV | 1.5 / 2.5 (10) | 20.5 / 23.8 (5) | 81.4 / 91.6 (3) |

**IndexedDB nativo (Chromium)**

| Operazione | 1.000 | 10.000 | 50.000 |
|---|---|---|---|
| Ripristino (anteprima + staging + attivazione) | 426.1 / 673.3 (3) | 4639.1 / 4652.8 (3) | 22311.7 / 22311.7 (2) |
| Verifica completa | 324.1 / 357.7 (3) | 3202.1 / 3217.4 (3) | 14724.4 / 14724.4 (2) |
| Esportazione backup | 362.9 / 367.7 (3) | 3751.1 / 4287.7 (3) | 15023.3 / 15023.3 (2) |
| Commit rimborso confermato | 9.4 / 11.9 (20) | 13.8 / 16.3 (20) | 11 / 15.3 (20) |
| Commit metadati | 2.6 / 3.2 (20) | 3.6 / 5.1 (20) | 3 / 5.3 (20) |

| Storage | 1.000 | 10.000 | 50.000 |
|---|---|---|---|
| Backup (byte) | 277016 | 2764617 | 13904617 |
| Record metadati (byte) | 22941 | 232642 | 1184642 |
| Uso IndexedDB stimato, campioni cumulati (byte) | 6883484 | 57137308 | 189177748 |

Lettura: i commit restano stabili al crescere del libro (≈ 11–14 ms p50 per un rimborso confermato su IndexedDB). Piega, verifica, esportazione e ripristino crescono linearmente: a 50.000 movimenti il ripristino richiede ≈ 22 s e la verifica completa ≈ 15 s su PC. È il collo di bottiglia misurato (finding P2, § 11). La soglia D15 non è presente nel repository né negli allegati di questa sessione, quindi il confronto non è eseguito. Lo store in memoria di Node non rappresenta i commit e il ripristino di IndexedDB: per quelli valgono solo le cifre native. Dati grezzi: `docs/v5/evidence/p03-bench-memory.json`, `docs/v5/evidence/p03-bench-indexeddb.json`.

## 7. Matrice di compatibilità

| Lettore ↓ / Contenuto → | Backup 1 | Backup 2 | Backup 3 (D36) | Backup 4 (Phase 03) | DB v2 | DB v3 |
|---|---|---|---|---|---|---|
| Foundation (v2) | ✓ | ✓ | ✓ | `INCOMPATIBLE_BACKUP`, nulla scritto | ✓ | `INCOMPATIBLE_DATABASE`, nulla scritto |
| Phase 03 (v3) | ✓ | ✓ | ✓ | ✓ se capacità note e dichiarate = dedotte | upgrade additivo | ✓ |
| Archive 1 | ✓ (dataset 1–2) | ✓ | ✓ (marker D36 conservati) | — | — | dataset 3: `ARCHIVE_UNSUPPORTED_CAPABILITY` |

Un libro senza capacità Phase 03 resta dataset 2 e produce le buste 2/3 identiche byte per byte. Il primo comando che richiede una capacità promuove libro e riga di controllo al dataset 3 nella stessa transazione.

## 8. Regressioni

Nessuna regressione nelle suite Foundation e M1. Modifiche intenzionali:

- il test Codex «M1 temporaneo» è sostituito dal test D71, come previsto dal gate: la protezione si rimuove solo dopo la verifica delle proiezioni separate;
- i test M1 in Node girano ora con il motore Phase 03, come la build Phase 03;
- la build normale cambia solo per i rinominati del minificatore e per l'opzione `scope`/`receipt` già inerte senza Phase 03.

## 9. Build QA isolata

Prodotto da `node app/qa-package.mjs <zip> --phase03` sullo SHA definitivo (scope `wealth-os/app-p03-qa`, database `wealth-os-p03-qa` v3), verificato con `app/verify-qa-package.mjs` (ricostruzione byte per byte). Manifest e checksum SHA-256 nel commento di consegna sulla PR #23.

## 10. Ripristino e rollback

1. **Prima dell'upgrade di un database v2.** Esportare la copia (Backup e ripristino), verificarla con l'anteprima di ripristino e annotare la revisione (quiescenza). `P03-N1` esegue questi passi.
2. **Upgrade.** L'apertura con la build Phase 03 crea gli store v3 senza riscrivere dati; i libri senza capacità Phase 03 restano dataset 2.
3. **Rollback a una build v2.** Non è possibile sullo stesso database: la build v2 si ferma con `INCOMPATIBLE_DATABASE` e non scrive. La procedura è il ripristino esplicito della copia pre-upgrade in uno storage v2. I dati registrati dopo l'upgrade con capacità Phase 03 non sono rappresentabili in v2: restano nel database v3 e nel backup 4, mai persi in silenzio.
4. **Ritiro di una funzione.** I numeri di capacità restano assegnati; una build che la ritira continua a leggere i libri che la usano.

## 11. Finding residui

| Severità | Finding | Stato |
|---|---|---|
| P2 · prestazioni | Piega, verifica ed esportazione lineari nel numero di comandi; IndexedDB/Chromium a 50.000 movimenti: ripristino ≈ 22 s, verifica ≈ 15 s (§ 6). iPhone non misurato. Una proiezione O(n·m) trovata dal benchmark a 10.000 è già corretta | Aperto. Il gate prevede Claude Code per un collo di bottiglia misurato nel restore |
| P2 · prestazioni M1 | Il controllo D68 lato app rilegge la cronologia del libro prima di ogni scrittura (lineare nel numero di movimenti). Il costo non è incluso nei commit misurati in § 6, che usano il motore direttamente | Aperto: misurare nel gate; possibile lettura mirata del solo movimento |
| P2 · copertura | I percorsi UI di D71 (Annulla su periodo chiuso) e D72 (Riclassifica) sono verificati in Node sugli stessi moduli, non nel browser: la build QA ripristina solo la copia appena creata e l'app non ha un'interfaccia di chiusura mensile | Aperto (procedura manuale in § 13) |
| P2 · F003-1 | Archive 2 non implementato; Archive 1 rifiuta i libri Phase 03 | Blocco di produzione invariato |
| P3 | Esercenti C1: motore, normalizzazione e collisioni pronti; nessuna schermata di gestione esercenti in M1, solo nota e tag | Fuori dalle schermate approvate |
| P3 | Archiviazione delle categorie non esiste: la regola `SPLIT_CATEGORY_NOT_AVAILABLE` resta dormiente | Come da contratto |
| P3 | La Home esclude le rettifiche storiche dalle cifre del mese ma non le mostra in una riga propria (Movimenti sì) | Scelta per non toccare la Home approvata |

Nessun P0 o P1 aperto relativo a contabilità, privacy o integrità tra quelli rilevabili in questo ambiente. Non è un'autocertificazione.

## 12. Requisiti obbligatori di produzione

| Requisito | Stato |
|---|---|
| F003-1 | **Aperto** (Archive 2 non implementato) |
| Durabilità IndexedDB strict | **NOT RUN**: richiede Safari/iPhone e condizioni di terminazione reali |
| Certificazione fisica iPhone/Safari | **NOT RUN** |
| Gate indipendente sullo SHA consegnato | In attesa |

## 13. Istruzioni per la revisione indipendente

1. Verificare lo SHA di § 1 su remoto, PR #23 e checkout; tree pulito.
2. `node --test engine/phase03/*.test.js` e `P03_SEEDS=<altri> node --test engine/phase03/generative.test.js`.
3. `node --test --test-concurrency=1 engine/phase03/qa/native.test.mjs` (Chromium).
4. `node --test app/history.test.mjs app/history.ui.test.mjs app/history.context.test.mjs app/history.p03.test.mjs`.
5. `node scripts/bench/p03-bench.mjs 1000,10000,50000 out.json`.
6. Pacchetto QA: `node app/qa-package.mjs --phase03` e `node app/verify-qa-package.mjs <zip>` (riproducibile byte per byte).
7. Manuale (iPhone, NOT RUN qui): con un libro con un mese chiuso, Movimenti → mese chiuso → Annulla: messaggio di rettifica storica; il mese corrente non cambia le uscite e mostra «Rettifiche di periodi chiusi». Riclassifica: totale invariato, «Ripartizione aggiornata» nel dettaglio.
