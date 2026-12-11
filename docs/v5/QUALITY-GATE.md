# Phase 01 · Quality Gate

Candidato iniziale `881987d7b72853d2ccfe8f7abf20e23b1ae142bf`. L'harness iPhone è statico e si pubblica manualmente su una nuova origine QA. Il runtime V4.2 e il suo bundle rimangono separati.

| Prova | Scenario avversariale | Esito atteso |
|---|---|---|
| ADV01 | Giroconto sullo stesso conto con commissione | `INVALID_TRANSFER`, libro invariato |
| ADV02 | Sostituzione prima dello storno dell'originale | `REPLACEMENT_REVERSAL_DATE`. Se coincidenti, storico senza doppia spesa |
| ADV03 | Backup con SHA valido e giorno civile incompatibile con istante e fuso | `CLOCK_DATE_MISMATCH` |
| ADV04 | Saldo as-of eccede il limite mentre il saldo finale rientra | `AMOUNT_LIMIT` prima del commit |
| ADV05 | Rimborsi su più righe, restore e cambio generazione | Tetto cumulativo conservato, contesto scaduto respinto, retry con contesto attuale idempotente |
| ADV06 | Storno ripetuto e riapertura di mesi dipendenti | Secondo storno respinto, storico chiuso invariato, chiusure successive invalidate |
| ADV07 | Guasto al cambio del puntatore, purge ripreso, restore obsoleto | Controllo invariato, pulizia completata, lineage ritirata respinta |
| ADV08 | SHA valido con riferimento a un conto assente | `ACCOUNT_NOT_AVAILABLE` |
| ADV09 | Abort nativo dopo richiesta `put(control)`, nuova connessione e retry | Catalogo invariato, retry attiva il candidato, vecchia generazione respinta |
| ADV10 | Secondo purge durante il primo | `PURGE_PENDING`, primo job riprendibile |

## Riproduzione

Dalla radice del repository, con Playwright di test e Chromium preparati come per la V4.2:

```sh
npm test
npm run test:browser
node engine/qa/core.test.js
node engine/qa/adversarial.test.js
node --test engine/qa/browser.test.mjs engine/qa/iphone/smoke.test.mjs
node engine/qa/stress.mjs
python3 engine/qa/iphone/build.py /tmp/Wealth-OS-V5-Core-QA.zip
node engine/qa/iphone/fixtures.mjs /tmp/wealth-v5-fixtures
```

Per il pacchetto servono Python 3 e Inkscape. Le dipendenze runtime del motore non cambiano. Il generatore copia le sole dipendenze relative dell'harness, lega i byte degli asset a SHA-256 nel service worker e include il commit corrente. Costruisci da un working tree verificato, con directory di destinazione già esistente. `smoke.test.mjs` controlla il comportamento del pacchetto effettivamente estratto. [Guida Cloudflare](QA-CLOUDFLARE.md) e [checklist iPhone](QA-IPHONE-CHECKLIST.md).

La prova con due schede non dimostra l'identità delle partizioni tra Safari e standalone. La prova iniettata di quota esercita una vera transazione IndexedDB. La riproduzione fisica della quota usa un cap DevTools e va dichiarata bloccata quando il cap non viene applicato. Un arresto improvviso dell'OS e l'eviction rimangono verifiche distinte.
