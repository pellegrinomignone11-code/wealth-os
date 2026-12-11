# ADR-001 — Backup indipendente dal planner

Stato: **proposta, prototipo funzionante, in attesa di approvazione del Product Owner**.
Baseline: `245bf7e`. Mandato 001, Workstream A.

## Decisione richiesta

Adottare un formato ibrido:

1. **Ledger Archive** per tutti i nuovi backup: contiene il libro come è salvato (journal, audit, claim, proiezioni) e si verifica con un kernel di invarianti strutturali, senza rieseguire le regole di business.
2. **Decoder congelati** per i backup legacy a log di comandi (`backupVersion` 1 e 2): una copia immutabile del codice di decodifica di ogni release che li ha prodotti.

Nessuna modifica al formato permanente è attiva finché la decisione non è approvata.

## Problema, riprodotto

Oggi `compileSnapshot` ricostruisce il libro rieseguendo ogni comando con il planner corrente, ed `exportBackup` verifica il libro con lo stesso replay. Il test `A2` di `engine/compat/compat.test.js` applica due modifiche plausibili a una copia del motore:

- filtro dei dati sensibili che blocca sequenze da 9 cifre in su (oggi 13);
- dividendi senza righe di ritenuta.

Risultato con la copia modificata: il backup `dataset2` viene rifiutato con `SENSITIVE_TEXT`, quello `dataset1` con `INVALID_DIVIDEND`, e l'**esportazione di un libro già presente** fallisce. Il libro salvato resta integro, ma l'utente non può più farne una copia.

## Alternative valutate

| Criterio | Planner versionati | Backup a eventi | **Ibrido (proposto)** |
|---|---|---|---|
| Backup legacy già in mano agli utenti | Sì | No, servono comunque i vecchi decoder | Sì, tramite decoder congelati |
| Correzioni future del planner | Ogni versione resta per sempre nel bundle | Nessun vincolo | Nessun vincolo per i nuovi backup |
| Verifica al ripristino | Replay completo con regole d'epoca | Invarianti strutturali | Invarianti strutturali; replay solo per legacy |
| Codice da mantenere | Cresce a ogni release | Kernel stabile | Kernel stabile + 1 copia congelata per release legacy |
| Dimensione backup (10.000 eventi) | 3,3 MB | 7,4 MB | 7,4 MB |
| Export (10.000 eventi, Node) | 1.300 ms | 690 ms | 690 ms |
| Decodifica (10.000 eventi, Node) | 587 ms | 696 ms | 696 ms |

Il formato a eventi da solo non basta, perché i backup v1/v2 già esportati devono restare leggibili. I planner versionati da soli costringono a conservare e caricare ogni versione del planner per sempre. L'ibrido limita i decoder congelati alle sole release che hanno prodotto backup a comandi: dopo l'adozione non ne nascono altri.

## Prototipo (isolato, non collegato al motore)

| File | Contenuto |
|---|---|
| `engine/compat/kernel.js` | Invarianti: sequenze contigue, quadratura per evento, riferimenti di conto, data di apertura, storni speculari, mesi chiusi, claim e proiezioni carte, totali ricalcolati. Non importa planner né regole di dominio. |
| `engine/compat/ledger-archive.js` | `exportArchive`, `decodeArchive`, `stageArchive`. Lo staging scrive le stesse righe dello staging del motore, così `activate()` e i comandi successivi funzionano invariati. |
| `engine/compat/frozen/r245bf7e/` | Copia byte per byte dei 22 moduli raggiunti da `decodeBackup`, con SHA-256 per file. Generata da `scripts/freeze-planner.mjs`. |
| `engine/compat/corpus/` | Raccolta permanente: 2 backup generati che coprono ogni famiglia di comandi (D16 e D17 inclusi) e 4 backup sintetici di Codex (Phase 01, migrazione V4.2, 1.000 eventi v1 e v2). Manifest con SHA-256 e totali attesi. |
| `engine/compat/compat.test.js` | A1 corpus immutabile · A2 riproduzione · A3 decoder congelato · A4 archivio sotto planner modificato · A5 nuovi comandi dopo il ripristino · A6 manomissione, troncamento, riferimenti rotti, squadrature. |

A4 verifica, per ogni membro della raccolta, che journal, audit, claim, posting e saldi ripristinati dall'archivio siano **identici byte per byte** a quelli del ripristino legacy, e che l'archivio riesportato sia identico all'originale.

## Integrazione proposta (dopo approvazione)

1. Aggiungere al motore un punto d'ingresso `stageCompiled` e far usare a `stageArchive` quello, eliminando la copia dello staging.
2. `exportBackup` produce un Ledger Archive. `verify()` usa il kernel, non il replay.
3. `previewRestore`/`stageRestore` riconoscono il formato: archivio → kernel; `backupVersion` 1/2 → decoder congelato `r245bf7e` (e i successivi, se altri release producono backup a comandi prima dell'adozione).
4. Il replay con il planner corrente resta disponibile come strumento diagnostico, non come cancello per export o ripristino.

## Migrazione e rollback

- **Nessuna migrazione dei dati in IndexedDB.** Il formato a riposo non cambia; cambia solo il file esportato.
- **Prima del rilascio:** l'app chiede di esportare un backup legacy con la release attuale e lo conserva accanto al primo archivio.
- **Rollback dell'app:** una release precedente non legge gli archivi. La procedura resta quella già documentata: ripristinare il backup legacy esportato prima dell'aggiornamento. Per ridurre il rischio si può esportare, per un periodo di transizione, **entrambi i formati**.
- **Lettura in avanti:** `formatVersion` superiore a quello conosciuto viene rifiutato con `BACKUP_FROM_NEWER_RELEASE`, senza toccare il libro attivo.

## Limiti e rischi residui

- Il kernel garantisce coerenza strutturale, non la correttezza di business di ogni evento: un archivio costruito a mano, coerente e con checksum ricalcolato, viene accettato. Con la cifratura autenticata (Workstream E) un archivio alterato senza passphrase non supera la verifica.
- Archivio circa 2,3 volte più grande del log di comandi. A 50.000 eventi si stimano ~37 MB contro 16 MB: entro il limite di 192 MB, ma da misurare su iPhone. Si possono omettere campi ridondanti in una versione successiva.
- Le misure sono in Node con l'adattatore in memoria; non sostituiscono le misure su IndexedDB e iPhone.
- `stageArchive` duplica lo staging del motore solo nel prototipo (punto 1 dell'integrazione).

## Riproduzione

```bash
node --test engine/compat/compat.test.js
```
