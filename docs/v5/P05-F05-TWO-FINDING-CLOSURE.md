# Phase 05 · Final Two-Finding Closure (rinvio Radar, rimborso parziale C4)

Direttiva PO «Phase 05 — Final Two-Finding Closure» sul retest di Codex di `f16e65f`
(*Phase-05-Unified-Obligations-Retest.md*, NO-GO con due difetti residui). Base `f16e65f49ffa94ff809b40d4b595b80493c2a905`,
branch `claude/phase05`, Draft PR #25.

L'intervento è limitato ai due difetti, dentro il modello unificato `engine/phase05/obligations.js`. Non è una revisione
architetturale.

Invariati: motore protetto, D83, D87, D101 e `codex/phase06`.
Nessun merge, deploy o release. Il candidato **non è autocertificato**.

## 1. P1 · F05-01a · Rinvio Radar

**Causa.** `occurrenceAt` scartava la decisione `postponed` e riconciliava il Radar sulla chiave originaria (1/7), come se
la scadenza fosse ancora lì. Il Radar però la mostra alla data effettiva (29/7). La rata era quindi soppressa nel
finanziamento come «rappresentata» e assente dal Radar fino al 29: zero impegni al 13/7.

**Correzione** (soluzione preferita dalla direttiva, nessun rifiuto del rinvio):
- Un'occorrenza rinviata a un'altra data non rappresenta più la rata della data contrattuale. `occurrenceAt` restituisce
  `moved` con la data effettiva, `represents` la esclude e `reconcile` segnala il conflitto `moved`.
- La rata resta del finanziamento, al 1/7, per il residuo, ed è pagabile:
  - sul solo finanziamento;
  - oppure tramite l'occorrenza del Radar, decidendola di nuovo alla sua chiave, come il Radar consente per una scadenza
    rinviata. Dopo il pagamento è di nuovo rappresentata.
- L'occorrenza rinviata è trattenuta dal Radar (chiave fuori da `keep`): nessuna duplicazione anche quando l'orizzonte
  comprende il 29/7. È elencata fra le scadenze trattenute con la data effettiva.
- UI: la rata mostra «rinviata nel Radar · resta dovuta alla data del contratto» nella sezione «Collegamento da
  riallineare».
- I libri con rinvii già accettati non richiedono comandi: la lettura è derivata. Il replay è invariato, perché i rinvii
  non sono verificati da Phase 05.

## 2. P2 · C4 · Rimborso parziale di un canone collegato

**Causa.** Il calendario contrattuale sommava gli importi lordi delle rate registrate, mentre il Radar usa il netto
(`paymentFact`: lordo meno `refund-total`). Dopo un rimborso di 50 € il finanziamento risultava `paid: 250 €`, il Radar
un residuo di 50 €.

**Correzione.**
- Un solo fatto netto: `netPaid(i) = total − refunded`. Il rimborso è letto dal claim `refund-total` del movimento della
  rata, lo stesso che legge il Radar.
- Il fatto netto è usato in modo identico da lettura (`read.js`), stato del Radar (overlay) e comandi (`obligationsIn`).
- Rata: pagato netto 200 €, stato `partial`, residuo 50 €. Resta rappresentata dal Radar, perché ha la stessa data, la
  stessa obbligazione e gli stessi movimenti: una sola obbligazione residua.
- Regolarizzazione:
  - collegata, tramite il Radar;
  - non collegata, sul finanziamento: `dueFree` accetta una nuova rata solo se un rimborso ha lasciato un residuo netto.
    Quel comando aggiunge la capacità `p05-obligations`, perché le build precedenti lo rifiuterebbero nel replay.
- Lo storno del rimborso riporta il pagato a 250 €, senza residuo.
- Il rimborso parziale delle operazioni `debtPayment` resta rifiutato atomicamente (`INVALID_REFUND_ORIGINAL`, sonda di
  Codex PASS).

## 3. Evidenze

| Verifica | `f16e65f` | Candidato |
|---|---|---|
| Sonde indipendenti di Codex (`independent.mjs`, 13) | 11 PASS, 2 FAIL (rinvio, rimborso leasing) | 13 PASS |
| `obligations.test.js` (13: gli 8 precedenti + 5 nuovi) | 10 PASS, 3 FAIL | 13 PASS |
| `P05-U06` sullo ZIP QA (UI: rinvio con «Rinvia», rimborso da Movimenti) | FAIL | PASS |

I 5 nuovi test di regressione:
- rinvio con orizzonti prima, fra e dopo le due date, letture senza scritture, replay, restore e pagamento sul
  finanziamento;
- rinvio pagato tramite il Radar;
- rimborso leasing: cassa +50, pagato netto 200, residuo 50 una volta, restore e regolarizzazione;
- storno del rimborso;
- leasing scollegato: residuo del finanziamento pagabile una volta.

Regressioni del delta: Motore V5 + Integrazione, IndexedDB nativo, `npm test` e browser app. Conteggi nella PR e nello
ZIP di evidenza.

## 4. Limiti

- La lista «Canoni» della pagina leasing mostra l'importo contrattuale della rata «Pagato in parte»; il residuo di 50 €
  compare in Disponibilità libera, Piano e Radar.
- NOT RUN: iPhone fisico, Safari/WebKit, VoiceOver, prestazioni.
