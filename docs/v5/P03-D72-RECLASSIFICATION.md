# P03-D72 — Riclassificazione storica (contratto per revisione mirata)

Stato: **proposta per revisione Codex**. D72 approva la progettazione; nessuna implementazione prima della revisione di questo contratto, di C1 e di C2.

Scopo: correggere la **categoria** (o la ripartizione per categorie) di una spesa di un periodo chiuso, senza riaprire il periodo. La riapertura motivata (D26 percorso B) resta disponibile come alternativa.

## 1. Requisiti D72 → regole del contratto

| Requisito | Regola |
|---|---|
| Preservare il rendiconto originale certificato | Il rendiconto di un periodo chiuso è calcolato solo dagli eventi datati nel periodo. Una riclassificazione ha la data di oggi e un periodo di riferimento, quindi non entra mai nel rendiconto storico (§ 4) |
| Consentire analisi aggiornate per categoria | L'analisi aggiornata applica ogni riclassificazione al suo periodo di riferimento (§ 4) |
| Non modificare patrimonio, liquidità, entrate o spese complessive | L'evento ha solo righe su conti di categoria di classe `expense`, con somma zero. Nessuna riga su conti di denaro, carte o entrate (R2) |
| Nessun consumo nuovo nel periodo corrente | Le metriche escludono l'evento dai consumi di ogni periodo. Per definizione cambia solo la distribuzione tra categorie del periodo di riferimento (§ 4) |
| Atomica, idempotente, tracciabile | Un solo evento in una sola transazione; id comando e claim come ogni comando; motivo obbligatorio; collegamento all'originale; versione attesa contro le riclassificazioni concorrenti (§ 3) |
| Rispetto di split, rimborsi, budget, backup e replay | §§ 5–7 |

## 2. L'evento `reclassification`

```
{ kind: 'reclassification', date: <oggi>, originalId, reason,
  postings: [ { accountId: cat-A, minor: -2000 }, { accountId: cat-B, minor: +2000 } ] }
```

Regole del nucleo (nuova regola di `domain/ledger.js`):

- **R1** `originalId` è un evento `expense` o `cardPurchase` (con split o senza) non stornato. Le entrate sono fuori ambito (D67).
- **R2** Le righe sono solo su categorie di classe `expense`, almeno 2, al massimo 20, nessuna a zero, con somma zero.
- **R3** Ogni riga negativa riduce una categoria con parte **effettiva** positiva, che sia dell'originale o introdotta da riclassificazioni precedenti. Il valore assoluto non supera la parte **disponibile** della categoria (§ 5).
- **R4** Il periodo di riferimento (il mese di `originalId.date`) è chiuso al momento della registrazione. Per un periodo aperto si usa la correzione C2 § 6.3 (`RECLASSIFICATION_PERIOD_OPEN`).
- **R5** La data è quella di oggi, in un periodo aperto (D71). Se oggi appartiene a un periodo chiuso: `ADJUSTMENT_PERIOD_CLOSED`, come in D71. Una chiusura richiede che il mese sia finito (`MONTH_IN_PROGRESS`), quindi questo caso si presenta solo se l'orologio del dispositivo torna indietro.
- **R6** Le categorie di destinazione sono attive. Quelle di origine possono essere archiviate (C2 § 6.4).

Comando dello strato conti: `money.reclassify { originalId, moves: [{ from, to, minor }], reason, confirmed: { version, available } }`. Il motore costruisce le righe dalle mosse, nell'ordine dato.

## 3. Atomicità, idempotenza, tracciabilità

- **Un evento, una transazione.** L'evento, il claim `reclassification` dell'originale `{ version, effective: [{ categoryId, minor }] }` e il claim `historical-adjustment` (riferimento permanente, D71) si scrivono insieme.
- **Idempotenza.** Lo stesso id di comando restituisce il risultato esistente, come per ogni comando. Lo stesso id con un contenuto diverso dà `COMMAND_PAYLOAD_MISMATCH`.
- **Concorrenza (D68).** `confirmed.version` deve essere uguale alla versione del claim `reclassification`, altrimenti `RECLASSIFICATION_VERSION_CONFLICT`. `confirmed.available` (parte disponibile per categoria) deve essere uguale a quella ricalcolata, altrimenti `RECLASSIFICATION_CONDITIONS_CHANGED`. In entrambi i casi non si scrive nulla e serve una nuova conferma. Un rimborso concorrente non cambia la versione ma cambia la parte disponibile, quindi è intercettato. Un ritentativo non può applicare le mosse a condizioni diverse da quelle confermate.
- **Tracciabilità.**
  - Nel dettaglio dell'originale compaiono le riclassificazioni, con data, motivo, prima e dopo.
  - Una riclassificazione si annulla solo con uno storno (`money.reverse`), che produce l'evento opposto, ripristina la ripartizione effettiva precedente e incrementa la versione. Non si cancella nulla.
  - Uno storno di riclassificazione segue le stesse regole R4–R6.

## 4. Rendiconto storico e analisi aggiornata

Due viste, sempre etichettate, mai mescolate:

| Vista | Cosa include | Dove |
|---|---|---|
| **Rendiconto storico** («Come chiuso») | Solo eventi datati nel periodo; per i periodi chiusi è identico a quello della chiusura | Chiusura mensile, esportazioni del periodo, Home per i mesi chiusi |
| **Analisi aggiornata** («Con riclassificazioni») | Rendiconto storico più le riclassificazioni con quel periodo di riferimento, applicate alle categorie | Analisi per categoria, Movimenti (riga dell'originale con «Riclassificata»), confronti tra mesi |

Invarianti di vista:

- **V1** Per ogni periodo, le uscite totali, le entrate, la liquidità e il patrimonio sono uguali nelle due viste.
- **V2** L'analisi aggiornata cambia solo la distribuzione per categoria: Σ categorie = uscite totali, in entrambe le viste.
- **V3** Nel periodo in cui è registrata, una riclassificazione non cambia alcuna metrica di consumo, né per categoria né totale.
- **V4** Il rendiconto storico di un periodo chiuso è una funzione dei soli eventi del periodo, quindi è riproducibile. L'eventuale impronta della chiusura è la domanda 2 del § 9.

## 5. Split e rimborsi

- **Parte effettiva** di una categoria: la parte originale più le riclassificazioni in entrata, meno quelle in uscita (C2 N7). È quella che vedono i rimborsi successivi: residui, tetti e ripartizione proporzionale usano la parte effettiva.
- **Parte disponibile** per una mossa in uscita da una categoria: la parte effettiva meno il netto già rimborsato su quella categoria. Così nessuna categoria va sotto zero e i rimborsi già fatti restano dove sono stati attribuiti.
- **Claim `refund-total`.** Non si sposta. I rimborsi registrati restano attribuiti alle categorie dei loro eventi, e la storia dei rimborsi non si riscrive.
- **Ordine stabile della ripartizione proporzionale.** Una categoria aggiunta da una riclassificazione entra dopo quelle dell'originale, nell'ordine di registrazione, come criterio finale di parità (C2 § 4).
- **Riclassificare uno split** sposta importi tra le sue parti o verso nuove categorie. Il totale non cambia mai (R2).

## 6. Budget, carta, metadati

- **Budget.** I budget del periodo storico si confrontano con il rendiconto storico; l'analisi aggiornata mostra a parte lo scostamento rivisto. Il budget del periodo corrente non cambia (V3). Il budget non esiste ancora nel motore: questa regola vincola la sua progettazione.
- **Carta.** Nessuna riga sulla passività: saldo, liquidità, estratto conto e riconciliazione invariati.
- **C1.** Nota, tag ed esercente sono del movimento e non cambiano. Le aggregazioni per tag usano l'analisi aggiornata solo per la ripartizione per categoria (C2 § 6.7).

## 7. Backup, replay, compatibilità

- **Capacità `d72-reclassification`** nel registro (`P03-COMPATIBILITY.md` § 3): nuovo tipo di evento, nuovi claim e nuove regole di kernel.
- **Kernel.** Verifica R2 e R3. Ricostruisce `reclassification` e `historical-adjustment` dagli eventi e li confronta con i claim. Una build precedente si ferma con un rifiuto chiaro, non con un errore d'integrità.
- **Replay.** Riesegue i comandi in ordine, quindi riproduce le stesse versioni, parti effettive e viste.
- **Ledger Archive.** Il formato archivio 2 deve includere il nuovo tipo e i claim; l'archivio 1 non si produce.

## 8. Errori e test

| Codice | Quando |
|---|---|
| `RECLASSIFICATION_INVALID` | R1–R3, R6 |
| `RECLASSIFICATION_PERIOD_OPEN` | Periodo di riferimento aperto (R4) |
| `ADJUSTMENT_PERIOD_CLOSED` | Oggi in un periodo chiuso (R5, D71) |
| `RECLASSIFICATION_VERSION_CONFLICT` | Versione attesa diversa (§ 3) |
| `RECLASSIFICATION_CONDITIONS_CHANGED` | Parte disponibile diversa da quella confermata, per esempio per un rimborso concorrente (§ 3) |
| `RECLASSIFICATION_REVERSAL_BLOCKED` | Lo storno porterebbe una categoria sotto il netto rimborsato (§ 10) |
| `ORIGINAL_HAS_RECLASSIFICATIONS` | Sostituzione di un originale riclassificato (C2 § 6.3) |
| `RECLASSIFICATION_EXCEEDS_AVAILABLE` | Mossa oltre la parte disponibile (§ 5) |

I test richiesti prima del merge:

- R1–R6 con casi positivi e negativi;
- V1–V4 per ogni mese, sui conti sintetici;
- split e rimborsi prima e dopo una riclassificazione, compresa la proporzionale sulle parti effettive;
- storno di una riclassificazione;
- idempotenza e conflitto di versione tra due schede;
- replay, backup, ripristino e matrice di compatibilità;
- build normale invariata.

## 9. Domande per Codex

1. Il «periodo storico» va fissato alla registrazione con il claim `historical-adjustment`, come proposto, oppure va derivato dallo stato delle chiusure?
2. Rendiconto certificato: basta la riproducibilità (V4), oppure la chiusura deve memorizzare un'impronta del rendiconto, verificabile dopo ogni riclassificazione? L'impronta richiede una modifica alla chiusura del nucleo.
3. Lo storno di una riclassificazione va trattato come riclassificazione inversa (stessa regola), oppure come `reversal` generico con regole proprie?

## 10. Precisazioni per la revisione (Product Owner, 15/12 17:40)

**1. Riclassificazioni successive, anche da categorie introdotte da riclassificazioni precedenti.**

- Sono ammesse (R3): conta la parte effettiva, non l'origine della categoria.
- Esempio, spesa da 100,00 €: A→B 30,00, poi B→C 20,00. Parti effettive: A 70,00, B 10,00, C 20,00; versione 2.
- La ripartizione proporzionale dei rimborsi successivi usa queste parti, con B e C in coda nell'ordine di registrazione (§ 5).

**2. Storno di riclassificazioni dopo rimborsi successivi, senza residui negativi.**

- Lo storno di una riclassificazione è la mossa inversa. Deve rispettare la parte disponibile della categoria da cui riprende l'importo: parte effettiva meno netto rimborsato.
- Esempio: dopo A→B 30,00, un rimborso di 25,00 su B; lo storno di A→B riprenderebbe 30,00 da B, che ha solo 5,00 disponibili. Risultato: `RECLASSIFICATION_REVERSAL_BLOCKED`, nessuna scrittura.
- Le strade esplicite sono due: storno del rimborso (D65), poi storno della riclassificazione; oppure una nuova riclassificazione parziale B→A di 5,00.
- Lo stesso controllo vale quando una riclassificazione successiva dipende da quella da stornare (B→C dopo A→B).
- Invariante, sempre: `0 ≤ netto_i ≤ o_i effettiva` per ogni categoria (C2 N1, N7).

**3. Protezione della conferma rispetto ai rimborsi concorrenti.**

- La versione del claim `reclassification` non cambia con i rimborsi, quindi da sola non basta.
- La conferma include la parte disponibile per categoria (§ 3, `RECLASSIFICATION_CONDITIONS_CHANGED`).
- Simmetricamente, la conferma di un rimborso C2 include la versione della ripartizione effettiva (C2 § 3): una riclassificazione concorrente invalida la conferma del rimborso.

**4. Riapertura e nuova chiusura del periodo originale.**

- **Dopo la riapertura.** Le riclassificazioni già registrate restano: sono eventi datati dopo il periodo, con riferimento permanente (claim `historical-adjustment`). Valgono ancora nell'analisi aggiornata.
- **Mentre il periodo è aperto.** Nuove riclassificazioni sono rifiutate (`RECLASSIFICATION_PERIOD_OPEN`): si usa la correzione C2 § 6.3. Questa rifiuta un originale riclassificato (`ORIGINAL_HAS_RECLASSIFICATIONS`) finché le riclassificazioni non vengono stornate. Lo storno di una riclassificazione resta ammesso anche con il periodo aperto.
- **Alla nuova chiusura.** Il rendiconto storico diventa quello della nuova chiusura, calcolato dagli eventi del periodo, comprese le correzioni fatte durante la riapertura. Le riclassificazioni ancora attive continuano a valere solo nell'analisi aggiornata (V1–V4).
- **Chiusure successive.** Sono invalidate in cascata (D26 B). Le riclassificazioni non ne cambiano il rendiconto, perché non sono consumi (V3).
- **Domanda per Codex.** Dopo una nuova chiusura, la vista «Come chiuso» deve poter mostrare anche il rendiconto della chiusura precedente? Questo richiede l'impronta del § 9, domanda 2.
