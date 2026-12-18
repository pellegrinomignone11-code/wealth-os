# Phase 03 · Final Differential Certification — chiusura dei finding

Report Codex `Phase-03-Final-Differential-Certification.md` (17/12/2026) sul candidato `85927fd`: NO-GO funzionale
Phase 03, NO-GO test fisico integrato, NO-GO Phase 04 fino al retest. Il candidato non è autocertificato: ogni finding
resta **aperto** finché Codex non lo verifica sul commit corrente.

## Finding · Correzione · Test

| # | Finding | Correzione | Test |
|---|---|---|---|
| 1 | P1 · D77 — scadenze ancora dovute escono dal forecast (finestra di 62 giorni; ricorrenza sospesa) | `calendar` emette prima le scadenze già decise e ancora aperte (`partial`, `verify`), indipendentemente da età e stato della ricorrenza (attiva, sospesa, terminata); poi le future generate dal calendario nella finestra. Nessuna doppia riga. (`5d13a88`) | `engine/phase03/fd.test.js` FD-1 (attiva, sospesa, terminata, oltre finestra, saldo del forecast); sonda `fd-probe-retest.mjs` |
| 2 | P1 · D77 — dopo lo storno di uno fra più parziali il saldo usa i pagamenti lordi storici | In `decideOccurrence` i pagamenti precedenti sono ricalcolati **nella stessa transazione**: esclusi gli stornati, valore netto di rimborsi (`paidAmount`, lo stesso criterio della lettura). La conferma è legata al netto ricalcolato. (`d9d3294`) | FD-2 (storno → 4,99 € rifiutato senza mutazioni, 9,99 € accettato, retry idempotente, rimborso successivo segnalato); FD-2 rimborso prima del completamento; sonda |
| 3 | P1 · D78 — nella composizione Radar uno scoperto esistente diventa «nessun deficit» | `startingLiquidity(prudential, cash)` (puro, `radar.js`): parte dalla liquidità prudenziale di Home **invariata** e sottrae separatamente l’esposizione dei conti accessibili in negativo. Lo scoperto è contato una volta (la prudenziale lo azzera, l’esposizione lo riporta). Radar e importazione usano `radarLiquidity(view)`. (`5d13a88`, `927964b`) | FD-3; sonda (conto a −50 €: Home 0 €, Radar «deficit attuale»); `app/fg.p03.test.mjs` |
| 4 | P2 · D76 — Revisione mostra «Nulla da verificare» e conclusioni negative senza dati | La differenza aperta è la prima voce di «Da verificare»; con copertura del mese non confermata confronto, variazioni, anomalie e opportunità mostrano N/D con motivo, mai «Nessuna…». (`927964b`) | `app/fd.p03.test.mjs`; sonda browser |
| 5 | P2 · D76 — esclusioni sovrapposte sottratte due volte | `mergeGaps` unisce in lettura le esclusioni sovrapposte o contigue. La validazione della dichiarazione non cambia: le dichiarazioni esistenti restano accettate in replay. (`6018725`) | FD-5 (sovrapposte 24 giorni, catena 19, `meta.put` + `verify`); sonda |
| 6 | P2 · D77 — mancano le scelte richieste mentre l’importo cambia | Durante la digitazione si aggiorna solo il blocco delle scelte (`data-slot="radar-difference"`), il campo conserva focus e cursore; una scelta fatta per un altro importo è annullata. (`927964b`) | `app/fd.p03.test.mjs` (scelte immediate, focus, annullamento, conferma disabilitata); sonda browser |
| 7 | P2 · D79 — data del residuo precompilata con la scadenza passata | Per una scadenza pagata in parte o da verificare il campo data parte vuoto; la conferma resta disabilitata finché non si scrive la data effettiva. (`927964b`) | `app/fd.p03.test.mjs`; sonda browser |

Test e CI: `e069de1` aggiunge `fd.test.js` alla suite «Motore V5» e `fd.p03.test.mjs` alla suite «Signature».

## Evidenze

- `docs/v5/evidence/fd-baseline-85927fd-codex.log` — sonde originali di Codex sulla baseline: 7 FAIL riprodotti.
- `docs/v5/evidence/fd-baseline-85927fd-retest.log` — sonde di retest sulla baseline: falliscono al primo finding.
- `docs/v5/evidence/fd-candidate-retest.log` — sonde di retest sul candidato: tutte PASS.
- Le sonde originali asseriscono il comportamento difettoso e si fermano al primo finding corretto: per il retest
  `scripts/probes/fd-probe-retest.mjs` e `fd-probe-browser-retest.mjs` ripetono gli stessi scenari con le
  aspettative corrette (uso: `node scripts/probes/fd-probe-retest.mjs <repo>`).

Ambienti: Node 24.24.0; Chromium Playwright con IndexedDB nativo. Safari/iPhone fisico: NOT RUN.

## Residui motivati

- R5 · Una scadenza passata **mai decisa** più vecchia di 62 giorni non entra nel forecast: non è un debito noto,
  è una previsione non confermata. Le scadenze decise e aperte (parziali, da verificare) entrano sempre.
  **Superato** dal mandato Structural Hardening § 1 (17/12/2026): ogni scadenza maturata e ancora dovuta resta
  rilevabile indipendentemente dalla finestra. Vedi `P03-STRUCTURAL-HARDENING.md`.
- R6 · L’esposizione dei conti in negativo considera solo i conti con accesso `available`, come la liquidità
  prudenziale; fido e credito carte restano esclusi (D25).

## Decisione aperta — compatibilità di replay del finding 2

La correzione 2 cambia la regola con cui `plan.occurrence` (contratto `d77`) accetta un completamento dopo uno storno.
Un libro QA che contenga un completamento accettato con la regola difettosa (pagamenti lordi) **non dovrebbe più
superare il replay**, perché il replay riesegue i comandi con la regola corrente (impatto dedotto dal codice, scenario
non eseguito su un libro reale). Nessun libro di produzione è coinvolto: Phase 03 non è in produzione.

- **A (raccomandata)** — mantenere `d77` con la regola corretta; i libri delle build QA precedenti che contengono quel
  caso vanno ricreati (dati sintetici). Nessun nuovo contratto.
- **B** — introdurre un contratto versionato (`d77.1`) con la regola corretta e mantenere `d77` in replay con la regola
  storica, che resterebbe però accettabile solo per i comandi già registrati.

Serve una decisione del PO; finché manca, il candidato applica A.

**Decisa: D83 = opzione A** (mandato Structural Hardening § 4, 17/12/2026), con protezione dei libri incompatibili:
vedi `PHASE03-DECISIONS.md` § D83 e `P03-STRUCTURAL-HARDENING.md` § 4.
