# Phase 05 · Final Targeted Financial Closure (F05-01 … F05-04)

Mandato del PO del 21/12/2026 sulla certificazione indipendente di Codex (`3202dee`, chiusura funzionale NO-GO).
Intervento unico, limitato ai quattro finding. Branch `claude/phase05`, Draft PR #25. Base
`3202dee5a2fc48512ee32093419f8e8f258f7232`. Motore protetto **non modificato**; D101 non toccato; `codex/phase06` non toccato.

## Matrice sintetica

| Finding | Correzione | Prima (3202dee) | Dopo (candidato) | Test |
|---|---|---|---|---|
| F05-01 · P1 · collegamento Radar | (a) `wealth.bind` rifiuta una ricorrenza incompatibile con `FINANCING_BIND_MISMATCH`: frequenza diversa, importo diverso dalla rata in vigore spese incluse, fine prima dell'ultima rata. Nessuna scrittura. (b) Dopo un collegamento valido, una modifica successiva di uno dei due piani non nasconde nulla. Per ogni rata collegata il modello (`read.js`) conserva come impegno del finanziamento la parte che il Radar non mostra: contratto − pagato − importo ancora aperto nel Radar nel periodo della rata. Nessun doppio conteggio. | Rata 257,45 € collegata a 100 €: Disponibilità libera mostra 100 €. Due rate da 420 € e una ricorrenza da 100 €: il calendario espone 100 €. | 257,45 € / 100 €: collegamento rifiutato, entrambi gli impegni restano. Due rate da 420 € / 100 €: rifiutato. Ricorrenza abbassata a 100 € dopo il collegamento: per ogni rata 320 € del finanziamento + 100 € nel Radar = 420 €. Pagamento in ritardo, parziale (370 € ancora dovuti), anticipato (320 €) e storno (420 €) verificati. | `F05-01 · an incompatible recurrence…`, `F05-01 · a later change…`, `P05-U05` (importo da collegare 258,95 €), sonda browser `c4-browser-f05` |
| F05-02 · P1 · estinzione | Le rate non pagate non chiedono mai più di quanto il debito effettivo richiede ancora secondo il piano dichiarato. A saldo zero non resta alcuna rata futura. Dopo un rimborso parziale la coda è ridotta (`expected` limitato, importo contrattuale conservato in `contractual`) o marcata `extinguished`. Lo storico resta; lo storno del rimborso ripristina le rate. L'estinzione anticipata di un finanziamento **collegato** è rifiutata (`FINANCING_BOUND_PAYOFF`) finché la ricorrenza del Radar prosegue oltre la data: la persona ne imposta prima la fine nel Radar. Nessuna rata fittizia né nel finanziamento né nel Radar. | Debito 0 €, rata da 100 € negli impegni. | Debito 0 €, nessuna rata in Radar, Piano e Disponibilità libera (anche dopo ricarica). Storno: quattro rate da 250 € di nuovo. Rimborso parziale di 600 €: 250 € e 150 €, le ultime due estinte. | `F05-02 · full payoff…`, `F05-02 · a bound financing…`, sonda browser `payoff-browser` |
| F05-03 · P2 · simulazione trimestrale | `compareStrategies`: ogni rata cade nel mese della sua data (mese k dell'orizzonte = k-esimo mese dal mese della prima rata), non nella riga k del piano. Budget e calendario identici fra strategie. | Debito atteso 750 €, osservato 500 €. | 750 € (luglio–agosto), 500 € (luglio–ottobre); piano mensile invariato. | `F05-03 · simulation…`, sonda `M5` |
| F05-04 · P2 · maxi-rata | `schedule`: con una maxi-rata certa il numero di rate è quello del contratto anche con rata fissata; la maxi-rata cade sull'n-esima. Il forecast del finanziamento (`dues`) include la maxi-rata nell'ultima scadenza. | 200 × 5, l'ultima a novembre. | 200, 200, 200, 400 € (luglio–ottobre); trimestrale: luglio, ottobre, gennaio, aprile; forecast = piano. | `F05-04 · balloon…`, sonda `M4 maxi-rata` |

## File modificati

| File | Modifica | Livello |
|---|---|---|
| `engine/phase05/read.js` | `readRows` legge lo stato del Radar nella stessa transazione; copertura delle rate collegate; limite delle rate non pagate al debito effettivo; maxi-rata nell'ultima scadenza | Phase 05 |
| `engine/phase05/commands.js` | `wealth.bind`: compatibilità (`FINANCING_BIND_MISMATCH`); `wealth.prepay`: `FINANCING_BOUND_PAYOFF` | Phase 05 |
| `engine/phase05/amortization.js` | Maxi-rata alla scadenza contrattuale | Phase 05 |
| `engine/phase05/simulate.js` | Rate per data nella simulazione | Phase 05 |
| `engine/phase03/read.js` | **Additivo**: `radarIn(tx, bookId)` e `RADAR_STORES`; `readRadar` lo usa nella propria transazione (stesso risultato) | Phase 03 certificata |
| `app/src/p05/{controller,view}.js` | Messaggi dei due rifiuti; importo da collegare (spese incluse) e regola nella vista «Collega al Radar»; stato «Estinta»; dettaglio delle rate ridotte o coperte in parte; costi per rata precompilati nel pagamento (svuotati per il rimborso extra) | App Phase 05 |
| `app/dist/index.html` | Ricostruita (`engine/phase03/read.js` è nella build normale) | Build |
| `engine/phase05/core.test.js`, `app/p05.core.test.mjs` | 6 test F05; P05-U05 collega una ricorrenza di 258,95 € (rata + spese) | Test |

Motore protetto (`engine/domain`, `engine/application`, `engine/persistence`, `engine/accounts/{commands,domain,schema}.js`,
`engine/versions.js`), schema IndexedDB, formato del backup e capacità: **invariati**. Nessun nuovo tipo di evento o record.

## Prima e dopo (sonde di Codex)

| Sonda | 3202dee | Candidato |
|---|---|---|
| `independent.mjs` (Node) | 2 PASS, 4 FAIL (C4, estinzione, trimestrale, maxi-rata) | 5 PASS; **C4 termina con `FINANCING_BIND_MISMATCH`**: il collegamento incompatibile della sonda ora è rifiutato (esito ammesso dal mandato). Lo stesso scenario, raggiunto con una modifica successiva della ricorrenza, è coperto dal test `F05-01 · a later change…` (84.000 cent esatti) |
| `payoff-browser.mjs` (ZIP) | FAIL (rata da 100 € dopo l'estinzione) | PASS |
| `c4-browser.mjs` (ZIP) | FAIL (100 € al posto di 257,45 €) | Si ferma al collegamento: la pagina mostra «La ricorrenza non corrisponde alla rata…» |
| `c4-browser-f05.mjs` (stesso scenario, attende il rifiuto) | FAIL | PASS: impegni prima = dopo (finanziamento 1, ricorrenza 1) |
| 6 test F05 di `core.test.js` | 6 FAIL | 6 PASS |

## Rischi residui

- **P3** Una rata collegata la cui ricorrenza, dopo una modifica, non ha più una scadenza nel periodo resta un impegno
  visibile, ma non si paga come rata collegata (il pagamento passa dalla scadenza del Radar). Si registra come rimborso
  extra, oppure si ripristina la ricorrenza.
- **P3** Con interessi, il limite delle rate usa il piano dichiarato (§ 8.2). Se le condizioni registrate differiscono dal
  contratto reale, l'ultima rata può risultare ridotta di qualche centesimo; l'importo contrattuale resta visibile.
- **P3** Una ricorrenza collegata senza fine prosegue nel Radar dopo l'ultima rata naturale del contratto: è il piano della
  persona (comportamento preesistente). L'estinzione anticipata invece richiede di chiuderla prima.
- Le scelte di implementazione (rifiuto del collegamento incompatibile, rifiuto dell'estinzione di un finanziamento
  collegato con ricorrenza attiva, periodo di copertura [data rata, rata successiva), limite al piano dichiarato) sono da
  verificare da Codex; nessuna nuova decisione D<n> è stata inventata.

## NOT RUN

iPhone fisico, Safari, VoiceOver. Nessuna campagna di certificazione generale né test generativi delle Phase 01–05 oltre
alla CI prevista. Nessuna nuova tavola grafica (nessuna schermata nuova; le schermate esistenti non sono state rigenerate).
