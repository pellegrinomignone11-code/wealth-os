# Evidenze FC-01–FC-06 (17/12/2026)

Ambiente: Node 24.24.0, Chromium 158 (Playwright, headless), Linux x86_64 (Intel Xeon). Desktop: non vale come prova iPhone.
Percorsi locali sostituiti con `<candidate>` (commit del candidato), `<baseline-0c44ada>`, `<build-85927fd>`/`<build-27be097>`
(checkout delle build QA precedenti), `<qa-package>` (pacchetto QA estratto).

| File | Contenuto |
|---|---|
| `commands-retest-*.log` | Sonda originale di Codex: su 0c44ada stampa i tre FAIL; sul candidato si ferma su `CONFIRMATION_SCOPE_REQUIRED` (D87: conferme senza scope rifiutate) |
| `commands-fc-retest-*.log` | Retest con lo scope dell'app: 0c44ada FAIL FC-03/FC-02/FC-01, candidato PASS |
| `independent-*.log`, `independent-fc-retest-*.log` | Modello indipendente di Codex e retest (piano eliminato invertito): 0c44ada FAIL, candidato PASS |
| `compat-85927fd-*.log`, `compat-27be097-*.log` | Sonde D83 originali con le build reali: 0c44ada `unguarded`/`oldWrite` OK; candidato `BOOK_UNVERIFIED`/`CONNECTION_CLOSED` |
| `fc04-retest-*-*.log` | Retest FC-04 con connessione ostinata: 0c44ada FAIL, candidato PASS |
| `guard-bench*.log` | Costo della guardia D83 all'avvio (EB-17) |
| `structural-probe-*.log` | Sonda scritta per il contratto anteriore a SH: non applicabile (0c44ada `RECURRENCE_CONTRACT_REQUIRED`, candidato `CONFIRMATION_SCOPE_REQUIRED`) |
| `aggregate-browser-original-candidate.log`, `restore-browser-original-candidate.log` | Sonde browser originali sul pacchetto candidato: si fermano sull'asserzione che codificava il difetto |
| `codex-*-candidate.log` | Copie di Codex delle suite browser, sul pacchetto candidato: PASS |
| `fc-ui-base-0c44.log` | `app/fc.p03.test.mjs` eseguito su 0c44ada: 8/8 FAIL (sul candidato 8/8 PASS, `regression-signature.log`) |
| `regression-*.log` | Regressione completa sul candidato |
