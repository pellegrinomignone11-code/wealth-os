# Wealth OS · Phase 07 — Registro delle decisioni D141–D150 e R1–R7

Registrazione all'avvio di P07-CC-01, senza alterazioni del contenuto approvato. Fonte: Master Specification Phase 07, versione definitiva 1.1, approvata dal Product Owner il 24/12/2026 (`Wealth-OS-Phase07-Master-Specification-v1.1.pdf`, SHA-256 `e55b8811ef5ec8da558a877cea8b1d11a60c727bd86e6768c9d2f7698ca2f98b`). Mandato di avvio: `P07-CC-01-Mandato-Avvio-M1-M2.md` (SHA-256 `d438533059294334a3c28c7f1dc10cda04547e43cf25e66e0e5d10423b1eed51`). Baseline finanziaria: `83571c1819244db2bf7cf8122e1837f5d90c883a` (GO indipendente di M0).

## Decisioni D141–D150

| ID | Regola | Approvata |
| --- | --- | --- |
| D141 | La Phase 07 è «Production Readiness»: nessuna nuova funzione finanziaria. Ci sono due GO distinti: **beta privata** (gate G1–G9) e **lancio pubblico** (gate P1–P6). L'uso di dati reali, anche in beta, richiede tutti i gate obbligatori della beta. | 24/12/2026 |
| D142 | **Ledger Archive formato 2** diventa il backup principale di ogni libro (dataset 1–3, tutte le capacità registrate). Dichiara `capabilities` e contiene tutti gli store di Phase 03–06. Preserva integralmente le invarianti finanziarie e le protezioni D83 e D87. La verifica senza planner non indebolisce la validazione: un libro accettato dall'archivio 2 deve essere accettato anche dai percorsi certificati, con parità economica. Il corpus storico resta immutabile; l'involucro 4 resta leggibile. Chiude F003-1. | 24/12/2026 |
| D143 | Il kernel conosce ogni capacità registrata. Una capacità senza invarianti nel kernel non entra in produzione (regola verificata da test). | 24/12/2026 |
| D144 | Ogni transazione IndexedDB di scrittura richiede `durability: 'strict'`. Dove il supporto non è presente o non è verificabile, l'app e il report lo dichiarano e non si presume alcuna garanzia: nessun GO per quell'ambiente. | 24/12/2026 |
| D145 | Backup cifrato **opzionale ma raccomandato**, con scelta esplicita, informativa sulla passphrase (senza passphrase non c'è recupero) e verifica immediata di recuperabilità del file prodotto. AES-GCM 256 con chiave da PBKDF2-SHA-256, parametri dichiarati nel file. La cifratura non si usa con dati reali prima di una verifica tecnica indipendente. | 24/12/2026 |
| D146 | Promemoria di backup dopo **14 giorni oppure 200 movimenti** dall'ultima esportazione. Invita a salvare il file fuori dal dispositivo. Nessun backup automatico verso servizi esterni. | 24/12/2026 |
| D147 | Una nuova versione si attiva solo con conferma dell'utente o alla riapertura, mai durante una scrittura. Prima di una migrazione o del primo uso di una capacità nuova si crea un archivio di sicurezza verificato. | 24/12/2026 |
| D148 | Rollback senza perdite silenziose. Davanti a un libro più recente, una build precedente lo rifiuta in modo esplicito e atomico, senza alcuna scrittura: è il comportamento atteso. Nessun percorso cancella operazioni successive all'aggiornamento senza una scelta esplicita e informata; il libro corrente resta sempre conservato. La build precedente resta ripubblicabile per 30 giorni. | 24/12/2026 |
| D149 | Budget prestazionali come **obiettivi misurabili**: avvio ≤ 1,5 s e apertura delle viste principali ≤ 1 s a 10k; viste ≤ 2,5 s a 50k; conferma ≤ 300 ms; nessun blocco dell'interfaccia oltre 200 ms. Bloccano il GO solo i problemi che compromettono l'usabilità o l'integrità (soglie al § 4, M5). Le ottimizzazioni marginali vanno nell'Excellence Backlog. | 24/12/2026 |
| D150 | Accessibilità con obiettivo WCAG 2.2 AA: VoiceOver sui flussi principali, testo dinamico fino al 200%, movimento ridotto. Gli adeguamenti di contrasto preservano l'identità Signature Obsidian Black e Champagne Gold. | 24/12/2026 |

### Promesse all'utente

Nessun testo dell'app, della documentazione o della comunicazione beta promette l'impossibilità di perdere dati. Si comunicano invece tre cose: come esportare il backup fuori dal dispositivo, come viene verificato il recupero e quali sono i limiti noti (per esempio, la durabilità strict non supportata o la rimozione dei dati da parte di Safari).

## Decisioni del PO R1–R7 (24/12/2026)

| # | Decisione | Effetto nel documento |
| --- | --- | --- |
| R1 | D141–D150 approvate con precisioni | § 3 |
| R2 | Autorizzazione di principio agli interventi sul motore protetto per M1, M2 e M5. Servono prima file esatti, modifiche ammesse, invarianti e regressioni. Nessun refactoring indiscriminato del Core | Perimetri nel § 7 |
| R3 | Backup cifrato opzionale ma raccomandato, con scelta esplicita, informativa sulla passphrase e verifica di recuperabilità | D145, M3 |
| R4 | Promemoria dopo 14 giorni o 200 movimenti | D146 |
| R5 | Un iPhone recente e un dispositivo meno recente, coerenti con la compatibilità dichiarata; le prove non eseguite restano NOT RUN | M7 |
| R6 | Adeguamenti di contrasto e accessibilità autorizzati, preservando Obsidian Black e Champagne Gold | D150, M6 |
| R7 | Prima destinazione: beta privata e controllata con 20–50 utenti; nessun lancio pubblico immediato | D141, gate § 5 |

## Limiti residui di M0 (dal mandato di avvio)

- **M0-01:** limite temporaneo della stima Budget. Non corretto in questo blocco; prima della beta con dati reali sarà corretto o la stima interessata sarà sospesa esplicitamente, con mandato separato.
- **M0-02, M0-03:** Excellence Backlog.
