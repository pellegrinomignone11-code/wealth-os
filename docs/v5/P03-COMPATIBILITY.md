# P03 — Strategia unificata di compatibilità (D66)

Stato: **proposta per revisione Codex**. Vale per C1, C2 (compreso D65), D36, D71, D72 e F003-1. Nessuna modifica al motore prima della revisione indipendente di C1 e C2.

## 1. Situazione verificata nel codice

| Asse | Oggi | Dove | Già usato da |
|---|---|---|---|
| Database IndexedDB | 2 | `ACCOUNT_VERSIONS.database`, `indexed-db.js` | Phase 02 (store dei conti) |
| Dataset | 1, 2 | `VERSIONS.dataset`, `ACCOUNT_VERSIONS.dataset` | 1 nucleo, 2 conti |
| Backup (involucro) | 1, 2, **3** | `snapshot.js`, `plan.js` | 1 nucleo, 2 conti, **3 piani D36** (dataset 2 con marcatori di piano) |
| Ledger Archive | formato 1, dataset noti `[1, 2]` | `compat/ledger-archive.js` | Prototipo, non collegato al motore |

Fatti che guidano la strategia:

- **F-1.** Il backup ordinario contiene il registro dei comandi, e il ripristino lo riesegue con il **planner corrente**. Ogni cambiamento alle regole dei comandi è quindi anche un cambiamento di compatibilità dei backup.
- **F-2.** Una build che apre un database IndexedDB di versione maggiore riceve `VersionError` e si ferma con `INCOMPATIBLE_DATABASE`. È l'unico rifiuto che una build già distribuita applica da sola, senza conoscere i contratti futuri.
- **F-3.** Una build precedente non legge campi o marcatori che non conosce. Un indicatore scritto nel libro non la ferma.
- **F-4.** Il kernel di compatibilità ricostruisce `refund-total` solo dagli eventi `refund`. Con lo storno di un rimborso (D65), un kernel precedente calcolerebbe un totale diverso dal claim. Il libro sarebbe rifiutato come corrotto e non come più recente, e l'utente vedrebbe un errore d'integrità su dati sani.
- **F-5.** Il backup 3 ha già un significato (piani D36). Il "backup 3" proposto nella prima stesura di C2 lo avrebbe riusato: proposta ritirata.

Conclusione, nel senso di D66: il fatto che il vecchio nucleo accetti eventi con più righe **non** rende sicuro un rollback. Una build precedente non saprebbe rieseguire i comandi nuovi (F-1), ricostruirebbe claim diversi (F-4) e non si fermerebbe da sola (F-3).

## 2. Principi

1. **Numeri mai riutilizzati.** Ogni asse cresce soltanto. Un numero, una volta assegnato, mantiene per sempre il suo significato, anche se il contratto che lo usava viene ritirato.
2. **I contratti nominano capacità, non numeri.** C1, C2 e D65 dichiarano una capacità. Il numero di versione si assegna nel registro (§ 3) al momento dell'integrazione autorizzata. Così l'ordine di rilascio non costringe a rinumerare i documenti.
3. **Rifiuto chiaro, mai lettura a metà.** Una build che non conosce una capacità rifiuta con `BOOK_FROM_NEWER_RELEASE` o `BACKUP_FROM_NEWER_RELEASE`, prima di scrivere qualsiasi cosa.
4. **Capacità dichiarate uguali a quelle dedotte.** Come per i marcatori D36 (F002-1), il lettore ricava le capacità dal contenuto e le confronta con quelle dichiarate. Una differenza dà `INVALID_CAPABILITY`.
5. **Versione minima in scrittura.** Un backup usa la versione più bassa che rappresenta il suo contenuto, come fa oggi `encodeBackup` per i piani. Un libro che non usa le funzioni nuove resta ripristinabile dalle build precedenti (D21: un solo file principale).
6. **Le regole nuove non toccano i comandi vecchi.** Un comando che era valido resta valido e produce lo stesso evento (ADR-001, D20). Le regole nuove si applicano solo ai campi nuovi.

## 3. Registro delle capacità

| Capacità | Contratto | Cosa cambia | Database | Dataset / regole | Involucro del backup |
|---|---|---|---|---|---|
| `d36-plans` | D36 | Marcatori di piano nel registro | — | — | **3** (esistente, invariato) |
| `c1-metadata` | C1 | Store `records`, comandi `meta.*`, I3 al ripristino | **sì** (nuovo store) | sì | nuovo |
| `c2-split` | C2 | `split`, `allocation`, `confirmed` e `money.correct` nei comandi | no | sì (vocabolario dei comandi) | nuovo |
| `d65-refund-reversal` | D65 | Storno di un rimborso; derivazione del claim | no | sì (claim e kernel) | nuovo |
| `d71-period-adjustment` | D71 | Claim `historical-adjustment` (riferimento permanente, rettifiche distinte dai consumi) | no | sì (claim e metriche) | nuovo |
| `d72-reclassification` | D72 | Evento `reclassification`, claim `reclassification` | no | sì (nuovo tipo di evento e kernel) | nuovo |
| `f003-1` | F003-1 | Il rimedio non è ancora descritto nel repository. | da definire | da definire | da definire |

F003-1 resta un blocco di produzione aperto. Questa strategia non ipotizza il suo rimedio. Se richiederà un cambio di formato, entrerà nel registro come capacità e con le stesse regole. Nessuna capacità di questa tabella va in produzione prima della chiusura di F003-1, della durabilità strict e della certificazione fisica.

## 4. Proposta per i formati

**Database.** La prima integrazione che contiene una capacità P03 porta il database alla versione successiva non ancora usata, che oggi sarebbe 3. Lo fa anche se contiene solo C2, perché F-2 è l'unico modo per fermare le build precedenti. Se C1 arriva insieme, condivide lo stesso passaggio. Se arriva dopo, prende il numero seguente. L'aggiornamento:

- crea solo gli store necessari, senza riscrivere dati, in modo idempotente;
- è preceduto da un backup automatico nel formato precedente, verificato e conservato, come punto di ritorno (§ 6);
- si verifica sul database nativo: una build precedente si ferma con `INCOMPATIBLE_DATABASE`, senza cancellare né riparare nulla (non-downgrade).

**Libro.** I metadati del libro aggiungono `capabilities`, un insieme ordinato. La capacità entra nella stessa transazione del primo comando che la usa. La verifica del libro (`verify`) confronta l'insieme dichiarato con quello dedotto (principio 4).

**Backup.** L'involucro 4, mai usato finora, ha lo stesso schema e aggiunge `capabilities` nel payload, coperto dal checksum. Le regole di scrittura e lettura:

- un libro con sole capacità note alle build precedenti continua a produrre 1, 2 o 3 (principio 5);
- un libro con almeno una capacità P03 produce sempre 4;
- 4 include anche `d36-plans` quando ci sono piani, e il lettore applica `verifyPlanMarkers` come oggi;
- un lettore accetta 4 solo se conosce tutte le capacità dichiarate; le build precedenti rifiutano 4 come `INCOMPATIBLE_BACKUP`;
- 1, 2 e 3 restano esattamente come sono, compresa la regola che 3 non contiene capacità P03.

**Ledger Archive.** Resta un prototipo (ADR-001). Prima che un libro con capacità P03 possa essere archiviato, servono il formato archivio 2 con `capabilities`, gli store e i record di C1, e un kernel che conosca D65 (storni di rimborsi in `refund-total`). L'archivio 1 non si produce mai per un libro con capacità P03 e i suoi dataset noti restano `[1, 2]`.

**Kernel di compatibilità.** Il kernel corrente impara D65 (il claim è la somma dei rimborsi meno i loro storni) e verifica `split` (S1 di C2). La copia congelata `compat/frozen/r245bf7e` non si modifica: serve a dimostrare che un libro senza capacità P03 dà lo stesso risultato prima e dopo.

## 5. Compatibilità dei comandi

- Il corpus sintetico (D20) aggiunge backup 1, 2 e 3 prodotti dalla build attuale. Ogni build P03 li deve ripristinare con saldi, claim e checksum identici.
- I comandi con i soli campi precedenti mantengono la semantica precedente; per esempio, `refund` con `categoryId` resta il percorso a una categoria.
- I campi nuovi (`split`, `allocation`) e lo storno di un rimborso sono ammessi solo da build che conoscono la capacità. Una build precedente li rifiuta in fase di ripristino, prima di scrivere, grazie all'involucro 4.
- Il ripristino di un involucro 4 da parte della build corrente riesegue i comandi P03 con le regole della loro capacità. Un comando con `confirmed` (C2 § 3) si riesegue sullo stesso stato, quindi dà le stesse parti. Una differenza in fase di ripristino è un errore d'integrità, non un `REFUND_RESIDUALS_CHANGED`. I test di replay verificano che gli eventi ricostruiti siano identici, byte per byte, a quelli dell'esportazione.

## 6. Rollback

1. **Prima del primo uso di una capacità P03.** Il rollback dell'app non è possibile dopo l'aggiornamento del database (F-2). Si ripristina il backup automatico precedente all'aggiornamento in una build precedente. È una procedura esplicita, documentata e provata nei test.
2. **Dopo il primo uso.** Un libro con capacità P03 non si può riportare a una build precedente senza perdere dati, perché quelle build non sanno rappresentarlo. La strada è una correzione in avanti, con una nuova build. La build precedente si ferma con un messaggio chiaro e non tocca i dati.
3. **Ritiro di un contratto.** I numeri restano assegnati (principio 1). Una build che ritira una funzione continua a leggere i libri che la usano.

## 7. Test richiesti

- **Non-downgrade.** Database aggiornato aperto dalla build attuale: deve dare `INCOMPATIBLE_DATABASE`, dati intatti, nessuna scrittura.
- **Matrice di ripristino.** Backup {1, 2, 3, 4} × build {attuale, P03}: ogni combinazione deve dare l'esito atteso; nessuna lettura parziale.
- **Capacità.** Dichiarate e dedotte devono coincidere; una manomissione deve dare `INVALID_CAPABILITY`; una capacità sconosciuta deve dare `*_FROM_NEWER_RELEASE`.
- **Kernel.** Con storni di rimborsi, il claim e la ricostruzione dagli eventi devono coincidere; la copia congelata deve restare invariata sui libri senza capacità P03.
- **Ledger Archive.** Un libro con capacità P03 deve essere rifiutato dall'archivio 1.
- **Pre-aggiornamento.** Il backup automatico deve essere verificato e il suo ripristino in una build precedente deve dare saldi identici.
- **iPhone (fisico).** Aggiornamento, non-downgrade e ripristino sul dispositivo. Fino all'esecuzione restano NOT RUN.

## 8. Domande per Codex

1. Database aggiornato anche quando arriva solo C2 (proposta), oppure un'altra barriera che le build precedenti rispettano?
2. `capabilities` nei metadati del libro, oppure in uno store di controllo separato, già letto prima della verifica?
3. Involucro 4 sempre con `capabilities`, anche con un insieme vuoto, oppure mai prodotto per libri senza capacità P03 (proposta)?

## Aggiornamento FC-04 (17/12/2026) — database Phase 03 versione 4

Il database Phase 03 (`wealth-os-phase03`, nell'app QA `wealth-os-p03-qa`) passa dalla versione 3 alla **4**, con gli
stessi store. Il passaggio non cambia dataset (3) né involucro di backup (4): è una barriera di protocollo (F-2) contro le
build QA precedenti (85927fd, 27be097, 0c44ada), che aprono la versione 3. La transazione di upgrade marca come «da
verificare» i libri con capacità `d77-association`; nessuna scrittura li raggiunge prima della guardia D83
(`BOOK_UNVERIFIED`). Procedura, prove e limiti: `P03-FC-CLOSURE.md` § FC-04.
