# Phase 03 · Final Feature Completion — consegna integrata (candidato)

Mandato: «PHASE 03 — FINAL FEATURE COMPLETION · M5 Spending Intelligence · Functional Completion · Signature Editorial» (Product Owner, 16/12/2026). Chiusura: «Phase 03 Final Product Approval» (17/12/2026: D73–D75, candidato definitivo per la certificazione consolidata).

- Baseline verificata: `ac13e0a` (branch `claude/phase03`, PR #23 in bozza). Contiene il candidato M3/M4 `a17e21c` e il documento Signature Editorial.
- Nessun finding indipendente pubblicato sulla PR al momento della baseline.
- Stato: **candidato unico di Phase 03, non certificato.** Attende la certificazione indipendente. Nessun merge, nessun deploy, nessuna modifica a `main`, `pages-production`, tag o release.

SHA, CI e checksum sono indicati nel commento finale della PR #23 (§ 9).

## 1. Matrice requisiti – implementazione – test (M1–M5)

M1 e M2 hanno avuto il GO funzionale di Codex su `334a9b6`; il dettaglio resta in `P03-DELIVERY-M1-M2.md`. M3 e M4 sono in `P03-M3-M4.md`, M5 e T1–T4 in `P03-M5.md`. Sotto, la matrice integrata con gli aggiornamenti di questo ciclo.

| Area | Requisito | Implementazione | Test | Esito |
|---|---|---|---|---|
| M1 | Cronologia, ricerca, filtri, dettaglio, rimborso, annullamento, selezione, CSV | `app/src/history/*` | `history.test`, `history.ui`, `history.context`, `history.p03` | PASS |
| M2 | C1 note e tag, C2 split e rimborsi per categoria, D65, D70, D71, D72 | `engine/phase03/commands.js`, fogli di Movimenti | `phase03.test`, `generative.test`, `history.p03` | PASS |
| M3 | Calendario 7/30/90, stati, frequenze, ancoraggio | `radar.js`, `m34/*` (Radar, Calendario mensile) | `radar-import.test`, `radar-import.p03` M3 | PASS |
| M3 | Smart Confirmation idempotente e atomica; F-2 (pagamento futuro solo se avvenuto, data esplicita) | `plan.occurrence` + `OCCURRENCE_FUTURE_PAYMENT`; pagina Dettaglio scadenza | `insights.test` T2/T3/F-2, `radar-import.p03` M3 | PASS |
| M3 | Abbonamenti (attivi, sospesi, terminati, storico importi, aumenti) | `subscriptionsView`, `recurrenceDetail` | `radar-import.p03` M3 | PASS |
| M3 | Suggerimenti spiegati, non ripetuti; promemoria interni | `detect`, `dismissal`; pagine Suggerimenti e Promemoria | `radar-import.test`, `radar-import.p03` | PASS |
| M3 | Previsione di liquidità senza doppio conteggio, N/D | `forecast` | `radar-import.test`; Home invariata nel browser | PASS |
| M4 | CSV, mappatura, profili, ambiguità mai silenziose | `import.js`, pagine Import | `radar-import.test`, `radar-import.p03` M4 | PASS |
| M4 | Duplicati, categorizzazione, apprendimento, ricorrenze | `classify`, `learn` | `radar-import.test`, browser M4 | PASS |
| M4 | **Giroconti importati senza doppia registrazione** (finding F-4) | riga `replaces`: storno tracciato del lato già registrato e giroconto nella stessa operazione; l'annullamento lo ripristina | `radar-import.test` (motore), `radar-import.p03` «giroconto» (browser) | PASS |
| M4 | C3 atomico fino a 1.000 righe, storico, annullamento | `import.batch`, `import.undo` | `radar-import.test`, nativo P03-N4 | PASS |
| M5 | Panoramica (mese, trimestre, anno, intervallo), dettaglio dei movimenti | `insights.overview`, `movementsOf`; Analisi | `insights.test`, `m5.p03` | PASS |
| M5 | Andamenti, confronto omogeneo, stagionalità, mesi parziali, assenza di dati = N/D | `trends`, `monthly` | `insights.test` (seed sintetici), `m5.p03` | PASS |
| M5 | Anomalie spiegabili, ignorabili | `anomalies` + `dismissal` | `insights.test` | PASS |
| M5 | Esercenti (alias confermati, nessuna fusione debole) | `merchants`, `matchMerchant` | `insights.test`, `m5.p03` | PASS |
| M5 | Abitudini solo se significative | `patterns` (soglie) | `insights.test` | PASS |
| M5 | Stile di vita (occasionale, ricorrente, strutturale; nessuna causa) | `lifestyle` | `insights.test` | PASS |
| M5 | Struttura fisse/variabili, essenziali/discrezionali, non classificate | `structure` + record `structure` | `insights.test`, `m5.p03` (singolo movimento) | PASS |
| M5 | Opportunità e simulazioni senza scritture | `opportunities`, `simulate` | `insights.test`; nessuna scrittura (codice) | PASS |
| M5 | Proiezione annuale (consuntivo, previsione, scenario; nessun doppio conteggio; N/D) | `projection` | `insights.test` | PASS |
| M5 | Revisione mensile (in corso, concluso, chiuso; non chiude il periodo) | `review` | `insights.test`, `m5.p03` | PASS |
| M5 | Integrità D69–D72, split, tag, rimborsi, storni, settlement, trasferimenti, rettifiche, riclassificazioni, importazioni ripetute, ricorrenze | linee della proiezione condivisa | `insights.test` (scenario costruito con i comandi reali, risultati calcolati a mano) | PASS |
| M5 | Stessi totali in Home, Movimenti, Analisi e CSV | proiezione unica | `insights.test` (equivalenza mese per mese), `m5.p03` | PASS |
| T1 | Esercenti: creazione, modifica, alias, categoria predefinita, movimenti associati; regole: correzione, disattivazione, riattivazione | Altro → Esercenti e regole | `m5.p03` T1 | PASS |
| T2 | Categorie: creazione, rinomina, icone, due livelli, entrate/spese, ordine | record `category`, comando `account` | `insights.test`, `m5.p03` | PASS |
| T3 | Archiviazione e ripristino; storico, rimborsi e storni conservati; non selezionabili | `CATEGORY_ARCHIVED` nel motore, `choices` nell'app | `insights.test`, `m5.p03` | PASS |
| T4 | Ricategorizzazione, tag, esportazione selettiva, anteprima, atomicità entro il limite | `history/bulk.js` (piano D36, 16 comandi) | `m5.p03` T4 | PASS |
| — | Backup e restore con ricorrenze, importazioni, categorie, classificazioni | replay del log | `insights.test` (round trip byte per byte), `phase03.test` | PASS |
| — | Non-downgrade: capacità `m5-intelligence` | registro append-only | `phase03.test` D66, `canonicalCapabilities` | PASS |
| — | QA Center: suite M1/M2, M3/M4, M5 su IndexedDB nativo | `N-P03`, `N-M34`, `N-M5` (solo build Phase 03) | esecuzione manuale nel QA Center | NOT RUN (da eseguire sul dispositivo) |
| — | Signature Editorial (§ 13) sulle schermate secondarie | `app/src/p03/editorial.js` | `radar-import.p03`, `m5.p03` (contenuto sopra la navigazione), screenshot | PASS (Chromium) |
| — | Safari / iPhone fisico | — | — | NOT RUN |

## 2. Funzionalità disponibili nell'app (build Phase 03 QA)

**Home:** tre righe nella sezione dei collegamenti. Movimenti, Financial Radar, Analisi. Il resto della Home non cambia.

**Movimenti:**

- mese con le uscite come cifra dominante;
- ricerca, filtri, dettaglio, rimborso, annullamento, split, nota e tag, riclassificazione;
- selezione multipla con «Modifica» (ricategorizza, aggiungi o rimuovi tag) ed «Esporta CSV»;
- «Importa movimenti da CSV».

**Financial Radar:**

- saldo previsto con grafico della stima, disponibilità effettiva, fino all'entrata;
- prossime scadenze;
- pagine: Calendario mensile, Abbonamenti (attivi, sospesi, terminati), Ricorrenze, Suggerimenti, Promemoria;
- dettaglio della scadenza: registra pagamento, associa, rinvia, salta;
- dettaglio e modifica di ricorrenze e abbonamenti: sospendi, riprendi, termina.

**Smart Import:**

- file, conto o carta, formato e colonne, anteprima, conferma, risultato;
- storico delle importazioni con dettaglio e annullamento.

**Analisi:**

- panoramica per mese, trimestre, anno o intervallo;
- categorie con dettaglio dei movimenti;
- pagine: Revisione mensile, Andamenti, Anomalie, Esercenti, Abitudini, Struttura delle spese, Stile di vita, Opportunità, Proiezione annuale.

**Altro:** Importa movimenti; Categorie (nuova, modifica, icone, sottocategorie, ordine, archivio); Esercenti e regole.

Nessuna nuova voce nella navigazione inferiore. Home, Conti e Quick Entry sono invariati: i confronti al pixel restano verdi. Quick Entry offre le nuove categorie e non quelle archiviate. Le icone scelte compaiono in Quick Entry solo nella build Phase 03, perché nella build normale non esistono categorie personalizzate.

## 3. Attività residue

| Voce | Stato |
|---|---|
| P03-T1–T4 | Completate nell'app (§ 1) |
| F-2 | Chiuso: registrazione anticipata solo con data effettiva e conferma esplicita |
| F-4 (giroconti nel browser) | Chiuso: copertura nel browser e correzione del doppio conteggio |
| F-5 (backup/restore con ricorrenze e importazioni) | Chiuso: round trip nel motore con categorie, classificazioni, ricorrenze, scadenze e importazioni |
| F-1 / EB-02 / EB-11 / EB-14 (lettura completa della cronologia) | Aperto, non bloccante (Excellence Backlog) |
| F-3 (regole di classificazione) | Chiuso: gestione delle regole nella UI |
| F-6 (data di addebito della carta) | Rinviato a Phase 04 (decisione del PO) |
| Dettaglio del movimento (foglio) | Mantiene il foglio approvato di M1/M2 (Quick flow) con tipografia allineata; non ricostruito come pagina |
| Requisiti di produzione | F003-1, Archive 2, durabilità strict, certificazione fisica definitiva: **obbligatori e aperti** |

## 4. Test

| Suite | Esito in questo ambiente |
|---|---|
| Motore Node: Phase 03 (`phase03`, `generative`, `radar-import`, `insights`), V5, integrazione, compatibilità, prototipi | PASS (§ 9) |
| IndexedDB nativo (`engine/phase03/qa/native.test.mjs` N1–N4) | PASS |
| Browser Phase 03: `history.*`, `radar-import.p03` (3 flussi), `m5.p03` (3 flussi) | PASS |
| Regressioni app: `bundle`, `experience`, `qa-package`, `qa-center`, `conti`, `visual` (pixel), `unified`, `design` | PASS |
| Sicurezza (`security-check`) | PASS |
| QA Center sul dispositivo (N-P03, N-M34, N-M5) | NOT RUN |
| Safari / iPhone fisico, VoiceOver | NOT RUN |

## 5. Contratti e documentazione

- `P03-M5.md` (nuovo): regole analitiche, soglie, record, T4.
- `P03-M3-M4.md`: aggiornato su F-2 e sui giroconti.
- `DESIGN-SYSTEM.md` § 13: Signature Editorial.
- `PHASE03-DECISIONS.md`: stato delle funzioni.
- `EXCELLENCE-BACKLOG.md`: EB-12 risolto; EB-13 ed EB-14 aperti.
- Evidenze: `evidence/p03-m5-bench.json`, `evidence/p03-m3m4-bench.json`.

## 6. Screenshot

Le schermate effettivamente implementate, catturate nella build reale (Chromium 390 px, scala 2) dai test del browser, sono in `screens/p03-final/`. Comprendono:

- Home;
- Radar, Calendario, Dettaglio scadenza, Abbonamenti e dettaglio, Suggerimenti, modulo ricorrenza;
- Import: file, formato, anteprima, giroconto, risultato, storico, dettaglio;
- Analisi e le sue 9 pagine, dettaglio dei movimenti;
- Categorie, modulo categoria, archivio, esercente, regole;
- anteprima delle operazioni multiple.

## 7. Certificazione indipendente

1. `git checkout <SHA>`; `npm ci`; `npx playwright install chromium`.
2. Motore: i file del job «engine-v5» di `foundation.yml`, inclusi `engine/phase03/insights.test.js` e `radar-import.test.js`.
3. Nativo: `node --test engine/phase03/qa/native.test.mjs`.
4. Browser: `node --test app/radar-import.p03.test.mjs app/m5.p03.test.mjs`. Con `P03_SHOTS=<cartella>` vengono salvate le schermate.
5. Isolamento D64: `node app/build.mjs /tmp/n --qa` e `grep -c "c1-metadata\|m5-intelligence" /tmp/n/index.html` → 0.
6. Pacchetto: `node app/verify-qa-package.mjs <zip>` deve dare lo stesso SHA-256 del commento sulla PR.
7. Sul dispositivo, con il pacchetto QA Phase 03:
   - Altro → QA Center, profilo «Completo»: righe N-P03, N-M34, N-M5;
   - poi i flussi di § 2 con dati sintetici;
   - poi le prove fisiche P01–P05.

## 8. Recupero e rollback

- **Isolamento.** Il pacchetto QA Phase 03 usa solo il database `wealth-os-p03-qa`: la build normale e i suoi dati non vengono toccati. Disinstallare il pacchetto QA o cancellarne i dati del sito ripristina la situazione precedente.
- **Prima di ogni prova.** Altro → Backup e ripristino, «Copia dell'intero libro». La copia è un file locale: non va condiviso né inserito nel repository.
- **Ripristino.** Altro → Backup e ripristino → ripristino da copia: anteprima delle differenze, conferma esplicita, attivazione atomica.
- **Non-downgrade.** Un libro con capacità Phase 03 (dataset 3, envelope 4, `m5-intelligence`) viene rifiutato senza modifiche dalle build precedenti (`BACKUP_FROM_NEWER_RELEASE`, `INCOMPATIBLE_*`). Per tornare indietro serve una copia fatta prima dell'uso delle funzioni nuove, oppure il libro dimostrativo ricreato.
- **Codice.** Il candidato è solo sul branch `claude/phase03` (PR #23 in bozza). Il rollback del codice consiste nel non promuoverlo; il commit precedente resta disponibile (`ac13e0a`, `a17e21c`). Nessuna modifica a `main`, `pages-production`, tag o release.
- **Operazioni registrate.** Le importazioni si annullano dallo storico (storno tracciato). Le ricorrenze si sospendono o terminano. Le categorie si archiviano e si ripristinano. Le classificazioni e le regole si correggono. Nessuna cancellazione distruttiva.

## 9. SHA, CI e checksum

Riportati nel commento finale della PR #23: SHA del candidato, esito dei job CI, nome e SHA-256 del pacchetto QA riproducibile.

## 10. Decisioni di prodotto

Le decisioni di prodotto D73–D75 sono state prese dal Product Owner il 17/12/2026 e integrate nel candidato definitivo. Restano registrate in modo permanente in `PHASE03-DECISIONS.md`.

- **D73.** Restano 16 comandi atomici per le operazioni multiple. Oltre il limite il rifiuto è integrale e senza modifiche parziali (verificato nel browser). L'estensione è registrata come EB-15.
- **D74.** Le classificazioni analitiche valgono anche per le categorie personalizzate. I suggerimenti sono spiegati (categoria madre o icona) e mai imposti; la precedenza resta alla scelta sul singolo movimento. Le analisi discrezionali usano solo classificazioni confermate.
- **D75.** Le soglie sono approvate e centralizzate in `THRESHOLDS`. La stagionalità si presenta come «possibile tendenza stagionale».

**Verifiche del ciclo di chiusura:**
- **Metriche incomplete.** Analisi e Revisione usano la stessa dichiarazione di Home e Movimenti (`data.monthStatus`), con un controllo di coerenza nel browser.
- **Limite di 16.** Con 18 movimenti selezionati non viene scritto nulla.
- **Categorie personalizzate.** Integrità (due livelli, archivio nel motore), compatibilità (capacità `m5-intelligence`, rifiuto nelle versioni precedenti) e riproducibilità (round trip byte per byte, `insights.test.js`).
- **Mesi parziali.** Le variazioni dichiarano i giorni trascorsi e il confronto con l'intero periodo precedente.

**Signature Editorial** è approvata. Progressive disclosure delle scadenze, panoramica di Analisi più compatta ed evoluzione dei grafici sono rinviate alla fase Signature Experience (EB-16).
