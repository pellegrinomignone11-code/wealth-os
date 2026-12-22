# Phase 05 · Patrimonio & Wealth Intelligence — contratti, formule, matrice

Branch `claude/phase05` dalla baseline autorizzata `a0589284cef70a653302414588a5b219505184b5` (Draft PR verso
`claude/phase04`). D101 non integrato (vedi `PHASE05-DECISIONS.md`). Decisioni: D103–D130.

## 1. Architettura

```
engine/phase05/
  decimal.js       precisione D11: quantità, prezzi, cambi, quote, tassi a scala 8 (BigInt); centesimi; half-away-from-zero
  positions.js     replay puro di una posizione (strumento o bene): costo, rivalutazione, realizzato, proventi, correzione (anteprima)
  amortization.js  modello dichiarato a rata costante sul TAN, razionale esatto; tassi variabili con cap/floor; balloon
  wealth.js        classificazione del patrimonio, saldi per data, qualità, bridge
  read.js          modello di lettura unico (patrimonio, posizioni, beni, finanziamenti, allocazione, indicatori, storico)
  simulate.js      scenari in memoria (rimborso extra, confronto strategie)
  commands.js      planner Phase 05 (wealth.*) sopra il planner Phase 04
  schema.js        capacità p05-wealth (append-only), versioni Phase 03/04
  index.js         estensione PHASE05
app/src/p05/       source.js (letture e comandi), view.js (25 viste logiche), controller.js, seed.js (dati sintetici)
```

Ogni conferma economica è **un comando, una transazione, un audit**: evento canonico del ledger (pianificato da
`planCommand` del nucleo, con i suoi controlli di kind, saldo, date e periodi chiusi) + al più un nuovo conto + righe
`records`. Scope D87 obbligatorio dal vivo, protezione D83 prima di ogni lettura, `expectedVersion` per posizione o
finanziamento, importi dell'anteprima ricontrollati nella transazione (`WEALTH_PREVIEW_CHANGED`). Ripetere lo stesso id
restituisce la ricevuta salvata; lo stesso id con altro contenuto è respinto (identità del journal).

## 2. Record Phase 05 (store `records`)

| kind | chiave | contenuto |
|---|---|---|
| `p5-setup` | ruolo | conto strutturale: `gains`, `losses`, `income`, `taxes`, `interest`, `costs` |
| `p5-position` | id | `class` instrument/asset, `type`, nome, broker, ticker/ISIN, valuta, `accountId` del ledger, `settlementId`, `ops`, `origin` (trade, legacy, opening, acquisition), stato active/archived |
| `p5-op` | `id:n` | operazione n: `type` (buy, sell, value, income, adopt, open, dispose), data, quantità, prezzo, valuta, cambio, importo EUR, commissione, imposta, costo/rivalutazione rilasciati, `eventId` |
| `p5-account` | id conto | identità unica del conto (D117): `positionId` o `financingId` |
| `p5-target` | `portfolio` | target per classe in punti base, somma ≤ 100% (il resto è non assegnato) |
| `p5-link` | id evento | reddito o costo effettivo collegato a un bene (una sola volta) |
| `p5-financing` | id | natura (mortgage, loan, leasing, other), `liabilityId`, debito totale del contratto, responsabilità, beni collegati con quota del residuo, conti interessi/costi, versioni delle condizioni, numero di pagamenti |
| `p5-terms` | `id:v` | condizioni datate: `from`, TAN, fisso/variabile, cap, floor, TAEG informativo, frequenza, rate, prima scadenza, rata contrattuale, costi, balloon certo, riscatto facoltativo |
| `p5-installment` | `id:n` | pagamento: rata, rimborso extra, «in verifica»; capitale, interessi, costi, totale, `dueKey`, `eventId` |

## 3. Comandi

| Azione | Ledger | Rifiuti principali |
|---|---|---|
| `wealth.setup` | nuovo conto vuoto | `WEALTH_SETUP_EXISTS`, `WEALTH_SETUP_INVALID` |
| `wealth.trade` buy | `investmentPurchase`: cassa −(I+F), posizione +I, commissione +F (nuovo conto della posizione alla prima operazione) | `WEALTH_PREVIEW_CHANGED`, `WEALTH_FX_REQUIRED`, `WEALTH_SHARE_INVALID`, `POSITION_OUT_OF_ORDER` |
| `wealth.trade` sell | `sale`: cassa +(R−F−T), posizione −(C_rel+O_rel), patrimonio +O_rel, plusvalenza −(R−C_rel) o minusvalenza, commissione +F, imposta +T | `POSITION_QUANTITY_EXCEEDED`, `WEALTH_SALE_NOT_POSITIVE`, `WEALTH_PREVIEW_CHANGED` |
| `wealth.value` | `valuation`: posizione ±Δ contro patrimonio (Δ = nuovo valore − valore contabile) | `FUTURE_EVENT`, `POSITION_OUT_OF_ORDER` |
| `wealth.income` | `dividend`: cassa +(G−T), proventi −G, imposte +T | `POSITION_OP_INVALID` |
| `wealth.adopt` | nessuno (conto legacy esistente) | `WEALTH_ACCOUNT_MAPPED` |
| `wealth.asset` open / acquire | `opening` contro patrimonio / `investmentPurchase` con costi | `WEALTH_PREVIEW_CHANGED` (valore = intero × quota) |
| `wealth.dispose` | `adjustment`: bene −valore contabile, patrimonio + | motivo obbligatorio |
| `wealth.archive`, `wealth.position`, `wealth.target`, `wealth.link` | nessuno | `POSITION_NOT_EMPTY`, `WEALTH_LINK_EXISTS`, `WEALTH_TARGET_INVALID` |
| `wealth.financing` | `opening` del residuo imputabile di un debito preesistente (facoltativa) oppure, con `disburse` (C1), `loanDisbursement`: cassa +ricevuto, debito −capitale, costi + (ricevuto + costi = capitale) | `FINANCING_LEASING_NOT_OWNED`, `FINANCING_PORTIONS_EXCEED`, `WEALTH_ACCOUNT_MAPPED`, `DISBURSEMENT_INVALID` |
| `wealth.cancel` (C1) | storno di dominio dell'erogazione (solo senza rate e con debito intatto) | `DISBURSEMENT_HAS_REPAYMENTS`, `FINANCING_NOT_FOUND` |
| `wealth.terms` | nessuno | `FINANCING_TERMS_ORDER` |
| `wealth.installment` | `debtPayment`: cassa −R, debito +capitale, interessi +, costi + (leasing: `expense`); per una scadenza collegata (C4) anche la decisione D77 della ricorrenza con regola `p05-c4` (`occurrence.confirmed` obbligatorio) | `INSTALLMENT_DUE_PAID`, `INSTALLMENT_EXCEEDS_BALANCE`, `OCCURRENCE_AMOUNT_DIFFERS`, `OCCURRENCE_CONDITIONS_CHANGED` |
| `wealth.prepay` | `debtPayment` di solo capitale (+ costo di estinzione) | `PREPAYMENT_EXCEEDS_BALANCE` |
| `wealth.verify` | nessuno: associa un movimento già registrato | `INSTALLMENT_EVENT_LINKED`, `INSTALLMENT_DUE_PAID` |
| `wealth.align` (C2) | correzione tipizzata `expense → debtPayment`: storno della spesa e rata ripartita, stessa data e stessa cassa | `ALIGN_NOT_ALLOWED`, `ALIGN_TOTAL_MISMATCH`, `ALIGN_BOUND_DUE`, `INSTALLMENT_EVENT_LINKED`, `CLOSED_ORIGINAL` |
| `wealth.correct` (C3) | catena ricalcolata: eventi cambiati stornati alle loro date (`<id>.r<n>`) e registrati di nuovo (`<id>.e<n>`); record vecchi `void` | `POSITION_QUANTITY_EXCEEDED`, `WEALTH_PREVIEW_CHANGED`, `PERIOD_CLOSED`, `CORRECTION_INVALID` |
| `wealth.bind` (C4) | nessuno: collega il finanziamento a una ricorrenza scelta, da una data | `FINANCING_BIND_EXISTS`, `FINANCING_BIND_INVALID`, `FINANCING_BIND_PAID_DUES` |
| `wealth.split` (C5) | `assetReclassification`: aggregato −totale, posizioni nuove + (conti aperti nello stesso comando) | `SPLIT_EXCEEDS_SOURCE`, `WEALTH_PREVIEW_CHANGED`, `WEALTH_ACCOUNT_MAPPED`, `SPLIT_INVALID` |

## 4. Formule definitive

**Patrimonio (D104).** Per ogni conto attivo o passivo del ledger, alla fine del giorno t:
`A(t)` = monetari positivi (disponibili o vincolati) + crediti delle carte + investimenti + beni per la quota + altri asset;
`D(t)` = scoperti + debiti delle carte + residui imputabili dei finanziamenti + altre passività; `PN(t) = A(t) − D(t)`
= Σ saldi attivi e passivi = PN di Home (`reconciles`). Riserve, fidi, limiti, preautorizzazioni, stipendi futuri non
sono saldi del ledger: non entrano mai.

**Storico (D110).** Saldi per data dagli eventi ordinati per data economica e sequenza; un punto è «stimato» se a quella
data una posizione posseduta era al costo o valutata da più della soglia; prima del primo evento N/D (nessuna linea).

**Bridge (D115).** Per ogni evento in (t0, t1]: ΔPN = Σ righe attive/passive = −Σ righe di reddito, spesa e patrimonio;
ogni riga in una sola voce: Redditi, Consumi, Risultato investimenti (operazioni su strumenti: commissioni, risultati,
proventi, valutazioni), Beni (valutazioni e risultati dei beni, costi di acquisizione), Interessi e costi finanziari,
Ingressi/uscite/rettifiche (aperture, dismissioni, altre rettifiche). Somma = PN(t1) − PN(t0) per costruzione;
la differenza non attribuita è mostrata se non nulla.

**Posizione (D10, D111).** Valore = `round(q × prezzo × cambio)` in centesimi (un solo arrotondamento). Acquisto: n+q,
C+I, commissioni +F. Vendita q ≤ n: `C_rel = q = n ? C : round(C·q/n)`, `O_rel` idem sulla rivalutazione; realizzato
lordo = R − C_rel; netto della vendita = R − C_rel − F − T; cassa +R−F−T. Valutazione: rivalutazione = V − C.
Latente = rivalutazione; risultato cumulato = latente + realizzato lordo + proventi lordi − ritenute − commissioni −
imposte (ogni commissione una volta). Costo ignoto (legacy, bene posseduto) → costo, latente e risultato N/D.
Rapporto mostrato: latente / costo residuo (N/D se costo ≤ 0); nessun TWR, XIRR o annualizzazione.

**Allocazione e target.** Peso = valore della classe / valore noto degli strumenti; scostamento = peso − target in
punti percentuali; riequilibrio informativo = target × totale − valore della classe.

**Bene (D106, D124).** Valore personale = round(valore intero × quota) una volta; equity = valore personale − Σ quote
esplicite × residuo imputabile dei finanziamenti collegati (N/D se una quota è ignota); LTV = debito attribuito / valore.

**Finanziamento (D107, § 8.2).** Rata reale: cassa −R, debito −p, PN −(i+f); nel Piano e nel Radar l'uscita intera R
una volta per scadenza. Modello: `A = (P·Nⁿ − B·Dⁿ)·r / (mE·(Nⁿ − Dⁿ))` con N = mE + r, D = mE, E = 10⁸ (esatto),
`i_k = round(B_(k−1)·r_k/(mE))`, `p_k = min(B_(k−1), A − i_k)`, ultima rata = residuo esatto; tasso variabile limitato da
cap/floor, rata ricalcolata dal residuo a ogni cambio; rata ≤ interessi → N/D. Con rata fissa (contrattuale o «riduci la
durata») il piano prosegue fino all'estinzione.

**Simulazioni (D108, D116).** Stesso capitale A0, orizzonte H, rata mensile (budget uguale per tutti), calendario e
arrotondamento; investimento: crescita mensile r/12 sul tasso ipotetico, commissione d'ingresso, costo annuo /12; saldo
del perimetro = liquidità + investimento − debito simulati. Nessun default di rendimento (N/D), nessuna fiscalità.

**Indicatori (D109).** Finanziario netto = liquidità + vincolati + investimenti + crediti − passività; liquido netto =
liquidità disponibile − scoperti − debiti carte; indebitamento = D/A (N/D se un valore manca); servizio del debito =
rate mensili / reddito netto medio dei 3 mesi completi coperti; risparmio = (reddito − consumo) / reddito; concentrazione
= peso della classe maggiore. Autonomia e Disponibilità libera lette dal Piano (Phase 04), mai ricalcolate.

## 5. Matrice di accettazione

PASS = prova eseguita in questo ambiente sul candidato; PARTIAL = coperto in parte, il resto dichiarato; NOT RUN = non
eseguito. Le voci prima BLOCKED dal mandato sul nucleo sono attive (direttiva del 20/12/2026, `P05-CORE-CHANGES.md`).

| ID | Esito | Prova |
|---|---|---|
| P05-A01 | PASS | `commands.test.js` «A01 · B01 · D02 · D07»: PN 30.000, attività 142.000, passività 112.000, leasing escluso, PN = Home |
| P05-A02 | PASS | «A02/A05»: conto 500, scoperto 100, carta 40 (limite 2.000, preautorizzazione 30), riserva 200 → PN 360 |
| P05-A03 | PASS | «B02/B03 … A03»: mapping legacy 1:1, nessun secondo asset, `WEALTH_ACCOUNT_MAPPED`; `model.test.js` legacy con saldo |
| P05-A04 | PASS | prezzo obsoleto con data, futuro `FUTURE_EVENT`, retrodatato `POSITION_OUT_OF_ORDER`, costo ignoto N/D, storico N/D prima dei dati |
| P05-A05 | PASS | bridge = delta, differenza 0 (motore e UI `p05.test.mjs`) |
| P05-P01 | PASS | costo 1.000, latente 200, risultato 225, PN −5 |
| P05-P02 | PASS | rilasciati 400, netto 78, costo residuo 600, latente 120, risultato 223; liquidazione a zero |
| P05-P03 | PASS | due broker, quantità frazionarie, costi rilasciati = costo; oracolo indipendente 400 sequenze |
| P05-P04 | PASS | 180 € a 0,90; nuovo cambio non tocca l'acquisto; senza cambio rifiutato |
| P05-P05 | PASS | retry idempotente, id con altro contenuto respinto, vendita oltre quantità senza mutazione; nativo: due connessioni |
| P05-P06 | PASS | C3: correzione applicata, catena ricalcolata e compensata, quantità negativa bloccante, periodo chiuso; generativo 40 casi contro l'oracolo (`core.test.js`); UI `P05-U03` |
| P05-P07 | PASS | scostamenti in pp e riequilibrio senza scritture (UI) |
| P05-B01 | PASS | «B01»: intero 112.000, quota 50% → 56.000; 45.000 imputati → equity 11.000; 60.000 imputati → −4.000; nessuna deduzione automatica del 50% |
| P05-B02 | PASS | un mutuo su due beni, quote ≤ 100%, una passività, dismissione tracciata |
| P05-B03 | PASS | acquisto con costi, apertura, rivalutazione non reddito, vendita di quota riconciliata, collegamenti unici |
| P05-D01 | PASS | C1: 990 ricevuti, debito 1.000, costi 10, PN −10, nessun reddito; idempotente, atomico, annullamento (`core.test.js`, `P05-N2`, `P05-U04`) |
| P05-D02 | PASS | cassa −420, debito −250, PN −170, scadenza pagata una volta, storno riapre |
| P05-D03 | PASS | 1.000/4 tasso zero: 500 poi 300, chiusura esatta |
| P05-D04 | PASS | variabile con cap, balloon, condizioni datate, capitale effettivo immutato, N/D |
| P05-D05 | PASS | pagamento parziale, storno, ritardo, conto di pagamento diverso; C2 rata importata ripartita (420 = 250 + 170); C4 rata collegata a una ricorrenza: pieno, parziale, anticipo, ritardo, storno (`core.test.js`, `P05-U04`, `P05-U05`) |
| P05-D06 | PASS | «in verifica»: nessuno split, debito non ridotto, nessuna seconda uscita |
| P05-D07 | PASS | leasing senza bene né debito, canoni negli impegni, riscatto facoltativo informativo |
| P05-S01 | PASS | immediato e 12 mesi, rata uguale, commissione una volta, libro identico (UI: dump identico) |
| P05-S02 | PASS | rimborso oltre il residuo, rendimento mancante N/D, deficit segnalato |
| P05-Q01 | PASS | ripristino P04 → P05 con saldi identici; export → restore P05; P04 respinge P05 prima dello staging |
| P05-Q02 | PASS (Chromium) | nativo: vendite concorrenti da due connessioni, rientro dopo riapertura, scope obsoleto `BOOK_CHANGED`, ripristino identico |
| P05-Q03 | PASS | scope D87 su ogni comando wealth, D83 su ogni comando, periodo chiuso rifiutato senza record |
| P05-Q04 | PASS | regressioni Phase 01–04 (motore, nativi, browser, pixel); D101 non usato |
| P05-U01 | PASS (Chromium) | selettore D103, 25 viste, consultazione e simulazioni senza scritture, PN = Home, nulla sotto la barra |
| P05-U02 | PASS (Chromium) · NOT RUN (Safari, iPhone, VoiceOver) | isolamento build, mascheramento importi ed etichette accessibili; pacchetto esatto |
| P05-C5 | PASS | aggregato 5.000 → 3.000 + 1.000 + 1.000, PN e liquidità invariati, provenienza, capienza, idempotenza (`core.test.js`, `P05-N2`, `P05-U03`) |
| P05-U03/U04/U05 | PASS (Chromium) · NOT RUN (Safari, iPhone) | flussi C1–C5 dallo schermo: anteprima, conferma, cifre del mandato, scritture del motore |

## 6. NOT RUN e limiti

- Safari, iPhone fisico, VoiceOver, quota reale: NOT RUN (procedura in `P05-IPHONE-TEST.md`). Nessuna affermazione su
  WebKit ricavata da Chromium.
- Prestazioni con 10.000 movimenti: NOT RUN (EB-27).
- Mandato C1–C5 sul nucleo: eseguito (`P05-CORE-CHANGES.md`); flussi C1–C5 su iPhone fisico NOT RUN.
- Crash a metà transazione: coperto dall'atomicità del nucleo e dalle prove esistenti (F004-2); nessuna prova specifica Phase 05.

## 7. Rischi residui

| Rischio | Classe | Nota |
|---|---|---|
| Rata pagata da una ricorrenza Radar già esistente per lo stesso mutuo | P3 (era P2) | Risolto da C4 con il collegamento esplicito. Finché la persona non collega, i due impegni restano due: nessuna deduzione da importo o descrizione (scelta della direttiva) |
| Valutazioni anteriori all'ultima operazione | P3 | Rifiutate (`POSITION_OUT_OF_ORDER`) invece di essere ricostruite: storico prudente, mai riscritto |
| Storico «stimato» frequente con soglia di 7 giorni | P3 | Comportamento della soglia D10; configurabile (EB-28) |
| Lettura completa del libro a ogni revisione | P3 | EB-27 |

## 8. Evidenze locali (sul candidato consegnato)

- Chiusura finale F05-01…F05-04: `docs/v5/P05-F05-CLOSURE.md` (matrice, prima/dopo delle sonde di Codex, rischi residui).
- Obbligazioni unificate (F05-01a/b/c, F05-02a, F05-03a): `docs/v5/P05-F05-UNIFIED-OBLIGATIONS.md` (causa strutturale, modello, matrice, oracolo, prima/dopo, limiti).
- Chiusura dei due finding residui (rinvio Radar, rimborso parziale C4): `docs/v5/P05-F05-TWO-FINDING-CLOSURE.md`.
- Motore: suite CI "Motore V5" + "Integrazione V5" (31 file) 273 PASS (6 test F05 inclusi), compatibilità storica e prototipi 64 PASS, 0 FAIL;
  Phase 05 29 PASS (`commands.test.js` 10, `model.test.js` 8 con oracolo indipendente su 400 sequenze,
  `core.test.js` 11 per C1–C5, incluso il test generativo C3 non vacuo); `npm test` 66 PASS.
- IndexedDB nativo (Chromium): Foundation, conti, Phase 03, Phase 04, Phase 05 (P05-N1, P05-N2) 27 PASS, 1 SKIP
  preesistente (override quota T31 opt-in).
- Browser (Chromium, viewport iPhone): suite app della CI 76 PASS, tra cui `app/p05.test.mjs` 3 e
  `app/p05.core.test.mjs` 3 (P05-U03 C5+C3, P05-U04 C1+annullo+C2, P05-U05 C4) e `bundle.test` (dist ricostruita).
- Sicurezza: PASS. Build normale e Phase 04 senza codice Phase 05 (grep 0).
- Tempi (Chromium, libro dimostrativo di 302 eventi): dal tocco alla pagina pronta 178–267 ms (misura Phase 05 iniziale,
  non ripetuta dopo C1–C5).
- Schermate reali: `docs/v5/screens/p05/` (35), tavola `docs/v5/screens/p05/P05-BOARD.png`.
- iPhone fisico: NOT RUN (procedura in `P05-IPHONE-TEST.md`).
