# D35 · Durable Financial Operations

Approvato dal Founder il 12 dicembre 2026. Branch `claude/d35-durable-signature`, baseline PR #13 @ `4b37ee7`.
Contratti condivisi con D36 (Claude Code): `D35-D36-CONTRACTS.md`.

## Cosa cambia

Signature (Home, Quick Entry con Spesa · Entrata, schermate secondarie) usa il motore persistente IndexedDB al posto di `memoryStore` + `localStorage`. Il motore, le API dei moduli, il formato dei dati e lo schema del database restano invariati: si usano `openAccountsIndexedDB` e `createEngine` così come sono.

- **Unica fonte autorevole.** Importi, movimenti, annullamenti, preautorizzazioni e riconciliazioni stanno solo in IndexedDB (database `wealth-os-experience`, separato da quelli di produzione e di QA del motore).
- **Conferma dopo il commit.** "Registrata" compare solo quando `engine.dispatch()` è risolto, cioè dopo l'evento `complete` della transazione IndexedDB. Se la transazione fallisce (quota, accesso negato, chiusura) non compare nessuna conferma, il foglio resta aperto con quanto digitato e non resta nulla di parziale.
- **Indice di Quick Entry ricavato dal registro.** Esercente (`reason`), metodo (carta o conto), tipo, data e ora (`clock.timestamp` dell'audit) sono letti dal registro dei comandi del motore. Nessun dato salvato a parte. Il libro dimostrativo registra le spese passate con l'ora sintetica tramite l'orologio del motore di preparazione, quindi i suggerimenti restano quelli approvati.
- **localStorage solo per preferenze di interfaccia** (`wealth-os-experience-ui-v1`): etichette dimostrative delle preautorizzazioni, elementi scartati, abbinamento visivo dopo un rilascio, tempi di Quick Entry. Cancellarle non cambia nessuna cifra (provato).
- **Concorrenza.** Una scheda rimasta indietro riceve `STALE_CONTEXT` dal CAS del motore: lo stesso comando, con lo stesso id, viene ripetuto con il contesto aggiornato (al massimo 3 tentativi). Il motore lo registra una volta sola o restituisce il risultato già durevole. Le altre schede si aggiornano tramite `BroadcastChannel` quando non hanno un foglio aperto.
- **Prima apertura atomica.** Il libro dimostrativo viene preparato in memoria e attivato in IndexedDB con una sola attivazione: un'apertura interrotta non lascia un libro parziale. Se due schede aprono insieme per la prima volta, vince la prima attivazione.
- **Persistenza del dispositivo.** All'avvio si chiede `navigator.storage.persist()`; decide il browser.
- **Render.** Con letture asincrone più lente, un render della Home superato non sovrascrive più un foglio aperto nel frattempo (contatore di render in `main.js`). È stato trovato dai test D35.

Il vecchio record `wealth-os-experience-v1` in localStorage, scritto dalle versioni precedenti del prototipo, non viene letto né cancellato.

## Verifiche

`prototypes/experience/experience.test.mjs` costruisce il pacchetto esatto del commit e lo usa in Chromium con IndexedDB reale.

| Requisito | Prova | Esito |
|---|---|---|
| Home raggiungibile, nessun errore runtime | test 1 | PASS |
| Persistenza di entrate e uscite, metriche aggiornate | test 2: entrate, uscite e liquidità dopo il ricaricamento | PASS |
| Riapertura, IndexedDB unica fonte | test 3: localStorage contiene solo preferenze, nessun importo; cancellato, le cifre restano | PASS |
| Idempotenza | test 4: doppio tocco su Registra, un solo movimento anche dopo la riapertura | PASS |
| Errori di storage | test 5: `QuotaExceededError` iniettato nelle scritture IndexedDB, messaggio, nessuna conferma, nulla dopo la riapertura | PASS |
| Annullamento e metriche | test 6: storno durevole, flussi del mese, liquidità e patrimonio tornano ai valori iniziali, anche dopo la riapertura | PASS |
| Concorrenza | test 7: scheda indietro e due conferme simultanee da due schede, 4 entrate registrate una volta ciascuna | PASS |
| Liquidità e riconciliazione | test 8 | PASS |
| Motore e moduli in Node | `candidate.test.js` CAND02: id ripetuto, annullamento, indice dal registro, `QUOTA` senza conferma | PASS |
| Design invariato | Home, Quick Entry ed Entrata identiche al pixel rispetto a `404640f` con orologio fisso | PASS |

Tempi misurati in Chromium (contenitore cloud): prima apertura con preparazione del libro 0,6 s; riapertura 0,4 s; aggiornamento della Home 0,3 s; apertura di Quick Entry 0,06 s.

## Limiti e gate

- **Safari e iPhone reale: BLOCKED.** Comportamento di IndexedDB in Safari, rimozione dei dati dei siti non installati dopo inattività, navigazione privata, quota fisica. Il pacchetto QA aggiornato serve a questa verifica.
- **Durabilità `strict`.** L'adattatore usa la durabilità predefinita del browser. La richiesta di valutare `strict` è passata a Claude Code, perché l'adattatore è codice del motore.
- **Riconciliazione.** Resta un flusso di comandi riprendibile finché D36 (Claude Code) non introduce l'esecuzione in un'unica transazione. Signature non cambia: usa le stesse firme.
