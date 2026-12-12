# Onboarding del Lead Developer — stato di Wealth OS al 12 dicembre 2026

Analisi in sola lettura. Nessuna modifica a `main`, `pages-production`, al motore o ai branch delle PR.
Nessun dato personale utilizzato. Ambiente di verifica: Node 22.23.5 (la CI usa Node 24), Linux.

## 1. Stato effettivo per livello

### Produzione — V4.2 Foundation Hardening
- `main` @ `86e3f00`, package `4.2.0`. `pages-production` @ `b0b09f1` "Publish Wealth OS V4.2
  production assets": i 37 asset pubblicati coincidono byte per byte con `main`.
- PWA statica, localStorage con busta versionata, Web Locks, worker con fingerprint SHA-256.
- `npm test`: **66/66 PASS** (verificato). Suite browser non rieseguita in questa analisi; la CI
  `verify` è verde su tutti i branch delle PR.
- Il PO ha attestato aggiornamento in produzione su iPhone e 12 test staging V4.2 (fonte:
  `docs/v5/IPHONE-QA.md`).

### Integrazione V5 — `claude/v5.0-foundation-refinement` @ `245bf7e`
Identico a `feature/v5.0-phase02-deep-hardening`. 22 commit sopra `main`, solo file nuovi:
nessun file V4.2 modificato.
- **Phase 01 Core**: ledger a partita doppia su IndexedDB, comandi tipizzati, audit, claim,
  migrazione V4.2 → V5 con staging/attivazione, backup v1 con replay, purge con tombstone.
- **Phase 02 Accounts & Cards**: DB v2 additivo (profili conto, contratti/strumenti carta,
  preautorizzazioni, riconciliazioni), backup v2, promozione V1 → V2.
- **Signature UI** applicata alla sola shell QA Phase 02.
- Test Node verificati: core 16, adversarial 9, accounts 14, hardening 6, property 8, runtime 5
  — **58/58 PASS**; V4.2 66/66.

### Candidati QA (origini Cloudflare separate, solo dati sintetici)
- **V5 Core QA RC2** (`engine/qa/iphone/`, `/wealth-os/phase01/`): checklist QA01–QA18.
- **Phase 02 Accounts QA** (`engine/accounts/qa/`, `/wealth-os/phase02/`).
- Gate iPhone fisico: **aperto** (T24, T42 BLOCKED hardware). Nessuna versione iOS minima approvata.

### Prototipi e diagnostica (PR Draft verso `claude/v5.0-foundation-refinement`)

| PR | Workstream | Head | Contenuto | Test verificati | Revisione Codex |
|---|---|---|---|---|---|
| #2 | A — Ledger Archive + decoder congelato | `93b8135` | `engine/compat/`, ADR-001 | compat 17/17 | NO-GO (2 revisioni; l'ultima su `5414ab6`) |
| #3 | F — FLAKY-001 | `d1e5586` | diagnostica smoke test, `FLAKY-TESTS.md` | — (browser) | CONDITIONAL GO dopo P2 |
| #4 | C — Riconciliazione 2.0 | `f7ff637` | `engine/experimental/reconciliation2.js` | 8/8 | NO-GO |
| #5 | D — Preautorizzazioni e liquidità | `32436dd` | `engine/experimental/card-matching.js` | 8/8 | NO-GO (su `743692e`) |
| #6 | G/H/I — Quick Entry e Home | `974ec22` | `quick-entry.js`, `metric-quality.js`, `prototypes/experience/` | quick-entry 6/6 | **non revisionata**; include #4 e #5 via merge |

## 2. Finding aperti

### PR #2 — Ledger Archive
La risposta dell'autore (`93b8135`) usa la numerazione della **prima** revisione (su `e15fd65`).
La **seconda** revisione (su `5414ab6`, pubblicata 31 s dopo) ha numerazione propria e **non** ha
esaminato `93b8135`. Nessuna correzione è quindi verificata indipendentemente.

| Finding (2ª revisione) | Sev. | Stato su `93b8135` (lettura del codice, non verificato da Codex) |
|---|---|---|
| F1 timezone invalida attivabile | P1 | Controllo `Intl` aggiunto in `decodeArchive`. Da riverificare. |
| F2 claim card-event mancante su una cattura | P1 | Dichiarato: confronto dell'insieme completo dei claim. Da riverificare. |
| F3 mese chiuso omesso da `meta.closed` | P1 | Dichiarato: chiusure ricalcolate dall'audit. Da riverificare. |
| F4 provenienza V4.2 non controllata | P1 | `LEGACY_DIVERGED` nello staging. Da riverificare. |
| F5 contesto letto dopo il digest | P2 | Guardia congelata prima di `await`. Da riverificare. |
| F6 `formatVersion` 0 accettata; proiezione sconosciuta persa all'export | P2/P3 | **Apparentemente aperto**: il controllo è `formatVersion <= ARCHIVE_VERSION`, senza limite inferiore. |
| Residui | — | Routing dei decoder storici, quote, Safari/iPhone, claim cercati linearmente, export su schema nativo Phase 01 → `STORAGE_ERROR` (perimetro da documentare). |

### PR #3 — FLAKY-001
- **P2** diagnostica invisibile nello stack: `error.message` mutato dopo la materializzazione; usare
  `new Error(..., { cause })` o un artefatto e testarlo con un guasto iniettato. Aperto.
- **P3** timestamp, esito HTTP, transizioni e identità del worker; chiarire la frequenza 3/29. Aperto.

### PR #4 — Riconciliazione 2.0 (tutti aperti su `f7ff637`)
- **P1 CAS**: spesa concorrente fra anteprima e dispatch → spesa registrata due volte.
- **P1 storno/classificazione non atomici**: categoria inesistente rifiutata dopo lo storno; classificabile
  una rettifica estranea al sospeso.
- **P2 retry**: interruzione fra spesa e verifica → `NOTHING_TO_RECONCILE`/`AMOUNT_ABOVE_DIFFERENCE`.
- **P2 metriche**: sospesi opposti → `complete=true`; errore di lettura confuso con assenza di dati;
  limite di 100 movimenti.

### PR #5 — Preautorizzazioni (revisione su `743692e`; `32436dd` successivo non revisionato)
- **P1 perimetro**: un hold di credito riduce il committed bancario. Non trattato in `32436dd`.
- **P1 falsi abbinamenti**: parzialmente trattato in `32436dd` (soglia 25 %, evidenza temporale,
  abbinamento uno a uno). Da riverificare.
- **P2** carta diversa dello stesso contratto preselezionabile; scadenza trattata diversamente da
  suggeritore e detector. Aperto.
- **P2** `profile=null` calcola disponibilità invece di "sconosciuta". Aperto.

### PR #6 — Experience
Nessuna revisione. Eredita tutti i P1 di #4 e #5. Include un `dist/` generato e screenshot binari
(≈ 1,9 MB) nel branch.

### Trasversali
- La CI esegue **solo** le suite V4.2: motore V5, compat e prototipi non sono protetti in CI.
- Ambiente locale Node 22 ≠ Node 24 dichiarato.
- Nessuna `LICENSE`; provenienza dell'icona da certificare (ARCHITECTURE.md).

## 3. Decisioni

| Stato | Decisioni |
|---|---|
| Testo nel repository | D10, D11 (`ACCOUNTING.md`); D19–D22 (ADR-001) |
| Solo riferite (test, commit, commenti, PR) | D16, D17, D18, D24, D25, D27, D28 |
| Assenti | D1–D9, D12–D15, D23, D26; testo del Mandato 001; Workstream B ed E (cifratura) non avviati |

Decisioni richieste ancora aperte nelle PR:
1. #2 — approvazione del formato ibrido per l'integrazione (la direzione è approvata da D19–D22;
   la questione "doppia esportazione" sembra risolta da D21/D22, da confermare).
2. #4 — conto di sospeso "Differenze da classificare"; regola di metrica (probabilmente coperta da D25,
   da confermare); spesa dimenticata in mese chiuso (primo mese aperto con nota o riapertura).
3. #5/#6 — opzione esatta di D27 e contratto del nuovo evento; campo esercente; data di creazione delle
   preautorizzazioni e collegamento confermato spesa/hold (modifiche di formato).
4. Versione iOS minima; licenza del progetto.
