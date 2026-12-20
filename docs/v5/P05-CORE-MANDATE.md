# Phase 05 · mandato tecnico unico per Claude Code (motore protetto)

**Stato (20/12/2026): autorizzato dal PO e implementato** con la direttiva «V5 Phase 05 — Core Extension & Functional
Completion». Modifiche, motivi e regressioni di ogni file protetto: `P05-CORE-CHANGES.md`. Le sezioni seguenti restano
come proposta originale; dove l'implementazione differisce lo dice la nota «Implementato».

| Voce | Comando | Implementato |
|---|---|---|
| C1 | `wealth.financing` con `disburse`; `wealth.cancel` | Kind `loanDisbursement`; l'annullamento è un flusso di dominio (non uno storno generico), ammesso solo senza rate e con debito intatto |
| C2 | `wealth.align` | Correzione tipizzata `expense → debtPayment` nel nucleo, solo dal planner Phase 05, con controllo della cassa per conto |
| C3 | `wealth.correct` | Solo gli eventi le cui scritture cambiano sono stornati e registrati di nuovo; gli altri restano |
| C4 | `wealth.bind`; `wealth.installment` con `occurrence` | Regola marcata **per decisione** (`rule: 'p05-c4'`), non per capacità del libro; collegamento esplicito a una ricorrenza |
| C5 | `wealth.split` | Kind `assetReclassification`; le posizioni nuove si aprono nello stesso comando (`change.accounts`) |

Vincoli comuni: comandi atomici, scope D87, protezione D83, replay identico live/backup, nessuna nuova scrittura
parallela, compatibilità dei libri esistenti (i kind e le regole attuali restano validi; le aggiunte sono additive e
dichiarate da una capacità, così le build precedenti respingono i libri che le usano).

## C1 · Erogazione di un finanziamento

- **Mancanza:** nessun `EVENT_KINDS` ammette cassa in aumento contro un debito in aumento (`engine/domain/ledger.js`
  `validateShape`). Oggi un debito si può solo aprire contro il patrimonio iniziale (debito preesistente).
- **Proposta:** kind `loanDisbursement`: righe ammesse = cassa positiva, passività negativa (non carta), spesa positiva
  (costi di istruttoria); almeno una cassa e una passività.
- **Invarianti:** PN invariato salvo costi (P05-D01: cassa +990, debito +1.000, PN −10); non è reddito; storno generico
  ammesso solo se il debito non ha già rimborsi successivi (altrimenti flusso di dominio).

## C2 · Allineamento di una spesa già registrata come rata ripartita

- **Mancanza:** `correct` richiede che la sostituzione abbia lo stesso kind dell'originale (`INVALID_REPLACEMENT_KIND`,
  `engine/application/journal.js`).
- **Proposta:** correzione tipizzata `expense → debtPayment` con stessa data, stesso conto e stesso totale, ammessa solo
  per un'estensione dichiarata (come le correzioni tipizzate Phase 03), nella stessa transazione del record Phase 05.
- **Invarianti:** la cassa non cambia; il debito scende della sola quota capitale; vietata su originali legati a carta,
  preautorizzazione, riconciliazione, rimborsi, riclassificazioni, scadenze D77 o periodi chiusi.

## C3 · Correzione delle operazioni di investimento (D10)

- **Mancanza:** il nucleo rifiuta lo storno di `investmentPurchase`, `sale`, `valuation`, `dividend`
  (`CORRECTION_REQUIRES_DOMAIN_WORKFLOW`).
- **Proposta:** storno tipizzato di questi kind ammesso solo al planner che dichiara il flusso di dominio, con
  più eventi in un commit (storni della catena dal primo evento toccato + eventi corretti), come già descritto in
  `ACCOUNTING.md` D10. Il calcolo della catena esiste già (`engine/phase05/positions.js` `correctionPreview`).
- **Invarianti:** quantità mai negativa a nessuna data; somma dei costi rilasciati = costo originario; periodi chiusi
  solo con riapertura motivata o rettifica corrente documentata.

## C4 · Regolamento D77 di una scadenza pagata con rimborso di debito

- **Mancanza:** `economicGross` (`engine/phase03/settlement.js`) conta solo le righe di spesa. Una rata da 420 € (250
  capitale + 170 interessi) collegata a una ricorrenza Radar risulterebbe pagata per 170 €.
- **Proposta:** per un evento `debtPayment` il pagato di una scadenza in uscita è l'uscita di cassa (capitale + interessi
  + costi); regola dichiarata da capacità, applicata solo alle decisioni nuove; i libri esistenti rigiocano come prima.
- **Effetto in Phase 05:** oggi i finanziamenti usano un calendario proprio (D125). Dopo C4 si potrà associare un
  finanziamento a una ricorrenza esistente senza duplicare l'impegno.

## C5 · Scomposizione di un aggregato legacy

- **Mancanza:** nessun kind sposta valore tra due attività non monetarie (un `adjustment` richiede il patrimonio).
- **Proposta:** kind `assetReclassification` tra attività non monetarie, somma zero, PN invariato, con record di
  provenienza.

## Prove richieste

Test di contratto per ogni voce, replay e backup, generativo mirato su C3 (oracolo indipendente già presente in
`engine/phase05/model.test.js`), IndexedDB nativo per C1–C3. Dopo la consegna, il Lead Developer attiva i comandi
Phase 05 corrispondenti (`wealth.align`, `wealth.correct`, erogazione) senza cambiare le altre regole.
