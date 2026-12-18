# P03 — Hardening mirato M1 e allineamento dei contratti (per Codex)

Revisione di riferimento: Consolidated Contract Review di Codex sul commit `f1259a5`. Documenti aggiornati: candidato documentale `9bd3a08`, più le correzioni di questo candidato. Nessuna implementazione di C1 o C2.

## 1. Workstream A — correzioni critiche M1

Ogni operazione di Movimenti è vincolata al contesto finanziario in cui è stata preparata: il libro attivo e la sua generazione di attivazione (`scope`). Nessuna operazione in sospeso passa a un altro libro.

| Finding | Causa (baseline `9bd3a08`) | Correzione |
|---|---|---|
| P1 · Movimenti legge il libro precedente | Il modello della cronologia restava in memoria dopo un'attivazione fatta in un'altra scheda, perché l'attivazione non viene annunciata alle altre schede. In più, una lettura partita prima di un'invalidazione poteva sovrascrivere quella nuova | `readHistory` restituisce lo `scope` letto e lo verifica prima e dopo la lettura. Il controller confronta lo `scope` a ogni vista e scarta le letture superate. Se il libro è cambiato ritira tutto ciò che apparteneva al libro precedente: foglio aperto, selezione, filtri. Ricostruisce anche l'indice dell'app e mostra l'avviso «Il libro attivo è cambiato» |
| P1 · Rimborso preparato prima del ripristino registrato nel nuovo libro | `data.commit` ritentava `STALE_CONTEXT` con il contesto nuovo: il comando passava al libro appena attivato, che dopo un ripristino ha gli stessi id di evento | `data.commit(command, scope)` ritenta solo finché è attivo lo stesso libro con la stessa generazione, altrimenti dà `BOOK_CHANGED` senza scrivere. Il CAS del motore lega ogni invio al contesto dato. Rimborso e Annulla portano lo `scope` e il movimento del foglio, non quelli del modello corrente |
| P2 · `RangeError` con date impossibili | `new Date(...).toISOString()` su una data non valida | Controllo a interi, senza `Date`: mese da 1 a 12, giorni del mese con gli anni bisestili, anno ≥ 1 |
| Verifica estesa | Ripeti, selezione ed esportazione usavano il modello corrente senza vincolo | Ripeti passa lo `scope` alla bozza di Quick Entry: il salvataggio in un altro libro dà «Non registrata: il libro attivo è cambiato». Selezione ed esportazione di un libro precedente vengono ritirate, non esportate dal libro nuovo |

La normale build non contiene codice Phase 03 (D64, verificato). L'unica modifica condivisa è il parametro facoltativo `scope` di `data.commit` e `recordMovement`, che senza `scope` si comporta esattamente come prima.

**Riproduzione sulla baseline e prova sul candidato.** Il test `app/history.context.test.mjs` usa due schede della build QA Phase 03 sullo stesso database: la scheda B ripristina e attiva una copia mentre la scheda A ha un'operazione in sospeso. Con `HISTORY_BASELINE=1` riporta ogni esito invece di fermarsi.

| Scenario | Baseline `9bd3a08` | Candidato |
|---|---|---|
| Rimborso preparato, poi ripristino: registrato nel nuovo libro? | FAIL: 21 movimenti invece di 20, originale rimborsato | PASS: nessuna scrittura, avviso, foglio ritirato |
| Annulla preparato, poi ripristino | FAIL: 21 invece di 20 | PASS |
| Movimenti dopo il ripristino in un'altra scheda | FAIL: mostra il libro precedente (21 invece di 20), anche dopo una nuova vista | PASS |
| Selezione del libro precedente esportata | FAIL: esportata | PASS: ritirata, nessun download |
| Ripeti preparato, poi ripristino | FAIL: registrato nel nuovo libro | PASS: rifiutato con messaggio |
| Date 99/99/2026, 00/12/2026, 32/01/2026, 1/13/2026 | FAIL: «Invalid time value» | PASS: rifiutate senza eccezioni |
| Data 01/01/0000 | FAIL: accettata | PASS: rifiutata |
| Stessa operazione preparata di nuovo nel libro attivo | — | PASS: registrata |

## 2. Riferimenti ufficiali delle decisioni

Testo del Product Owner, riportato senza modifiche.

**D26 — Intelligent Closed Period Corrections**

> Approvo due percorsi espliciti:
> A. Rettifica nel primo periodo aperto, conservando il riferimento al periodo originale.
> B. Riapertura del periodo originale, con ricalcolo e invalidazione a cascata delle chiusure successive.
> Nessuna modifica silenziosa dei periodi chiusi.
> Le rettifiche riferite a periodi precedenti devono essere distinguibili dai consumi ordinari del periodo corrente.
> Preserva la tracciabilità e le decisioni già approvate sulle chiusure mensili.

**D65 — Refund Reversal**

> Approvo C2-A. Consentire lo storno di un rimborso registrato per errore. Lo storno deve: ripristinare esattamente le ripartizioni originali del rimborso; aggiornare atomicamente claim e residui rimborsabili; impedire storni duplicati; preservare la storia contabile; rispettare periodi chiusi, carte chiuse e correzioni; garantire coerenza tra replay, backup e ripristino. Non ricalcolare proporzionalmente uno storno.

**D66 — Unified Backup Compatibility**

> Approvo l'obiettivo di C2-B, ma non il numero di versione proposto. Definisci una strategia coordinata per C1, C2, D36 e F003-1. Non riutilizzare versioni esistenti per contratti incompatibili. Verifica anche Ledger Archive, compatibilità dei comandi e non-downgrade del database. Non considerare sicuro un rollback soltanto perché il vecchio nucleo accetta eventi con più righe.

**D67 — Expense-First Split**

> Approvo C2-C. Lo split delle entrate rimane fuori dal perimetro iniziale.

Precisazioni del Product Owner che accompagnano D65–D67: coerenza di rimborsi e storni dei periodi chiusi con D26; formulazione del resto maggiore con resti tutti nulli e resti dell'esempio da 1.001 centesimi; limite iniziale di 10 categorie per split; ripartizione proporzionale sui residui come predefinita, esplicita come alternativa.

## 3. Workstream B — allineamento dei finding C2

**Limite dichiarato.** Il testo della Consolidated Contract Review con i finding C2-01–C2-07 non è disponibile in questa sessione: non è sulla PR #23, nei branch o negli allegati. La classificazione qui sotto segue i cinque temi indicati dal Product Owner. Va abbinata ai numeri C2-01–C2-07 quando il rapporto sarà disponibile, senza riformulare i finding di Codex.

| Tema | Stato in `9bd3a08` | Classificazione | Dove |
|---|---|---|---|
| Validatore delle sostituzioni e protezione dei periodi chiusi | La correzione era descritta come storno con data di oggi seguito da una nuova spesa, quindi senza validatore e con l'originale e la sostituzione nello stesso periodo. I periodi chiusi erano trattati come «periodo aperto» generico | **Da correggere nel contratto** (fatto qui): correzione atomica con sostituzione e validatore in 5 regole; D26 applicato alla lettera (primo periodo aperto, rettifiche distinte dai consumi). **Decisione PO**: rettifica A per riclassificare una spesa di un periodo chiuso, che richiede un nuovo tipo di evento | C2 § 6.3, § 6.5 |
| Aggregazioni per categoria, tag e rimborsi senza doppio conteggio | Non trattate | **Da correggere nel contratto** (fatto qui). **Da implementare dopo autorizzazione**: M1 usa già le righe per categoria e uguaglia `monthMetrics` per ogni mese | C2 § 6.7 |
| Conferma obbligatoria dopo variazione dei residui | Il motore ricalcolava la ripartizione al momento della scrittura, e il ritentativo automatico di `data.commit` poteva applicarla a residui diversi da quelli mostrati | **Da correggere nel contratto** (fatto qui): comando con `confirmed`, errore `REFUND_RESIDUALS_CHANGED`, nessun ricalcolo silenzioso. Lo stesso principio di vincolo al contesto è già applicato in M1 (§ 1) | C2 § 3, § 9, § 10 |
| Storno dei rimborsi e invarianti netti | Regole D65 presenti, ma senza invarianti formali | **In parte già risolto documentalmente**; invarianti N1–N6 aggiunti qui. **Da implementare dopo autorizzazione**: nucleo (`correct` sui rimborsi, `ORIGINAL_HAS_REFUNDS` netto) e kernel (N5) | C2 § 5, § 6.2 |
| Compatibilità coordinata C1/C2/D36/Archive | Strategia D66 completa | **Già risolto documentalmente** in `9bd3a08`; qui si aggiungono solo i campi nuovi di C2 alla capacità `c2-split`. **Blocco di produzione**: la barriera del database, il non-downgrade e la matrice di ripristino vanno implementati e certificati prima della produzione, insieme a F003-1, alla durabilità strict e alla certificazione fisica | `P03-COMPATIBILITY.md` § 3, § 5 |

## 4. Domande chiuse

1. «Primo periodo aperto»: risolta da **D71**. La rettifica ha la data effettiva, nel periodo corrente; la lettura letterale proposta qui è ritirata.
2. Riclassificazione di periodi chiusi: risolta da **D72**, con un evento dedicato senza riapertura (`P03-D72-RECLASSIFICATION.md`).

Stato successivo: `P03-CHECKPOINT-CODEX.md`.
