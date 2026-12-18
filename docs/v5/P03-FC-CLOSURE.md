# Phase 03 · Final Corrective Engineering FC-01–FC-06 · chiusura consolidata

Mandato: «Wealth OS — V5 Phase 03 — Final Corrective Engineering FC-01–FC-06 · Consolidated Closure» (17/12/2026), su
rapporto Codex «Phase 03 Final Independent Structural Certification» (NO-GO). Base: `0c44ada1fe367a5aee049f8fffaaf8d5baa92754`
(branch `claude/phase03`, PR #23 Draft). Decisioni applicate: **D84–D88** (`PHASE03-DECISIONS.md`).

Nessun merge, deploy, release o avvio di Phase 04. Questo documento descrive ciò che è stato fatto ed eseguito; la
certificazione resta a Codex. Solo dati sintetici: fixture generate nel repository o dai motori reali delle build QA
precedenti, mai dati personali.

## 1. Matrice

| Finding | Causa (su 0c44ada) | Correzione | Prima → dopo | Test permanenti | Retest di Codex (FAIL su 0c44ada, PASS sul candidato) |
|---|---|---|---|---|---|
| **FC-01** P1 · piano eliminato | `dueBook` non generava le maturate di un piano ritirato; il comando rifiutava decisioni su un piano ritirato senza un claim precedente | Le maturate di un piano eliminato restano fino al giorno dell'eliminazione (`retiredOn`), nulla matura o si pianifica dopo; decisione esplicita ammessa sulle scadenze non decise, rinviate o riaperte con `due ≤ retiredOn`; `meta.retire` con `contract: 'lifecycle'` scrive la versione che termina il piano; la riattivazione scrive prima la versione mancante, così l'intervallo eliminato non matura. Senza data nota: maturate fino a oggi, mai nessuna (D88) | 100 € maturati: da «omessi» a dovuti, visibili e pagabili; modello indipendente 4 scadenze / 550 € conservate | `fc.test.js` FC01-1…5; `sh-generative.test.js` (op `retire` 50 % lifecycle, `reactivate`); UI `fc.p03.test.mjs` FC01-UI | `commands-fc-retest.mjs` (retire), `independent-fc-retest.mjs` (piano eliminato) |
| **FC-02** P1 · cambio strumento | Lettura e comando verificavano il pagamento contro lo strumento **corrente** del piano | *Regola di accettazione superata dal Final Targeted Fix (§ 8): solo lo strumento della scadenza.* D86: per ogni scadenza i termini sono quelli della versione in vigore alla sua data (`termsAt`); un pagamento è riconosciuto se fatto con uno strumento che il piano ha avuto (`instrumentsOf`); una nuova regolarizzazione è ammessa con lo strumento corrente, quello della scadenza o quello in vigore alla data del pagamento (soprainsieme della regola precedente: i replay restano validi). Dati legacy senza versioni: strumento corrente (comportamento deterministico, documentato § 4) | Pagata da A, piano spostato su B: da «100 € da verificare» a pagata | FC02-1…5 (A→B, conto→carta, carta→conto, carta→carta; importo, categoria, periodicità, data; modifiche multiple; carta archiviata (conto chiuso: non provato come scenario dedicato, § 7); anticipo; parziali; C3; rimborso dopo la modifica; storia e replay); generativo op `instrument`, `foreign` | `commands-fc-retest.mjs` (funding account) |
| **FC-03** P1 · libro sbagliato | Lo scope (libro, generazione) era riletto al clic: un contesto riletto autorizzava la conferma su un altro libro | D87: il comando porta `scope {activeBookId, generation}` **catturato quando la schermata è stata letta**; il motore lo toglie prima di validare/memorizzare (mai in audit o replay) e lo confronta con la riga di controllo **dentro la transazione di scrittura**, dopo il percorso di claim/retry → `BOOK_CHANGED`. Le operazioni confermate senza scope sono rifiutate (`CONFIRMATION_SCOPE_REQUIRED`); scope malformato `INVALID_SCOPE`. L'app non invia nulla senza scope (`SCOPE_REQUIRED`) e su rifiuto chiude la scheda, aggiorna il contesto e chiede una nuova conferma esplicita | Radar 39 € preparato su A: da «registrato su B» a «nulla scritto, messaggio, nuova conferma su B» | FC03-1…4; `sh.test.js` SH-10c/12; generativo op `bookchange`; UI FC03-UI-1…3 | `commands-fc-retest.mjs` (book identity); `restore-browser.mjs` → FC03-UI-1 |
| **FC-04** P1 · D83 tra build | La protezione era un prerequisito della shell: una connessione della build precedente restava aperta e scriveva; il motore corrente poteva scrivere prima di `guardBook` | Barriera di protocollo: database Phase 03 **versione 4** (stessi store). Le build che aprono la 3 ricevono `versionchange` e chiudono; non possono più riaprirlo (`VersionError` → `INCOMPATIBLE_DATABASE`). Upgrade bloccato da una connessione ostinata: `onBlocked`, apertura in attesa, mai «pronto». La transazione di upgrade (esclusiva) marca i libri `d77-association` come non verificati nella riga di controllo: ogni scrittura, anche del motore corrente, è rifiutata (`BOOK_UNVERIFIED`) finché la guardia non li ha verificati o protetti | Build reali 85927fd e 27be097 con connessione aperta: da «scrive dopo la guardia» a `CONNECTION_CLOSED`, riapertura impossibile, nessuna scrittura prima della verifica | P03-N9 (nativo, tre libri delle build precedenti, connessione cortese e ostinata); UI FC04-UI (schermata di attesa, protezione, Conti) | `scripts/probes/fc/d83-cross-build.mjs` con 85927fd e 27be097 reali |
| **FC-05** P1 · aggregazione | La riga aggregata apriva la scheda del piano; `occurrences` troncava a 5.000 senza indicatore | Maturate calcolate per segmenti di versione (aritmetica, nessuna enumerazione illimitata, nessun tetto); elenco delle ultime 400, le precedenti in una cifra **esatta** (conteggio e importo = totale − decise − elencate). La riga aggregata apre l'elenco paginato (50 per pagina) delle singole scadenze, ognuna apribile e regolarizzabile | 5.001 settimanali da 100 €: da 500.000 € a **500.100 €**; riga aggregata: da scheda del piano a elenco delle scadenze | FC05-1 (399, 400, 401, 1.000, 4.999, 5.000, 5.001, 10.000), FC05-2…4; UI FC05-UI | `aggregate-browser.mjs` → FC05-UI; `independent-fc-retest.mjs` (D85 5.001) |
| **FC-06** P2 · date | Il fallimento del replay non distingueva le cause; il restore ricostruiva la data derivata senza dirlo | `REPLAY_MISMATCH` elenca gli store e, per i claim, campi e valori che differiscono; `reconstruction.js` classifica: **economica** (un comando rifiutato dalle regole), **proiezione** (solo `paidOn` di claim di scadenza; registro, registrazioni, saldi identici), **corruzione** (ogni altra differenza). Il libro resta protetto e invariato in tutti i casi; la ragione lo dice. L'anteprima del ripristino dichiara le date ricostruite | Backup 27be097: anteprima da «nessun avviso» a «Date ricostruite … 06/07 → 10/07. Importi e movimenti invariati» | FC06-1…4; `sh.test.js` SH-15b; UI FC06-UI e FC04-UI | `compat-27be-browser.mjs` (origine), FC06-UI |

Stato «Pagato più del dovuto»: raggiungibile senza dati legacy (scadenza saldata, rimborso, regolarizzazione, storno del
rimborso): coperti 49 € su 39 €, nulla dovuto, eccedenza 10 € mostrata, nessuna operazione offerta. `sh.test.js`
FC-OVER, UI «Pagato più del dovuto».

## 2. Contratto D87 (FC-03)

- **Campo** `scope: { activeBookId, generation }` (esattamente due chiavi; altrimenti `INVALID_SCOPE`). Autorizzazione,
  non dato: rimosso prima di ogni validazione, non entra in audit, claim, backup o replay; `receipt()` lo ignora.
- **Verifica**: nella transazione di scrittura, dopo il percorso di claim/retry e prima del confronto CAS. Stesso
  comando e stesso scope → risultato durevole originale (ricevuta persa, retry). Scope diverso dalla riga di controllo
  → `BOOK_CHANGED`, nulla scritto. Il contesto riletto non autorizza mai lo spostamento (A→B→A compreso: la generazione
  cambia a ogni attivazione).
- **Obbligatorio nel motore** (`CONFIRMATION_SCOPE_REQUIRED`) per: `plan.occurrence` d77 (conferma, parziale, settle,
  link, rinvio, salto), `import.batch` d77, `import.undo`, `money.reclassify`, `money.reverse`, `money.correct`, rimborso
  confermato, `meta.put`/`meta.retire` di una ricorrenza. Piani D36: lo scope è quello del contesto vincolato dal token.
- **App**: lo scope è catturato alla lettura o all'apertura della scheda (Radar, scadenze, elenco aggregato, form del
  piano, C3, Movimenti, Analisi/categorie, Quick Entry, Conti e Carte), mai al clic. `data.commit` rifiuta senza scope
  (`SCOPE_REQUIRED`). Su `BOOK_CHANGED`: scheda chiusa, contesto aggiornato, messaggio «Non registrata: il libro attivo è
  cambiato dopo l'apertura. Nulla è stato salvato: controlla i dati aggiornati e conferma di nuovo.»
- **Limite**: le registrazioni ordinarie (spesa/entrata non legate a scadenze) e i comandi di Conti e Carte portano lo
  scope dall'app e il motore lo verifica quando c'è, ma non lo esige: un chiamante diretto del motore che lo omette non è
  vincolato al libro (R3).

## 3. FC-04 · procedura di aggiornamento, compatibilità e recupero

1. La nuova build apre `wealth-os-p03-qa` alla versione 4. Ogni scheda della build precedente riceve `versionchange` e
   chiude la connessione (il suo adattatore lo fa); la sua scrittura successiva fallisce (`CONNECTION_CLOSED`).
2. Se una scheda precedente non chiude, l'upgrade resta in attesa e la schermata dice: «Aggiornamento in attesa: Wealth
   OS è aperto in un'altra scheda con una versione precedente. Chiudi quella scheda; nulla è stato modificato.» Nessuna
   schermata «pronta» finché l'upgrade non è concluso.
3. La transazione di upgrade marca come non verificati i libri con capacità `d77-association`
   (`control.unverified`). Prima della guardia ogni scrittura è rifiutata (`BOOK_UNVERIFIED`), tranne `book.protect`.
4. La guardia D83 verifica il libro attivo: compatibile → contrassegno rimosso; incompatibile → `book.protect` (con la
   classificazione FC-06) e contrassegno rimosso; da allora `BOOK_PROTECTED`. Un libro trattenuto resta marcato finché
   non torna attivo e viene verificato.
5. Una build precedente non riapre più il database (`INCOMPATIBLE_DATABASE`): nessun ritorno silenzioso alle regole
   precedenti. Recupero esplicito: «Crea un nuovo libro dimostrativo»; il libro protetto resta `retained`, intatto.
   Nessuna cancellazione automatica. Produzione (V4.2, `main`) non coinvolta: database e origine diversi (D64).

## 4. Dati legacy e regole deterministiche

- **Piani senza storia delle versioni**: i termini di ogni scadenza sono il valore corrente (unica informazione
  disponibile); le pause pregresse non ricostruibili restano non ricostruite (limite già noto, `P03-STRUCTURAL-HARDENING.md`).
- **Ritiro senza contratto lifecycle**: la data di eliminazione è `updatedAt` del record ritirato; senza versione di
  chiusura le maturate si fermano a quella data.
- **Libri scritti da 0c44ada** con decisioni prese su scadenze riaperte dal difetto FC-02, o con un ritiro seguito da
  una riattivazione lifecycle, possono non riprodursi con le regole nuove: la guardia D83 li protegge (R1).

## 5. Interfaccia (solo le modifiche autorizzate)

Screenshot reali Chromium 390×844 @2x da `app/fc.p03.test.mjs` (`P03_SHOTS`), in `docs/v5/screens/fc/`:

| Modifica | Screenshot |
|---|---|
| Riga aggregata con «· apri l'elenco» → elenco paginato → singola scadenza | `fc05-calendar-aggregated.png`, `fc05-aggregate-list.png`, `fc05-aggregated-due.png` |
| Scadenza residua di un piano eliminato | `fc01-deleted-plan-due.png` |
| Messaggio di cambio libro (Radar) | `fc03-book-changed.png` |
| Upgrade bloccato da una scheda precedente; libro protetto con «Date ricostruite» | `fc04-upgrade-blocked.png`, `fc04-protected-after-barrier.png` |
| Messaggio leggibile al posto di `BOOK_PROTECTED` in Conti e Carte | `fc-conti-book-protected.png` |
| Anteprima del ripristino con le date ricostruite | `fc06-restore-preview-dates.png` |
| «Pagato più del dovuto» con l'eccedenza effettiva | `fc-overpaid.png` |

Home, Conti e Quick Entry in condizioni ordinarie invariati: `visual.test.mjs`, `conti.test.mjs` (confronto pixel con la
schermata approvata), `design.test.mjs`.

## 6. Rischi residui

| ID | Classe | Rischio | Mitigazione |
|---|---|---|---|
| R1 | P2 | Libri QA di 0c44ada con decisioni prese su scadenze riaperte da FC-02, o con ritiro + riattivazione, possono non riprodursi | Protezione D83, recupero esplicito; dati solo sintetici |
| R2 | P2 · decisione aperta | Un libro protetto con sola differenza di proiezione (FC-06) non è esportabile dal candidato (l'esportazione passa dalla verifica completa); dopo la barriera la build precedente non lo apre più | Registro conservato; serve decisione PO su un'esportazione dichiarata «da ricostruire» |
| R3 | P3 | Registrazioni ordinarie e comandi Conti senza scope accettati dal motore (l'app lo invia sempre) | Estendere l'obbligo con una decisione dedicata |
| R4 | P3 | Costo d'avvio della guardia (EB-17) | Excellence Backlog |
| R5 | P3 | D84: pagamento dal conto di addebito non ammesso (EB-18) | Excellence Backlog |

## 7. NOT RUN

FC-02 con un **conto chiuso** come strumento del pagamento (provata la carta archiviata); Safari iOS e iPhone fisico; VoiceOver; durabilità fisica e saturazione reale della quota (T31 resta opt-in); F003-1,
Archive 2, strict durability e certificazione fisica finale (fuori perimetro per mandato). Le misure Chromium non
valgono per WebKit.

## 8. Final Targeted Fix — Product First (18/12/2026)

Mandato «Wealth OS — Phase 03 · Final Targeted Fix — Product First», base `bb21a6c16a9702187b689879591ecb508637905a`, su
tre finding di Codex. Direttiva permanente «Product First — Excellence Later» registrata in `PHASE03-DECISIONS.md`.
Nessuna nuova funzionalità, Design System invariato, nessuna revisione generale di Phase 03.

### 8.1 Matrice

| Finding | Causa (su bb21a6c) | Correzione | Prima → dopo (sonda) | Regressioni permanenti |
|---|---|---|---|---|
| **FC-02** strumento storico | Il comando accettava lo strumento **corrente** del piano, quello della scadenza e quello in vigore alla data del pagamento; la lettura accettava qualunque strumento il piano avesse avuto | Una sola regola, `dueInstruments(versions, due, date)` (`dues.js`), usata da comando, modello di lettura, replay, C3 e scheda: lo strumento della versione in vigore alla data della scadenza; per un **anticipo** (pagamento con data anteriore alla scadenza) anche quello in vigore alla data del pagamento. In un giorno di modifica del piano valgono tutte le versioni in vigore durante quel giorno (anche quella precedente alla modifica), così un pagamento registrato quel giorno prima della modifica resta valido. La scheda propone solo movimenti di quegli strumenti e registra il pagamento con lo strumento della scadenza; C3 abbina già sullo strumento della scadenza (le voci del calendario lo portano) e il motore lo ricontrolla | Luglio di A pagato da B dopo lo spostamento ad agosto: da «accettato, libro modificato» a `OCCURRENCE_LINK_ACCOUNT`, nulla scritto | `ft.test.js` FT02-1…8 (pagamento e associazione, scadenze prima/dopo la modifica, carta↔conto, parziale, anticipo, C3, modello di lettura, stesso giorno); `fc.test.js` FC02-3 aggiornato (il resto da B ora è rifiutato); `sh-generative.test.js` (modello indipendente: strumento della scadenza o del giorno per l'anticipo; 509 rifiuti verificati su 10.000 operazioni); UI `fc.p03.test.mjs` FT02-UI |
| **FC-05** previsioni future | `occurrences()` partiva sempre dall'indice 0 con un tetto di 5.000 iterazioni: la finestra futura dipendeva dal numero di scadenze passate | `occurrences()` parte dall'indice della prima scadenza della finestra (`floorIndex`, spostato in `radar.js`); nessun tetto sulla storia. Le previsioni (`plannedDates`) sono limitate solo dalla finestra, non da un conteggio. Lo stesso percorso serve le decisioni anticipate e la verifica «scadenza del calendario» dei comandi | 4.999 maturate: da 1/4 a 4/4 previste; 5.000 e 5.001: da 0/4 a 4/4 | FT05-1 (1, 4.998, 4.999, 5.000, 5.001, 10.000), FT05-2 (funzione pura, settimanale/mensile/trimestrale/annuale da 1900), FT05-3 (pagamento anticipato e salto oltre 5.000; prima `OCCURRENCE_INVALID`) |
| **FC-04** `clearVerification()` | Lo sblocco verificava solo il contesto, non una verifica superata | Lo sblocco richiede, nella transazione di scrittura e sullo stesso contesto, una prova: libro protetto, oppure libro senza associazioni d77, oppure un replay **superato da questo motore** sullo stesso libro, generazione e revisione (prova privata, impostata solo quando ogni store coincide). Altrimenti `BOOK_VERIFICATION_REQUIRED` e il contrassegno resta. Barriera IndexedDB v4 invariata | Da «contrassegno rimosso» a `BOOK_VERIFICATION_REQUIRED`, contrassegno mantenuto | FT04-1…4 (senza replay; prova di un'altra revisione; replay fallito; prova di un altro motore; guardia compatibile e protetta); P03-N9 (nativo); `d83-cross-build.mjs` con 85927fd e 27be097 reali |

Attività differibile: FC-01 piani eliminati senza data → **EB-19** (Excellence Backlog), nessuno sviluppo senza nuove
evidenze.

### 8.2 Compatibilità

- I pagamenti storici legittimi restano: quelli fatti con lo strumento della scadenza e gli anticipi fatti con lo
  strumento in vigore quel giorno (FT02-5, FT02-8, FC02-1/2/4/5 invariati).
- Un libro QA scritto da `bb21a6c` con un pagamento registrato **dal nuovo strumento per una scadenza del vecchio** (il
  difetto) non si riproduce più: la guardia D83 lo protegge (`BOOK_CONTRACT_INCOMPATIBLE`, economica), registro
  conservato, recupero esplicito. Estende R1.
- Le decisioni registrate prima del contratto lifecycle si riproducono come allora (strumento del piano di quel
  momento); il modello di lettura le valuta con la regola della scadenza: se lo strumento del piano era cambiato prima
  della scadenza senza riga di versione, la scadenza appare «da verificare» e si regolarizza in modo esplicito. Solo libri
  QA sintetici delle build precedenti (R1).
- Il formato dei dati, dei backup e lo schema IndexedDB non cambiano.

### 8.3 Evidenze

`docs/v5/evidence/ft/`: sonda `scripts/probes/fc/final-targeted-retest.mjs` su bb21a6c (5 FAIL) e sul candidato (6 PASS);
`ft.test.js` su bb21a6c (12 FAIL su 15: passano solo i controlli di conservazione FT02-5, FT02-8, FT04-4) e sul
candidato (15/15); FT02-UI su bb21a6c (FAIL: proposto l'acquisto della carta nuova) e sul candidato; barriera tra build;
regressione completa. Screenshot: `docs/v5/screens/fc/ft02-due-own-card.png`.

### 8.4 NOT RUN

Come § 7. Inoltre: nessuna sonda di Codex specifica per questi tre finding era allegata al mandato; la riproduzione usa
le affermazioni del mandato (sonda `final-targeted-retest.mjs` e `ft.test.js`).

