# Evidenze Final Targeted Fix — Product First (18/12/2026)

Ambiente: Node 24.24.0, Chromium 158 (Playwright, headless), Linux x86_64 (Intel Xeon). Desktop: non vale come prova
iPhone. Percorsi locali sostituiti con `<candidate>`, `<baseline-bb21a6c>`, `<build-85927fd>`, `<build-27be097>`.
Matrice e regole: `docs/v5/P03-FC-CLOSURE.md` § 8.

| File | Contenuto |
|---|---|
| `final-targeted-retest-*.log` | Sonda `scripts/probes/fc/final-targeted-retest.mjs` (le tre affermazioni del mandato): bb21a6c 5 FAIL (FC-02 accettato e libro modificato; FC-05 4.999 → 1/4, 5.000 → 0/4, 5.001 → 0/4; FC-04 contrassegno rimosso), candidato 6 PASS |
| `ft-engine-*.log` | `engine/phase03/ft.test.js`: bb21a6c 12 FAIL su 15 (passano solo i controlli di conservazione FT02-5, FT02-8, FT04-4), candidato 15/15 |
| `ft02-ui-*.log` | `app/fc.p03.test.mjs` FT02-UI: bb21a6c FAIL (la scheda della carta di debito propone l'acquisto della carta di credito), candidato PASS |
| `compat-bb21a6c-book-on-candidate.log` | Libro scritto da bb21a6c con il difetto FC-02, letto dal candidato: `BOOK_CONTRACT_INCOMPATIBLE`, protetto (economica), scritture rifiutate (`scripts/probes/fc/ft-compat-bb21a6c.mjs`) |
| `d83-cross-build-*-candidate.log` | Barriera IndexedDB v4 con le build reali 85927fd e 27be097: PASS (invariata) |
| `guard-bench-fc-candidate.log` | Costo della guardia D83 dopo FC-04: invariato (≈ 1,53 s a 10.000; EB-17) |
| `regression-*.log` | Regressione sul candidato |
