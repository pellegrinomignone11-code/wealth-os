# Phase 05 · Unified Financial Obligations Closure (F05-01a/b/c, F05-02a, F05-03a)

Direttiva del PO del 22/12/2026 sul retest di Codex di `f00b40a` (*Phase-05-Final-Targeted-Closure.md*, NO-GO).
Branch `claude/phase05`, Draft PR #25, base `f00b40af4ec7c1402b3671b327543abf723691f4`.

Fuori perimetro e non toccati: motore protetto, D101 e `codex/phase06`.
Nessun merge, deploy o release. Il candidato **non è autocertificato**: lo stato dei finding resta aperto finché Codex
non lo verifica sul commit consegnato.

Principio applicato:

> «Un'obbligazione economica deve comparire una sola volta, alla sua data effettiva, per il suo importo residuo
> effettivo. Il collegamento tra un finanziamento e una ricorrenza Radar non costituisce pagamento, estinzione o modifica
> delle condizioni contrattuali.»

## 1. Causa strutturale

In `f00b40a` lo stesso fatto (la rata di un finanziamento collegato) era deciso in tre punti indipendenti, con regole
diverse.

| Punto | Regola in `f00b40a` | Difetto osservato |
|---|---|---|
| Lettura del Radar (Phase 03, `calendar`/`dueBook`) | Ignorava il collegamento: generava ogni scadenza della ricorrenza, anche in altre date, con un'altra cadenza o dopo l'estinzione | F05-01b, F05-02a |
| Modello del finanziamento (`read.js`, `coverage`) | Assegnava le scadenze del Radar alle rate **per periodo**: il Radar «copriva» la rata se aveva una scadenza nel mese della rata | F05-01a, F05-01b |
| Comando `wealth.bind` | Applicava la nuova verifica di compatibilità anche nel **replay** | F05-01c (un backup valido diventava irripristinabile) |
| Simulazione (`simulate.js`) | Prendeva come origine implicita la prima rata | F05-03a |

Le regole non coincidevano. Così la stessa rata poteva sparire, oppure essere contata due volte (nel Radar e nel
finanziamento, oppure per ogni scadenza settimanale).

## 2. Soluzione: un solo modello di riconciliazione

Nuovo modulo `engine/phase05/obligations.js`: funzioni pure, nessuno storage, nessun clock. Lo usano tutti i consumatori:

- il modello di Patrimonio (`read.js`);
- lo stato del Radar letto da Radar, Piano, Disponibilità libera, Autonomia e calendario;
- i comandi (`wealth.bind`, `wealth.installment`);
- le simulazioni, tramite `loanInput`.

### 2.1 Elementi del modello

| Elemento | Definizione |
|---|---|
| **Identità dell'obbligazione** | Finanziamento + data contrattuale della rata (calendario dei `p5-terms`: `firstDue`, frequenza, `n`) |
| **Data contrattuale** | Quella del contratto. Il collegamento non la sposta mai |
| **Importo e costi** | Rata in vigore alla data + spese per rata + maxi-rata sull'n-esima (F05-04 invariato) |
| **Pagato** | Rate registrate della scadenza, senza quelle stornate o riallineate (C2) |
| **Residuo** | Contratto − pagato, limitato al debito effettivo (F05-02 invariato) |
| **Stato di estinzione** | Le rate che il debito effettivo non richiede più sono `extinguished`: non sono obbligazioni, restano nello storico |
| **Inizio e fine del collegamento** | `binding.from`. `wealth.unbind` lo chiude e lo conserva in `unbound` con la data di fine |

### 2.2 Regola di rappresentazione

A partire da `binding.from`, il Radar **rappresenta** una rata solo se valgono insieme queste tre condizioni.
Mai per mese o periodo.

1. La ricorrenza ha una scadenza nella **stessa data**, secondo la versione del piano in vigore quel giorno (D86).
2. L'obbligazione è la **stessa** (importo della rata residua al contratto).
3. I **pagamenti** sono gli stessi: i movimenti della decisione del Radar coincidono con le rate registrate, storni
   esclusi.

| Caso | Dove compare | Trattamento |
|---|---|---|
| Rata rappresentata | Una volta, nel Radar | Il residuo del Radar è il residuo della rata. Si paga tramite la decisione D77 della scadenza (regola C4) |
| Ogni altra rata dovuta | Una volta, nel finanziamento (`open`), alla data contrattuale, per il residuo | Ha il motivo del conflitto: `missing`, `amount` o `payments`. Resta **regolarizzabile**: si paga sul finanziamento, senza decisione del Radar |
| Ogni altra scadenza non chiusa della ricorrenza collegata (altro giorno, altra cadenza, dopo l'estinzione) | **Trattenuta**: il Radar non la conta | Non è cancellata. Il modello la elenca in `conflicts.withheld` e la persona la **riallinea** (la riconciliazione segue il piano, senza comandi) oppure **scollega** (`wealth.unbind`) |

### 2.3 Applicazione allo stato del Radar

`phase03/read.js` accetta *overlay* registrati da una fase successiva. Phase 05 registra
`representationOverlay`, che aggiunge alla ricorrenza collegata `represented = { financingId, from, keep }`.
`phase03/dues.js` (`dueBook`, `aggregatedPage`) trattiene le scadenze non chiuse da `from` in poi che non sono in `keep`.

- Le build Phase 03 e Phase 04 non registrano overlay: la lettura è identica.
- Il piano memorizzato non è mai modificato.
- La pagina Radar toglie `represented` prima di salvare un cambio di stato (`app/src/m34/controller.js`).

### 2.4 Comandi

| Comando | Comportamento |
|---|---|
| `wealth.bind` | Comando live: la ricorrenza deve avere una scadenza a ogni data di rata da `from`, per lo stesso importo, e nessuna scadenza in altre date fino all'ultima rata. Fa eccezione la rata finale ridotta (maxi-rata o adeguamento al debito effettivo): resta del finanziamento. Altrimenti `FINANCING_BIND_MISMATCH`, senza scritture |
| `wealth.bind` in **replay** (F05-01c) | Il collegamento registrato in precedenza è accettato com'era. La regola è versionata per contesto di esecuzione, senza campi nuovi nel comando né nel record. La protezione D83 non cambia: il replay deve ancora produrre lo stesso risultato memorizzato |
| `wealth.installment` | L'occorrenza D77 è richiesta **solo** per una rata rappresentata e vietata per le altre (`INSTALLMENT_INVALID`). Nel replay è accettata anche la regola C4 precedente: tutte le rate da `from` tramite il Radar. Una rata collegata pagata sul solo finanziamento aggiunge la capacità `p05-obligations` |
| `wealth.unbind` (nuovo) | Chiude il collegamento (`FINANCING_NOT_BOUND` se assente). Nessuna modifica a decisioni, rate, giornale o claim. La ricorrenza resta riservata a quel finanziamento, perché i claim non si cancellano: per ricollegare si sceglie un altro piano, oppure si riallinea il piano mentre è collegato |
| `wealth.prepay` | Invariato. L'estinzione anticipata di un finanziamento collegato resta rifiutata mentre il piano prosegue (`FINANCING_BOUND_PAYOFF`). Il rimborso parziale riduce o estingue le ultime rate e la loro scadenza del Radar è trattenuta |

### 2.5 Simulazioni (F05-03a)

`compareStrategies` ha un'origine esplicita `asOf`, la data di valutazione. `loanInput` la porta da `f.asOf`, cioè il
`today` del modello, e la vista Simulazioni la passa esplicitamente.

- Il mese k dell'orizzonte è `(asOf + k mesi, asOf + k+1 mesi]`.
- Il mese 0 comprende anche le rate già scadute e non pagate.
- Budget, rate, rendimenti e commissioni usano gli stessi H mesi.
- Senza origine e con rate da simulare il risultato è `nd: 'ORIGIN_MISSING'`, mai la prima rata.

### 2.6 Capacità e formato

- È stata aggiunta in coda (D66) la capacità `p05-obligations`, usata da `wealth.unbind` e dal pagamento di una rata
  collegata sul solo finanziamento. Una build precedente rifiuta il libro prima di qualsiasi staging
  (`BACKUP_FROM_NEWER_RELEASE`) invece di fallire nel replay.
- Nessun nuovo tipo di evento.
- Schema IndexedDB e formato del backup invariati.
- `RADAR_STORES` legge anche `balances` (sola lettura).

## 3. Matrice dei finding

| Finding | Prima (`f00b40a`) | Dopo (candidato) | Test e sonde |
|---|---|---|---|
| **F05-01a** · P1 · date disallineate | Rata di 258,95 € del 15/1, ricorrenza del 26/1, previsione al 18/1: l'impegno spariva (copertura per periodo). Sonda 29/7: 0 € entro 34 giorni | Nuovo collegamento incompatibile rifiutato senza scritture. Un collegamento esistente il cui piano passa al 29 mantiene la rata il 1/7: orizzonti prima (0), fra le due date (250 €), dopo entrambe (250 €), intero (1.000 €). Conflitto `missing` e scadenze del 29 trattenute ed elencate. Riallineamento: nessun conflitto | `obligations.test.js` F05-01a (2 test), sonda `ADAPTED F05-01a` |
| **F05-01b** · P1 · cambio di cadenza | 4 × 250 €, piano poi settimanale fino al 15/7: 1.500 € | 1.000 €: 1/7 del Radar, 1/8, 1/9 e 1/10 del finanziamento. Scadenze del 8/7 e 15/7 trattenute ed elencate. Rata di agosto pagata sul finanziamento (tramite il Radar: `INSTALLMENT_INVALID`). Cambi di importo, sospensione e fine: totale sempre uguale al contratto. Scollegamento e restore: stesso risultato | `obligations.test.js` F05-01b, `core.test.js` «a later change… realign and unbind», sonda Codex «modifica di frequenza» PASS, `P05-U05` (UI) |
| **F05-01c** · P2 · replay | Backup `3202dee` (rata 420 €, promemoria 100 €): `FINANCING_BIND_MISMATCH` all'anteprima del ripristino (memoria e IndexedDB) | Ripristino, riapertura, replay (`verify`) e nuovo ripristino riusciti. Collegamento conservato com'era registrato. Promemoria di 100 € del 11/6 trattenuto ed elencato (nessuna previsione falsa). Rate da 420 € alle loro date. Letture senza scritture. Riallineamento e scollegamento scritti e riproducibili. D83 invariata | `obligations.test.js` F05-01c (memoria), `P05-N3` (IndexedDB nativo), sonde Codex «restore di un backup…» e `legacy-native.mjs` PASS |
| **F05-02a** · P1 · estinzione naturale | 4 × 250 € pagate, ricorrenza senza fine: 250 € previsti a novembre e dicembre | Debito 0, nessuna rata in nessun consumatore, storico `paid` intatto. Prosecuzione del piano segnalata (`afterContract`). Storno dell'ultima rata: 250 € di nuovo il 1/10, una volta. Rimborso parziale: 250 + 250 + 200, ultima rata estinta e scadenza trattenuta; scadute non pagate conservate. Restore: identico | `obligations.test.js` F05-02a (2 test), sonde Codex «ultima rata naturale» e «percorso alternativo» PASS |
| **F05-03a** · P2 · origine implicita | Valutazione 10/6, prima rata trimestrale 1/9, 2 mesi: 750 € | 1.000 € al 10/8 (anche mix 900 €, stessa origine). Confini: rata al 10/8 dentro, all'11/8 fuori; rata scaduta nel primo mese. Piani mensile, trimestrale, annuale e con maxi-rata su 12 mesi | `obligations.test.js` F05-03a, `core.test.js` F05-03, `model.test.js` S01, sonda Codex «orizzonte da giugno» PASS, sonda `ADAPTED M5` |
| **F05-04** · maxi-rata | FIXED | Invariato: 200, 200, 200, 400 (anche trimestrale, piano = forecast) | `core.test.js` F05-04, sonda Codex F05-04 PASS |

### 3.1 Oracolo indipendente

Il test `F05 oracle` in `engine/phase05/obligations.test.js` usa un oracolo senza import di formule di produzione: ha
aritmetica civile, calendari e regola propri.

**Combinazioni deterministiche** (LCG, 70 casi):

| Variabile | Valori |
|---|---|
| Data di valutazione | 3 date |
| Prima rata | 3 date, incluso il fine mese 30/6 |
| Cadenza | Mensile, trimestrale |
| Numero di rate | 3–5 |
| Importi | 100–290 € |
| Maxi-rata | Sì, no |
| Rimborso parziale anticipato | Sì, no |
| Modifiche del piano | Nessuna, importo, settimanale, spostamento di 3 giorni, sospensione, fine, `until` |
| Pagamenti | Pieni o a metà, per il percorso atteso dall'oracolo (Radar se rappresentata, altrimenti finanziamento) |
| Dopo i pagamenti | Riallineamento, storno, scollegamento |

**Verifiche** per 3 orizzonti (prima, dentro, dopo il piano), data per data:

- nessuna omissione;
- nessuna duplicazione;
- nessun impegno fittizio;
- letture senza scritture;
- identità dopo il restore (un caso su cinque).

**Mutazioni** che lo fanno fallire:

| Mutazione | Test falliti |
|---|---|
| Disattivare la trattenuta delle scadenze non rappresentate | 6 su 8 |
| Togliere il confronto dei pagamenti | Oracolo |

Radar, Piano, Disponibilità libera e Autonomia leggono lo stesso stato: calendario del Radar con rappresentazione più
`open` del finanziamento. Le simulazioni leggono `loanInput` dallo stesso modello.

## 4. Sonde di Codex: prima/dopo

Log completi in `deliver3/logs/{before,after}` nello ZIP di evidenza.

| Sonda | `f00b40a` | Candidato |
|---|---|---|
| `additional.mjs` (8) | 3 PASS, 5 FAIL | 6 PASS, 2 FAIL per scelta di progetto (sotto) |
| `independent.mjs` (6) | 6 PASS | 5 PASS, 1 FAIL per scelta di progetto (M5, sotto) |
| `adapted.mjs` (3, varianti di questa consegna) | 0 PASS, 3 FAIL | 3 PASS |
| `legacy-native.mjs` (IndexedDB nativo) | FAIL `FINANCING_BIND_MISMATCH` (anteprima) | PASS |
| `obligations.test.js` (8) | 0 PASS, 8 FAIL | 8 PASS |

Le tre sonde originali che restano FAIL e la loro variante:

1. **«un collegamento nominalmente valido…»** collega una ricorrenza del 29/7 a rate del 1/7. La direttiva consente
   il rifiuto («Un nuovo binding incompatibile può essere rifiutato, purché il libro non venga mutato»): il candidato
   rifiuta. La variante verifica il rifiuto senza scritture e lo stesso scenario su un collegamento esistente poi
   spostato al 29: 0 / 250 / 250 / 1.000 € sugli orizzonti di 20, 34, 51 e 145 giorni.
2. **«il wrapper readRadar preserva la stessa lettura…»** confronta `readRadar` con la lettura di `3202dee` su un libro
   con collegamento. Il candidato aggiunge di proposito `represented` alla ricorrenza collegata. La variante verifica
   l'identità esatta senza collegamento e l'identità di tutto il resto con collegamento, cioè la differenza è solo
   `represented`.
3. **M5** chiama `compareStrategies` senza data di valutazione. La direttiva vieta la prima rata come origine
   implicita: il candidato risponde `ORIGIN_MISSING`. La variante con origine esplicita (1/7 oppure 10/6) dà 750 €;
   il caso obbligatorio della direttiva (10/6, prima rata 1/9) è nella sonda «orizzonte da giugno», PASS.

## 5. File modificati

| File | Modifica | Livello |
|---|---|---|
| `engine/phase05/obligations.js` (nuovo) | Modello unico: identità, residuo, estinzione, rappresentazione, conflitti; overlay del Radar | Phase 05 |
| `engine/phase05/read.js` | Il modello usa `obligations.js`. `coverage` per periodo rimossa. `conflicts` (rate e scadenze trattenute), `asOf`; `loanInput` porta `asOf` | Phase 05 |
| `engine/phase05/commands.js` | `wealth.bind` live con identità per data e replay storico accettato; `wealth.installment` col percorso secondo la rappresentazione; `wealth.unbind` | Phase 05 |
| `engine/phase05/schema.js` | Capacità `p05-obligations` in coda | Phase 05 |
| `engine/phase05/simulate.js` | Origine esplicita `asOf` comune a tutte le strategie | Phase 05 |
| `engine/phase03/read.js` | **Additivo**: registro di overlay (vuoto nelle build Phase 03 e 04); `RADAR_STORES` + `balances` | Phase 03 certificata |
| `engine/phase03/dues.js` | **Additivo**: `dueBook` e `aggregatedPage` rispettano `represented` se presente; senza, comportamento identico | Phase 03 certificata |
| `app/src/p05/{controller,view}.js` | Sezione «Collegamento da riallineare» con scadenze trattenute e «Scollega dal Radar»; «Rate del finanziamento» anche con collegamento; pagamento: scadenze del Radar e rate del finanziamento nella stessa scelta; `asOf` alle simulazioni; messaggi | App Phase 05 |
| `app/src/m34/controller.js` | Il cambio di stato di una ricorrenza non salva `represented` | App Phase 03 |
| `app/dist/index.html` | Ricostruita (`phase03/{read,dues}.js` sono nella build normale) | Build |
| `.github/workflows/foundation.yml` | `engine/phase05/obligations.test.js` nella suite «Motore V5» | CI |
| Test | `engine/phase05/obligations.test.js` (8); fixture `engine/phase05/fixtures/f05-legacy-binding-backup.json` (sintetica, esportata da `3202dee`, identica a quella di Codex: SHA-256 `58c2b766…4438`); `core.test.js` (2 test riscritti sulla nuova semantica); `model.test.js` (origine); `qa/native.test.mjs` P05-N3; `app/p05.core.test.mjs` P05-U05 esteso | Test |

Motore protetto (`engine/domain`, `engine/application`, `engine/persistence`,
`engine/accounts/{commands,domain,schema}.js`, `engine/versions.js`): **invariato**.

## 6. Limiti residui

1. **Ricollegare la stessa ricorrenza.** Dopo `wealth.unbind` non è possibile, perché il claim `p5-bind` non si
   cancella. Il riallineamento del piano non richiede comandi; per un nuovo collegamento serve un'altra ricorrenza.
2. **Rifiuto dell'estinzione anticipata.** `FINANCING_BOUND_PAYOFF` resta attivo mentre il piano prosegue: regola
   invariata dalla consegna precedente, non riscritta. Con il nuovo modello l'estinzione sarebbe comunque coerente
   (scadenze trattenute).
3. *(Chiuso in `docs/v5/P05-F05-TWO-FINDING-CLOSURE.md`: il pagato è ora il netto dei rimborsi.)* **Uguaglianza dei pagamenti.** È confrontata sugli identificativi dei movimenti, storni esclusi. Un rimborso parziale
   (`refund-total`) di una rata pagata tramite il Radar riduce la copertura del Radar ma non il pagato del
   finanziamento. Caso non coperto da test.
4. **Scadenze trattenute dopo l'ultima rata.** Sono elencate solo fino a 92 giorni oltre il maggiore fra oggi e
   l'ultima rata (`afterContract`).
5. **Rata finale ridotta.** Con un debito effettivo inferiore al contratto resta del finanziamento (conflitto
   `amount`), anche quando il piano non cambia.
6. **Overlay registrato all'import di `obligations.js`.** Avviene con `phase05/index.js` o `read.js`. Un consumatore che
   leggesse il Radar di un libro Phase 05 senza caricare Phase 05 vedrebbe il piano senza rappresentazione. Nessun caso
   nell'app: la build Phase 05 li carica sempre.

## 7. NOT RUN

- iPhone fisico, Safari (WebKit), VoiceOver, installazione PWA.
- Sonde browser di Codex: risultati nello ZIP di evidenza, solo Chromium.
- Prestazioni: non rimisurate.
