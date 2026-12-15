# P03-C2 — Intelligent Split & Refund (contratto per revisione mirata)

Stato: **proposta per revisione Codex**, aggiornata con D65–D67. Nessuna modifica ai contratti del motore prima della revisione indipendente di C1 e C2.

Ambito: una spesa ripartita su più categorie (split); i rimborsi di una spesa, ripartiti in proporzione sui residui oppure attribuiti esplicitamente a una o più categorie; lo storno di un rimborso registrato per errore (D65). Fuori ambito: split delle entrate (D67), split dei trasferimenti, ricorrenze (C3).

## 1. Cosa esiste già

Il nucleo del libro supporta già quasi tutto ciò che C2 richiede. C2 aggiunge soprattutto il comando e la ripartizione, senza cambiare il formato degli eventi.

| Elemento | Stato attuale | Riferimento |
|---|---|---|
| Spesa con più righe di categoria | Ammessa dal nucleo: `expense` e `cardPurchase` accettano più righe `expense` positive | `domain/ledger.js`, regole `expense` / `cardPurchase` |
| Rimborso con più righe di categoria | Ammesso dal nucleo: `refund` accetta più righe `expense` negative | `domain/ledger.js`, regola `refund` |
| Tetto per categoria | Già applicato: il claim `refund-total` tiene il rimborsato **per categoria**; oltre la capienza → `REFUND_EXCEEDS_ORIGINAL` | `application/journal.js` 139–153 |
| Verifica del claim | Il kernel ricalcola i rimborsi dagli eventi e li confronta con il claim | `compat/kernel.js` |
| Comando `money.record` | **Limite**: crea solo spese e rimborsi su una sola categoria (`categoryId`) | `accounts/commands.js` 244–312 |

C2 modifica quindi lo strato comandi (`accounts/commands.js`) e aggiunge una funzione pura di ripartizione. D65 tocca anche il nucleo (`journal.js`, regola `correct`) e il kernel (§ 6.2). Il formato degli eventi non cambia. Il formato del libro e dei backup cambia comunque, perché cambiano i comandi e le regole: vedi § 8 e `P03-COMPATIBILITY.md` (D66).

## 2. Modello: la spesa ripartita

`money.record` con tipo `expense` o `fee` (anche con carta) accetta, in alternativa a `categoryId`, il campo `split`:

```
movement: { type: 'expense', date, minor: '10000', reason, accountId | cardId, holdId?,
            split: [ { categoryId: 'cat-spesa', minor: '7000' }, { categoryId: 'cat-casa', minor: '3000' } ] }
```

Regole del comando (errore `SPLIT_INVALID` salvo dove indicato):

- `split` e `categoryId` si escludono a vicenda.
- Da 2 a 10 parti: il limite iniziale di 10 categorie resta fisso. Una sola parte va scritta con `categoryId`.
- Ogni `minor` è un intero positivo in centesimi (BigInt, mai virgola mobile). La somma delle parti è uguale a `minor`, al centesimo.
- Le categorie sono distinte e di classe `expense`.
- Una categoria archiviata non può ricevere una nuova parte → `SPLIT_CATEGORY_NOT_AVAILABLE` (vedi § 6.4).

L'evento prodotto ha la riga del conto (o della passività della carta) per il totale, poi una riga per ogni parte, **nell'ordine dato dal comando**. Quest'ordine è registrato nell'evento e serve come criterio finale di parità (§ 4).

```
expense:      [ conto −10000, cat-spesa +7000, cat-casa +3000 ]
cardPurchase: [ carta(passività) −10000, cat-spesa +7000, cat-casa +3000 ]
```

Carta, pre-autorizzazione (`holdId`), conferma dell'eccedenza e claim `card-event` funzionano sul totale, esattamente come oggi.

## 3. Il rimborso: due modi

Notazione per un movimento originale O:

- `o_i` = importo della categoria i in O (dalle righe `expense` positive di O);
- `f_i` = già rimborsato sulla categoria i (claim `refund-total` di O);
- `r_i = o_i − f_i` = **residuo rimborsabile della categoria**;
- `R = Σ r_i` = **residuo rimborsabile totale**.

Il comando `refund` riceve un nuovo campo `allocation`. La ripartizione proporzionale è l'opzione predefinita, sia nel comando (se `allocation` manca su un originale ripartito) sia nell'interfaccia; quella esplicita è l'alternativa.

```
allocation: { mode: 'explicit', parts: [ { categoryId, minor }, … ] }   // attribuzione esplicita
allocation: { mode: 'proportional' }                                   // ripartizione sui residui
```

**Esplicito.** Ogni `categoryId` appartiene a O (altrimenti `REFUND_CATEGORY_NOT_IN_ORIGINAL`). Ogni parte è positiva e `≤ r_i` (altrimenti `REFUND_EXCEEDS_CATEGORY`). La somma delle parti è `minor` (altrimenti `REFUND_ALLOCATION_INVALID`). Categorie distinte, al massimo quante sono quelle di O.

**Proporzionale.** `minor = A`, con `0 < A ≤ R` (altrimenti `REFUND_EXCEEDS_RESIDUAL`). Le parti si calcolano con il metodo del resto maggiore (§ 4).

**Compatibilità.** Il comando attuale con `categoryId` resta valido, con la semantica attuale, ed equivale a un esplicito con una sola parte. Su un originale ripartito, senza `allocation` né `categoryId`, si applica la proporzionale. Su un originale con una sola categoria, esplicito e proporzionale danno lo stesso evento.

L'evento `refund` ha la riga di destinazione (conto, oppure passività della carta) per A, poi una riga negativa per ogni categoria con parte > 0, nell'ordine delle categorie in O. Una categoria con parte 0 non produce righe (il nucleo rifiuta le righe a zero, `ZERO_POSTING`).

**La ripartizione la calcola il motore**, dentro la stessa transazione che legge il claim `refund-total`. Il client non invia le parti calcolate: l'anteprima nell'interfaccia usa la stessa funzione pura e lo stesso stato, e il contesto atteso del D36 (`STALE_CONTEXT`) rifiuta un'anteprima diventata vecchia.

## 4. Ripartizione proporzionale: resto maggiore deterministico

Funzione pura `allocateRefund(A, residuals)`. `residuals` è l'elenco `[{categoryId, r}]` nell'ordine delle righe di O. Tutto è aritmetica intera BigInt.

```
R   = Σ r_i                         // 0 < A ≤ R
q_i = floor(A · r_i / R)            // quota di base
e_i = (A · r_i) mod R               // resto, confrontabile tra le parti perché il divisore è comune
k   = A − Σ q_i                     // centesimi da assegnare
se k = 0: fine (caso in cui tutti i resti sono nulli: le quote di base sono già esatte)
altrimenti: ordina le parti per e_i decrescente, poi r_i decrescente, poi posizione in O crescente,
            e aggiungi 1 centesimo alle prime k parti
```

Proprietà (da verificare con test esaustivi e casuali, § 10):

- P1 — `Σ parti = A` esattamente.
- P2 — `parte_i ≤ r_i`: poiché `A ≤ R`, si ha `A·r_i/R ≤ r_i`, e l'arrotondamento per eccesso di un valore ≤ intero resta ≤ quell'intero.
- P3 — `|parte_i − A·r_i/R| < 1` centesimo.
- P4 — Una categoria con `r_i = 0` riceve 0: il suo resto è 0 e non entra mai tra le prime k.

Perché il conteggio funziona: `Σ e_i = k · R` e ogni `e_i < R`. Se esiste almeno un resto positivo, allora `k` è minore del numero di parti con `e_i > 0`, quindi i centesimi vanno solo a parti con resto positivo. Se tutti i resti sono nulli, allora `k = 0` e nessuna parte riceve centesimi aggiuntivi. Esempio: residui 5000 / 3000, A = 4000, quote 2500 / 1500.
- P5 — Determinismo: il risultato dipende solo da A, dai residui e dalla loro posizione in O. Non dipende da id casuali, orologio, ordine di inserimento o lingua.
- P6 — Con `A = R` ogni parte è uguale al suo residuo: il rimborso totale azzera tutte le categorie.

Esempi verificati (centesimi):

| Caso | Residui | A | Parti | Motivo |
|---|---|---|---|---|
| Resto | 7000 / 3000 | 1001 | 701 / 300 | R = 10000; 1001·7000 = 7007000, resto 7000; 1001·3000 = 3003000, resto 3000: il centesimo va alla prima parte |
| Resti tutti nulli | 5000 / 3000 | 4000 | 2500 / 1500 | k = 0: nessun centesimo da assegnare |
| Parità di resto | 3000 / 3000 / 3000 | 100 | 34 / 33 / 33 | resti e residui uguali: decide la posizione in O |
| Resto maggiore | 3333 / 3333 / 3334 | 10 | 3 / 3 / 4 | la terza parte ha il resto più alto |
| Residuo a zero | 6299 / 0 | 5000 | 5000 / 0 | la seconda categoria non riceve nulla e non ha riga |
| Un centesimo | 5000 / 5000 | 1 | 1 / 0 | parità piena, vince la posizione |

## 5. Invarianti

- **S1** Per ogni spesa ripartita: parti positive, categorie distinte di classe `expense`, somma uguale al totale.
- **S2** Per ogni originale O e categoria i: `Σ rimborsi_i ≤ o_i` (claim `refund-total`, già applicato dal nucleo come seconda difesa).
- **S3** `Σ_i Σ rimborsi_i ≤ totale di O` (conseguenza di S2).
- **S4** Una ripartizione proporzionale rispetta P1–P6.
- **S5** Un rimborso non è mai un'entrata: riduce la spesa delle categorie interessate (effetto economico negativo sulle uscite, come in M1).
- **S6** Il claim `refund-total` di O è sempre uguale alla ricostruzione dagli eventi `refund` di O (il kernel lo verifica).
- **S7** Nessuna riga a zero; nessun evento con più di 1000 righe (con 10 parti il limite è lontano).

## 6. Comportamento nei casi richiesti da D61

### 6.1 Rimborsi multipli

Ogni rimborso legge i residui aggiornati dal claim. Sequenza su una spesa di 100,00 € (spesa 70,00 / casa 30,00):

1. Proporzionale 10,01 € → 7,01 / 3,00. Residui: 62,99 / 27,00.
2. Esplicito casa 27,00 € → casa a zero. Residui: 62,99 / 0,00.
3. Proporzionale 50,00 € → tutto su spesa (P4). Residui: 12,99 / 0,00.
4. Esplicito casa 0,01 € → `REFUND_EXCEEDS_CATEGORY`. Proporzionale 13,00 € → `REFUND_EXCEEDS_RESIDUAL`.

Il rimborsato e il residuo per categoria compaiono nel dettaglio M1, che oggi mostra già `categories[]` e `refundable`.

### 6.2 Storni e storno di un rimborso (D65)

- Lo storno di una spesa ripartita senza rimborsi attivi produce l'evento opposto con tutte le righe, ed è tracciato nella storia come in M1.
- Una spesa con rimborsi attivi non si storna (`ORIGINAL_HAS_REFUNDS`).

**Storno di un rimborso registrato per errore** (`money.reverse` su un evento `refund`):

- **Ripartizioni esatte.** L'evento di storno è l'opposto riga per riga del rimborso: stesse categorie, stessi importi, stessa destinazione. Non si ricalcola nessuna proporzione, anche se nel frattempo i residui sono cambiati.
- **Atomicità.** Nella stessa transazione: evento di storno, claim `reversal` sul rimborso e claim `refund-total` dell'originale diminuito delle righe del rimborso. I residui per categoria tornano quelli di prima del rimborso, al centesimo.
- **Nessun duplicato.** Un secondo storno dello stesso rimborso dà `ALREADY_REVERSED`. Uno storno non si storna, come oggi.
- **Storia conservata.** Il rimborso resta nel giornale, segnato come stornato, con il collegamento allo storno; niente si cancella. Il motivo è obbligatorio.
- **Senza sostituzione.** Un rimborso non si sostituisce. Per correggerlo si usa un piano D36 di due passi: storno del rimborso, poi nuovo rimborso. Il secondo passo legge i residui già ripristinati.
- **Originale.** Dopo lo storno di tutti i rimborsi, l'originale torna stornabile. `ORIGINAL_HAS_REFUNDS` scatta quando almeno un totale del claim è positivo, non per la sola presenza del claim (cambio nel nucleo, `journal.js`).
- **Carte chiuse.** Lo storno di un rimborso accreditato a una carta chiusa riaprirebbe un debito su un contratto chiuso, quindi è rifiutato (`CARD_NOT_AVAILABLE`). Su un conto chiuso vale il controllo attuale (`ACCOUNT_NOT_AVAILABLE`).
- **Rimborsi riconciliati.** Uno storno su un rimborso legato a una riconciliazione richiede il flusso di riconciliazione (`CORRECTION_REQUIRES_DOMAIN_WORKFLOW`), come per gli altri movimenti.
- **Periodi chiusi.** Vedi § 6.5.
- **Kernel, replay, backup.** Il kernel calcola `refund-total` come somma dei rimborsi meno i loro storni (F-4 in `P03-COMPATIBILITY.md`). Replay, backup e ripristino ricostruiscono lo stesso claim, e i test lo verificano in ogni combinazione del § 10.

### 6.3 Correzioni

Correggere la ripartizione di una spesa senza rimborsi è un piano D36 di due passi: `money.reverse` dell'originale, poi `money.record` con il nuovo `split`. Entrambi i passi stanno nel limite di 16 passi; l'anteprima mostra prima e dopo per categoria. Con C1 approvato, si aggiunge il record `correction` già definito in quel contratto. Se la spesa ha rimborsi, la correzione viene rifiutata con `ORIGINAL_HAS_REFUNDS` e l'interfaccia lo spiega.

### 6.4 Categorie archiviate

Oggi il motore non archivia le categorie. C2 fissa la regola per quando l'archiviazione verrà introdotta:

- una categoria archiviata non può ricevere nuove parti di split né essere la categoria di una nuova spesa;
- i rimborsi verso una categoria archiviata restano ammessi, perché il residuo appartiene alla spesa originale: la categoria entra nella ripartizione proporzionale e si può scegliere in quella esplicita;
- lo storno di una spesa che tocca una categoria archiviata resta ammesso (`money.reverse` controlla lo stato solo dei conti con profilo, e le categorie non ne hanno);
- l'interfaccia mostra la categoria archiviata con il suo nome e l'indicazione «archiviata».

### 6.5 Periodi chiusi (coerenza con D26)

D26: un periodo chiuso non si modifica mai in silenzio. Le strade ammesse sono due: una riapertura motivata, con nuova chiusura dei mesi successivi interessati, oppure una scrittura esplicita nel periodo corrente, con la base storica documentata. Il nucleo rifiuta ogni data fino all'ultimo mese chiuso compreso (`PERIOD_CLOSED`), non solo le date dei mesi chiusi. C2 e D65 seguono le stesse regole:

| Caso | Comportamento | Strada D26 |
|---|---|---|
| Nuova spesa ripartita con data fino all'ultimo mese chiuso | `PERIOD_CLOSED` | — |
| Rimborso di una spesa di un periodo chiuso | Ammesso con data in un periodo aperto e non precedente alla spesa. Riduce le uscite del proprio mese; il mese chiuso non cambia | Scrittura esplicita nel periodo corrente. Il collegamento `originalId` documenta la base storica, e l'interfaccia dice in quale mese vale il rimborso e che il mese della spesa resta invariato |
| Rimborso con data fino all'ultimo mese chiuso | `PERIOD_CLOSED` | Riapertura motivata, se l'utente vuole proprio quella data |
| Storno di un rimborso registrato in un periodo chiuso | Ammesso come storno semplice con data in un periodo aperto e motivo obbligatorio. Ripristina i residui dalla data dello storno | Scrittura esplicita nel periodo corrente |
| Storno, con la data del rimborso, di un rimborso di un periodo chiuso | Solo dopo la riapertura motivata del mese | Riapertura |
| Correzione con sostituzione di una spesa di un periodo chiuso | `CLOSED_ORIGINAL` | Riapertura |
| Storno semplice di una spesa di un periodo chiuso, senza rimborsi attivi | Ammesso con data in un periodo aperto | Scrittura esplicita nel periodo corrente |

Nessun percorso C2 riscrive un evento già registrato o ricalcola un mese chiuso.

### 6.6 Split su carta di credito

- L'acquisto con carta di credito ripartito è un `cardPurchase`: la passività della carta per il totale, le categorie per le parti. Pre-autorizzazione e conferma dell'eccedenza valgono sul totale.
- Il rimborso va per impostazione alla passività della carta, cioè riduce il debito, ed è ripartito come in § 3. La destinazione diversa richiede un motivo (`REFUND_DESTINATION`), come oggi.
- Il saldo della carta, il pagamento dell'estratto conto (`cardSettlement`), la liquidità prudenziale e le riconciliazioni non cambiano: vedono solo la riga della passività.
- Una carta chiusa può ancora ricevere rimborsi sulla passività, come oggi.

## 7. Interfaccia (dopo l'approvazione, entro il design approvato)

- Registra movimento: azione «Dividi» sotto la categoria, con righe categoria + importo e il residuo da assegnare sempre visibile. Il pulsante resta disattivato finché il residuo non è zero.
- Rimborso (M1): «In proporzione» come scelta predefinita, oppure «Per categoria». Lo storno di un rimborso si avvia dal dettaglio del rimborso, con motivo obbligatorio e anteprima dei residui ripristinati. Per ogni categoria la riga mostra residuo e parte calcolata. L'importo del rimborso e il residuo dopo il rimborso restano distinti, come nella rifinitura M1 attuale.
- Movimenti: una spesa ripartita mostra «Diviso · n categorie», mentre il dettaglio elenca le parti. I filtri per categoria trovano la spesa se una qualsiasi parte corrisponde (già così in M1).

## 8. Replay, backup, migrazioni (D66)

La strategia è comune a C1, C2, D36 e F003-1, ed è in `P03-COMPATIBILITY.md`. Per C2:

- **Capacità.** C2 dichiara `c2-split`, D65 dichiara `d65-refund-reversal`. I numeri di versione si assegnano nel registro all'integrazione autorizzata e non si riusano: la proposta "backup 3" della prima stesura è ritirata, perché 3 è già il backup dei piani D36.
- **Eventi e claim.** Il formato è invariato. Cambia la derivazione di `refund-total`, che ora sottrae gli storni dei rimborsi, nel nucleo e nel kernel.
- **Rollback.** Non è sicuro solo perché il vecchio nucleo accetta eventi con più righe. Una build precedente non saprebbe rieseguire i comandi `split` e `allocation` dal backup, e ricostruirebbe un `refund-total` diverso dopo uno storno di rimborso, scambiando un libro sano per un libro corrotto. Per questo una build precedente deve fermarsi con un rifiuto chiaro (database e involucro, in `P03-COMPATIBILITY.md` § 4 e § 6).

## 9. Errori e concorrenza

| Codice | Quando |
|---|---|
| `SPLIT_INVALID` | Numero di parti, somma, duplicati, classe, `split` insieme a `categoryId` |
| `SPLIT_CATEGORY_NOT_AVAILABLE` | Una parte su una categoria archiviata |
| `REFUND_EXCEEDS_RESIDUAL` | Proporzionale con A > R, oppure R = 0 |
| `REFUND_EXCEEDS_CATEGORY` | Parte esplicita oltre il residuo della sua categoria |
| `REFUND_CATEGORY_NOT_IN_ORIGINAL` | Categoria esplicita assente nell'originale |
| `REFUND_ALLOCATION_INVALID` | Somma delle parti diversa dall'importo, parti duplicate o non positive |
| `REFUND_EXCEEDS_ORIGINAL` | Già esistente: seconda difesa del nucleo, non deve mai scattare se lo strato comandi è corretto |

I nuovi codici permettono all'interfaccia di spiegare quale limite è stato superato. La concorrenza è quella già in uso: la ripartizione e il claim sono nella stessa transazione, due rimborsi concorrenti sono serializzati e il secondo legge i residui aggiornati. Per i piani D36 vale `STALE_CONTEXT`.

## 10. Test richiesti prima del merge di C2

1. Funzione pura: tutti i vettori con 1–4 parti, residui 0–30 e A da 1 a R (P1–P6); 10.000 casi casuali con residui fino a 10¹² centesimi; gli esempi del § 4.
2. Comando split: casi validi e ciascun errore del § 9; ordine delle righe; carta, hold, eccedenza.
3. Rimborsi multipli: la sequenza del § 6.1, con claim e saldi verificati dopo ogni passo, più la ricostruzione del kernel (S6).
4. Storni e correzioni (§ 6.2–6.3): storno di un rimborso con ripristino esatto delle parti dopo altri rimborsi, secondo storno rifiutato, originale di nuovo stornabile dopo lo storno di tutti i rimborsi, carta chiusa, rimborso riconciliato, piano D36 storno più nuovo rimborso e `STALE_CONTEXT`.
5. Periodi chiusi: ogni riga della tabella del § 6.5. Categorie archiviate (§ 6.4), quando l'archiviazione esisterà.
6. Carta di credito (§ 6.6): saldo della passività, liquidità, settlement invariati.
7. Replay, backup e ripristino con spese ripartite e storni di rimborsi; matrice di compatibilità di `P03-COMPATIBILITY.md` § 7; equivalenza tra M1, Home e ledger per ogni mese.
8. Regressione: corpus `compat`, candidate, Foundation e QA Center invariati sulla build normale.

## 11. Decisioni e domande

Decisioni del Product Owner, registrate in `PHASE03-DECISIONS.md`:

- **D65.** C2-A approvato: storno di un rimborso (§ 6.2), senza ricalcolo proporzionale.
- **D66.** Obiettivo di C2-B approvato; il numero proposto no. Strategia unificata in `P03-COMPATIBILITY.md`.
- **D67.** C2-C approvato: lo split delle entrate resta fuori dal perimetro iniziale.

Domande per Codex:

1. Ripartizione nello strato comandi, con il nucleo che resta un controllo indipendente: confermate questa separazione, o il tetto per categoria va reso esplicito anche nel kernel di compatibilità?
2. Criterio di parità: resto, poi residuo, poi posizione in O. È sufficiente e stabile, considerando che la posizione è quella delle righe già registrate nell'evento originale?
3. Nuovi codici di errore oppure solo `REFUND_EXCEEDS_ORIGINAL` con un dettaglio?
4. D65: `ORIGINAL_HAS_REFUNDS` sul totale netto positivo, con il claim che conserva le categorie a zero. È preferibile così, oppure il claim deve rimuovere le categorie azzerate?
5. D65: il rifiuto dello storno di un rimborso su una carta chiusa è il comportamento corretto, oppure serve un flusso dedicato?
