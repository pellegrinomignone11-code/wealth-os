# P03 — Checkpoint documentale per Codex

Punto d'ingresso per la verifica indipendente. Ramo `claude/phase03`, Draft PR #23. Base di questo intervento: `e0e3c83`. Il candidato aggiunge la protezione temporanea M1 autorizzata dal Product Owner e consolida la matrice sui finding originali di `f1259a5`. C1, C2 e D72 restano contratti; nessuna modifica al design.
## 1. Cosa rivedere

| Documento | Stato | Contenuto |
|---|---|---|
| `PHASE03-DECISIONS.md` | Registro | D59–D72 con i testi definitivi di D68–D70, e lo stato di M1 |
| `P03-C2-ALIGNMENT.md` | Riferimento | Prove M1 su baseline e candidato; testo ufficiale di D26 e D65–D67; allineamento per tema |
| `P03-C1-METADATA.md` | In revisione | Contratto C1 (numeri di versione provvisori, D66) |
| `P03-C2-SPLIT-REFUND.md` | In revisione | C2 con D65–D68, D70 (§ 6.3), D71 (§ 6.5), aggregazioni D69 (§ 6.7), invarianti N1–N7 |
| `P03-D72-RECLASSIFICATION.md` | In revisione | Riclassificazione storica; § 10 risponde alle quattro precisazioni del Product Owner |
| `P03-COMPATIBILITY.md` | In revisione | Registro delle capacità: C1, C2, D65, D36, D71, D72, F003-1 |

## 2. D68 — vincolo al contesto e alle condizioni economiche (M1)

`f5a7133` legava ogni operazione al libro e alla generazione. La verifica richiesta ha trovato un caso non coperto: **nello stesso libro**, un rimborso confermato su un residuo di 63,40 € veniva registrato anche dopo che un'altra scheda aveva rimborsato 10,00 €. Il ritentativo dopo `STALE_CONTEXT` reinviava lo stesso comando, ma il suo significato finanziario era cambiato.

Correzione: `data.commit(command, scope, confirmed)`.

- **Controllo prima di ogni scrittura.** Prima di ogni invio, `confirmed` rilegge il movimento sullo stato del contesto e confronta le sue condizioni: stato, residuo, rimborsato, rimborsi, storno, importi, conti, categorie, carta.
- **Nessun intervallo scoperto.** Il motore accetta la scrittura solo alla stessa revisione (`compare` in `engine.js`). Un'operazione che arriva nel mezzo fa fallire l'invio con `STALE_CONTEXT`, e il controllo si ripete.
- **Il ritentativo non cambia significato.** Reinvia lo stesso comando, oppure si ferma con `CONDITIONS_CHANGED`, senza scrivere nulla.
- **Nuova conferma.** Il foglio mostra il movimento com'è ora («Le condizioni sono cambiate…»), con il nuovo residuo e il nuovo residuo dopo il rimborso, e chiede una nuova conferma con un nuovo id di comando. Un annullamento che non è più possibile resta disattivato.
- **Ripeti.** La bozza di Quick Entry contiene già tutti i valori economici, quindi un ritentativo invia esattamente ciò che è stato confermato. Il vincolo al libro è quello di `f5a7133`.
- **Selezione ed esportazione.** Non scrivono nulla; restano vincolate al libro (`f5a7133`).

| Scenario (stesso libro, due schede) | `f5a7133` | Questo checkpoint |
|---|---|---|
| Rimborso confermato su residuo 63,40 €, intanto un altro rimborso di 10,00 € | FAIL: registrato, rimborsato 15,00 € | PASS: nulla registrato, nuovi valori 53,40 € e 48,40 €, poi registrato solo dopo la seconda conferma |
| Annulla preparato, intanto un rimborso sullo stesso movimento | PASS (il motore rifiuta con `ORIGINAL_HAS_REFUNDS`), senza spiegazione nel foglio | PASS, con il messaggio delle condizioni cambiate e l'azione disattivata |

Test: `app/history.context.test.mjs` (scenario D68; `HISTORY_BASELINE=1` riproduce il difetto) e `app/history.test.mjs`, dove un rimborso confermato su uno stato superato dà `CONDITIONS_CHANGED` e non scrive nulla. La build normale non contiene codice Phase 03.

Lo stesso principio vale per i contratti:

- **C2 § 3:** `confirmed` con residui e parti, errore `REFUND_RESIDUALS_CHANGED`;
- **D72 § 3:** `expectedVersion`, errore `RECLASSIFICATION_VERSION_CONFLICT`.

## 3. Conformità a D69 e D70 dello stato attuale

Lettura del codice esistente, non verifiche nuove. M1 e la Home coincidono mese per mese (`history.test`, già consolidato).

| Regola | Stato attuale (M1, Home, motore) | Classificazione |
|---|---|---|
| D69 · un movimento conta una volta | M1 conta un movimento per evento. Il CSV ha una riga per movimento; i filtri combinati lavorano sui movimenti, quindi non duplicano | Conforme |
| D69 · parti di uno split, tag multipli | Split e tag non esistono ancora; regole in C2 § 6.7 e D72 § 4 | Da implementare dopo autorizzazione (C1, C2) |
| D69 · rimborsi e storni | Il rimborso riduce la categoria delle sue righe; lo storno neutralizza l'originale | Conforme |
| D69 · trasferimenti e regolazioni tecniche | Effetto economico nullo per trasferimenti e saldo carta; le correzioni del saldo seguono la Home (differenze non classificate a parte) | Conforme |
| D69 · rettifiche storiche distinte | **Mitigato in M1.** «Annulla» è visibile ma disabilitato sui movimenti altrimenti annullabili datati fino all’ultimo mese chiuso compreso | Protezione temporanea e applicativa (§ 6). D71 (claim `historical-adjustment` e metriche separate) resta futuro |
| D70 · sostituzioni riconosciute dal motore | Il nucleo ha `correct` con `replacement` (atomico, `CLOSED_ORIGINAL`), ma lo strato conti non lo espone. M1 non sostituisce | Conforme oggi; `money.correct` e il claim `replacement` in C2 § 6.3 |
| D70 · nessun aggiramento con comandi generici o piani D36 | Ogni passo di un piano applica le regole del comando singolo. Nessuna data fino all'ultimo mese chiuso è accettata. Uno storno con la data di oggi non modifica il periodo chiuso, ma oggi non è distinto (riga D69 sopra) | Nessuna modifica silenziosa della storia chiusa; la distinzione segue il blocco D69 |

## 4. D71 e D72 in sintesi

- **D71.**
  - La rettifica storica ha la data di oggi, nel periodo corrente aperto, con riferimento permanente al periodo originale.
  - Il riferimento e la natura storica sono fissati alla registrazione (claim `historical-adjustment`).
  - Se oggi è in un periodo chiuso, il motore dà `ADJUSTMENT_PERIOD_CLOSED` e serve una decisione esplicita. Nel motore attuale accade solo se l'orologio del dispositivo torna indietro, perché un mese si chiude solo dopo la sua fine.
- **D72.** Le quattro precisazioni del Product Owner trovano risposta in `P03-D72-RECLASSIFICATION.md` § 10.
  - Un evento `reclassification` con righe solo tra categorie di spesa, a somma zero, datato oggi, con il periodo di riferimento.
  - Rendiconto storico e analisi aggiornata sono distinti, con le invarianti V1–V4.
  - Le parti effettive valgono per i rimborsi successivi.

## 5. Corrispondenza dei finding C2-01–C2-07

Fonte: *Phase-03-Consolidated-Contract-Review.md*, candidato originale `f1259a5d6c8dd54377d234a1e9122d22bc8fb9f3`, trascrizione fornita dal Product Owner. La revisione qui sotto riguarda i contratti aggiornati e il solo hardening M1 del candidato.

| Finding originale | Correzione documentale / decisione | Implementazione e verifica indipendente |
|---|---|---|
| C2-01 · P1 | C2 § 6.3–6.5 recepisce D70 e D71: `money.correct`, guardia `CLOSED_ORIGINAL`, stessa data, stesso tipo e claim di sostituzione; distingue D26 e D72. **Allineamento parziale C1:** § 5 descrive ancora il piano generico `money.reverse` + `money.record`. Prima di C1 va sostituito con il passo tipizzato (più passi metadati) e la stessa guardia. | Validatore condiviso, replay e test anti-aggiramento restano futuri. La protezione M1 è stata provata al cutoff e quando la chiusura arriva fra controllo e dispatch; copre il percorso M1, non il motore generico o i piani D36. |
| C2-02 · P1 | **Corretto nel contratto:** C2 § 8 e `P03-COMPATIBILITY.md`, D66, ritirano l’uso di backup 3 per C2. Distinguono capability, Ledger Archive, schema, downgrade e rollback. | Versioni da assegnare al momento autorizzato; barriere DB e Archive, decoder e matrice reale C1/C2/D36/D71/D72 ancora da implementare e provare. Nessuna attestazione di rollback del formato futuro. F003-1 aperto. |
| C2-03 · P1 | **Recepito nel contratto:** D65, C2 § 5 (N1–N7), § 6.2 e § 6.5 definiscono inverso esatto, claim netto, unicità, atomica, periodi e destinazioni. D71 separa le rettifiche storiche. | Nucleo, kernel, replay, idempotenza e prove native su retry, concorrenza, capienza e carte chiuse restano futuri. Il divieto contrattuale su carta chiusa va esercitato anche con credito residuo; nessun percorso alternativo introdotto. |
| C2-04 · P2 | **Corretto nel contratto:** D68 e C2 § 3, § 9 legano la conferma ai residui e alle parti; un cambiamento richiede riconferma, senza ricalcolo silenzioso. | M1 ha già scope/CAS e confronto delle condizioni, coperti da `history.context.test`. Per C2 verificare ancora su connessioni indipendenti forme esplicite/proporzionali, retry identico e collisione payload. |
| C2-05 · P2 | **Parziale:** D67 e C2 § 4 correggono k=0 con tutti i resti nulli, resti 7000/3000 nell’esempio, BigInt e parità deterministica. | La verifica matematica indipendente precedente resta valida. Esplicitare che con residui 1/1/3 un rimborso di 2 dà 1/0/1, mentre due da 1 danno insieme 0/0/2. Implementazione e test della funzione effettiva restano futuri. |
| C2-06 · P2 | **Parziale:** C2 § 2 e § 6.2–6.6 definiscono capienza, rimborsi su categorie archiviate, carta chiusa e destinazione, e la guardia su hold/riconciliazioni. § 6.6 dice ancora che le proiezioni vedono solo la passività. D65 richiede anche invarianti su claim e disponibilità. | Prima di C2, rendere espliciti il divieto di riaprire hold automaticamente e il perimetro di claim, matching e disponibilità; verificare settlement prima/dopo, capienza, credito positivo e fixture con categorie archiviate quando supportate. Non verificato sul codice futuro. |
| C2-07 · P2 | **Parziale:** D69, C2 § 6.7 e D72 § 4 distinguono righe, parti, aggregati e periodi. C2 esclude tag propri del rimborso in v1, mentre C1 § 5 permette un record proprio senza chiarire se i tag siano vietati. | Prima dell’implementazione allineare C1/C2 sullo schema dei tag: in ogni caso filtro/etichetta del rimborso senza seconda sottrazione, una riga per evento, proiezione categoria×tag per singola parte e unione deduplicata. Prove sulle nuove aggregazioni dopo autorizzazione. |

## 6. Protezione temporanea M1 e verifiche

- Per un movimento ordinariamente annullabile fino all’ultimo mese chiuso compreso, «Annulla il movimento» resta visibile e disabilitato. Il messaggio è «Questo movimento appartiene a un periodo chiuso.»
- Il percorso applicativo rilegge l’originale e il cutoff. `data.commit` aggancia il controllo alla revisione inviata al motore: una chiusura concorrente fa fallire il CAS e il nuovo controllo blocca il retry. Le conferme pendenti vengono bloccate e un cambio di libro ritira il foglio. La misura è temporanea fino a D71.
- Il rimborso commerciale conserva il preesistente controllo D68 e le regole del motore. Nessuna modifica a C1, C2, D72 o al disegno delle schermate.
- Test mirati: periodi precedenti, cutoff incluso, periodo aperto, chiusura fra controllo e dispatch, conferma bloccata e rimborso legittimo di spesa di periodo chiuso. Foundation completa e prove fisiche non rieseguite.

Restano requisiti di produzione F003-1, la durabilità strict e la certificazione fisica.
