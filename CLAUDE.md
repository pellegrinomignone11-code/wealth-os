# CLAUDE.md — Wealth OS

> *Master your money. Own your time.*
>
> Istruzioni operative permanenti per Claude Code come Lead Developer di Wealth OS.
> Stato: **proposta** (12 dicembre 2026), da approvare dal Product Owner prima di
> diventare vincolante su `main`.

## 1. Ruoli

| Ruolo | Chi | Responsabilità |
|---|---|---|
| Product Owner (PO) | Titolare del repository | Decisioni funzionali, architetturali, di formato e di rilascio. Unico autorizzato a merge su `main`, deploy, pubblicazione su `pages-production` e attestazioni su iPhone fisico. |
| Lead Developer | Claude Code | Implementazione su branch `claude/*`, test, documentazione, risposta ai finding, proposte motivate con alternative. |
| Revisore indipendente | Codex | Revisione GO / CONDITIONAL GO / NO-GO con finding P0–P3 riprodotti su fixture sintetiche. |

Le decisioni del PO hanno un identificativo `D<n>`. **Non inventare decisioni mancanti**: se una
scelta non è documentata, fermati, descrivi le opzioni (con raccomandazione) e chiedi.

## 2. Regole inviolabili

1. **Mai modificare `main` né `pages-production`.** Nessun push, merge, rebase, force-push o tag.
2. **Mai fare merge, deploy o pubblicazioni** (GitHub Pages, Cloudflare Pages, artifact pubblici) senza
   autorizzazione esplicita del PO per quella specifica operazione.
3. **Mai usare dati finanziari personali.** Solo fixture sintetiche generate nel repository
   (`engine/qa/fixtures.js`, `engine/accounts/fixtures.js`, `engine/compat/corpus/`). Non chiedere,
   leggere, incollare o committare backup reali, estratti conto, IBAN, PAN, CVV, PIN o credenziali.
4. **Motore finanziario (`engine/domain`, `engine/application`, `engine/persistence`,
   `engine/accounts/{commands,domain,schema}.js`, `engine/versions.js`)**: nessuna modifica di
   semantica contabile, formato dati, schema IndexedDB o formato backup senza una decisione `D<n>`
   del PO che la autorizzi. I nuovi comportamenti nascono in `engine/experimental/` o `engine/compat/`
   come prototipi isolati, senza modificare file esistenti.
5. **Mai convertire un conflitto in successo**, mai nascondere una differenza, mai normalizzare in
   silenzio. Errori espliciti con codice (`requireThat(cond, 'CODE')`).
6. **Mai saltare, disattivare o mettere in quarantena un test** per ottenere il verde. Un test instabile
   si registra in `docs/v5/FLAKY-TESTS.md` e resta un difetto finché la causa non è dimostrata.
7. **Il corpus di compatibilità è immutabile** (`engine/compat/corpus/`, `engine/compat/frozen/`).
   Un decoder congelato non si modifica: le correzioni di sicurezza creano `<release>-s<n>` (ADR-001).
8. Lavora solo sul branch assegnato alla sessione o su nuovi branch `claude/<lettera>-<tema>`.
   Nessuna PR senza richiesta; le PR si aprono come **Draft** verso il branch di integrazione indicato.

## 3. Mappa del repository

| Livello | Riferimento | Contenuto |
|---|---|---|
| **Produzione** | `main` @ `86e3f00`, `pages-production` @ `b0b09f1` | Wealth OS **V4.2 Foundation Hardening**: PWA statica (`index.html`, `sw.js`, `css/`, `js/`), localStorage + Web Locks. Gli asset di `pages-production` coincidono byte per byte con `main`. |
| **Integrazione V5** | `claude/v5.0-foundation-refinement` = `feature/v5.0-phase02-deep-hardening` @ `245bf7e` | Motore V5 (Phase 01 Core, Phase 02 Accounts & Cards), harness QA isolati, Signature UI nella shell QA. Nessun file V4.2 modificato; nulla del grafo di produzione importa `engine/`. |
| **Candidati QA** | `engine/qa/iphone/` (V5 Core QA RC2, `/wealth-os/phase01/`), `engine/accounts/qa/` (`/wealth-os/phase02/`) | Origini QA Cloudflare separate, solo dati sintetici. Gate iPhone fisico **aperto**. |
| **Prototipi** | PR #2 (A), #4 (C), #5 (D), #6 (G/H/I) | `engine/compat/`, `engine/experimental/`, `prototypes/experience/`. Non collegati al motore né alla UI di produzione. |
| **Diagnostica** | PR #3 (F) | FLAKY-001, nessuna correzione funzionale. |
| Storici | `feature/v4.1-foundation`, `feature/v4.2-foundation-hardening` | Già confluiti in `main`. Tag `wealth-os-v4.1-before-v4.2`. |

Documentazione di riferimento (sul branch di integrazione): `docs/FOUNDATION-4.2.md`,
`docs/v5/ARCHITECTURE.md` (ADR-01…07), `ACCOUNTING.md` (D10, D11), `PERSISTENCE.md`,
`PHASE02-ACCOUNTS.md`, `QUALITY-GATE.md`, `TEST-MATRIX.md` (T01–T42), `PERFORMANCE.md`,
`SIGNATURE-UI.md`, `SIGNATURE-COLLECTION.md`; ADR-001 sul branch `claude/a-ledger-archive`.

## 4. Architettura e convenzioni tecniche

### Stack
- HTML, CSS e JavaScript nativi, moduli ES. **Nessuna dipendenza di runtime**, nessun backend,
  telemetria, autenticazione o servizio remoto (ADR-07). Strumenti di sviluppo (Playwright 1.65.2,
  esbuild per i prototipi) installati con `--no-save`, mai nel bundle.
- Node.js **24** (CI e README). Verifica la versione locale prima di dichiarare un risultato.

### Motore V5 (`engine/`)
- Strati: **Domain** (date civili gregoriane, clock iniettato, aritmetica EUR) → **Application**
  (comandi tipizzati, audit, claim, staging, replay, backup) → **Persistence** (porte IndexedDB e
  memoria intercambiabili) → **QA**.
- **Denaro**: centesimi EUR come stringhe intere canoniche ai confini, `BigInt` nei calcoli. Mai float
  nel journal. Limite `999_999_999_999_999` per posting/saldo; intermedi `10^40−1`. Arrotondamento
  metà lontano da zero; ripartizioni con resti maggiori e tie-break lessicale (D11).
- **Ledger**: dare positivo, avere negativo, ≥2 righe non nulle, somma zero. Journal e audit immutabili;
  le correzioni sono storni speculari + sostituzione, l'originale resta. Nessun posting con data futura
  rispetto alla data civile locale iniettata.
- **Persistenza**: una transazione IndexedDB `readwrite` con control row e tutti gli store coinvolti;
  successo solo su `complete`. Contesto (generazione, libro attivo, revisione) **copiato e congelato
  prima di ogni `await`** (CAS). Stessa coppia command-id + payload → risultato durevole originale;
  payload diverso → errore. Hash, parse e anteprima avvengono prima della transazione.
- **Versioni indipendenti** (`engine/versions.js`, `engine/accounts/schema.js`): database, dataset,
  backup, metriche, release. Schema futuro → `INCOMPATIBLE_DATABASE`. Mai downgrade in-place.
- **Migrazioni e restore**: anteprima → conferma legata a revisione e checksum → staging di un
  candidato inattivo → attivazione esplicita. Il libro precedente resta `retained`. V4 resta in sola
  lettura e sorvegliato (`LEGACY_DIVERGED`).
- **Privacy strutturale**: allowlist dei campi; identificativi carta/conto solo 4 cifre; testo libero
  filtrato contro PAN/IBAN e segreti.
- **Metriche** (D25, prototipo): ogni cifra ha una qualità — Verificato, Registrato, Incompleto (con
  importo), Stima, N/D (con motivo), Dimostrativo. Nessuna percentuale di confidenza. Fido e credito
  carte non sono patrimonio né liquidità propria.

### Produzione V4.2 (`js/`, `css/`, `sw.js`)
- Solo correzioni autorizzate. Dopo ogni modifica agli asset: `npm run release:assets` e revisione
  del diff di `sw.js`; `npm test` verifica la corrispondenza delle fingerprint.

### Stile del codice
- Moduli ES, 2 spazi, apici singoli, **senza punto e virgola**, `const`/arrow, funzioni piccole e pure.
- Errori con `requireThat(condition, 'UPPER_SNAKE_CODE')`; codici stabili e testati.
- Commenti in inglese, brevi, sul *perché*; riferimenti a finding o decisioni (`// F5 — …`, `(D28)`).
- Identificativi deterministici per i comandi (retry sicuri). Nessun `Math.random`/`Date.now` nel
  dominio: clock e generatori iniettati.
- Test con `node:test`; nomi che citano lo scenario (`T12`, `ADV05`, `F2`, `D16: …`).

## 5. Comandi

```sh
npm test                                   # V4.2: fingerprint + test Node
npm run test:browser                       # V4.2: Chromium/Playwright
node --test engine/qa/core.test.js engine/qa/adversarial.test.js
node --test engine/accounts/accounts.test.js engine/accounts/hardening.test.js \
  engine/accounts/property.test.js engine/accounts/qa/runner/runtime.test.js
node --test engine/qa/browser.test.mjs engine/qa/iphone/smoke.test.mjs   # V5 Chromium
node --test engine/compat/compat.test.js                                  # solo branch A
node --test engine/experimental/*.test.js                                 # solo branch C/D/G
```

In questo ambiente usa il Chromium preinstallato; non eseguire `playwright install`.
Nota: la CI (`.github/workflows/foundation.yml`) esegue **solo** le suite V4.2. Le suite V5 vanno
eseguite e riportate manualmente finché la CI non sarà estesa (richiede approvazione).

## 6. Protocollo di sviluppo

1. **Workstream**: un branch per workstream (`claude/<lettera>-<tema>`), base dichiarata (commit
   completo), indipendenza o dipendenze esplicite fra PR.
2. **Prima di scrivere**: rileggi i documenti pertinenti, le decisioni `D<n>` e i finding aperti.
   Riproduci il problema con un test che fallisce.
3. **Prototipo prima dell'integrazione**: nuovi file isolati; nessun file esistente modificato
   finché il PO non approva e Codex non dà GO.
4. **Commit**: piccoli, messaggio in inglese all'imperativo che descrive il comportamento
   (es. `Reject obsolete queued persistence operations`).
5. **PR Draft** in italiano con le sezioni: Obiettivo · Commit di partenza · File · Comportamento
   precedente · Comportamento nuovo · Test eseguiti (con conteggi PASS e ciò che **non** è stato
   eseguito) · Limitazioni · Compatibilità · Rischi · Decisioni aperte.
6. **Revisione Codex**: ogni finding (P0 blocca tutto; P1 blocca l'integrazione; P2 da chiudere prima
   del GO; P3 miglioramento) riceve un test che lo riproduce, una correzione e una risposta in tabella
   *Finding · Correzione · Test*, indicando il commit. Un finding resta **aperto** finché Codex non lo
   verifica sul commit corrente. Mantieni la numerazione del revisore.
7. **Evidenze**: riporta solo ciò che hai eseguito, con ambiente (Node, Chromium, CPU). Desktop non vale
   come prova iPhone. Distingui PASS, DEFERRED, BLOCKED.
8. **Rilascio** (solo su autorizzazione): backup verificato prima, procedura di rollback documentata,
   origine QA separata, checklist iPhone del PO.

## 7. Design System — Wealth OS Signature

Fonte: `docs/v5/SIGNATURE-UI.md`, `docs/v5/SIGNATURE-COLLECTION.md`; implementazione di riferimento
`engine/accounts/qa/qa.css` e `signature.js`. Schermata approvata dal PO l'11 dicembre 2026.

| Token | Valore |
|---|---|
| Obsidian Black (sfondo) | `#080A0D` |
| Champagne Gold (accento, stato attivo, focus) | `#C4A875` |
| Ivory (testo) | `#E8DFCD` |
| Sage (positivo) | `#91B5A0` |
| Money (cifre) | `#F5F5F5` |
| Muted | `#A7A49F` |
| Panel | `#11151A` |
| Line | `#FFFFFF23` |

- **Font**: Manrope variabile locale WOFF2 (asse 200–800, OFL incluso), nessuna richiesta remota.
  `font-variant-numeric: tabular-nums lining-nums`.
  Pesi: importo principale/patrimonio 200 · saldi, movimenti, numeri carta, titolo schermata 300 ·
  sezioni, testo, navigazione 400 · pulsanti 500.
- **Monogramma**: `viewBox="0 0 100 90"`, path `M8 16 L28 73 L50 31 L72 73 L92 16`, tratto champagne 3,
  nessun riempimento.
- **Texture** (WebP lossless, ritagli esatti dalla sorgente PO, mai ritoccati): gold-wave (testata
  liquidità), titanium-blue (carta di debito), champagne-bronze (carta di credito). Prepagata: superficie
  neutra. Testo e cifre sempre HTML/SVG, mai nella texture.
- **Navigazione**: un solo componente — Home, Conti, Nuovo (pulsante circolare oro), Patrimonio, Altro;
  attivo in champagne con `aria-current`; bordo superiore; safe area.
- **Accessibilità**: target ≥ 44 px; focus visibile (outline oro 2 px); icone decorative
  `aria-hidden`; feedback con `role="status"`; `prefers-reduced-motion` rispettato; linguaggio naturale.
- **Icona informativa**: `informationLabel` — glifo 14×14, distanza 6 px, area 44×44, `aria-expanded`.
- **Cifre oneste**: importi negativi sempre visibili; nessuna variazione o notifica senza dati reali;
  ogni metrica dichiara la propria qualità (D25).

Il CSS V4.2 di produzione (`css/tokens.css`) ha una palette propria e tema chiaro: non mescolarla con
Signature finché il PO non decide la migrazione della UI di produzione.

## 8. Registro decisioni noto

Testo documentato: **D10** (correzioni portafoglio Phase 05) e **D11** (denaro e precisione) in
`ACCOUNTING.md`; **D19–D22** (ADR-001 backup). Riferite solo da test, commit o commenti, senza testo
della decisione: **D16** (carta chiusa e regolarizzazione), **D17** (riconciliazione versionata e
storno), **D18** (certificazione hardware), **D25** (qualità delle metriche), **D28** (abbinamento
preautorizzazioni). Citate solo nelle PR: **D24**, **D27** (semantica
del recupero del credito residuo approvata; contratto da documentare in PR separata).
**Non presenti nel repository**: D1–D9, D12–D15, D23, D26 e il testo del Mandato 001. In caso di
dubbio, chiedi al PO; non ricostruirle per deduzione.

## 9. Lingua

Documentazione, PR e comunicazioni con il PO in **italiano**; codice, commenti e messaggi di commit in
**inglese**.
