# Phase 05 · Estensione del Core C1–C5 — modifiche al motore protetto

Direttiva del Product Owner del 20/12/2026 («V5 Phase 05 — Core Extension & Functional Completion»). Base
`a1626de3200fe67b3ecafce2b21e8c2b389ccb2b`, branch `claude/phase05`, Draft PR #25. L'autorizzazione copre solo quanto
strettamente necessario a C1–C5: ogni modifica qui sotto è additiva, raggiungibile solo dal planner Phase 05 e
dichiarata da una capacità. Il candidato Phase 04 D101 (`2bd8254…`) **non è integrato**; nessuna cifra di Patrimonio
dipende dalla stima D101.

Principio comune: i libri esistenti rigiocano esattamente come prima. Un evento o una regola nuova esiste solo se un
comando Phase 05 l'ha registrata; quel comando dichiara una capacità nuova (`p05-disbursement`, `p05-align`,
`p05-correct`, `p05-bind`, `p05-split`) e una build precedente rifiuta il libro con `BACKUP_FROM_NEWER_RELEASE` prima
dello staging (test `Q · capabilities`).

## File protetti modificati

| File | Modifica | Motivo | Chi la raggiunge | Regressioni |
|---|---|---|---|---|
| `engine/domain/ledger.js` | Nuovi kind `loanDisbursement` e `assetReclassification` (`P05_EVENT_KINDS`), ammessi solo con il flag `p05` di `eventInput`; forme validate in `validateShape` (`INVALID_LOAN_DISBURSEMENT`, `INVALID_ASSET_RECLASSIFICATION`); `assetReclassification` richiede un motivo | C1: cassa + contro debito + (costi come spesa), mai reddito. C5: valore tra attività non monetarie, somma zero | Solo il planner Phase 05 (`reader.p05`) | Motore V5, Phase 03/04/05, accounts: invariati (i kind esistenti hanno le stesse regole; un chiamante senza `p05` riceve `INVALID_EVENT_KIND` come prima) |
| `engine/application/journal.js` | `correct`: (a) storno senza sostituzione dei kind `investmentPurchase`, `valuation`, `sale`, `dividend`, `loanDisbursement`, `assetReclassification` solo con `reader.p05` (flusso di dominio); (b) sostituzione tipizzata `expense → debtPayment` solo con `reader.p05`, stessa data, con controllo che la cassa per conto sia identica (`ALIGN_CASH_CHANGED`); (c) `eventInput(…, p05)` | C3 (catena ricalcolata e compensata alle sue date), C1 (annullamento erogazione), C2 (allineamento senza nuova uscita) | Solo il planner Phase 05 | I chiamanti generici ricevono ancora `CORRECTION_REQUIRES_DOMAIN_WORKFLOW` e `INVALID_REPLACEMENT_KIND` (test `C1 · reversal`, `C3 · blocked`); periodi chiusi: `CLOSED_ORIGINAL` / `PERIOD_CLOSED` invariati |
| `engine/application/engine.js` | `applyCommand`: i conti di `change.accounts` sono aggiunti nella stessa transazione | C5: le posizioni di una scomposizione si aprono con il comando (atomicità) | Solo comandi che restituiscono `accounts` (planner Phase 05 `wealth.split`) | `P05-N2` (IndexedDB nativo): una scomposizione rifiutata non lascia conti |
| `engine/application/snapshot.js` | Replay: i conti di `change.accounts` entrano nello snapshot | Replay identico live / backup per C5 | Idem | `replays()` in ogni test C1–C5; restore identico in `P05-N2` |

## File Phase 03 certificati modificati (additivi)

| File | Modifica | Motivo | Regressioni |
|---|---|---|---|
| `engine/phase03/settlement.js` | `C4_RULE = 'p05-c4'`, `C4_KINDS`, `installmentOutflow`; `paymentFact` usa l'uscita di cassa per un `debtPayment` in uscita; `settlement` accetta `debtPayment` **solo** per decisioni con `rule: 'p05-c4'` | C4: una rata da 420 € (250 + 170) copre una scadenza da 420 € | Le decisioni senza `rule` non hanno mai potuto collegare un `debtPayment` (`OCCURRENCE_LINK_DIRECTION`): la loro copertura non cambia (test `C4 · … D77 decisions recorded before keep their rule`); suite Phase 03 (SH, FC, FD, FG, generative) verdi |
| `engine/phase03/commands.js` | `decideOccurrence` esportata con parametro `c4` (solo Phase 05): direzione ammessa `debtPayment`/`expense`, marca `rule` sulla decisione; una scadenza già decisa con la regola C4 la conserva per le decisioni successive; `paidAmount` usa l'uscita di cassa per un `debtPayment` | C4: regola identificabile in replay per ogni singola decisione, non per capacità globale del libro | `plan.occurrence` diretto su un `debtPayment` resta rifiutato (`OCCURRENCE_LINK_DIRECTION`) anche dopo il collegamento |
| `engine/phase03/read.js` | F05-01 (chiusura finale): `radarIn(tx, bookId)` e `RADAR_STORES` esportati; `readRadar` usa `radarIn` nella propria transazione | Il modello di Patrimonio legge la copertura del Radar delle rate collegate nella stessa transazione delle sue righe | Stesso risultato di `readRadar` (suite Phase 03 e integrazione verdi) |
| `engine/phase03/read.js` | Obbligazioni unificate (22/12/2026): registro di *overlay* (`addRadarOverlay`) applicati da `radarIn` in coda alla lettura; `RADAR_STORES` include `balances` (sola lettura) | Phase 05 registra la rappresentazione delle ricorrenze collegate a un finanziamento (`engine/phase05/obligations.js`) | Nessun overlay nelle build Phase 03 e 04: lettura identica; sonda `ADAPTED Phase 03` (identità esatta senza collegamento, differenza solo `represented` con collegamento) |
| `engine/phase03/dues.js` | Obbligazioni unificate: `dueBook` e `aggregatedPage` rispettano `represented = { from, keep }` se presente (scadenze non chiuse da `from` non in `keep` trattenute) | Una rata compare una sola volta, alla data contrattuale; nessuna scadenza fittizia dopo l'estinzione o con un'altra cadenza | Senza `represented` comportamento identico: suite Phase 03 (SH, FC, FT, generativi) verdi |

Non modificati: `engine/persistence/*`, `engine/accounts/{commands,domain,schema}.js`, `engine/versions.js`, schema
IndexedDB, formato del backup (nuove righe solo nei store esistenti), corpus di compatibilità.

## Manifest dei moduli candidati

`engine/integration/candidate-manifest.json` fissa lo SHA-256 dei moduli dello strato applicativo Signature. Sono stati
aggiornati due pin, perché i file sono cambiati per il libro QA con aggregato storico (C5): `app/src/app/data.js` (passa
`legacy` a `seedBook` solo nelle build Phase 05) e `app/src/seed.js` (opzione `legacy`). Nessun altro modulo del
manifest è cambiato. Regressioni: `engine/integration/*.test.js` 9 PASS (CAND00 gate, CAND01, CAND02, BASELINE INT01–06).

## Matrice dei requisiti

| Requisito della direttiva | Implementazione | Test |
|---|---|---|
| C1 · cassa +, debito +, costi separati, atomico; PN neutro salvo costi; capitale mai reddito; 990/1.000/10 → PN −10 | `wealth.financing` con `disburse` → evento `loanDisbursement`; conto del debito `p5.<id>` aperto nello stesso comando | `C1 · P05-D01` (cifre a mano, bridge: reddito 0, finanza −10), `P05-N2`, `P05-U04` |
| C1 · storni, idempotenza, rimborsi successivi | `wealth.cancel` (solo senza rate non stornate e debito intatto: `DISBURSEMENT_HAS_REPAYMENTS`); stesso id → ricevuta originale, contenuto diverso → errore | `C1 · reversal`, `C1 · P05-D01` |
| C2 · spesa 420 → capitale 250 + interessi 170; nessuna nuova uscita; debito −250; speso 170; una rata | `wealth.align` → correzione tipizzata `expense → debtPayment` (stessa data, stessa cassa) + record rata `aligned` | `C2 · 420 → 250 + 170`, `P05-U04` |
| C2 · vincoli di collegamento e periodi chiusi | Rifiuti `ALIGN_NOT_ALLOWED` (carta, rimborsi, riclassificazioni, scadenze D77, beni, riconciliazioni), `INSTALLMENT_EVENT_LINKED`, `ALIGN_BOUND_DUE`, `ALIGN_TOTAL_MISMATCH`, `CLOSED_ORIGINAL` | `C2 · restrictions` |
| C3 · correzione D10 attiva, ricalcolo deterministico delle operazioni successive; quantità, costo medio, costo rilasciato, realizzato, latente, commissioni, impatti; mai quantità negativa | `wealth.correct`: catena ricalcolata con `positions.step`; solo gli eventi le cui scritture cambiano sono stornati alle loro date e registrati di nuovo; vecchi record `void` con `voidedBy`; anteprima legata (`confirmed`) | `C3 · D10` (cifre a mano), `C3 · blocked`, `C3 · generative` (40 casi con acquisti, vendite, valutazioni, proventi contro l'oracolo indipendente; verifica di non vacuità), `P05-U03` |
| C3 · atomico, tracciato, riproducibile; nessuna modifica diretta silenziosa | Un comando, più eventi (`chain`); originali conservati e compensati | `replays()`; `C3 · D10` (record `void`, `corrects`) |
| C4 · rata 420 copre impegno 420; cassa 420, debito −250, speso 170 | `wealth.bind` (scelta esplicita) + `wealth.installment` con `occurrence` → decisione D77 con `rule: 'p05-c4'` | `C4 · a 420 € installment`, `P05-U05` |
| C4 · un solo impegno in Radar, Disponibilità libera, Autonomia, Simulazioni, calendario | Le scadenze collegate escono da `open` (Piano e Radar via hook); restano in `pending` per piano e simulazioni | `C4 · a 420 € installment` (Radar: una voce per scadenza), `P05-U05` (Disponibilità libera: zero voci del finanziamento) |
| C4 · mai dedurre identità da importo o descrizione | `wealth.bind` richiede `recurrenceId` scelto; nessuna euristica | `FINANCING_BIND_INVALID`; vista «Collega al Radar» |
| C4 · pagamenti pieni, parziali, anticipati, tardivi, storni | Regola D77 con differenza `partial`/`final`, `paidOn`, storno → scadenza di nuovo dovuta | `C4 · partial, advance, late, reversal` |
| C4 · semantica D77 preservata; regola identificabile in replay; nessuna reinterpretazione retroattiva | Marca `rule` per decisione; decisioni senza marca invariate | `C4 · … keep their rule`; suite Phase 03 |
| C5 · aggregato 5.000 → ETF 3.000, azioni 1.000, crypto 1.000; PN e liquidità invariati; nessun reddito/spesa; nessuna duplicazione | `wealth.split` → evento `assetReclassification`; posizioni con origine `split` e `from`; record `p5-split` | `C5 · legacy aggregate`, `P05-N2`, `P05-U03` |
| C5 · provenienza, capienza, idempotenza, atomicità; nessun prezzo o costo fiscale inventato | `SPLIT_EXCEEDS_SOURCE`, `WEALTH_PREVIEW_CHANGED` sul saldo, `WEALTH_ACCOUNT_MAPPED`; costo `null` (N/D) salvo indicazione | `C5 · legacy aggregate` |
| §7 flussi UI attivi | Erogazione e annullamento, «Ripartisci», «Correggi», «Collega al Radar», «Scomponi aggregato» | `P05-U03`, `P05-U04`, `P05-U05` |
| §8 D83, D87, atomicità, idempotenza, conferme obsolete, compatibilità, replay, backup/restore, isolamento QA, periodi chiusi | Guard D83 invariato (verifica estesa alle nuove capacità); scope D87 su ogni comando; `WEALTH_PREVIEW_CHANGED`, `OCCURRENCE_CONDITIONS_CHANGED` | `Q · capabilities`, `P05-N1`, `P05-N2`, `P05-U02` |
| §9 D101 non integrato; Patrimonio indipendente da D101 | Nessun file Phase 04 D101 toccato | — |
