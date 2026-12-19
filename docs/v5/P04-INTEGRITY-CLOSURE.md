# Phase 04 · Targeted Financial Integrity Closure

Mandato «Wealth OS — V5 Phase 04 — Targeted Financial Integrity Closure» (direttiva permanente Product First —
Excellence Later). Baseline `21c92f4b25a43efb466349d468295f1d9b8ca6b8` (`claude/phase04`, PR #24 Draft). Decisioni del PO
D99–D102, applicazione in `PHASE04-DECISIONS.md`; formule in `P04-PLANNING.md` § 3. Il candidato **non è
autocertificato**: la certificazione resta a Codex e al PO.

Fonti: il certificato «Phase-04-Independent-Functional-Certification.md» e lo ZIP «Phase-04-Independent-Evidence.zip»
**non erano disponibili nell'ambiente**: i casi sono stati ricostruiti dal testo del mandato (vedi § 6).

## 1. Causa strutturale comune

Nessun limite cumulativo sulle coperture finanziarie:

- **P04-I01** — `plan.reserveUse` verificava `importo ≤ netto` per la sola coppia spesa · riserva, e il registro
  calcolava ogni uso come `min(coperto, netto)` da solo: due riserve potevano coprire 23,10 € ciascuna la stessa spesa
  da 23,10 €; dopo un rimborso le coperture sommavano più del netto (disponibilità fittizia nelle riserve).
- **P04-I02** — Safe to Spend contava ogni riserva destinata come `max(0, A_r − importo)`: due riserve da 50 € sulla
  scadenza da 60 € annullavano entrambe la propria parte (0 + 0), perdendo 40 € di accantonamento e liberando
  disponibilità inesistente (L 90 € → 30 € liberi invece di un deficit di 10 €).
- **D102** — l'autonomia dopo 30 giorni sottraeva sia la riserva (in W) sia l'impegno che essa copre (in M30).

Correzione unica: `engine/phase04/coverage.js` — `allocate(need, parts)` e `dueCoverage(reserves, items)` — usata da
comando, registro delle riserve, Safe to Spend (e quindi grafico della traiettoria), autonomia e simulazione M4.
Nessun file del motore protetto modificato; nessuna versione di database, dataset o backup cambiata.

## 2. Matrice requisiti

| Requisito | Implementazione | Test (candidato) | Baseline `21c92f4` |
| --- | --- | --- | --- |
| P04-I01 spesa 23,10 € coperta due volte | `reserveUse` cumulativo nella transazione | `integrity.test.js` P04-I01, probe, P04-INT-UI-3 | FAIL (secondo collegamento accettato) |
| P04-I01 due coperture legittime entro il netto | `allocate` (parti intere) | `integrity.test.js`, probe | PASS |
| P04-I01 concorrenza fra due connessioni IndexedDB | transazione + contesto + regola cumulativa | P04-N2 (Chromium nativo), `integrity.test.js` | FAIL (46,20 € collegati su 23,10 €) |
| P04-I01 retry, nessuna scrittura parziale | idempotenza del motore, backup identico dopo rifiuto | `integrity.test.js` | — |
| P04-I02 due riserve da 50 € su scadenza da 60 €, L 90 € → deficit 10 € | `dueCoverage` in `safeToSpend` | `integrity.test.js`, probe, P04-INT-UI-2 | FAIL (nessun deficit) |
| P04-I02 disponibilità giornaliera = 0 | idem | `integrity.test.js`, probe | FAIL (1,36 €) |
| P04-I02 eccedenza accantonata, pagamento parziale | `dueCoverage` sul residuo aperto | `integrity.test.js` | FAIL |
| M4 simulazione dello stesso scenario | `simulate` = stesso snapshot | `integrity.test.js`, probe | FAIL |
| D100 40 €, 20 + 20, rimborso 30 → coperture 5 + 5 | `reserveLedger` + `allocate` | `integrity.test.js`, probe | FAIL (10 + 10) |
| D100 storno del rimborso → 20 + 20 | coperture derivate dagli importi originari | `integrity.test.js`, probe | PASS |
| D100 storno dopo una liberazione: mai oltre la capienza | regola «non più coperto» | `integrity.test.js` | — |
| D100 storno e correzione della spesa | uso decaduto, storia conservata | `integrity.test.js` | — |
| D100 ripartizione deterministica, arrotondamenti stabili | D11 resti maggiori, parità per id | `integrity.test.js` (invarianti su tutti i casi piccoli) | — |
| D101 ritmo con mese in corso dichiarato completo | `source.js` giorni dichiarati, `budgetStatus` | `integrity.test.js`, probe, P04-INT-UI-1 | FAIL («Ritmo N/D: mese non confermato») |
| D101 differenze da classificare distinte | `incomplete` (importo), «Incompleto» | `integrity.test.js`, P04-INT-UI-1 | FAIL |
| D101 proiezione di fine mese | `projection` (stima, dal 7° giorno) | `integrity.test.js`, probe, P04-INT-UI-1 | FAIL (assente) |
| D102 L 300, riserva 100, impegno 100, E 100 → 2 mesi | `autonomy` V30/V30n | `integrity.test.js` (caso e modello), probe, P04-INT-UI-2 | FAIL (1 mese) |
| Compatibilità: replay, backup/restore | nessun cambio di formato | `integrity.test.js`, probe, `commands.test.js`, P04-N1/N2 | PASS |
| Compatibilità: libri QA 21c92f4 con doppia copertura | D83: guardia su `p04-planning` | `integrity.test.js` (fixture generata con 21c92f4) | — |

«—»: scenario nuovo non eseguito sulla baseline (dipende da funzioni del candidato) o non applicabile.

## 3. Evidenze baseline FAIL / candidato PASS

`docs/v5/evidence/p04-integrity/`:

- `baseline-21c92f4.log` — probe `scripts/probes/p04/integrity-retest.mjs` sulla baseline: **9 FAIL**, 3 PASS;
- `candidate.log` — stesso probe sul candidato: **ALL PASS** (12);
- `baseline-21c92f4-native.log` — P04-N2 sulla baseline: FAIL (`linked: '4620'`);
- `baseline-21c92f4-ui.log` — `app/p04.integrity.test.mjs` sulla baseline: 3 FAIL.

Il probe è registrato in `scripts/probes/probes.test.mjs` (CI). La fixture del libro precedente si rigenera con
`node scripts/probes/p04/make-old-book.mjs <checkout-21c92f4> <out.json>`.

## 4. Grafica

Signature preservata. Solo informazioni finanziarie e stati di errore: ritmo con motivo esplicito o «Incompleto» con
l'importo, nota «Stima di fine mese» nel Budget; nota delle coperture in Disponibilità libera («l'eccedenza resta
accantonata», etichette deduplicate); riga «Impegni già coperti da riserve» in Autonomia; in «Pagata con una riserva»
il residuo ancora da coprire, l'uso ridotto («collegati X, coperti ora Y») e il messaggio di rifiuto cumulativo.
Schermate: `docs/v5/screens/p04-integrity/`.

## 5. Decisioni di compatibilità

- Nessun cambio di formato: le coperture efficaci sono derivate, i record degli usi restano come scritti.
- Libri QA sintetici della build `21c92f4` con coperture oltre il netto: protetti (D83), non riscritti; il loro backup
  è rifiutato al ripristino (`RESERVE_USE_EXCEEDS_EXPENSE`). Uscita: un nuovo libro; quello protetto resta.
- Nessuna barriera di versione del database introdotta: vedi rischio R1.
- Produzione V4.2 non toccata; build Foundation/Phase 03: cambia solo il bundle per la guardia parametrica
  (`engine/phase03/guard.js`, comportamento invariato per Phase 03: verifica soltanto `d77-association`).

## 6. Rischi residui e NOT RUN

- **R1** — Una scheda QA della build `21c92f4` aperta in parallelo sullo stesso database può ancora scrivere una doppia
  copertura finché la nuova build non riapre il libro; alla riapertura la guardia lo protegge. La lettura del candidato
  non mostra mai coperture oltre il netto anche in quel caso.
- **R2** — Interpretazione di D100 «conservazione delle allocazioni originarie»: ripartizione proporzionale agli importi
  originari (con D11), importi registrati mai modificati. Un'alternativa (conservare per intero i collegamenti più
  vecchi) è possibile se il PO la preferisce: cambierebbe solo `allocate` nel registro.
- **R3** — Con il metodo dei resti maggiori (D11) un netto più basso di 1 centesimo può spostare 1 centesimo fra due
  riserve (paradosso di Alabama): totale sempre esatto, nessuna riserva oltre la propria parte.
- **R4** — Soglia della stima di fine mese (7° giorno) scelta dal Lead Developer nel registro R-02: da confermare.
- **R5** — Una riserva «non più coperta» non trasferisce la sua quota alle altre riserve della stessa spesa (prudente:
  copertura minore, mai fittizia).
- NOT RUN: certificato e ZIP di Codex (assenti nell'ambiente); Safari, iPhone fisico, VoiceOver; campagne generali
  Phase 01–03 (fuori perimetro per mandato; eseguite solo le suite di regressione esistenti).

## 7. D101 · Final Targeted Fix (baseline `a0589284cef70a653302414588a5b219505184b5`)

P2 di Codex: con un impegno da 100 € scaduto il 5 dicembre e non pagato la stima scendeva da 1.495,54 € a 1.423,32 €.
Causa: `source.js` metteva l'intero preventivo delle scadenze maturate in `toDate`, e `projectionOf` lo sottraeva sia dagli
impegni futuri sia dallo speso variabile. Ora (formula approvata) la stima estrapola solo la spesa variabile osservata
S − Rc e aggiunge una volta ciò che le scadenze devono ancora (O). Ritmo, speso consuntivo, grafica e altre formule
invariati.

**Cifra di partenza.** Sul libro demo la stima corretta al 18 dicembre è **1.514,47 €**, non 1.495,54 €: Spotify
(10,99 €, scadenza del 18 dicembre) non è ancora pagato, e la baseline lo trattava come già nello speso, cioè lo stesso
difetto del caso Codex. Prova: sulla baseline, pagare Spotify fa salire la stima di 18,93 € (1.495,54 → 1.514,47); sul
candidato la lascia invariata. Il caso Codex dà quindi **1.614,47 €** (+100 € esatti, come richiesto: «aggiunto per intero
senza ridurre la base variabile»). Il valore 1.595,54 € del mandato presupponeva corretta la cifra di partenza.

| Caso (demo, 18 dicembre, `app/p04.d101.test.mjs`) | Speso | Stima candidato | Baseline |
| --- | --- | --- | --- |
| Partenza; pagamento di Spotify oggi | +10,99 | 1.514,47, invariata | 1.495,54 |
| Scaduto insoluto 100 € (caso Codex) | 0 | +100,00 (1.614,47) | −72,22 (1.423,32) |
| Impegno futuro del mese 100 € | 0 | +100,00 | +100,00 |
| Impegno pagato 100 € | +100 | +100,00 | +172,22 |
| Pagamento parziale 40 su 100 | +40 | +100,00 | −3,33 |
| Rimborso di 30 € del pagamento | +70 | +100,00 | +48,33 |
| Storno del pagamento | 0 | +100,00 | −72,22 |
| Anticipo a dicembre di una scadenza di gennaio | +100 | +100,00 | +172,22 |
| Pagamento tardivo a dicembre di una scadenza di novembre | +100 | +100,00 | +172,22 |
| Rata di prestito insoluta (quota capitale) | 0 | 0 | −72,22 |
| Giroconto | 0 | 0 | 0 |
| Regolamento della carta di credito (dopo una spesa con carta) | 0 | 0 | 0 |
| Spesa variabile 100 € senza scadenza | +100 | +172,22 | +172,22 |

Baseline 9 FAIL / 4 PASS (`evidence/p04-integrity/d101-baseline-a058928.log`); candidato 13 PASS (`d101-candidate.log`,
con `p04.test.mjs` e `p04.integrity.test.mjs`: 20 PASS). Regressioni pertinenti: motore Phase 04 e probe 44 PASS,
bundle e IndexedDB nativo Phase 04 3 PASS, sicurezza PASS (`d101-regressions.log`). Test unitari delle due componenti in
`engine/phase04/integrity.test.js`.

Limiti: una rata di finanziamento (mutuo, prestito, leasing) non pagata non entra nella stima (la quota interessi non è
nota prima del pagamento; pagata, la parte di spesa entra nello speso). Le scadenze insolute di mesi precedenti entrano
in O (sono dovute entro fine mese). Il ritmo resta quello approvato (non fa parte del mandato).
