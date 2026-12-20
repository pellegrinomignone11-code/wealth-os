# Phase 05 · Patrimonio & Wealth Intelligence — decisioni

Baseline autorizzata `a0589284cef70a653302414588a5b219505184b5`, Draft PR #24 Phase 04. Branch dedicato `claude/phase05`
e Draft PR verso `claude/phase04`. Il delta D101 (`d42eb55…`, e l'head remoto successivo `2bd8254…` osservato il 20/12)
**non è integrato**: non ha retest indipendente né autorizzazione. Nessun input di Patrimonio e nessuna simulazione
usano la stima D101.

## Decisioni del Product Owner (approvate)

| ID | Regola | Dove |
|---|---|---|
| D103 | Quarto accesso comune a Piano e Patrimonio, selettore interno persistente, cinque posti nella barra | `main.js`, `p05/controller.js` (`wealthMode`), `p05/view.js` (`switcher`) |
| D104 | Patrimonio netto dai dati effettivi, perimetro esplicito, nessuna duplicazione | `engine/phase05/wealth.js` `classify` |
| D105 | Portafoglio manuale: acquisti, vendite, costo medio per broker e strumento, proventi, costi, allocazione, target | `positions.js`, `commands.js` |
| D106 | Beni, quote di proprietà, passività collegate con identità unica; leasing non posseduto escluso | `commands.js` `asset`, `financing` |
| D107 | Finanziamenti: capitale effettivo, interessi, costi, tassi variabili e cap, rate, estinzioni | `commands.js`, `amortization.js` |
| D108 | Simulazioni in memoria, ipotesi esplicite, nessun automatismo | `simulate.js` |
| D109 | Metriche spiegabili, N/D senza dati, nessun punteggio opaco | `read.js` `indicators`, viste 24–25 |

## Specificazioni operative adottate con il mandato (D110–D119)

Tutte applicate come scritte nella Master Specification. Applicazione:

| ID | Applicazione |
|---|---|
| D110 | Storico per data economica dal ledger (`balancesAt`); stato del punto dall'ultima osservazione nota a quella data; nessun prezzo futuro (`FUTURE_EVENT`); nessuna valutazione retrodatata nella catena di una posizione (`POSITION_OUT_OF_ORDER`) |
| D111 | Latente, realizzato lordo/netto, proventi lordi e ritenute, commissioni, imposte separati; costo medio per broker+strumento |
| D112 | Stati aggiornato / stimato / obsoleto / N/D; strumenti 7 giorni, beni 12 mesi (`P05_THRESHOLDS`) |
| D113 | Rata: capitale = rimborso del debito; interessi e costi = costi economici; uscita di cassa intera nel Piano e nel Radar |
| D114 | Scadenze dei finanziamenti con chiave unica `financingId + dueKey`, nel Piano e nel Radar una sola volta; comandi atomici |
| D115 | Bridge riconciliato per costruzione: ogni registrazione non patrimoniale in una sola voce; somma = variazione del PN |
| D116 | Scenari con stesso capitale, orizzonte, rata e arrotondamento; nessuna raccomandazione |
| D117 | Un conto del ledger ↔ una identità Phase 05 (`p5-account`); mapping esplicito delle posizioni legacy |
| D118 | Build, database (`wealth-os-p05-qa`), cache e percorso (`wealth-os/app-p05-qa/`) isolati; D101 escluso |
| D119 | Composizione Signature delle nuove viste; Home, Conti e Quick Entry invariati |

## Scelte implementative dichiarate (D120–D130)

| ID | Scelta | Motivo / invariante |
|---|---|---|
| D120 | Estensione `PHASE05` sopra Phase 04, capacità additiva `p05-wealth`; stessi store e versioni; build `--phase05` | Una build Phase 04 o precedente rifiuta un libro Phase 05 con `BACKUP_FROM_NEWER_RELEASE` prima dello staging |
| D121 | Posizioni, beni e finanziamenti sono **conti del ledger canonico**; i record Phase 05 (store `records`) dicono solo che cosa sono e conservano quantità, quote, condizioni e operazioni | Nessun secondo ledger. Il PN di Patrimonio è una classificazione dei saldi: coincide con il PN di Home (verificato da test) |
| D122 | Valore di mercato come **sovrapposizione D10** registrata con un evento `valuation` alla conferma dell'osservazione (anteprima della variazione, controllata di nuovo nella transazione) | Il ledger resta la fonte del PN; costo e rivalutazione restano separati nei record |
| D123 | Vendita: costo e rivalutazione rilasciati pro quota (l'ultima unità prende il residuo esatto); realizzato lordo = incasso − costo rilasciato, su conto «Plusvalenze/Minusvalenze realizzate»; la rivalutazione rilasciata esce dal patrimonio di rivalutazione; commissioni e imposte una volta | Risultato cumulato D10: 225 € e 223 € nei casi di controllo |
| D124 | Bene = posizione con quantità = quota posseduta (scala 8) e prezzo = valore del bene intero; il conto contiene la quota personale. Il debito attribuito a un bene è una **quota esplicita del residuo imputabile** del finanziamento (somma ≤ 100%); ignota → equity N/D | Un debito non si somma due volte; l'equity segue il residuo reale |
| D125 | Le rate dei finanziamenti hanno un **proprio calendario** (scadenze dalle condizioni) invece di una ricorrenza Phase 03 | Il regolamento D77 (`economicGross`) conta solo le righe di spesa: una rata con capitale risulterebbe pagata in parte. Contratto certificato non modificato; adeguamento in mandato C4 |
| D126 | Conti strutturali (plusvalenze, minusvalenze, proventi, imposte, interessi, costi dei finanziamenti) aperti vuoti da `wealth.setup`, una volta | Ogni conferma economica resta un solo comando con al più un nuovo conto (posizione, bene o debito) |
| D127 | Debito esistente prima del libro: apertura del residuo imputabile contro patrimonio iniziale. Leasing senza passività: canoni come spese e impegni; riscatto facoltativo informativo | Nessuna erogazione fittizia; il leasing non è un debito certo né un bene |
| D128 | Pagamento già registrato con quota capitale ignota: «in verifica» (`wealth.verify`): la scadenza risulta pagata in cassa, il debito non scende | Nessuno split inventato, nessuna seconda uscita (P05-D06) |
| D129 | Indicatori: tasso di risparmio e servizio del debito sugli ultimi 3 mesi completi coperti dal libro, esclusi i risultati degli investimenti; leasing indicato a parte | Denominatori dichiarati, N/D senza copertura |
| D130 | Etichetta del quarto posto = selezione corrente («Piano» o «Patrimonio»), preferenza UI in `localStorage`, mai economica | D103 |

## Estensione del Core C1–C5 (direttiva del PO del 20/12/2026)

Le voci prima «non disponibili» sono attive. Dettaglio dei file protetti e delle regressioni: `P05-CORE-CHANGES.md`.

| Voce | Effetto oggi | Capacità |
|---|---|---|
| C1 · Erogazione di un nuovo finanziamento | Cassa + ricevuto, debito + capitale, costi iniziali come spesa; PN −costi; annullamento senza rate | `p05-disbursement` |
| C2 · Allineamento di una spesa in rata ripartita | «Ripartisci»: stessa data, stessa uscita; debito −capitale; speso = interessi + costi | `p05-align` |
| C3 · Correzione di operazioni di investimento | Applicata: catena ricalcolata, eventi cambiati compensati alle loro date, originali conservati | `p05-correct` |
| C4 · Finanziamento ↔ ricorrenza Radar | Collegamento esplicito; dalla data scelta le rate pagano le scadenze della ricorrenza (D77, regola C4 per decisione); un solo impegno | `p05-bind` |
| C5 · Scomposizione di un aggregato legacy | Riclassificazione tra attività non monetarie; PN e liquidità invariati; costo N/D salvo indicazione | `p05-split` |

D125 resta la regola per i finanziamenti **non** collegati (calendario proprio). D128 resta valida: un pagamento «in
verifica» ora si può ripartire (C2).

Nel pacchetto QA Phase 05 il libro demo nasce da un libro Foundation con un aggregato «Investimenti (saldo storico)» di
5.000 €, promosso al dataset accounts (`stagePromotion`): l'unico modo reale in cui un aggregato legacy esiste, ed è
necessario per provare C5 sullo schermo. Solo build `--phase05`; Foundation, Phase 03 e Phase 04 invariate.
