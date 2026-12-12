# Foundation Consolidation 001 · candidato integrato

Branch: `claude/consolidation-001`, isolato dalla produzione. Base: `claude/v5.0-foundation-refinement` (`245bf7e`).
Nessun merge in `main`, nessun deploy, solo dati sintetici.

Fonte dei finding: le sette revisioni di Codex sulle PR #6–#12. Il file `Quality-Security-Mandate-001.md` non era né allegato né presente nel repository; i riferimenti seguenti citano le revisioni pubblicate sulle PR.

## 1. Tracciabilità

Le correzioni sono state fatte su branch separati, ciascuno sopra l'HEAD revisionato da Codex, per non scrivere sui branch delle PR mentre Claude Code completa il Mandato 003. Le correzioni di #6 e #12 richiedono i moduli integrati e sono commit del candidato.

| PR | HEAD revisionato | Branch di correzione | Commit di correzione | Unito nel candidato |
|---|---|---|---|---|
| #7 CI | `20711b8` | `claude/fc-07-ci-truth` | `542480b` | sì |
| #8 FLAKY-001 | `f1fb422` | `claude/fc-08-watchdog` | `6591dad` | sì |
| #9 Ledger Archive | `face6d3` | `claude/fc-09-source-required` | `1baa8fa` | sì |
| #10 Carte e liquidità | `67418aa` | `claude/fc-10-card-dates` | `679f6eb`, `eb8d5a2` | sì |
| #11 Riconciliazione | `bcd9881` | `claude/fc-11-recon-validation` | `560cd7d` | sì |
| #12 Integrazione | `45933f5` | candidato | `dc11fe7` | — |
| #6 Signature | `404640f` | candidato | `5e250b9` | — |

Ogni merge nel candidato ha un messaggio `Consolidation 001: merge #N (branch @ sha)`. I branch #8–#12 contenevano copie identiche del commit CI di #7: nei loro merge è stata mantenuta la versione corretta di #7 (unici file in conflitto).

## 2. Correzioni

| Finding Codex | Correzione | Regressione |
|---|---|---|
| #7 P2: suite assente stampata SKIP ma riclassificata PASS | Ogni suite scrive il proprio esito in `ci-results/`; il riepilogo legge quegli esiti: job con suite saltate = SKIP o PARZIALE, job senza esiti = UNKNOWN (fallisce) | `scripts/ci/ci.test.mjs` |
| #7 P2: job compat senza `review2.test.js` | Il job esegue `engine/compat/*.test.js` | CI |
| #8 P2: watchdog avviato dopo `register()` | Watchdog prima di ogni await; completamento tardivo distinto dal successo puntuale | `smoke.test.mjs` (register sospeso e tardivo) |
| #9 P1: omettere il reader disarmava la verifica della sorgente | `legacyProvenance()`: reader obbligatorio per archivi migrati (`LEGACY_SOURCE_REQUIRED`), errore di lettura propagato, sorgente divergente respinta, nessun override | `review2.test.js` R3-F4 |
| #10 P2: la sequenza prevaleva sulla data effettiva | Sequenza di registrazione e data effettiva sono due condizioni; il giorno della preautorizzazione viene dall'audit (`clock.today`), senza cambi di formato; evidenza incompleta mai preselezionata né stimata | `card-matching.test.js` D9 |
| #11 P1: data civile impossibile accettata dopo lo storno | Prova a secco di ogni comando del piano con il planner del motore in sola lettura, prima del primo commit | `reconciliation2.review.test.js` R2-P1 |
| #11 P2: stessa chiave con importo diverso dichiarata riuscita | Ogni passo già scritto è confrontato con il payload pianificato (`RECONCILIATION_KEY_REUSED`); la risposta è riletta dalla riga durevole | R2-P2 |
| #6 P1: conferma dopo errore di quota; perdita fra due schede | `transact()`: Web Locks, controllo di revisione (una scheda indietro ricarica prima di scrivere), salvataggio, poi conferma; salvataggio fallito = rollback e `NOT_SAVED` | `experience.test.mjs` |
| #6 P1: firme vecchie, `availableOwn`, avvio fallito | Seed e chiamanti sull'API di #11 (`explainDifference`/`resolveDifference`/`classifyUnexplained` con `{ engine, port }`) e sul contratto di #10 (`availablePrudential`, stima separata, accessibilità ignota elencata) | `experience.test.mjs`, CAND02 |
| #6 P2: `dist/index.html` non aggiornato | `dist/` ricostruito dal commit; `bundle.test.mjs` confronta byte per byte | `bundle.test.mjs` |
| #12 P2: i test non attraversavano i moduli candidati | Suite esistente rinominata `baseline-engine.test.js`; `candidate.test.js` con gate SHA-256 dei moduli (CAND00) e percorso archivio → carte → riconciliazione → Signature | `candidate.test.js` |

Le regressioni di #8, #10 e #11 sono state eseguite anche sul codice originale delle PR: falliscono lì e passano con la correzione.

## 3. Criteri di accettazione

| Criterio | Stato | Evidenza |
|---|---|---|
| Home raggiungibile | PASS | `experience.test.mjs` test 1 (Chromium, pacchetto esatto) |
| Nessuna incompatibilità runtime | PASS | nessun errore JS nei test browser; CAND02 |
| Entrate e uscite persistite | PASS | `experience.test.mjs` test 2 (reload) |
| Nessuna conferma falsa dopo errori di storage | PASS | test 3 (quota iniettata), CAND02 (`NOT_SAVED`) |
| Nessuna perdita per concorrenza | PASS (Chromium) | test 4 (due schede dallo stesso stato) |
| Backup e restore coerenti | PASS | CAND01 (archivio nativo), compat 25/25, baseline INT01–06 |
| Liquidità prudenziale corretta | PASS | card-matching 9+5, CAND01, test 5 |
| Riconciliazione senza alterazioni parziali incoerenti | PASS con limite | validazione completa prima del primo commit e ripresa; l'atomicità vera richiede D36 |
| Bundle riproducibile e corrispondente al commit | PASS | `bundle.test.mjs`; build deterministica verificata due volte |
| CI con stati veritieri | PASS locale, CI GitHub in corso | `ci.test.mjs`; riepilogo per suite |
| Design Signature invariato | PASS | Home, Quick Entry ed Entrata identiche al pixel rispetto a `404640f` con orologio fisso |

Suite complete sul candidato, in locale (Node 22, Chromium Playwright 1.63):

| Suite | Esito |
|---|---|
| Regressioni V4.2 | 66 PASS |
| Motore V5 + CI | 60 PASS |
| Integrazione (baseline + candidato) | 9 PASS |
| Compatibilità storica | 25 PASS |
| Prototipi sperimentali | 38 PASS |
| IndexedDB nativo | 11 PASS, 1 SKIP intenzionale (quota fisica) |
| Signature (pacchetto esatto) | 6 PASS |
| Browser V4.2 | 7 PASS |
| Browser V5 QA | 13 PASS |

Gate ancora BLOCKED (non eseguibili qui): Safari e iPhone reale, quota fisica del dispositivo, frequenza naturale di FLAKY-001, staging IndexedDB su iPhone per #9.

## 4. Valutazione architetturale (nessun contratto adottato)

### D35 · Durable Financial Operations

**Proposta.** Signature usa il motore persistente IndexedDB al posto di `memoryStore` + `localStorage`; la conferma arriva solo dopo il commit durevole.

**Fattibilità: alta.** Il motore offre già ciò che serve:
- `dispatch()` esegue pianificazione e scritture in una sola transazione e risolve solo dopo `complete` (`indexed-db.js`);
- il CAS sulla revisione e i claim per id di comando impediscono perdite fra schede e doppioni;
- `QuotaExceededError` è già mappato a `QUOTA`.

Il lavoro è soprattutto nel livello applicativo.

**Modifiche necessarie**
1. Signature apre `openAccountsIndexedDB` e prepara il libro dimostrativo una sola volta.
2. Gestione esplicita di `QUOTA`, `STALE_CONTEXT` (riprova con lo stesso id), `onblocked` e `onversionchange`.
3. Richiesta di `navigator.storage.persist()`.
4. Indice di Quick Entry (esercente, metodo, ora) derivato dal libro (`reason`, carta o conto, orologio dell'audit) invece che salvato a parte. In alternativa uno store aggiuntivo, che però sarebbe un cambio di schema da approvare (si lega alla decisione ancora aperta su "esercente come campo memorizzato").
5. Valutare `durability: 'strict'` sulle transazioni finanziarie: è una modifica piccola all'adattatore, da verificare su Safari.

**Rischi**
- Safari: possibile rimozione dei dati dei siti non installati dopo un periodo di inattività; navigazione privata.
- Aggiornamenti di schema bloccati da altre schede.
- Prestazioni di `accountsView()` su libri grandi.
- Prove reali su iPhone obbligatorie.

**Claude Code: non necessario** per il collegamento applicativo. Utile solo se si sceglie la durabilità `strict` nell'adattatore o se le prove Safari mostrano problemi del motore.

### D36 · Atomic Reconciliation

**Proposta.** Un'operazione composita validata per intero e scritta in modo atomico.

**Due strade**
- **A. Nuovo comando composito nel planner** (es. `reconcile.apply`). Nuova azione nel registro dei comandi: cambia il contratto dati (D29, testo in attesa), il replay, i decoder (il decoder congelato `r245bf7e` non la conoscerebbe: l'export legacy diventerebbe "lossy") e la semantica dell'audit. Rischio alto.
- **B. Esecuzione atomica di comandi esistenti** (raccomandata). Un `dispatchAll(commands)` del motore pianifica e scrive gli stessi comandi già noti (`reconcile.reverse`, `money.record`, `reconcile.record`) in **una sola transazione**: ogni pianificazione vede le scritture precedenti della stessa transazione; se un passo fallisce, la transazione si annulla e non resta nessuno stato intermedio. Il registro resta composto da comandi esistenti: replay, Ledger Archive ed export legacy restano compatibili.
  - Da definire: un solo CAS all'inizio, la gestione dei claim di idempotenza del gruppo e il token del `reconcile.record` calcolato dentro la transazione.

**Fattibilità.** B è fattibile con modifiche al solo livello applicativo del motore (`engine.js`). La prova a secco introdotta ora resta utile come prima difesa.

**Rischi**
- Transazioni più lunghe su IndexedDB.
- Interazione con l'evento di divergenza legacy.
- Test di abort reali su Chromium e Safari.

**Claude Code: consigliato** per B, come Principal Engineer. È una modifica al cuore transazionale del motore e va accompagnata da test di proprietà e di abort.

**Proposta di sequenza:** D35 prima (riguarda ogni operazione dell'utente), D36-B subito dopo. Entrambe richiedono la tua approvazione prima di qualunque contratto permanente.
