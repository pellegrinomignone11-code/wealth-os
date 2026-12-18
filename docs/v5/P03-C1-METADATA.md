# P03-C1 — Metadati autorevoli del libro (contratto per revisione mirata)

Stato: **proposta per revisione Codex**. D59 e D60 sono approvate; l'implementazione parte solo a revisione conclusa.

Ambito: note, tag ed esercente dei movimenti; esercenti e alias; collegamenti di correzione. Gerarchia e icone delle categorie, ricorrenze, profili e lotti di importazione useranno lo stesso store con un proprio `kind`, ciascuno con un'appendice dedicata e la sua revisione nella milestone che lo introduce.

## 1. Motivazione

Questi dati sono dell'utente e autorevoli: si perdono se mancano dal backup. Non sono però contabilità: non devono creare eventi, cambiare saldi o entrare nel replay del ledger.

Oggi l'unico campo libero di un movimento è `reason`, che contiene la descrizione e, per D50, l'esercente. Riscrivere `reason` riscriverebbe la storia; per questo i metadati vivono accanto agli eventi e non dentro.

## 2. Modello dei dati

Il database `wealth-os-v5` passa dalla versione 2 alla 3, con un nuovo store:

```
records: { key: ['bookId', 'kind', 'id'], indexes: [['target', ['bookId', 'target'], false]] }
```

Ogni record ha questa forma:

| Campo | Tipo | Regola |
|---|---|---|
| `bookId` | identificatore | Il libro del record |
| `kind` | `'movement' \| 'merchant' \| 'correction'` (v1) | Chiuso: un `kind` sconosciuto viene rifiutato |
| `id` | identificatore | `movement`: l'id dell'evento; `merchant`: slug stabile; `correction`: l'id del comando di correzione |
| `target` | identificatore o null | L'evento a cui il record si riferisce (indice) |
| `version` | intero ≥ 1 | Aumenta di 1 a ogni scrittura |
| `state` | `'active' \| 'retired'` | Un record ritirato resta, non si cancella |
| `value` | oggetto | Schema del `kind` (§ 3) |
| `commandId` | identificatore | Il comando che ha scritto questa versione |
| `updatedAt` | timestamp | Dal clock del comando |

### Schemi v1

```
movement   { note?: testo ≤ 500, tags?: [slug ≤ 40] ≤ 20 unici, merchantId?: id merchant }
merchant   { name: testo ≤ 60, aliases: [{ pattern: testo ≤ 60, match: 'exact' | 'prefix', origin: 'user' | 'learned' }] ≤ 50 }
correction { originalId, reversalId, replacementId, reason: testo ≤ 200 }
```

I testi passano da `safeText`, che rifiuta IBAN, numeri di carta e credenziali (`SENSITIVE_TEXT`). Limiti per libro: 50.000 record e 5.000 esercenti (`META_LIMIT`).

## 3. Comandi

Due comandi nuovi, con id idempotente, lo stesso `expected`/`STALE_CONTEXT` dei comandi finanziari e una riga di audit ciascuno, ammessi anche come passi di un piano D36:

```
meta.put    { kind, id, expectedVersion: 0 | n, value }
meta.retire { kind, id, expectedVersion: n }
```

- `expectedVersion` controlla la concorrenza ottimistica: `0` significa «non esiste ancora». Se non coincide, il comando è rifiutato con `META_VERSION_CONFLICT` e nulla viene scritto.
- L'audit conserva il valore completo di ogni versione: la storia di un record si ricostruisce interamente dall'audit.
- Lo store `records` contiene solo l'ultima versione.

## 4. Invarianti

| # | Invariante | Verificata da |
|---|---|---|
| I1 | Un record `movement` punta a un evento esistente di tipo `expense`, `cardPurchase`, `income`, `refund`, `transfer` o `cardSettlement`; mai `reversal`, `opening` o `adjustment` | Comando e `verify` |
| I2 | `merchantId`, se presente, punta a un `merchant` attivo nel momento della scrittura | Comando e `verify` |
| I3 | Lo store `records` coincide con la piega dell'audit (`meta.put` e `meta.retire` in ordine di sequenza) | `verify` |
| I4 | Nessun comando `meta.*` modifica `journal`, `postings`, `balances` o `claims` finanziari | Test di proprietà |
| I5 | `reason` degli eventi non viene mai riscritto | Immutabilità degli eventi (esistente) |
| I6 | I tag sono dimensioni, non importi: un'aggregazione per tag usa l'effetto economico netto del movimento una sola volta, anche con più tag | Test di proiezione |

## 5. Comportamento nei casi della storia (D59)

| Evento | Metadati | Perché |
|---|---|---|
| **Storno** (`money.reverse`) | Il record dell'originale resta invariato. Lo storno non riceve metadati. | L'originale stornato resta consultabile con nota e tag. Nelle aggregazioni conta zero, perché originale e storno si annullano, quindi i tag non contano nulla due volte. |
| **Correzione / sostituzione** (storno + nuovo movimento) | In un'unica operazione atomica (piano D36, 4 passi): `money.reverse`, `money.record` della sostituzione, `meta.put` del record `movement` della sostituzione (copia di nota, tag ed esercente, più le modifiche) e `meta.put` di un record `correction` che collega originale, storno e sostituzione. | Lo storico mostra «Sostituito da» e «Sostituisce» dal record `correction`. L'originale non viene toccato, nemmeno nei metadati. |
| **Rimborso** | Il rimborso può avere un proprio record. Non eredita i tag dell'originale. | Le aggregazioni per tag seguono `originalId`: il rimborso riduce l'importo dei tag dell'originale. |
| **Mese chiuso** | I metadati di movimenti di un mese chiuso restano modificabili. | Non cambiano nessuna cifra del periodo. La modifica è tracciata nell'audit con la data reale. |
| **Ritiro di un esercente** | Diventa `retired`. I movimenti che lo citano lo mostrano ancora, ma non si propone più per i nuovi. | Nessuna storia persa. |
| **Backup** | Il formato passa a v4 e aggiunge `records`, ordinati per `kind` e `id`, nel checksum. | Ripristino completo del libro. |
| **Ripristino** | Una copia v4 ripristina i record così come sono. Una copia v2 o v3 ripristina un libro senza metadati, valido. `verify` controlla I1–I3 sulla copia preparata prima dell'attivazione: un record orfano blocca l'attivazione con `INTEGRITY_ERROR`. | Una copia incoerente non diventa mai il libro attivo. |
| **Purge** | I record vengono eliminati insieme al libro. | Stesso perimetro degli altri store del libro. |

## 6. Esercenti (D60)

La normalizzazione è deterministica e locale:

1. Maiuscole.
2. Rimozione della punteggiatura.
3. Rimozione dei suffissi numerici, cioè numeri di negozio o terminale.
4. Compressione degli spazi.

Si cerca prima un alias `exact`, poi il `prefix` più lungo; a parità di lunghezza vince l'id più basso, quindi il risultato è sempre lo stesso. Esempio: `AMZN MKTP IT*2K4` → `AMZN MKTP` → `amazon`.

- **Apprendimento.** Quando l'utente corregge l'esercente di un movimento, l'app propone di ricordare l'associazione. Solo con la sua conferma scrive un alias con `origin: 'learned'` tramite `meta.put`: è tracciato, modificabile e rimovibile.
- **Descrizione originale.** Resta sempre in `reason` ed è mostrata nel dettaglio.

## 7. Replay, migrazioni, compatibilità

> D66: i numeri di versione di questo documento (database 3, backup v4) sono provvisori. C1 dichiara la capacità `c1-metadata` e i numeri si assegnano nel registro di `P03-COMPATIBILITY.md` all'integrazione autorizzata. Le regole di C1 non cambiano.

- **Replay.** Il ledger non è toccato: il replay dà lo stesso risultato con o senza metadati. Lo stato di `records` si ricostruisce dall'audit (I3).
- **Migrazione v2 → v3.** `onupgradeneeded` crea solo lo store, senza riscrivere dati, in modo idempotente.
- **Non-downgrade.** Una build v2 che trova un database v3 si ferma (S02).
- **V4.2.** La migrazione resta separata e non coinvolta.

## 8. Errori, concorrenza e rollback

- **Errori.**
    - `META_INVALID`: schema.
    - `META_TARGET_MISSING`: I1/I2.
    - `META_VERSION_CONFLICT`: concorrenza.
    - `META_LIMIT`: limiti di § 2.
    - `SENSITIVE_TEXT`: testi.
    - Un comando rifiutato non scrive nulla.
- **Concorrenza.** Due schede che modificano lo stesso record: la seconda riceve `META_VERSION_CONFLICT`. L'interfaccia rilegge e mostra il valore attuale senza sovrascrivere.
- **Rollback.** Atomicità per transazione e per piano. Un errore a metà di una correzione annulla tutti e quattro i passi. Rollback di una release: non-downgrade più ripristino di una copia precedente.

## 9. Test richiesti prima del merge di C1

- Proprietà: I1–I6 su libri sintetici casuali, idempotenza dei comandi ripetuti, conflitto di versione.
- Iniezione di guasti tra i passi di una correzione: nulla scritto, libro identico.
- IndexedDB nativo: upgrade v2 → v3, backup e ripristino v2/v3/v4, record orfano rifiutato in staging.
- Prestazioni: 50.000 record letti nel perimetro approvato.

## 10. Domande per la revisione

1. I3: la verifica completa dall'audit va eseguita a ogni `verify`, oppure solo sulle copie in staging per contenere i tempi su iPhone?
2. `meta.*` nei piani D36: il limite di 16 passi basta per la correzione (4 passi). Per le ricategorizzazioni multiple serve invece C3.
