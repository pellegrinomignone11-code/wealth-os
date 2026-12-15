# P03-C2 — Intelligent Split & Refund (contratto per revisione mirata)

Stato: **proposta per revisione Codex**. D61 è approvata. Nessuna implementazione nel motore prima della revisione e dell'autorizzazione del Product Owner sui punti segnati **[PO]**.

Ambito: una spesa ripartita su più categorie (split); i rimborsi di una spesa, attribuiti esplicitamente a una o più categorie oppure ripartiti in proporzione sui residui. Fuori ambito in v1: split delle entrate, split dei trasferimenti, ricorrenze (C3).

## 1. Cosa esiste già

Il nucleo del libro supporta già quasi tutto ciò che C2 richiede. C2 aggiunge soprattutto il comando e la ripartizione, senza cambiare il formato degli eventi.

| Elemento | Stato attuale | Riferimento |
|---|---|---|
| Spesa con più righe di categoria | Ammessa dal nucleo: `expense` e `cardPurchase` accettano più righe `expense` positive | `domain/ledger.js`, regole `expense` / `cardPurchase` |
| Rimborso con più righe di categoria | Ammesso dal nucleo: `refund` accetta più righe `expense` negative | `domain/ledger.js`, regola `refund` |
| Tetto per categoria | Già applicato: il claim `refund-total` tiene il rimborsato **per categoria**; oltre la capienza → `REFUND_EXCEEDS_ORIGINAL` | `application/journal.js` 139–153 |
| Verifica del claim | Il kernel ricalcola i rimborsi dagli eventi e li confronta con il claim | `compat/kernel.js` |
| Comando `money.record` | **Limite**: crea solo spese e rimborsi su una sola categoria (`categoryId`) | `accounts/commands.js` 244–312 |

Quindi C2 modifica soltanto lo strato comandi (`accounts/commands.js`), aggiunge una funzione pura di ripartizione e le relative interfacce. Il formato degli eventi, i claim, gli store e la versione del database restano gli stessi (vedi § 8 per il backup).

## 2. Modello: la spesa ripartita

`money.record` con tipo `expense` o `fee` (anche con carta) accetta, in alternativa a `categoryId`, il campo `split`:

```
movement: { type: 'expense', date, minor: '10000', reason, accountId | cardId, holdId?,
            split: [ { categoryId: 'cat-spesa', minor: '7000' }, { categoryId: 'cat-casa', minor: '3000' } ] }
```

Regole del comando (errore `SPLIT_INVALID` salvo dove indicato):

- `split` e `categoryId` si escludono a vicenda.
- Da 2 a 10 parti. Una sola parte va scritta con `categoryId`.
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

Il comando `refund` riceve un nuovo campo `allocation`:

```
allocation: { mode: 'explicit', parts: [ { categoryId, minor }, … ] }   // attribuzione esplicita
allocation: { mode: 'proportional' }                                   // ripartizione sui residui
```

**Esplicito.** Ogni `categoryId` appartiene a O (altrimenti `REFUND_CATEGORY_NOT_IN_ORIGINAL`). Ogni parte è positiva e `≤ r_i` (altrimenti `REFUND_EXCEEDS_CATEGORY`). La somma delle parti è `minor` (altrimenti `REFUND_ALLOCATION_INVALID`). Categorie distinte, al massimo quante sono quelle di O.

**Proporzionale.** `minor = A`, con `0 < A ≤ R` (altrimenti `REFUND_EXCEEDS_RESIDUAL`). Le parti si calcolano con il metodo del resto maggiore (§ 4).

**Compatibilità.** Il comando attuale con `categoryId` resta valido ed equivale a un esplicito con una sola parte. Su un originale con una sola categoria, esplicito e proporzionale danno lo stesso evento.

L'evento `refund` ha la riga di destinazione (conto, oppure passività della carta) per A, poi una riga negativa per ogni categoria con parte > 0, nell'ordine delle categorie in O. Una categoria con parte 0 non produce righe (il nucleo rifiuta le righe a zero, `ZERO_POSTING`).

**La ripartizione la calcola il motore**, dentro la stessa transazione che legge il claim `refund-total`. Il client non invia le parti calcolate: l'anteprima nell'interfaccia usa la stessa funzione pura e lo stesso stato, e il contesto atteso del D36 (`STALE_CONTEXT`) rifiuta un'anteprima diventata vecchia.

## 4. Ripartizione proporzionale: resto maggiore deterministico

Funzione pura `allocateRefund(A, residuals)`. `residuals` è l'elenco `[{categoryId, r}]` nell'ordine delle righe di O. Tutto è aritmetica intera BigInt.

```
R   = Σ r_i                         // 0 < A ≤ R
q_i = floor(A · r_i / R)            // quota di base
e_i = (A · r_i) mod R               // resto, confrontabile tra le parti perché il divisore è comune
k   = A − Σ q_i                     // centesimi da assegnare, 0 ≤ k < numero di parti con e_i > 0
ordina le parti per: e_i decrescente, poi r_i decrescente, poi posizione in O crescente
aggiungi 1 centesimo alle prime k parti
```

Proprietà (da verificare con test esaustivi e casuali, § 10):

- P1 — `Σ parti = A` esattamente.
- P2 — `parte_i ≤ r_i`: poiché `A ≤ R`, si ha `A·r_i/R ≤ r_i`, e l'arrotondamento per eccesso di un valore ≤ intero resta ≤ quell'intero.
- P3 — `|parte_i − A·r_i/R| < 1` centesimo.
- P4 — Una categoria con `r_i = 0` riceve 0: il suo resto è 0 e non entra mai tra le prime k (k è minore del numero di resti positivi).
- P5 — Determinismo: il risultato dipende solo da A, dai residui e dalla loro posizione in O. Non dipende da id casuali, orologio, ordine di inserimento o lingua.
- P6 — Con `A = R` ogni parte è uguale al suo residuo: il rimborso totale azzera tutte le categorie.

Esempi verificati (centesimi):

| Caso | Residui | A | Parti | Motivo |
|---|---|---|---|---|
| Resto | 7000 / 3000 | 1001 | 701 / 300 | resti 7000000 e 3000000: il centesimo va alla prima parte |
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

### 6.2 Storni

- Lo storno di una spesa ripartita senza rimborsi produce l'evento opposto con tutte le righe; resta tracciato nella storia come in M1.
- Una spesa con rimborsi **non** si storna (`ORIGINAL_HAS_REFUNDS`), come oggi.
- Un rimborso **non** si storna (il nucleo esclude `refund` da `correct`), come oggi. Oggi quindi un rimborso registrato per errore non si può annullare. Vedi la decisione **[PO] C2-A** al § 11.

### 6.3 Correzioni

Correggere la ripartizione di una spesa senza rimborsi è un piano D36 di due passi: `money.reverse` dell'originale, poi `money.record` con il nuovo `split`. Entrambi i passi stanno nel limite di 16 passi; l'anteprima mostra prima e dopo per categoria. Con C1 approvato, si aggiunge il record `correction` già definito in quel contratto. Se la spesa ha rimborsi, la correzione viene rifiutata con `ORIGINAL_HAS_REFUNDS` e l'interfaccia lo spiega.

### 6.4 Categorie archiviate

Oggi il motore non archivia le categorie. C2 fissa la regola per quando l'archiviazione verrà introdotta:

- una categoria archiviata non può ricevere nuove parti di split né essere la categoria di una nuova spesa;
- i rimborsi verso una categoria archiviata restano ammessi, perché il residuo appartiene alla spesa originale: la categoria entra nella ripartizione proporzionale e si può scegliere in quella esplicita;
- lo storno di una spesa che tocca una categoria archiviata resta ammesso (`money.reverse` controlla lo stato solo dei conti con profilo, e le categorie non ne hanno);
- l'interfaccia mostra la categoria archiviata con il suo nome e l'indicazione «archiviata».

### 6.5 Periodi chiusi

- Una spesa ripartita non si registra in un mese chiuso (`PERIOD_CLOSED`, già applicato dal nucleo).
- Un rimborso di una spesa di un mese chiuso è ammesso con data in un mese aperto. Il rimborso appartiene al proprio mese e riduce le uscite di quel mese, non di quello chiuso.
- Un rimborso non può avere data precedente alla spesa (`INVALID_REFUND_ORIGINAL`) né cadere in un mese chiuso.
- La correzione con sostituzione di una spesa di un mese chiuso è rifiutata (`CLOSED_ORIGINAL`). Lo storno semplice, con data in un mese aperto, resta possibile.

### 6.6 Split su carta di credito

- L'acquisto con carta di credito ripartito è un `cardPurchase`: la passività della carta per il totale, le categorie per le parti. Pre-autorizzazione e conferma dell'eccedenza valgono sul totale.
- Il rimborso va per impostazione alla passività della carta, cioè riduce il debito, ed è ripartito come in § 3. La destinazione diversa richiede un motivo (`REFUND_DESTINATION`), come oggi.
- Il saldo della carta, il pagamento dell'estratto conto (`cardSettlement`), la liquidità prudenziale e le riconciliazioni non cambiano: vedono solo la riga della passività.
- Una carta chiusa può ancora ricevere rimborsi sulla passività, come oggi.

## 7. Interfaccia (dopo l'approvazione, entro il design approvato)

- Registra movimento: azione «Dividi» sotto la categoria, con righe categoria + importo e il residuo da assegnare sempre visibile. Il pulsante resta disattivato finché il residuo non è zero.
- Rimborso (M1): «In proporzione» come scelta predefinita, oppure «Per categoria». Per ogni categoria la riga mostra residuo e parte calcolata. L'importo del rimborso e il residuo dopo il rimborso restano distinti, come nella rifinitura M1 attuale.
- Movimenti: una spesa ripartita mostra «Diviso · n categorie», mentre il dettaglio elenca le parti. I filtri per categoria trovano la spesa se una qualsiasi parte corrisponde (già così in M1).

## 8. Replay, backup, migrazioni

- **Eventi e claim**: formato invariato. Il replay ricostruisce gli stessi saldi e lo stesso `refund-total`.
- **Database**: nessuna migrazione e nessun nuovo store; la versione resta 2.
- **Backup**: struttura invariata, ma il registro dei comandi può contenere i campi nuovi `split` e `allocation`. Una versione precedente leggerebbe gli eventi, ma un controllo stretto dei comandi li rifiuterebbe. La proposta è di portare `ACCOUNT_VERSIONS.backup` a 3 solo quando il libro contiene almeno un comando C2, così una versione precedente rifiuta il backup con un messaggio chiaro invece di leggerlo a metà. È una modifica al formato dei backup: **[PO] C2-B**.
- **Rollback**: se C2 venisse ritirato, i libri con spese ripartite resterebbero leggibili, perché gli eventi a più righe sono già validi per il nucleo. Non si potrebbero più creare spese ripartite né rimborsi espliciti multi-categoria.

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
4. Storni e correzioni (§ 6.2–6.3), compreso il piano D36 di due passi e `STALE_CONTEXT`.
5. Periodi chiusi (§ 6.5) e categorie archiviate (§ 6.4, quando l'archiviazione esisterà).
6. Carta di credito (§ 6.6): saldo della passività, liquidità, settlement invariati.
7. Replay, backup e ripristino con spese ripartite; equivalenza tra M1, Home e ledger per ogni mese.
8. Regressione: corpus `compat`, candidate, Foundation e QA Center invariati sulla build normale.

## 11. Decisioni e domande

**[PO] C2-A — Storno di un rimborso.** Oggi un rimborso non si può stornare. Si propone di permetterlo: lo storno toglie il rimborso dal claim e ripristina i residui delle sue categorie. Togliere da un totale non può mai superare un tetto, quindi è sicuro, ma cambia la semantica contabile del nucleo (`journal.js`, regola `correct`). Senza questa decisione C2 mantiene il comportamento attuale.

**[PO] C2-B — Versione del backup** (§ 8).

**[PO] C2-C — Split delle entrate.** È fuori ambito in v1; si propone di valutarlo dopo C3.

Domande per Codex:

1. Ripartizione nello strato comandi, con il nucleo che resta un controllo indipendente: confermate questa separazione, o il tetto per categoria va reso esplicito anche nel kernel di compatibilità?
2. Criterio di parità: resto, poi residuo, poi posizione in O. È sufficiente e stabile, considerando che la posizione è quella delle righe già registrate nell'evento originale?
3. Nuovi codici di errore oppure solo `REFUND_EXCEEDS_ORIGINAL` con un dettaglio?
4. Backup 3 condizionato alla presenza di comandi C2, oppure sempre dalla versione che introduce C2?
