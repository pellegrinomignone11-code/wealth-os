# WEALTH OS — V5
## PHASE 07 — PRODUCTION READINESS
### ATTIVAZIONE UFFICIALE P07-CC-01

Il Product Owner ha accettato M0 e autorizzato lo sviluppo M1–M7 sulla baseline finanziaria ufficiale indicata, secondo la Master Specification definitiva 1.1.

**PRODUCT FIRST — EXCELLENCE LATER**

## 1. Baseline e governance

Repository: pellegrinomignone11-code/wealth-os  
SHA di partenza: `83571c1819244db2bf7cf8122e1837f5d90c883a`  
Branch di sviluppo: `claude/phase07`  
Draft PR verso: `codex/phase07`  

Verificare SHA, branch, CI e disponibilità del corpus di compatibilità. Una sola sessione scrivente sul branch. Non modificare la baseline, main, pages-production o branch altrui.

Le decisioni R1–R7, D141–D150, le invarianti, la matrice di accettazione e i limiti del §7 della Master Specification sono vincolanti. Registrare le decisioni nel repository all'avvio senza alterarne il contenuto.

## 2. Sequenza autorizzata

1. M1–M2 → V1 indipendente Codex.
2. M3–M4 → V2 indipendente Codex.
3. M5–M6 → V3 indipendente Codex.
4. M7 → preparazione del Release Candidate, prove fisiche effettive e certificazione consolidata Codex.

**Avviare ora esclusivamente M1 e M2**, con una sola consegna consolidata. Procedere senza checkpoint per scelte già approvate. Fermarsi a V1; le milestone successive partono dopo il relativo GO.

## 3. M1 — Ledger Archive 2 e F003-1

Seguire §4 M1, §5 G1 e §7 E1 della specifica. Archive 2 deve preservare integralmente le invarianti economiche e D83/D87, il corpus storico e la parità con il percorso certificato. Nessuna validazione più debole nel kernel. Rifiuti espliciti e atomici prima di scritture; un rifiuto atteso di formato futuro su build precedente è PASS. Nessun secondo ledger. Verifica anche con planner modificato, capacità sconosciute, manomissioni e fixture Phase 03–06.

## 4. M2 — Durabilità IndexedDB strict

Seguire §4 M2, §5 G2 e §7 E2. Richiedere strict per ogni transazione readwrite prevista, verificando supporto e completamento. Riscontro UI dopo complete. Nessuna promessa di garanzia in ambienti non verificabili; evidenziare ambienti esclusi. Le prove fisiche restano NOT RUN fino all'esecuzione.

## 5. Perimetro del motore protetto

- E1: `engine/application/engine.js` soltanto per gli interventi M1 definiti nella tabella §7.
- E2: `engine/persistence/indexed-db.js` soltanto per M2.
- E3: `engine/application/journal.js` non autorizzato nel blocco M1–M2; solo condizionalmente in M5 alle condizioni della specifica.

Nessun refactoring indiscriminato. Non toccare altri file protetti né cambiare schema, dataset, codici d'errore o registro capacità fuori dai perimetri. Se necessario, fermarsi e richiedere un addendum esplicito del PO, motivato con file esatti, invarianti e regressioni. Nessuna modifica ai decoder congelati o ai membri del corpus esistenti.

Per M4, in futuro, la protezione rispetto a connessioni precedenti ancora aperte deve essere effettiva nella persistenza e non dipendere esclusivamente dalla comunicazione fra schede.

## 6. M0 e limiti residui

M0 è accettato; M0-01 è limite temporaneo della stima Budget. Non correggerlo in questo blocco: prima della beta con dati reali sarà corretto o la stima interessata sarà sospesa esplicitamente, con mandato separato. M0-02 e M0-03 sono Excellence Backlog. Non riaprire le fasi certificate senza regressione concreta.

## 7. Consegna unica V1

- SHA esatto e CI completa.
- Pacchetto QA riproducibile, checksum e isolamento QA.
- Matrice M1–M2, evidenze di compatibilità, parità finanziaria e durabilità.
- Registro diff ai file protetti con mappatura E1/E2 e regressioni obbligatorie.
- Sonde, test e log essenziali, rischi residui e misure; PASS/FAIL/BLOCKED/NOT RUN distinti.
- Un solo ZIP di consegna.

Codex esegue V1 in modo indipendente. Nessuna autocertificazione. Dati esclusivamente sintetici. Nessun merge, deploy, release, lancio beta o modifica alla produzione V4.2. Non dichiarare disponibile la migrazione V4.2 → V5. Produzione NO-GO fino a tutti i gate obbligatori.
