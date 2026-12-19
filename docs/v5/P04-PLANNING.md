# Phase 04 · Pianificazione — contratti, formule, requisiti, evidenze

Branch `claude/phase04` dalla baseline certificata `5f312c9f5384b1d714fdca935b2f47cf8ed6f66e` (Phase 03 Targeted Closure di
Codex: GO chiusura funzionale, GO collaudo iPhone, GO Phase 04, NO-GO produzione). D97.
Decisioni: `PHASE04-DECISIONS.md`. Il candidato non è autocertificato: la certificazione resta a Codex.

## 1. Architettura

| Livello | File | Ruolo |
| --- | --- | --- |
| Registro e versioni | `engine/phase04/schema.js`, `index.js` | Estensione `PHASE04`: capacità `p04-planning`, `p04-card-cycle` aggiunte al registro Phase 03; stesse versioni di dataset (3) e backup (4) |
| Comandi | `engine/phase04/commands.js` | `plan.budget`, `plan.reserve`, `plan.reserveMove`, `plan.reserveUse`, `plan.cardCycle`; ogni altro comando al planner Phase 03 |
| Liquidità ammissibile | `engine/phase04/liquidity.js` | Stessa cifra dalla vista dei conti (app) e dal lettore della transazione (capienza) |
| Riserve | `engine/phase04/reserves.js` | Registro virtuale, effetti degli usi |
| Carte (F-6) | `engine/phase04/cards.js` | Termini, ultima chiusura, addebiti |
| Formule | `engine/phase04/planning.js` | Safe to Spend, budget, proposte, obiettivi, autonomia, snapshot, simulazione (funzioni pure) |
| App | `app/src/p04/{source,controller,view,seed}.js` | Lettura unica (base di Analisi, calendario del Radar, vista dei conti), undici schermate, scritture con scope D87, piano sintetico della build QA |

## 2. Contratti dei comandi

Tutti scrivono solo righe dello store `records`; nessun evento, scrittura contabile, saldo o claim del registro. Ogni
scrittura live richiede lo scope D87 (`CONFIRMATION_SCOPE_REQUIRED`) ed è rifiutata su un libro protetto (D83).

| Comando | Campi | Regole e codici |
| --- | --- | --- |
| `plan.budget` | `month`, `expectedVersion`, `value { total, lines[{target, minor}], origin }` | Categorie di spesa esistenti e uniche, importi positivi, almeno un limite; mese ≤ oggi + 12 (`BUDGET_INVALID`); periodo chiuso (`BUDGET_PERIOD_CLOSED`); CAS (`PLAN_VERSION_CONFLICT`); bersaglio non di spesa (`BUDGET_TARGET_NOT_FOUND`) |
| `plan.reserve` `put` | `key`, `expectedVersion`, `value { kind, label, target, months, date, recurrenceId, usable }` | Un solo fondo di emergenza (`RESERVE_EMERGENCY_EXISTS`); obiettivo con traguardo; riserva destinata a una ricorrenza attiva (`RESERVE_DUE_NOT_FOUND`); il tipo non cambia |
| `plan.reserve` `close` | `key`, `expectedVersion`, `settle { op: release \| transfer, to }` | Saldo zero o liberazione/trasferimento nello stesso comando (`RESERVE_NOT_EMPTY`) |
| `plan.reserveMove` | `op allocate \| release \| transfer`, `reserveId`, `minor`, `to` | Allocazione: Σ accumulati + x ≤ L (`RESERVE_CAPACITY`; L ignota `RESERVE_LIQUIDITY_UNKNOWN`); liberazione/trasferimento ≤ accumulato (`RESERVE_INSUFFICIENT`) |
| `plan.reserveUse` | `op link \| unlink`, `eventId`, `reserveId`, `minor` | Spesa o acquisto con carta non stornato (`RESERVE_USE_INVALID`, `RESERVE_USE_REVERSED`); ≤ netto (`RESERVE_USE_EXCEEDS_EXPENSE`) e ≤ accumulato; uno per spesa e riserva (`RESERVE_USE_EXISTS`) |
| `plan.cardCycle` | `contractId`, `expectedVersion`, `value { closingDay, debitDay }` | Solo carte di credito; giorni 1–28 (`CARD_CYCLE_INVALID`); versione con data `since` |

Atomicità, idempotenza (stesso id → ricevuta memorizzata, payload diverso → `COMMAND_PAYLOAD_MISMATCH`), CAS di
contesto, replay, backup e ripristino sono quelli del motore. Le capacità Phase 04 fanno rifiutare il libro a una build
Phase 03. Compatibilità future: Phase 05 e 06 riusano `planningSnapshot`, `safeToSpend` e `simulate`; nessun contratto
di posizioni, prezzi, finanziamenti o scenari pluriennali è definito qui.

## 3. Formule definitive

Importi in centesimi interi; arrotondamento solo in presentazione.

**Liquidità ammissibile.** L = Σ sui conti monetari con accesso «available» di (saldo contabile − preautorizzazioni
impegnate). Le esposizioni negative entrano: 2.000 € e un conto scoperto di 500 € danno L = 1.500 €. Fidi, credito delle
carte, conti «restricted» e investimenti non entrano; un conto di accesso ignoto non entra e rende la cifra stimata.

**Safe to Spend** (orizzonte H: fine mese, giorno prima del prossimo stipendio confermato, oggi + 29):

```
V_s  = min(Σ_{r→s} A_r, c_s)   copertura della scadenza s ≤ H (c_s: importo aperto, D77), ripartita fra le riserve con
       allocate (D99, proporzionale, resti maggiori, parità per id)
R    = Σ A_r − Σ_s V_s          (riserve libere, destinate oltre H, eccedenze delle destinate: restano accantonate)
F(t) = L − K(t) − C(t) − R          (C: scadenze aperte fino a t; K: debito carte alla data di addebito, al più tardi H)
S    = F(H)
d    = max(0, min_{oggi ≤ t ≤ H} ⌊F(t) / n(t)⌋),  n(t) = giorni da oggi a t inclusi
```

- Orizzonte di un giorno (oggi = H, anche l'ultimo del mese): n = 1, d = F(oggi).
- Traiettoria del grafico del Piano: P(t) = F(t) − d · n(t), un punto per giorno. Senza deficit P(t) ≥ 0 per ogni t
  (definizione di d) e P(H) = S − d · n(H); con un deficit d = 0 e P = F, che scende sotto zero.
- Deficit già presente (F(oggi) < 0) o intermedio (primo t con F(t) < 0): d = 0, data e importo mostrati.
- Entrate future mai contate; budget mai sottratto; scadenze con data passata o ignota contate oggi.
- Attendibilità: confermata / stimata (importi stimati, carta senza data di addebito, conto di accesso ignoto, mese non
  confermato fino a oggi per D76) / N/D (L ignota).
- Carte: il consumo entra nel budget all'acquisto; l'impegno entra una volta in K fino all'addebito, poi è già nel saldo.

**Smart Budget.** Speso di una riga = consumo del mese della categoria e delle sottocategorie (proiezione D69/D72);
speso complessivo = tutte le spese del mese (uguale ad Analisi e al CSV). Atteso al giorno g di G:
E = D(t) + max(0, B − D(m)) · g / G, con D le scadenze ricorrenti della riga. Ritmo «in linea» entro ±5 % del limite. Ritmo e stima di fine mese richiedono tutti i giorni del mese fino a oggi
dichiarati (D101; non serve il mese chiuso); differenze da classificare → «Incompleto» con l'importo. Stima di fine
mese (dal 7° giorno, solo stima; D101 Final Targeted Fix): P = S + O + ⌊max(0, S − Rc) · (G − g) / g⌋, con Rc la spesa
ricorrente contabilizzata nel mese (righe di spesa del mese dei pagamenti collegati alle scadenze, con rimborsi, storni e
riclassificazioni; anticipi e ritardi contano nel mese in cui sono registrati; giroconti, regolamenti carta e quote capitale
non sono righe di spesa) e O ciò che le scadenze devono ancora entro fine mese (residui aperti di scadute di qualsiasi età,
parziali e riaperte, più le scadenze future del mese; solo scadenze di categoria di spesa, esclusi mutui, prestiti e
leasing). Si estrapola solo la spesa variabile osservata; un impegno si conta una volta, pagato o no.
Vicino al limite ≥ 80 %. Proposta = mediana degli ultimi 3–6 mesi completi confermati, arrotondata per eccesso a 5 €.
Non assegnato = complessivo − Σ righe di primo livello.

**Riserve e obiettivi.** A_r = allocazioni − liberazioni ± trasferimenti − Σ usi efficaci; uso efficace = 0 se la spesa è
stornata, altrimenti la sua quota di `allocate(netto attuale, importi collegati degli usi attivi della spesa)` (D99/D100:
insieme mai oltre il netto; proporzionale agli importi originari; torna intera se il netto risale). Collegamento:
Σ importi collegati della spesa + nuovo importo ≤ netto attuale, nella transazione di scrittura. Se A_r risultasse negativo (rimborso stornato dopo una liberazione)
A_r = 0 e gli usi più recenti risultano «non più coperti». Mancante M = max(0, T − A); necessario al mese = ⌈M / mesi
fino alla data⌉ (almeno 1); ritmo = (A oggi − A tre mesi fa) / 3 se la riserva ha almeno 3 mesi; data stimata =
oggi + ⌈M / ritmo⌉ mesi; ritardo = data stimata − data obiettivo. Fondo di emergenza: T = mesi × E; mesi coperti (anello) = ⌊10 · A / E⌋ / 10,
arrotondati per difetto, N/D se E non è disponibile.

**Autonomia.** E = media della spesa essenziale (classificazione confermata) dei mesi completi confermati (3–12).
W = L − K − Σ riserve; We = W + riserve utilizzabili in emergenza. Da oggi: W / E (libera) e We / E (emergenza, cifra
principale). Dopo i prossimi 30 giorni (D102): (W − M30 + V30) / E e (We − M30 + V30n) / E con M30 = C30 + max(0, E − C30e), V30 la
copertura degli impegni dei 30 giorni da parte delle riserve destinate (stessa regola di Safe to Spend) e V30n la sua
parte da riserve non utilizzabili. Esempio: L 300, riserva 100 sull'impegno essenziale 100, E 100 → 2 mesi. N/D con meno di 3
mesi, spese non classificate oltre il 10 % (10 % esatto ammesso), E = 0; W ≤ 0 → 0 mesi, detto. Capitale necessario
= k · E; distanza = max(0, k · E − A fondo di emergenza).

**Posso permettermelo?** Snapshot ricalcolato su L' = L − x, A_r' = A_r − u (u ≤ min(x, A_r)), spesa x nel budget della
categoria. Una riserva destinata a una scadenza perde la copertura usata; la scadenza resta negli impegni.

Esempi numerici indipendenti (scritti a mano nei test): `engine/phase04/planning.test.js`.

## 4. Matrice dei requisiti

| Requisito del mandato | Implementazione | Test |
| --- | --- | --- |
| Baseline, branch, build e database isolati | `--phase04`, `wealth-os-p04-qa`, D89 | `app/p04.test.mjs` D64/D89 |
| M0 importi interi, formule deterministiche, replay, backup/restore, atomicità, idempotenza, D68/D87, isolamento, nessuna scrittura involontaria | `engine/phase04/*` | `commands.test.js`, `generative.test.js`, `qa/native.test.mjs` |
| M1 complessivo e categorie, proposte spiegate, rinnovo, ritmo, soglie, preventivo/consuntivo, storico, spese da riserve, Movimenti | `planning.js` budget, schermate Budget e Dettaglio | `planning.test.js` Smart Budget, P04-UI-1/2 |
| M1 coerenza con Home, Movimenti, Analisi, CSV; nessuna doppia somma | `spentOf` sulla stessa proiezione | P04-UI-1 (speso = Analisi), `planning.test.js` |
| M2 riserve, obiettivi, avanzamento, mancante, necessario, ritmo, data stimata, ritardo, fondo di emergenza | `reserves.js`, `goalProgress` | `planning.test.js`, P04-UI-1/3 |
| M2 parziali, rimborsi, storni, correzioni, chiusura, liquidità insufficiente, concorrenza | D92 | `commands.test.js`, `generative.test.js`, P04-N1 |
| M3 tre orizzonti, composizione, deficit, attendibilità, scoperto netto, carte, F-6, nessuna entrata futura | `safeToSpend`, `cards.js`, D93–D94 | `planning.test.js` (modello indipendente, 300 casi), P04-UI-1/3 |
| Autonomia libera/emergenza, da oggi e dopo 30 giorni, E, capitale, distanza, N/D | `autonomy`, D95 | `planning.test.js` |
| M4 confronto prima/dopo, ricalcolo, riserve libere/impegnate/collegate/insufficienti/obiettivi, nessuna scrittura | `simulate`, D96 | `planning.test.js`, P04-UI-2 (store identici) |
| Undici schermate, Piano nella barra, riga in Home | `app/src/p04/view.js`, R-01 | P04-UI-1/2/3, `docs/v5/screens/p04/` |
| Direzione grafica delle tavole (cifra centrale, grafico, barra di composizione, selettore del mese, copertina, anello, prima/dopo) | `view.js` componenti `pathChart`, `stackBar`, `monthNav`, `cover`, `ring`, D98 | P04-UI-1/2/3, tavola `P04-BOARD.png` |
| D99 · P04-I01 coperture cumulative di una spesa (23,10 € coperta due volte; 20 + 20 su 40 legittime; concorrenza, retry) | `coverage.js` `allocate`, `commands.js` `reserveUse` | `integrity.test.js`, P04-N2, P04-INT-UI-3, probe `p04/integrity-retest.mjs` |
| D99 · P04-I02 più riserve sulla stessa scadenza (50 + 50 su 60, L 90 → deficit 10, d = 0), grafico, M4 | `dueCoverage` in `safeToSpend`, `simulate` | `integrity.test.js`, `planning.test.js` (modello indipendente aggiornato a D99), P04-INT-UI-2 |
| D100 rimborso parziale/totale, storno del rimborso, storno e correzione della spesa, pagamenti parziali, capienza | `reserveLedger` + `allocate` | `integrity.test.js`, `commands.test.js` |
| D101 · P04-I03 ritmo con mese in corso dichiarato, differenze «Incompleto», stima di fine mese | `budgetStatus` `projection`, `source.js` | `integrity.test.js`, P04-INT-UI-1 |
| D102 autonomia dopo 30 giorni senza doppio conteggio | `autonomy` V30/V30n | `integrity.test.js` (caso di riferimento e modello), P04-INT-UI-2 |
| Compatibilità: replay, backup/restore, libri QA 21c92f4 (D83) | `guardP04` in `index.js` | `integrity.test.js` (fixture `p04-double-coverage-21c92f4.json`) |
| Collaudo integrato su iPhone | `P04-IPHONE-TEST.md` (I-01–I-20) | NOT RUN (dispositivo fisico) |
| Home, Conti, Quick Entry preservati | nessuna modifica a quelle schermate (solo una riga nel blocco collegamenti della build QA) | `visual.test.mjs` (pixel), `conti.test.mjs` |

## 5. Evidenze locali (sul candidato consegnato, baseline `5f312c9`)

- Motore: suite Phase 01–03 (incluse FT/FC della baseline) 282 PASS; Phase 04 15 PASS (`commands.test.js` 4,
  `planning.test.js` 10 con 300 casi contro il modello a forza bruta e le proprietà della traiettoria, `generative.test.js`
  30 sequenze × 30 passi); integrazione e conti 93 PASS; `npm test` 66 PASS.
- IndexedDB nativo (Chromium): Phase 03 e P04-N1, 10 PASS.
- Browser (Chromium, viewport iPhone): `app/p04.test.mjs` 4 PASS; suite app Phase 01–03 (bundle, experience, QA package,
  QA Center, Conti, visual pixel, unified, design, history, Radar, M5, FG, FD, SH, FC) tutte PASS.
- Isolamento: build normale senza marcatori Phase 03/04 (grep 0); produzione V4.2 (radice `index.html`, `js/`, `css/`,
  `sw.js`, manifest) non toccata dal delta.
- Sicurezza: PASS (543 file tracciati, 0 eccezioni).
- Schermate reali: `docs/v5/screens/p04/`; tavola riepilogativa `docs/v5/screens/p04/P04-BOARD.png`.
- Collaudo su iPhone: istruzioni `P04-IPHONE-TEST.md`.

Targeted Financial Integrity Closure (baseline `21c92f4`): evidenze in `docs/v5/evidence/p04-integrity/` (baseline FAIL /
candidato PASS) e `P04-INTEGRITY-CLOSURE.md`.

## 6. NOT RUN e rischi residui

- Safari, iPhone fisico, VoiceOver: NOT RUN (procedura pronta in `P04-IPHONE-TEST.md`).
- Misura delle prestazioni a 10.000 movimenti: NOT RUN in questo ciclo (EB-23).
- La simulazione assume il pagamento dalla liquidità di oggi; con una carta di credito l'effetto su S è lo stesso, non la
  data (EB-26).
- Il ritmo degli obiettivi usa la data di collegamento degli usi (un rimborso successivo è attribuito a quella data, EB-25).
