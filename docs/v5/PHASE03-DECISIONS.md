# Phase 03 — Transaction Intelligence · Decisioni e baseline

Riferimenti: piano tecnico approvato (Claude Doc «Wealth OS — Phase 03 Transaction Intelligence · Piano tecnico») e Master Specification V5.0.

## Baseline

| Elemento | Valore verificato il 15/12/2026 |
|---|---|
| Ramo | `claude/phase03`, creato da `9d408ffdfe74d0f7f6157051ff53b0a884829913` |
| Origine | Testa della Draft PR #20 (`claude/unified-foundation`), verificata su GitHub prima della creazione |
| Non integrato | Draft PR #22 (`claude/qa-center-007`, candidato `7e6955f`, in attesa del Gate 009): resta fuori finché non è autorizzata |
| Aggiornamenti della Foundation | Solo dopo autorizzazione, con merge esplicito e checkpoint di regressione |
| Produzione | Invariata, V4.2 |
| Requisiti di produzione aperti | F003-1, durabilità IndexedDB strict, certificazione fisica definitiva |

## Isolamento (D64)

Le funzioni della Phase 03 esistono solo nelle build compilate con `--phase03` (definizione `__PHASE03__`). La build normale e il pacchetto QA della Foundation non le contengono e restano identici alla baseline.

Il pacchetto QA della Phase 03 è separato in tre punti:

- **Ambito:** `wealth-os/app-p03-qa/`, distinto dal pacchetto della Foundation.
- **Database:** `wealth-os-p03-qa`, distinto sia da `wealth-os-v5` sia dagli archivi di produzione.
- **Origine:** va pubblicato su un'origine HTTPS QA dedicata, mai sull'origine di produzione.

## Decisioni

| # | Decisione | Applicazione |
|---|---|---|
| D59 | C1 approvato: nuovo store `records` nello stesso database IndexedDB. I metadati sono autorevoli, versionati e tracciabili; entrano in backup, ripristino, verifiche d'integrità e migrazioni. | Contratto dettagliato in `P03-C1-METADATA.md`, in revisione mirata prima dell'implementazione. Comportamento definito per storno, correzione, sostituzione e ripristino. Nessuna riscrittura silenziosa della storia. |
| D60 | Esercente dedicato nei metadati; la descrizione originale resta intatta. Normalizzazione e alias locali, modificabili e tracciabili. | `P03-C1-METADATA.md` § Esercenti. |
| D61 | C2 approvato. Rimborsi sia per categorie esplicite sia proporzionali. La parte proporzionale si calcola sui residui rimborsabili delle singole parti, in centesimi esatti, con *largest remainder* e criterio deterministico. Il residuo complessivo e quello di ogni categoria non si superano. | Contratto `P03-C2-SPLIT-REFUND.md` aggiornato con D65–D67, in revisione Codex. Casi da coprire: rimborsi multipli, storni, correzioni, categorie archiviate, periodi chiusi, split su carta di credito. |
| D62 | Approvato l'obiettivo di C3: operazioni massive atomiche, idempotenti e tracciabili. Il limite di 2.000 comandi è un candidato tecnico; l'obiettivo di 1.000 righe resta. | Contratto da definire prima dell'implementazione: concorrenza, quota, rollback, identità del lotto, replay, backup e prestazioni. Claude Code entra a contratto approvato. Le parti di M1 che non dipendono da C3 procedono. |
| D63 | Accessi progressivi dalla Home a Movimenti, Financial Radar e Spending Intelligence. Composizione libera, purché restino gerarchia, tipografia, leggibilità, carattere premium e informazioni principali. | Screenshot reali prima e dopo. Il test visivo distingue la modifica autorizzata (build `--phase03`) dalle regressioni (build approvata, ancora identica al pixel). Conti, Quick Entry e navigazione restano invariati. |
| D64 | Avvio immediato della Phase 03 su `claude/phase03`. | Baseline verificata (sopra). PR #22 non integrata. Funzioni isolate in QA con database e origine separati. |
| D65 | C2-A approvato: storno di un rimborso registrato per errore. Ripristina esattamente le ripartizioni del rimborso, aggiorna in modo atomico claim e residui, impedisce gli storni duplicati, conserva la storia, rispetta periodi chiusi, carte chiuse e correzioni, ed è coerente tra replay, backup e ripristino. Nessun ricalcolo proporzionale. | `P03-C2-SPLIT-REFUND.md` § 6.2 e § 6.5. In revisione Codex. |
| D66 | Obiettivo di C2-B approvato, numero di versione no. Serve una strategia coordinata per C1, C2, D36 e F003-1, senza riusare versioni esistenti per contratti incompatibili, che verifichi Ledger Archive, compatibilità dei comandi e non-downgrade del database. Un rollback non è sicuro solo perché il vecchio nucleo accetta eventi con più righe. | `P03-COMPATIBILITY.md`: registro delle capacità, numeri assegnati all'integrazione e mai riusati. In revisione Codex. |
| D67 | C2-C approvato: split delle entrate fuori dal perimetro iniziale. Restano il limite di 10 categorie per split, la ripartizione proporzionale come predefinita e quella esplicita come alternativa. | `P03-C2-SPLIT-REFUND.md` § 2–3. |
| D68 | **Financial Context Protection.** Ogni operazione finanziaria deve essere vincolata al libro, alla generazione, alla revisione e alle condizioni economiche confermate dall'utente. Un retry automatico è consentito esclusivamente quando preserva integralmente il significato finanziario dell'operazione. Se cambiano condizioni rilevanti, importi, residui, destinazioni o altri elementi della conferma, interrompere la registrazione e richiedere una nuova conferma esplicita. Nessuna operazione pendente può essere trasferita automaticamente a un altro libro. | M1: `f5a7133` (libro, generazione) e `aadef47` (revisione tramite il CAS del motore, condizioni economiche, `CONDITIONS_CHANGED`). Contratti: C2 § 3, D72 § 3 |
| D69 | **Economic Aggregation Integrity.** Ogni movimento economico deve essere contabilizzato una sola volta nelle aggregazioni complessive. Le spese suddivise contribuiscono alle categorie secondo gli importi effettivi delle singole parti. La somma delle parti deve coincidere esattamente con il totale. I tag multipli non moltiplicano il valore economico del movimento. I filtri combinati deduplicano i movimenti. I rimborsi riducono le spese secondo le attribuzioni effettive. Gli storni neutralizzano gli effetti economici delle operazioni originarie. Trasferimenti e regolazioni tecniche non costituiscono consumi. Le rettifiche storiche restano distinguibili dai consumi ordinari. La regola vale per Movimenti, Home, Budget, Spending Intelligence, esportazioni e future analisi. | C2 § 6.7; D72 § 4. Conformità di M1 in `P03-CHECKPOINT-CODEX.md` § 3 |
| D70 | **Historical Period Protection.** Le sostituzioni di movimenti devono essere riconosciute dal motore come operazioni specifiche, validate atomicamente e verificabili durante il replay. Non deve essere possibile aggirare la protezione dei periodi chiusi mediante sequenze di comandi generici o piani D36. Preservare i percorsi espliciti D26, D71 e D72. Nessuna modifica silenziosa della storia certificata. | C2 § 6.3 (D70). Analisi dei percorsi generici in `P03-CHECKPOINT-CODEX.md` § 3 |
| D71 | Percorso A di D26 precisato: la rettifica ha la data effettiva della correzione, nel periodo corrente purché aperto, con riferimento permanente al periodo originale. Nessuna retrodatazione automatica al primo mese dopo l'ultima chiusura. Se la data corrente è in un periodo chiuso serve una decisione esplicita compatibile con le regole di chiusura. Le rettifiche storiche restano distinguibili dai consumi ordinari | `P03-C2-SPLIT-REFUND.md` § 6.5, § 6.7. Capacità `d71-period-adjustment` |
| D72 | Progettazione approvata di un evento dedicato alla riclassificazione delle spese di periodi chiusi, senza obbligo di riapertura. Requisiti: rendiconto originale preservato, analisi aggiornate per categoria, patrimonio, liquidità, entrate e spese complessive invariati, nessun consumo nuovo nel periodo corrente, operazione atomica, idempotente e tracciabile, rispetto di split, rimborsi, budget, backup e replay. Rendiconto storico e analisi aggiornata distinti. La riapertura motivata resta un'alternativa | `P03-D72-RECLASSIFICATION.md`. Capacità `d72-reclassification`. Non implementato |

## Stato di M1 · Smart Transaction History

La prima versione utilizzabile copre le funzioni che usano solo i contratti esistenti:

- cronologia per giorno;
- riepilogo mensile dal ledger;
- ricerca locale e filtri combinabili, con conteggio e azzeramento;
- dettaglio del movimento, con rimborsi collegati, residuo rimborsabile e storico;
- Ripeti, tramite Quick Entry;
- Annulla, tramite storno;
- Rimborso, con il tetto del motore;
- selezione multipla ed esportazione CSV con neutralizzazione delle formule.

M1: direzione grafica definitiva approvata, senza ulteriori revisioni estetiche in questa fase; resta la verifica tecnica indipendente. Le rifiniture richieste sono applicate senza cambiare l'impostazione grafica:

- date dei filtri in formato italiano (gg/mm/aaaa, con verifica della data di calendario) e chip del periodo in italiano;
- segnaposto «Cerca movimenti»;
- selezione multipla con l'azione testuale «Seleziona» / «Fine»;
- nel rimborso, importo del rimborso, residuo rimborsabile e residuo dopo il rimborso sono righe distinte;
- il riepilogo mensile indica la qualità come la Home: «Incompleto · importo di differenze da classificare» per qualsiasi mese, con la stessa regola di `monthFigures`.

Hardening mirato (Consolidated Contract Review su `f1259a5`):

- ogni operazione di Movimenti è vincolata al libro e alla generazione in cui è stata preparata, comprese Ripeti, selezione, esportazione e conferme in sospeso;
- dopo un ripristino o un cambio di libro, quello che apparteneva al libro precedente viene ritirato, mai trasferito;
- le date impossibili nei filtri sono rifiutate senza eccezioni.

Riproduzione sulla baseline e prova sul candidato: `P03-C2-ALIGNMENT.md` § 1, test `history.context.test.mjs`.

D68, condizioni economiche: un rimborso o un annullamento sono registrati solo se il movimento ha ancora lo stato, il residuo e i rimborsi visti alla conferma. Altrimenti non si scrive nulla e il foglio chiede una nuova conferma con i valori aggiornati. Dettagli in `P03-CHECKPOINT-CODEX.md` § 2.

Implementazione integrata M1 + M2 (mandato del 16/12 e `Phase-03-Consolidated-Engineering-Gate.md`): C1, C2, D65, D70, D71 e D72 sono implementati, con la compatibilità D66, la proiezione condivisa D69 e la rimozione della protezione temporanea M1 dopo i test D71. Consegna, evidenze e finding residui: `P03-DELIVERY-M1-M2.md`. Il candidato non è certificato e attende il gate indipendente.

**Gate M1+M2 (Codex, 16/12/2026): GO funzionale sul candidato `334a9b6`.** Dopo il gate: EB-01 risolto e direttiva Feature-First (`e15c54e`).

Stato delle funzioni precedenti (aggiornato con M3/M4):

| Funzione | Stato |
|---|---|
| Note e tag (C1) | Completa nell'app |
| Split, rimborsi per categoria, storno del rimborso (C2, D65) | Completa nell'app |
| Rettifica D71 e riclassificazione D72 | Complete |
| Modifica tracciata (storno più sostituzione, D70) | Completa |
| Gestione esercenti e regole | Completa nell'app (P03-T1, Altro → Esercenti e regole) |
| Categorie personalizzate | Completa nell'app (P03-T2, Altro → Categorie) |
| Archiviazione delle categorie | Completa (P03-T3, `CATEGORY_ARCHIVED` nel motore) |
| Ricategorizzazione multipla e tag multipli | Completa (P03-T4, Movimenti → Seleziona → Modifica, piano D36 fino a 16) |

Le attività P03-T1–T4 sono completate nel candidato finale di Phase 03 (`PHASE03-FINAL.md`, `P03-M5.md`).

## Stato di M3 · Financial Radar e M4 · Smart Import

Implementati nel candidato integrato (capacità `m3-radar` e `c3-import`), solo nella build Phase 03 QA. Contratti, matrice dei requisiti, test, benchmark e finding: `P03-M3-M4.md`. Non certificati: attendono il gate indipendente.

## Stato di M5 · Spending Intelligence e chiusura di Phase 03

Candidato unico di Phase 03 (mandato «Final Feature Completion», 16/12/2026): M5, P03-T1–T4, F-2 (registrazione anticipata solo per pagamenti avvenuti, con data esplicita), giroconti importati senza doppio conteggio, Signature Editorial sulle schermate secondarie. Capacità nuova: `m5-intelligence`. Contratti: `P03-M5.md`; consegna: `PHASE03-FINAL.md`. Non certificato.

## D73 — Operazioni multiple (Product Owner, 17/12/2026, definitiva)

Il limite resta di **16 comandi atomici** per operazione (piano D36 verificato). Oltre il limite l'operazione viene rifiutata per intero prima di ogni scrittura, con il messaggio «Al massimo 16 movimenti per operazione», senza modifiche parziali. Non si sviluppa ora un nuovo contratto: l'estensione è registrata come EB-15.

## D74 — Classificazioni analitiche delle categorie personalizzate (Product Owner, 17/12/2026, definitiva)

Le categorie personalizzate (P03-T2) hanno le due dimensioni indipendenti: fissa / variabile / non classificata ed essenziale / discrezionale / non classificata.

- **Suggerimenti.** Ognuno porta il proprio motivo; sono modificabili e mai imposti. In ordine:
  - dalla categoria predefinita;
  - dalla scelta sulla categoria madre, o dalla madre predefinita;
  - dall'icona scelta.

  Senza alcuna base la categoria resta non classificata.
- **Precedenza.** Prima la scelta sul singolo movimento, poi la scelta sulla categoria. Per una sottocategoria la scelta sulla madre resta un suggerimento.
- **Analisi discrezionali.** Stile di vita e opportunità usano solo classificazioni confermate.

## D75 — Sufficienza analitica (Product Owner, 17/12/2026, definitiva)

- Le soglie di `P03-M5.md` § 3 sono approvate. Restano centralizzate in `THRESHOLDS` (oggetto congelato), documentate e verificate dai test.
- La stagionalità su 24 mesi si presenta come «possibile tendenza stagionale», mai come certezza statistica.
- Le variazioni percentuali di un periodo in corso dichiarano sempre i giorni trascorsi e che il confronto è con l'intero periodo precedente.

## Direzione estetica approvata (17/12/2026)

Signature Editorial è approvata. Per la futura fase Signature Experience, senza un ciclo grafico separato, sono registrati:

- progressive disclosure nel dettaglio delle scadenze;
- una panoramica di Analisi più compatta;
- un'ulteriore evoluzione dei grafici.

## Direttiva — Signature Editorial (Product Owner, 16/12/2026)

Approvata la direzione estetica «Signature Editorial» come evoluzione del Design System per le schermate secondarie: Financial Radar, Calendario, Abbonamenti, Ricorrenze, Smart Import, Movimenti e dettagli. Home, Conti e Quick Entry restano invariati. Si integra nel prossimo ciclo insieme a M5 e alle attività P03-T1–T4, con Feature-First e Autonomous Development Protocol; nessun ciclo solo grafico; screenshot delle schermate implementate. Regole: `DESIGN-SYSTEM.md` § 13.

## Direttiva permanente — Feature-First Development Protocol (Product Owner, 16/12/2026)

La priorità attuale di Wealth OS è la completezza funzionale dell'intero prodotto, con buone prestazioni, alta qualità tecnica e la massima integrità finanziaria. L'eccellenza prestazionale e il perfezionamento commerciale sono oggetto di una fase dedicata, successiva al completamento funzionale.

1. Non rimandare problemi di integrità finanziaria, sicurezza, perdita dei dati, atomicità, compatibilità o architettura che possano compromettere lo sviluppo futuro.
2. Non interrompere lo sviluppo per ottimizzazioni prestazionali non indispensabili all'utilizzo quotidiano.
3. Correggere subito i problemi prestazionali che rendono inutilizzabile una funzionalità ordinaria o compromettono la stabilità dell'applicazione.
4. Registrare le ottimizzazioni non urgenti nell'Excellence Backlog (`EXCELLENCE-BACKLOG.md`).
5. Per ogni voce indicare causa, impatto, benchmark, soluzione proposta e dipendenze.
6. D15 resta l'obiettivo prestazionale finale, distinto dai requisiti necessari per proseguire lo sviluppo.
7. Evitare ottimizzazioni premature di funzionalità ancora in evoluzione.
8. Coinvolgere Claude Code solo per criticità strutturali, problemi bloccanti o interventi architetturali indispensabili.

Applicazione a Phase 03:

- i tempi di backup, verifica e ripristino a 50.000 movimenti non bloccano lo sviluppo e sono registrati come EB-04–EB-06;
- la fluidità delle operazioni quotidiane è verificata in `EXCELLENCE-BACKLOG.md` § 1; l'unico costo che pesava su ogni conferma (EB-01) è stato corretto subito;
- si prosegue con la certificazione funzionale M1 + M2, poi con M3 + M4;
- controlli di integrità, sicurezza e correttezza contabile invariati; requisiti obbligatori di produzione invariati (F003-1, durabilità strict, certificazione fisica).

## D76 — Financial Data Coverage (Product Owner, 17/12/2026, definitiva)

Contratto condiviso `engine/phase03/coverage.js`, riusabile dalle fasi 04–07.

- Stati: `confirmed` (periodo concluso, tutti i giorni confermati), `partial` (alcuni giorni confermati, o periodo in corso confermato fino a oggi), `unknown` (movimenti osservati, copertura non dimostrata), `none` (nessun dato), `future`, `incomplete` (differenze di riconciliazione ancora da classificare, da `suspenseDifferences`, la stessa fonte di `data.monthStatus`).
- Un giorno è confermato solo se il suo mese è chiuso (periodo certificato) o se rientra nella dichiarazione della persona (record `coverage/book`: `since`, `until` facoltativo, fino a 50 periodi esclusi). Mai dopo oggi. L’assenza di movimenti non prova l’assenza di spese; nessuna inferenza sui mesi intermedi.
- Apertura del libro, saldo iniziale e primo movimento non sono copertura: il primo movimento distingue solo `unknown` da `none`.
- La dichiarazione si fa una volta (Analisi → Copertura dei dati); l’uso quotidiano non chiede conferme. È un comando del motore (`meta.put`, capability `d76-coverage`), validato, nel backup e nel replay.
- I totali osservati restano visibili e si chiamano «osservati». Risparmio, tasso, confronti, medie, tendenze, stagionalità, abitudini, stile di vita e proiezione sono N/D se il periodo non è completo (tutti i giorni confermati e nessuna differenza aperta). Home, Movimenti, Analisi, Revisione mensile e CSV restano coerenti: stessi totali, stessa dichiarazione di incompletezza; il formato CSV non cambia.

## D77 — Economic Association Integrity (Product Owner, 17/12/2026, definitiva)

- Ogni associazione movimento↔scadenza (Radar, Smart Import C3) è validata dal motore: direzione e tipo (uscita: spesa o acquisto carta; entrata: entrata), conto o carta della scadenza, importo e direzione ricavati dal movimento registrato (netto dei rimborsi già registrati), identità e stato della scadenza, unicità (un movimento, una scadenza). Il valore inviato dall’interfaccia è ignorato.
- Un importo diverso dal previsto richiede la scelta esplicita: `final` (importo reale della scadenza, la chiude) o `partial` (pagamento parziale: la scadenza resta aperta per il resto, più pagamenti si sommano). Nessuna uguaglianza assoluta richiesta.
- Storni successivi: la scadenza torna aperta (stato «Da verificare» con motivo, nuova decisione consentita). Rimborsi successivi: copertura ridotta, segnalata. Mai riscritture silenziose.
- Contratto `contract: 'd77'` obbligatorio per i comandi nuovi (`OCCURRENCE_CONTRACT_REQUIRED`, `IMPORT_CONTRACT_REQUIRED`); il replay dei comandi già registrati mantiene la semantica originale (compatibilità). Le associazioni incoerenti dei libri QA precedenti sono segnalate in lettura (`associationState`), mai corrette in silenzio.
- Rifiuto = nessuna mutazione; C3 atomico (una riga incoerente rifiuta l’intero lotto); concorrenza e idempotenza come D36.

## D78 — Initial Liquidity Awareness (Product Owner, 17/12/2026, definitiva)

- La previsione parte dalla disponibilità effettiva di oggi. Stati: deficit già presente (`current`, con data di recupero se prevista), deficit futuro (`future`), nessun deficit nell’orizzonte (`none`, detto con l’orizzonte: «nessun deficit rilevato nei prossimi N giorni»), disponibilità sconosciuta (`unknown`, previsione N/D). Nessuna rassicurazione non supportata dai dati.

## D79 — Financial Date Integrity (Product Owner, 17/12/2026, definitiva)

- Restano distinte la data prevista della scadenza, la data effettiva del pagamento e la data contabile del movimento. Il calendario mantiene l’identità della scadenza (sua data); dettaglio e storico mostrano «Pagato il …» quando diverge. Le analisi sui pagamenti osservati (abbonamenti, storico importi) usano la data del movimento. Le date sono nel claim (`paidOn`, `payments[].date`), quindi in backup, restore e replay.

## D83 — Pre-Production Contract Correction (Product Owner, 17/12/2026, definitiva)

Opzione A della decisione aperta in `P03-FD-CLOSURE.md`, **solo per gli ambienti Phase 03 QA con dati sintetici**.

- Resta il contratto D77 corretto (Final Differential, finding 2: i pagamenti parziali precedenti contano per il netto attuale). Nessun contratto versionato e nessuna semantica finanziaria errata conservata per la compatibilità dei libri dimostrativi.
- Un libro il cui log contiene un comando di un contratto economico (`contract`) che la regola attuale rifiuta è riconosciuto come incompatibile nel suo insieme: il replay si ferma con `BOOK_CONTRACT_INCOMPATIBLE` e la causa (`commandId`, `action`, `contract`, codice originale). Verifica, copia e ripristino lo rifiutano; nessuna copia preparata, nessun ripristino parziale, nessuna riscrittura: il libro attivo resta invariato e il messaggio lo dice.
- Il reset riguarda solo la build QA ed è esplicito («Ricrea i dati dimostrativi»): attiva un nuovo libro sintetico e conserva il precedente come libro trattenuto, senza cancellarlo.
- Verifica concreta (`scripts/probes/d83-probe.mjs`, evidenza `docs/v5/evidence/d83-replay-restore.log`): libro sintetico scritto ed esportato dal motore di `85927fd` con la regola lorda → replay del libro salvato, export e ripristino: `BOOK_CONTRACT_INCOMPATIBLE`, ospite invariato; libro di controllo senza quel caso: OK; reset QA: nuovo libro attivo, libro incompatibile trattenuto intatto. Test permanenti `engine/phase03/d83.test.js` (fixture `engine/phase03/fixtures/d83-gross-rule-85927fd.json`) e IndexedDB nativo `P03-N6`.
- Nessuna deroga per i dati di produzione né ai principi D66: Phase 03 non è in produzione; la build normale non contiene codice Phase 03 e la regola si applica solo ai libri dataset 3.

### D83 · protezione prima di ogni scrittura (mandato «Phase 03 · Structural Hardening» § 4, 17/12/2026)

Testo del mandato: «Mantieni l'opzione A per i libri esclusivamente sintetici della Phase 03 QA. Un libro incompatibile
già attivo deve essere protetto prima di qualsiasi nuova scrittura, comprese quelle indirette e concorrenti. Prevedi un
percorso esplicito di recupero. Nessuna cancellazione automatica, nessuna modifica silenziosa e nessun impatto sui libri
di produzione.»

- `engine/phase03/guard.js` (`guardBook`) all'avvio, prima di ogni scrittura dell'app: un libro con capacità
  `d77-association` il cui replay non riesce (`BOOK_CONTRACT_INCOMPATIBLE` qui sopra, oppure `REPLAY_MISMATCH`) riceve
  il comando tracciabile `book.protect` (capacità `d83-protection`, riga `protection:book`). Da quel momento il planner
  rifiuta ogni scrittura al libro con `BOOK_PROTECTED`, nella transazione stessa, anche indiretta o concorrente.
- Recupero esplicito: foglio «Libro protetto» → nuovo libro; il protetto resta `retained`, intatto. Dettagli in
  `P03-STRUCTURAL-HARDENING.md` § 4.

## D84–D88 — Final Corrective Engineering FC-01–FC-06 (Product Owner, 17/12/2026, definitive)

Registrate dal mandato «Wealth OS — V5 Phase 03 — Final Corrective Engineering FC-01–FC-06 · Consolidated Closure».
Dove il testo del mandato è disponibile alla lettera è citato tra virgolette; il resto è una sintesi dichiarata come tale.
Implementazione, test ed evidenze: `P03-FC-CLOSURE.md`.

### D84 — Regolarizzazione su carta

Sintesi: la regolarizzazione di una scadenza tramite la carta associata resta ammessa. Il pagamento tramite il conto di
addebito della carta non è ammesso in questa fase ed è rinviato all'Excellence Backlog (EB-18).

### D85 — Aggregazione delle scadenze

Sintesi della prima parte: oltre 400 scadenze maturate per piano l'aggregazione è ammessa «esclusivamente come soluzione
di presentazione». Testo: «Ogni singola scadenza deve restare recuperabile, consultabile e regolarizzabile. Tutti gli
importi devono concorrere integralmente ai calcoli finanziari.»

### D86 — Immutabilità storica delle obbligazioni

«Una scadenza già maturata conserva le condizioni economiche e lo strumento validi al momento della sua maturazione,
salvo una successiva modifica esplicita, autorizzata e tracciata. La modifica, sospensione, terminazione, riattivazione o
eliminazione di una ricorrenza non può alterare implicitamente le obbligazioni pregresse o invalidare pagamenti già
eseguiti.»

### D87 — Identità delle conferme finanziarie

«Ogni operazione finanziaria confermata dall'utente deve essere vincolata al libro, alla generazione e alle condizioni
economiche effettivamente presentate. Un cambio di libro o generazione invalida l'autorizzazione precedente anche quando
tutti gli importi e gli identificativi economici risultano identici.»

### D88 — Completezza dei calcoli finanziari

«I limiti di visualizzazione, paginazione, aggregazione e ottimizzazione non possono produrre omissioni economiche
silenziose. Se un risultato non è calcolabile integralmente, deve risultare esplicitamente incompleto o N/D.»

## Direttiva permanente «Product First — Excellence Later» (Product Owner, 18/12/2026)

Dal mandato «Wealth OS — Phase 03 · Final Targeted Fix — Product First», testo alla lettera:

«Adottiamo la strategia Product First — Excellence Later.

L'obiettivo attuale è completare il prodotto mantenendo correttezza finanziaria, integrità dei dati e buone prestazioni.

Le ottimizzazioni avanzate e i perfezionamenti differibili saranno affrontati nella fase finale di Production
Excellence.»

Applicazione di D86 indicata dallo stesso mandato (FC-02): «Utilizza lo strumento valido per la specifica scadenza, anche
nell'interfaccia, nelle associazioni e nelle importazioni C3. Preserva i pagamenti storici legittimi. Non introdurre
nuove funzionalità di cambio strumento sulla singola scadenza.» Attuazione: `P03-FC-CLOSURE.md` § 8.

