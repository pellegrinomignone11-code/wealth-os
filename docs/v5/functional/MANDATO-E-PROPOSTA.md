# O2 · Proposta di mandato E: una build precedente non scrive su un libro più recente

Stato: **APERTA**. Nessuna modifica al motore è stata applicata. La proposta è stata provata solo su una copia di lavoro del candidato `7a9d528`.

## Fatto verificato
Un libro aggiornato con dati personali dichiara la capacità `m4-personal`. La build storica non la conosce.

| Percorso | Esito |
|---|---|
| App ufficiale storica | All'avvio rifiuta il libro (`BACKUP_FROM_NEWER_RELEASE`): corretto, nulla è scritto |
| API storica chiamata direttamente dopo il rifiuto | `book.protect` e `money.record` scrivono |
| Nuova build, dopo quella scrittura | `verify` e copia falliscono: `INVALID_CAPABILITY` |

**Causa.** In `engine/application/engine.js`, `applyCommand` unisce le capacità del libro con quelle del comando usando `phase03.union`, che conserva solo i nomi conosciuti dalla build. La capacità più recente è scartata in silenzio e la dichiarazione non corrisponde più al contenuto.

**Impatto.** Le righe non sono cancellate, ma il libro non si può più verificare né copiare. Dopo `money.record` una nuova scrittura personale dalla build nuova ripristina la dichiarazione e la copia. Dopo `book.protect` no: il libro è protetto, nessuna scrittura è ammessa e **la copia resta impossibile**. Serve codice che chiami il motore storico ignorando il rifiuto: nessun percorso ufficiale lo fa.

## Protezione minima proposta
Un file, una riga, all'inizio di `applyCommand` (`engine/application/engine.js`), prima di ogni scrittura:

```js
if (phase03) requireThat(phase03.union(book.capabilities ?? [], []).length === (book.capabilities ?? []).length, 'BACKUP_FROM_NEWER_RELEASE')
```

- **Invarianti.** Nessun comando scrive su un libro con una capacità sconosciuta; nessuna capacità dichiarata si perde; rifiuto senza modifiche.
- **Compatibilità.** Formato, schema, regole contabili e copie restano identici. Un libro con sole capacità note si comporta come prima.
- **Prova sulla copia di lavoro.** I tre comandi provati sono rifiutati e la copia del libro resta identica byte per byte. Suite del motore 297 su 297, compatibilità 62 su 62.
- **Test da aggiungere.** `book.protect`, `money.record` e `meta.put` da build precedente su memoria e IndexedDB nativo; piani di operazioni; stessa copia prima e dopo.

## Che cosa non risolve
Protegge le build **da qui in avanti**. Quelle già distribuite non si possono cambiare: solo un aumento della versione del database impedirebbe loro di aprirlo. È una modifica di schema e richiede una decisione separata.

## Mitigazione attuale
L'app ufficiale rifiuta già il libro. Fino alla decisione: nessun dato reale, nessun uso diretto dell'API storica su libri aggiornati, copia creata prima di ogni prova di ritorno a una build precedente.

## Decisioni richieste al Product Owner
1. Autorizzare il mandato E limitato alla riga e ai test sopra indicati.
2. Decidere se le build già distribuite vanno bloccate con una nuova versione del database, oppure se il rischio residuo è accettato perché i loro libri sono solo sintetici.
