# Phase 03 · Structural Hardening

Mandato del Product Owner del 17/12/2026. Base: `27be0974e16e0cc9c3e630a3a519ad663f1f102c` (Final Differential
Certification, Draft PR #23, branch `claude/phase03`). Candidato: l'ultimo commit di `claude/phase03` indicato nel
commento di consegna su PR #23.

**Nota sugli allegati.** Il mandato cita il rapporto *Structural Closure Gate* di Codex e le relative evidenze, ma
nessun file nuovo è arrivato in questa sessione: la cartella degli allegati contiene solo i materiali dei cicli
precedenti, gli ultimi dei quali sono quelli della Final Differential Certification. Gli scenari sono quindi ricostruiti
dal testo del mandato, come per la chiusura FG. La numerazione SH-F1…SH-F12 è mia; quando Codex consegnerà il rapporto,
la matrice va riallineata alla sua numerazione. Le probe originali disponibili (`probe.mjs`, `probe-retest.mjs`,
`probe-browser.mjs`, `probe-browser-retest.mjs` della Final Differential) sono state rieseguite (§ 7).

Nessun file di produzione V4.2 modificato. I commit di questo mandato non toccano i file protetti del motore
finanziario (`engine/domain`, `engine/application`, `engine/persistence`, `engine/accounts/{commands,domain,schema}.js`,
`engine/versions.js`): le modifiche stanno in `engine/phase03/` (QA, non in produzione) e nell'app QA `app/src/`.
L'unica modifica a un file protetto nel candidato è `engine/application/snapshot.js`, del commit D83 `c3fdd5d`
arrivato da un'altra sessione e unito (§ 4); è autorizzata da D83.

## 1. Ciclo di vita delle scadenze (§ 1)

Modello autorevole: `engine/phase03/dues.js`.

- **Versioni della ricorrenza.** Ogni `meta.put` di una ricorrenza con il nuovo contratto `contract: 'lifecycle'`
  scrive, nella stessa transazione, una riga `recurrence-version:<chiave>:<versione>` con `{ version, recordedOn, value }`
  (`recordedOn` è la data civile iniettata). Le righe sono parte del libro: backup, restore e replay le riproducono. Il
  planner non legge l'audit, quindi la storia vive in righe dedicate e il replay resta deterministico.
- **Maturazione.** Una scadenza di data D è *maturata* se D ≤ oggi e la versione in vigore in D (l'ultima registrata
  entro D; la prima copre anche il passato dall'ancora) è attiva, oppure terminata con D ≤ data di fine. Una versione
  sospesa non matura nulla. La riattivazione riprende dal giorno in cui è registrata: nessuna scadenza retroattiva
  del periodo sospeso.
- **Maturate e previste sono distinte.** `dueView` restituisce `phase: 'matured' | 'planned'`. Le previste vengono solo
  dalla versione corrente e dall'orizzonte; le maturate non dipendono dalla finestra del calendario.
- **Nessuna sparizione.** Ogni scadenza maturata e ancora dovuta resta rilevabile per sempre, anche se la ricorrenza è
  poi sospesa, terminata o eliminata (per un piano eliminato restano le scadenze già decise e ancora aperte). Oltre
  400 scadenze maturate non decise per piano, le eccedenti sono **aggregate** (conteggio, importo, intervallo), mai
  perse, e contano nel forecast.
- **Nessuna duplicazione.** Una scadenza ha una sola identità (piano + data prevista); un rinvio la sposta, non la
  duplica. Una modifica del calendario non crea scadenze retroattive e conserva quelle già maturate con il vecchio.
- **Importo.** L'obbligo di una scadenza è l'importo della versione in vigore alla sua data; una modifica successiva
  non lo cambia.
- **Comandi.** Con il contratto lifecycle, una decisione su una scadenza non maturata secondo il modello (per esempio
  del periodo sospeso) è rifiutata con `OCCURRENCE_INVALID`.
- **Libri precedenti al contratto.** Le ricorrenze senza righe di versione hanno una sola versione nota (il valore
  corrente). Se sono sospese o terminate, la data del cambio è quella dell'ultimo aggiornamento del record
  (`changedOn`). Vedi i residui (§ 10).

## 2. Residuo economico netto (§ 2)

Regola unica: `engine/phase03/settlement.js`. Registrazione (`commands.js`), lettura (`read.js`), Radar (`radar.js`,
`dues.js`), C3 (`import.batch`) e replay usano la stessa funzione `settlement()`.

- Un pagamento conta per il netto economico del movimento registrato (lordo meno rimborsi registrati). Se è stornato
  conta zero. Se è di direzione o tipo incompatibile, o su un altro conto o carta, conta zero ed è segnalato.
- `residue = obbligo − Σ coperture`, mai negativo. `paidOn` è l'ultima data economica fra i pagamenti che contano.
- **Obbligo.** Per una scadenza parziale è l'importo previsto. Per una scadenza chiusa è l'importo con cui è stata
  chiusa (scelta `final`, pagamento esatto o chiusura esplicita). Novità (SH-F12): se il movimento associato non è mai
  stato un pagamento della scadenza (assente, di altra direzione, su altro conto o carta), l'importo dichiarato dalla
  decisione non vale come obbligo: resta dovuto l'importo previsto dal piano. Senza questa regola, l'associazione
  incoerente della probe di Codex (dichiarati 0,01 €) avrebbe ridotto il debito a 0,01 €.
- **Regolarizzazione.** Una scadenza già saldata con residuo riaperto da uno storno o da un rimborso (stato «Da
  verificare») accetta un nuovo pagamento: esatto (la chiude), parziale (`partial`, resta aperta) o con `final`. La
  decisione conserva i pagamenti che contano ancora, in ordine di registrazione.
- **Chiusura esplicita (D77, decisione dell'utente).** `decision: 'settle'` chiude la scadenza all'importo coperto
  oggi (`difference: 'final'`, `settled: true`) senza registrare movimenti. È ammessa solo se c'è copertura e un residuo
  o un'incoerenza; altrimenti `OCCURRENCE_NOTHING_TO_SETTLE`. Un rimborso successivo la riapre per la differenza.
- Mai uno storno silenzioso, mai un'uguaglianza forzata: ogni differenza resta visibile.

## 3. Concorrenza: D68 esteso a scadenze e C3 (§ 3)

- Ogni decisione live di Radar e ogni riga C3 associata a una scadenza porta `confirmed: { obligation, covered,
  version }`: obbligo, copertura e versione del piano mostrati alla persona (`read.js`, `conditionsIn`/`conditionsFor`).
- Il planner ricalcola le stesse condizioni **nella transazione di scrittura**. Se differiscono, rifiuta con
  `OCCURRENCE_CONDITIONS_CHANGED` e non scrive nulla; per C3 rifiuta l'intero lotto. Senza condizioni, una decisione
  live è rifiutata (`OCCURRENCE_CONFIRMATION_REQUIRED`); una ricorrenza live senza contratto anche
  (`RECURRENCE_CONTRACT_REQUIRED`).
- L'app non reinvia mai in automatico. Su `OCCURRENCE_CONDITIONS_CHANGED` riapre la scadenza con i valori nuovi e un
  avviso, e la persona conferma di nuovo. Il retry di `data.commit` su `STALE_CONTEXT` reinvia lo stesso comando, con le
  stesse condizioni: un contesto aggiornato non può autorizzare condizioni diverse.
- **Idempotenza e ricevute invariate.** Lo stesso comando restituisce la ricevuta originale. Lo stesso id con
  condizioni diverse dà `COMMAND_PAYLOAD_MISMATCH`. Le condizioni fanno parte del payload registrato.
- **Replay.** La regola dipende da ciò che il comando registra (presenza di `confirmed`), mai dal fatto che giri live o
  in replay. I comandi registrati prima mantengono la semantica originale.

## 4. Protezione D83 (§ 4)

- **Rilevamento.** All'avvio, subito dopo l'apertura del database e **prima di ogni altra scrittura** dell'app
  (struttura, categoria Commissioni, seed, schermate), `guardBook` riproduce il libro attivo con `engine.verify`, se ha
  la capacità `d77-association` (gli altri non possono essere toccati dal cambio di regola). Gli errori transitori
  (`STALE_CONTEXT`, `PURGE_PENDING`, `BOOK_NOT_AVAILABLE`, `QUOTA_EXCEEDED`) non sono presi per incompatibilità.
- **Protezione.** Un replay non riuscito porta al comando tracciabile `book.protect` (`rule: 'D83'`, motivo con il
  codice del replay). Scrive la riga `protection:book` e la capacità `d83-protection`. Da quel momento il planner rifiuta
  **ogni** scrittura al libro con `BOOK_PROTECTED`, nella transazione di scrittura stessa: anche quelle indirette
  (piani D36, importazioni, struttura) e quelle concorrenti da un'altra scheda di questa build. Due schede che
  verificano insieme proteggono una volta sola (id deterministico `d83-protect`).
- **Recupero esplicito.** Il foglio «Libro protetto» offre «Crea un nuovo libro dimostrativo» (in QA; altrimenti «Crea
  un nuovo libro») e «Consulta in sola lettura». La riga «Libro protetto» in Altro lo riapre. Il nuovo libro è
  attivato con `stageEmpty` + `activate`. Il libro protetto resta sul dispositivo `retained`, intatto e ancora
  protetto. Nulla viene cancellato o modificato.
- **Rapporto con il commit D83 `c3fdd5d`.** Sul branch è arrivato, da un'altra sessione, il commit «D83 Pre-Production
  Contract Correction». Nel replay trasforma il rifiuto di un comando con contratto economico in
  `BOOK_CONTRACT_INCOMPATIBLE`, con la causa; verifica, copia e ripristino rifiutano quel libro. Le due parti sono
  complementari e sono state unite (merge): `c3fdd5d` riconosce il libro incompatibile in verifica, copia e
  ripristino; la guardia lo protegge prima di ogni scrittura quando è già attivo. Un libro incompatibile non si può
  quindi copiare; un libro protetto ma riproducibile sì, e la protezione lo segue nel ripristino (SH-18). Il test
  nativo di `c3fdd5d` resta P03-N6; quelli di questo mandato sono P03-N7 e P03-N8.
- **Produzione.** V4.2 non carica `engine/` ed è invariata.

## 5. Date finanziarie (§ 5)

- I pagamenti parziali inseriti fuori ordine cronologico restano nell'ordine di registrazione (`payments[]`). `paidOn`
  è la data economica più recente fra quelli che contano: non più la data dell'ultimo registrato. Se un pagamento è
  stornato, `paidOn` si ricalcola su quelli rimasti.
- Restano distinte la data della scadenza (identità, calendario), la data economica di ogni pagamento e l'ordine di
  registrazione (D79).

## 6. Matrice dei finding

Numerazione provvisoria (§ 0). Commit sul branch `claude/phase03`.

| Finding | Correzione | Test | Commit |
|---|---|---|---|
| SH-F1 (§ 1) — scadenza maturata non decisa esclusa dopo 62 giorni (R5) | modello `dues.js`: tutte le maturate dovute, aggregazione oltre 400 | SH-01, SH-17; probe SH-01; FD-1 aggiornato | a7a5df6 |
| SH-F2 (§ 1) — sospensione, terminazione e riattivazione nascondono maturate o generano scadenze del periodo sospeso | righe di versione con contratto lifecycle; maturazione per versione; decisione fuori ciclo rifiutata | SH-02/03, SH-04; probe SH-02…04; SH-G1 | a7a5df6, e10d2b8 |
| SH-F3 (§ 1) — modifica di calendario o importo retroattiva | versione in vigore alla data della scadenza | SH-05/06; probe SH-05, SH-06 | a7a5df6, e10d2b8 |
| SH-F4 (§ 1) — piano eliminato: il residuo di una scadenza parziale sparisce | piani eliminati letti con le sole scadenze decise e aperte; pagamento ammesso | SH-14; probe SH-14 | a7a5df6, e10d2b8 |
| SH-F5 (§ 2) — residuo calcolato in modi diversi fra registrazione, lettura, Radar, C3 e replay | `settlement.js` unico; `read.js` unica lettura | SH-07…09, SH-G1 (modello indipendente) | a7a5df6, e10d2b8 |
| SH-F6 (§ 2) — scadenza saldata e poi riaperta da storno o rimborso non regolarizzabile | nuovo pagamento sul residuo; pagamenti validi conservati | SH-07, SH-08; probe SH-07, SH-08 | e10d2b8 |
| SH-F7 (§ 2) — nessuna decisione esplicita per chiudere al coperto | `decision: 'settle'`; `OCCURRENCE_NOTHING_TO_SETTLE` | SH-09; probe SH-09; SH-UI-1 | e10d2b8, 94ebdba |
| SH-F8 (§ 3) — conferma Radar non vincolata alle condizioni mostrate | `confirmed` obbligatorio live, verificato in transazione | SH-10, SH-10b, SH-10c; probe SH-10; P03-N6; SH-UI-1 | e10d2b8, c64364d |
| SH-F9 (§ 3) — riga C3 non vincolata alle condizioni mostrate | idem per `row.occurrence.confirmed`; lotto atomico | SH-11; probe SH-11 | e10d2b8, c64364d |
| SH-F10 (§ 4) — libro incompatibile ancora scrivibile | `guardBook` all'avvio, `book.protect`, `BOOK_PROTECTED` nel planner, recupero | SH-15a/b; probe SH-15; P03-N7; SH-UI-2 | 9381d24, c64364d |
| SH-F11 (§ 5) — P2 parziali fuori ordine: `paidOn` = data dell'ultimo registrato | `paidOn` = data economica massima fra i pagamenti che contano | SH-13; probe SH-13; SH-G1 | e10d2b8 |
| SH-F12 (nuovo, § 2) — associazione mai valida: l'importo dichiarato (0,01 €) diventa l'obbligo | obbligo = importo previsto se il movimento non è mai stato un pagamento della scadenza | probe adattata `fd-probe-retest` (D77); FD-1 | 92a909d |

Tutti i finding restano **aperti** finché Codex non li verifica sul commit candidato.

## 7. Evidenze prima e dopo

| Evidenza | Base 27be097 | Candidato |
|---|---|---|
| `scripts/probes/sh-probe.mjs` (SH-01…SH-16) | 14 FAIL, 2 PASS (SH-12 idempotenza, SH-16 nessuna duplicazione): `docs/v5/evidence/sh-probe-before-27be097.log` | 16 PASS: `sh-probe-after.log` |
| Probe Codex adattate (`scripts/probes/adapted/`: Final Differential retest, FG) | — | tutte PASS: `sh-codex-probes-adapted.log` |
| Probe browser Final Differential (`scripts/probes/fd-probe-browser-retest.mjs`) | — | 4 PASS: `sh-codex-browser-probe.log` |
| Ricerca di varianti (`scripts/probes/sh-variants.mjs`) | — | `sh-variants.log`, commento al § 9 |

Note sulle probe:
- Il lettore del Radar della base è emulato nella probe con le funzioni pubbliche della base (`associationState`,
  `calendar`): la base non ha `read.js`.
- Le probe di Codex `probe.mjs` e `probe-retest.mjs` dimostrano i difetti della base (stampano FAIL quando il difetto
  c'è). Le loro versioni con aspettative corrette sono `scripts/probes/fd-probe-retest.mjs` e `fg-probes.mjs`. Sono
  state adattate in `scripts/probes/adapted/` aggiungendo **solo** il wrapper `bound()`, cioè contratto lifecycle e
  condizioni D68 come li aggiunge l'app. Nessuna aspettativa è cambiata. `probe-browser-retest.mjs` di Codex dimostra
  allo stesso modo i difetti della base; la versione corretta è `fd-probe-browser-retest.mjs`.
- Le probe girano in CI con `scripts/probes/probes.test.mjs`.

## 8. Verifica strutturale (§ 6)

- **Regressioni permanenti**: `engine/phase03/sh.test.js`, 21 test, uno o più per finding.
- **Generativo con modello indipendente**: `engine/phase03/sh-generative.test.js`, 100 seed × 100 operazioni = 10.000
  operazioni. Operazioni: pagamenti esatti, parziali, anticipati e fuori ordine; storni; rimborsi; chiusure; salti;
  importazioni C3; sospensioni; riattivazioni; terminazioni; modifiche dell'importo; eliminazione del piano; conferme
  su condizioni superate; importi eccedenti. Dopo **ogni** operazione il Radar letto dal percorso dell'app deve
  coincidere con le scadenze dovute e i residui del modello, e così `paidOn` e le condizioni D68 della scadenza
  toccata. Ogni seed finisce con `verify` (replay completo); ogni decimo con backup → ripristino → stesso Radar.
  Ultimo esito: 1.045 `meta.put`, 2.420 `plan.occurrence`, 545 `import.batch`, 924 storni, 880 rimborsi accettati;
  127 `OCCURRENCE_CONDITIONS_CHANGED`, 234 `OCCURRENCE_AMOUNT_DIFFERS` e 285 `OCCURRENCE_NOTHING_TO_SETTLE` attesi
  dal modello.
- **Indipendenza del modello**: `engine/phase03/qa/model.js` non importa nulla, nemmeno le funzioni di data. Il test
  SH-G0 lo verifica staticamente (nessun `import`, `import()` o `require`).
- **Sensibilità**: due mutazioni iniettate a mano (sospensione che matura; netto di un pagamento +1 centesimo) sono
  state rilevate dal generativo entro 10 seed. Le mutazioni sono state annullate.
- **Due connessioni IndexedDB native** (`engine/phase03/qa/native.test.mjs`): P03-N6, condizioni superate da uno storno
  dell'altra connessione e conferme concorrenti sulla stessa scadenza (un solo pagamento); P03-N7, guardie concorrenti
  sul libro incompatibile (protetto una volta), scritture rifiutate da entrambe, recupero dalla seconda connessione.
- **Backup, restore, replay e aggiornamento dalla build precedente**: SH-15a/b e SH-18. Le fixture sintetiche sono
  generate con il motore delle build `27be097` e `85927fd` da `scripts/fixtures/previous-build-books.mjs`
  (`engine/phase03/fixtures/`). Esiti: il libro compatibile è verificato e resta scrivibile; il libro con i parziali
  fuori ordine (`REPLAY_MISMATCH`) e quello con lo storno dei parziali (`OCCURRENCE_AMOUNT_DIFFERS`) vengono protetti.
  In SH-UI-2 il libro protetto è caricato nel database dell'app e viene protetto all'avvio senza alcuna scrittura
  oltre la protezione.
- **App, Chromium**: `app/sh.p03.test.mjs`. SH-UI-1: due schede, conferma rifiutata e scadenza riaperta con i nuovi
  valori, poi chiusura al coperto. SH-UI-2: foglio «Libro protetto», consultazione, recupero.

### Esecuzioni locali sul candidato

Ambiente: Node 24.24.0, Chromium Playwright preinstallato, IndexedDB nativo, container Linux. Safari/iPhone fisico:
**NOT RUN**.

| Suite | Esito |
|---|---|
| Motore V5 (lista CI: core, accounts, Phase 03 con `d83`, `sh`, `sh-generative`, `ci.test`, probe) | 152/152 PASS |
| Integrazione V5 (CAND00 incluso) | 9/9 PASS |
| `npm test` (V4.2) | 66/66 PASS |
| Compatibilità storica | 25/25 PASS |
| Prototipi | 39/39 PASS |
| IndexedDB nativo (5 file, P03-N1…N8 inclusi) | 22 PASS, 1 SKIP preesistente (T31, override quota opt-in) |
| Signature, pacchetto esatto (17 file, `sh.p03` incluso) | 54/54 PASS |
| Browser V4.2 | 7/7 PASS |
| Browser V5 QA | 13/13 PASS |
| Pacchetto QA `--phase03` costruito due volte | stesso SHA-256; `verify-qa-package` OK |

Il conteggio esatto per file è nei log del pacchetto di evidenze. La CI su GitHub esegue le stesse liste; un
fallimento intermittente in «Test browser» è registrato come FLAKY-002 (`FLAKY-TESTS.md`).

## 9. Varianti ricercate

| Variante | Esito | Valutazione |
|---|---|---|
| V1 · scadenza pagata con carta, poi rimborso | «Da verificare», residuo 10,00 €; regolarizzabile con la carta; con il conto `OCCURRENCE_LINK_ACCOUNT` | coerente con D77 (conto o carta della scadenza); vedi decisioni aperte |
| V2 · scadenza di entrata: incassi parziali, storno, chiusura | parziale → completa → «Da verificare» → chiusa al coperto | coerente |
| V3 · rimborso stornato dopo una regolarizzazione (pagato più del dovuto) | «Da verificare», residuo 0, motivo «Importo registrato diverso…» | la differenza resta visibile, nessuna normalizzazione; vedi interfaccia |
| V4 · scadenza rinviata oltre la fine del piano, poi pagata in parte | resta dovuta, poi parziale | coerente (§ 1) |
| V5 · associazione C3 `link` di un movimento esistente | accettata con le condizioni; Radar senza la scadenza | coerente |

## 10. Limitazioni e residui

- **Scheda aperta di una build precedente.** Una scheda della build 27be097 rimasta aperta durante l'aggiornamento non
  esegue la guardia e scrive con le regole vecchie finché la protezione non viene scritta. Dopo la protezione il
  planner nuovo rifiuta anche le sue scritture, ma solo se è caricato il codice nuovo. Il service worker QA aggiorna
  alla riapertura.
- **Ricorrenze dei libri precedenti al contratto lifecycle.** La storia di sospensioni e riattivazioni non è nota: si
  usa la data dell'ultimo aggiornamento del record (timestamp UTC, giorno civile UTC). Una sospensione e una
  riattivazione già avvenute prima dell'aggiornamento non sono ricostruibili.
- **Costo all'avvio.** La guardia riproduce il libro a ogni avvio se ha la capacità `d77-association` (nei test
  Node in memoria la guardia sulle fixture sintetiche richiede pochi millisecondi). Su libri grandi va misurato su iPhone.
- **Conti e Carte (schermata Phase 02 approvata)** su un libro protetto mostra il codice `BOOK_PROTECTED` grezzo
  quando si tenta una scrittura: la schermata non è stata modificata (Design System e schermate approvate invariati).
- **Limite di 400** scadenze maturate non decise per piano prima dell'aggregazione: scelta tecnica, non del PO.
- Chromium non è Safari/iPhone: certificazione fisica **NOT RUN**.

## 11. Compatibilità

- Contratti: `lifecycle` (ricorrenze), `confirmed` (decisioni D77 e righe C3), `settle` (nuova decisione),
  `book.protect` (nuova azione); capacità `d83-protection` aggiunta in coda al registro D66 (monotono).
- Il replay dei comandi registrati prima del contratto mantiene la semantica originale. Fanno eccezione i libri QA che
  dipendevano dalla regola difettosa: per D83 sono protetti, non riscritti.
- Formato di backup, schema IndexedDB e versioni invariati. Le righe nuove sono nei record `records` e `claims`
  esistenti.
- Probe e test esistenti invariati. Fa eccezione FD-1, aggiornato perché incorporava il residuo R5, superato dal
  mandato. I test del motore passano dal wrapper QA `bound()`, che aggiunge ciò che l'app aggiunge.

## 12. Modifiche all'interfaccia per Claude

Interventi minimi già presenti nel candidato, nello stile Signature esistente e senza nuovi token:
- foglio «Libro protetto» (alertdialog) e riga «Libro protetto» in Altro;
- avviso nel dettaglio della scadenza quando le condizioni sono cambiate (`role` alert, riapertura con valori nuovi);
- nel dettaglio della scadenza: elenco dei pagamenti (ordine di registrazione, data economica) quando sono più di uno;
  pulsante secondario «Chiudi con l'importo coperto (…)» con nota;
- righe «Da verificare» apribili, con «restano X»;
- riga aggregata delle scadenze maturate oltre il limite.

Da progettare (proposte, non implementate):
1. Calendario del Radar diviso in due sezioni esplicite: «Già maturate» (dovute, con l'età) e «Previste».
2. Lista dei pagamenti di una scadenza con stato per riga (conta, stornato, rimborsato in parte) e totale coperto.
3. Posizione e gerarchia della chiusura al coperto rispetto a «Paga il resto» (oggi è secondaria).
4. Stato «Pagato più del dovuto» (variante V3) al posto di «Da verificare · restano 0,00 €».
5. Messaggio leggibile per `BOOK_PROTECTED` in Conti e Carte, se il PO autorizza a toccare la schermata approvata.
6. Riga aggregata: testo e azione (oggi apre la ricorrenza).

## 13. Decisioni aperte

Nessuna è bloccante per la consegna. Restano da confermare:
- **V1** — una scadenza su carta può essere regolarizzata solo con la carta. È ammesso un pagamento dal conto di
  addebito? Oggi no (D77).
- **Limite di aggregazione** delle maturate (400 per piano).
