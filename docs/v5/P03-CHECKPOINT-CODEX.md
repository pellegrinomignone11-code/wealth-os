# P03 — Checkpoint documentale per Codex

Punto d'ingresso unico per la verifica indipendente. Ramo `claude/phase03`, Draft PR #23. Base: `aadef47`, approvato dal Product Owner per la revisione indipendente; vincolo D68 sulle condizioni economiche in M1. Questo aggiornamento registra i testi definitivi D68–D70 e le precisazioni D72, senza codice nuovo. Nessuna implementazione di C1, C2 o D72; nessuna modifica estetica.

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
| D69 · rettifiche storiche distinte | **Non conforme.** In M1, «Annulla» su un movimento di un periodo chiuso registra oggi uno storno, che Home e M1 contano come consumo negativo del mese corrente | **Blocco di produzione** finché D71 (claim `historical-adjustment` e metriche separate) non è implementato. Misura provvisoria possibile, da autorizzare: in M1 «Annulla» non disponibile per i movimenti fino all'ultimo mese chiuso |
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

Il rapporto Consolidated Contract Review **non è pervenuto** né con il messaggio del 15/12 alle 16:58 né con quello delle 17:40. In entrambi i casi l'allegato non è arrivato in questa sessione, e il rapporto non è nel repository né sulla PR. La corrispondenza puntuale non si può completare senza inventare il contenuto dei finding. Resta valida la classificazione per tema di `P03-C2-ALIGNMENT.md` § 3, aggiornata con D68, D71 e D72:

| Tema | Classificazione | Riferimento |
|---|---|---|
| Validatore delle sostituzioni e periodi chiusi | Corretto nel contratto; D71 e D72 recepiti | C2 § 6.3, § 6.5; D72 |
| Aggregazioni senza doppio conteggio | Corretto nel contratto, con le riclassificazioni; implementazione dopo autorizzazione | C2 § 6.7; D72 § 4 |
| Conferma dopo variazione dei residui | Corretto nel contratto; principio già implementato in M1 (D68) | C2 § 3; § 2 qui sopra |
| Storno dei rimborsi e invarianti netti | Corretto nel contratto (N1–N7); nucleo e kernel dopo autorizzazione | C2 § 5, § 6.2 |
| Compatibilità C1/C2/D36/Archive | Già risolto documentalmente; registro esteso a D71 e D72. Blocco di produzione finché non è implementato e certificato | `P03-COMPATIBILITY.md` |

Quando il rapporto sarà disponibile, ogni finding riceverà una riga con: ID, sezione corretta, classificazione (già risolto / da correggere nel contratto / da implementare dopo autorizzazione / blocco di produzione).

## 6. Verifiche

Verifiche di `aadef47`, consolidate e non ripetute (aggiornamento solo documentale), tutte in locale su Chromium headless:

- PASS: `history`, `history.ui`, `history.context` (4 scenari), `design`, `visual`, `candidate`, `bundle`, `unified`, `experience`, `conti`, `qa-package`, `qa-center`;
- CI 26/26 su `aadef47`; la CI di questo aggiornamento è riportata sulla PR #23;
- iPhone: **NOT RUN**.

Restano requisiti di produzione F003-1, la durabilità strict e la certificazione fisica.
