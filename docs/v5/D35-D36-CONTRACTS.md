# D35 · D36 · contratti condivisi e confini di lavoro

Baseline comune per entrambi: PR #13 `claude/consolidation-001` @ `4b37ee761bbbc68cb1386bb36e3dbbfeaf81181e`.
Approvate dal Founder il 12 dicembre 2026. Nessun merge o deploy senza autorizzazione.

| | D35 · Durable Financial Operations | D36 · Atomic Reconciliation |
|---|---|---|
| Responsabile | Claude (Lead Developer) | Claude Code (Principal Engineer) |
| Branch | `claude/d35-durable-signature` | a scelta di Claude Code, dalla stessa baseline |
| File modificati | `prototypes/experience/**`, `docs/v5/D35-*.md`, `engine/integration/candidate.test.js` (solo CAND02, Signature), `engine/integration/candidate-manifest.json` (solo gli hash dei file Signature) | `engine/application/engine.js`, `engine/experimental/reconciliation2.js`, i loro test, `engine/integration/candidate-manifest.json` (solo gli hash dei file D36) |
| File che NON modifica | tutto `engine/**` tranne il manifesto | tutto `prototypes/experience/**` |

## 1. Contratti che D35 usa e che D36 deve mantenere

D35 usa solo API esistenti; nessuna viene modificata da D35.

**Motore** (`engine/application/engine.js`), invariato nelle firme:
- `createEngine(port, { accountsEnabled: true, clock, notify })`;
- `dispatch(command, expected, token?)`: risolve solo dopo il completamento della transazione IndexedDB; un id già registrato con lo stesso payload restituisce il risultato durevole; con un payload diverso dà `COMMAND_PAYLOAD_MISMATCH`; con un contesto superato dà `STALE_CONTEXT`;
- `context()`, `query({ through })`, `accountsView()`, `previewReconciliation()`;
- `previewRestore()`, `stageRestore()`, `activate()`, `exportBackup()`;
- `notify` con `{ type: 'commit', revision }`;
- codici di errore dello storage: `QUOTA`, `CONNECTION_CLOSED`, `INCOMPATIBLE_DATABASE`.

**Riconciliazione** (`engine/experimental/reconciliation2.js`): Signature chiama solo queste firme, che D36 può reimplementare internamente ma non cambiare:
- `explainDifference({ engine, port }, observation)` → `{ preview, delta, direction, candidates, options }`;
- `resolveDifference({ engine, port }, { key, preview, choice, date?, categoryId?, amount?, reason? })` → `{ reconciliationId, decision, unexplained }`;
- `classifyUnexplained({ engine, port }, { key, reconciliationId, choice, date?, categoryId?, amount?, reason? })` → idem;
- `suspenseDifferences({ engine, port })`, `monthMetrics({ engine, port }, month)`, `ensureSuspense(engine)`;
- codici: `INVALID_RECONCILIATION_CHOICE`, `CHOICE_AGAINST_DIFFERENCE`, `AMOUNT_ABOVE_DIFFERENCE`, `INVALID_CATEGORY`, `INVALID_DATE`, `MOVEMENT_AFTER_STATEMENT`, `PERIOD_CLOSED`, `NOT_A_SUSPENSE_DIFFERENCE`, `RECONCILIATION_KEY_REUSED`, `RECONCILIATION_INTERRUPTED`, `STALE_CONTEXT`;
- chiave deterministica: Signature usa `classify-<reconciliationId>`. Una nuova chiamata identica deve restituire lo stesso esito durevole, anche dopo D36.

**Carte e liquidità** (`engine/experimental/card-matching.js`): `holdEvidence`, `probableDuplicates`, `liquidityBreakdown` come in #13. Nessuno dei due li modifica.

## 2. Cosa resta fuori da IndexedDB in D35 (dati non finanziari)

IndexedDB, tramite il motore, è l'unica fonte autorevole di importi, movimenti, annullamenti, preautorizzazioni e riconciliazioni. L'indice di Quick Entry (esercente, metodo, tipo, data, ora) viene **ricavato** dal registro dei comandi (`audit`: `reason`, carta o conto, `type`, `clock.timestamp`), non salvato a parte. Nessuno store nuovo, nessun cambio di schema o di formato.

In `localStorage` restano solo preferenze di interfaccia, che non entrano mai in un calcolo:
- etichette dimostrative delle preautorizzazioni;
- elementi "da verificare" scartati;
- abbinamento visivo dopo un rilascio;
- tempi di Quick Entry.

Perderle non cambia nessuna cifra.

## 3. Richieste di D35 a Claude Code (nessuna obbligatoria per chiudere D35)

1. Valutare `durability: 'strict'` in `openDatabase().transaction()` per le transazioni `readwrite` (adattatore in `engine/persistence/indexed-db.js`, file del motore: non lo tocco).
2. In D36, mantenere `dispatch()` per i comandi singoli: Quick Entry, annullamento e rilascio restano comandi singoli.

## 4. Integrazione

Ogni branch aggiorna nel manifesto solo gli hash dei propri file. All'integrazione su una baseline comune il manifesto si rigenera (`node engine/integration/candidate-manifest.mjs --write`) e `candidate.test.js` deve passare con entrambi i lavori presenti.
