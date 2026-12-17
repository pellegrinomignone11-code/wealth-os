# Phase 03 · Consolidated Certification Closure (P03-FG-01–04)

Mandato PO del 17/12/2026. Baseline: `58d9a41` (D73–D75). Il report `Phase-03-Consolidated-Functional-Gate.md` e le sonde di Codex non erano disponibili: le sonde sono state ricostruite dal mandato (`scripts/probes/fg-probes.mjs`). Il candidato non è autocertificato: la certificazione resta a Codex.

## Matrice

| Finding | Decisione | Baseline 58d9a41 | Candidato | Test permanenti |
|---|---|---|---|---|
| FG-01 copertura dei dati | D76 | FAIL (FG-01a–f: media 200,00 €, risparmio 0 senza copertura, confronto e proiezione calcolati) | PASS | `engine/phase03/fg.test.js` (FG-01 ×2, D76 record/backup), `app/m5.p03.test.mjs` (osservati, N/D, dichiarazione, mese confermato), `engine/phase03/qa/native.test.mjs` P03-N5 |
| FG-02 integrità delle associazioni | D77 | FAIL (FG-02a–c: entrata e giroconto accettati, importo dall’interfaccia) | PASS | `fg.test.js` (FG-02 ×4: validazione, parziali/storni/rimborsi, libri precedenti, C3+concorrenza), `app/fg.p03.test.mjs`, P03-N5 |
| FG-03 liquidità iniziale | D78 | FAIL (FG-03a–b: nessun deficit con disponibilità negativa) | PASS | `fg.test.js` FG-03, `app/fg.p03.test.mjs` (testo con orizzonte) |
| FG-04 date finanziarie | D79 | FAIL (FG-04a: data di pagamento non indicata) | PASS | `fg.test.js` FG-04 (anticipi, ritardi, cambio mese, import, backup/restore), `app/radar-import.p03.test.mjs`, `app/fg.p03.test.mjs` |

Evidenze: `docs/v5/evidence/fg-baseline-58d9a41.log` (12 FAIL) e `docs/v5/evidence/fg-candidate.log` (12 OK).

## D73–D75

Invariati e coperti: D73 `app/m5.p03.test.mjs` (selezione oltre il limite, piano di 16 comandi), D74 struttura delle categorie personalizzate, D75 soglie `THRESHOLDS` (`insights.test.js`). Correzione inclusa: la percentuale a un decimale arrotondava male la cifra decimale (6,99 % mostrato «6,1 %»), ora «7,0 %».

## Ambienti

Node (motore), Chromium Playwright con IndexedDB nativo. Safari/iPhone fisico: NOT RUN.

## Residui motivati

- R1 · Le associazioni incoerenti nei libri delle build QA precedenti sono solo segnalate («Da verificare» con motivo), non corrette: correggerle in automatico violerebbe D77.
- R2 · L’importazione C3 confronta una sola data per riga (data contabile dell’estratto); la data valuta non è usata.
- R3 · Lo stato «Da verificare» condivide l’etichetta con le stime di saldo carta: il motivo mostrato le distingue.
- R4 · La dichiarazione di copertura è per libro, non per conto: un conto non registrato in un periodo dichiarato va escluso come periodo.
