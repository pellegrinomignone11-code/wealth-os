# Phase 01 · Architecture Overview and Decision Records

The Financial Engine lives under `engine/`. The production HTML, modules, CSS, manifest, icon, asset generator and service worker are still the V4.2 files. Nothing in that graph imports the engine. The loopback QA harness creates isolated IndexedDB databases and accepts synthetic inputs only. It has no production UI or distribution role.

| Boundary | Responsibility |
|---|---|
| Domain | Pure Gregorian civil dates, injected clock, bounded EUR arithmetic, account/event shape, posting rules, replay and allocation arithmetic. Uneventful plans and reserves have no journal effect. |
| Application | Command validation, audit, preservation of original entries, source claims, period guards, staged activation, recovery and replay-verified backup. |
| Persistence | Replaceable IndexedDB and deterministic memory ports. The memory reference models atomicity and serialization in Node tests; browser support comes from native tests. |
| QA | Independent HTTPS-compatible loopback scope, transient worker and databases, generated fixtures, scripted tests and benchmarks. No bridge to production data is installed. |

## ADRs

| Ref | Phase 01 choice |
|---|---|
| ADR-01 | IndexedDB primary for a local book. One write transaction with the control row and every affected store. Commit success follows `complete`. Web Locks is not required for the V5 engine. |
| ADR-02 | Typed commands and immutable journal/audit rows. Projection updates share the transaction and can be verified against replay. Amounts in archived V4 statements and history are never postings. |
| ADR-03 | EUR cents as canonical strings at storage boundaries and BigInt in calculations. Gregorian dates and explicit book timezone. No float in the journal. |
| ADR-04 | Fee is an expense and the investment purchase retains principal. The domain can represent equity overlays, fee and dividend postings. Position quantities, average-cost restatement and taxable-cost rules belong to Phase 05. |
| ADR-05 | Legacy migration stages a complete inactive book. Activation changes one IndexedDB control pointer. LocalStorage stays read-only and can diverge independently. |
| ADR-06 | Independent IndexedDB, dataset, backup, metric and harness release versions in `engine/versions.js`. Unsupported IDB version fails closed; QA and production workers are separate. |
| ADR-07 | Platform boundaries and local execution remain separable and testable. No auth, backend, telemetry, runtime dependency or commercial licensing decision has been added. |

### Compatibility & Versioning Policy

The first known IndexedDB schema is version 1. Dataset and metric policies are also independently versioned at 1. Export envelope has a separate backup format version 1. Opening an existing future schema with version 1 returns `INCOMPATIBLE_DATABASE`. `versionchange` closes the active port and notifies the caller. A `blocked` upgrade stays pending until the blocking connection closes. No destructive downgrade or online fallback. A future upgrade must define transformations for both formats and keep the V4 boot path separate.

The QA worker confirms SHA-256 for the precached loopback resources. It proves reopen offline under `/wealth-os/` after an online installation. It is not a new production worker and does not replace V4.2 update gates. First offline visit with an empty cache is unavailable. Safari and Home Screen can be separate storage partitions. Version compatibility and permissions must be retested on device.

## Threat Model and Security Limits

Asset/source credentials, personal backups and identifiers are not used in the QA harness. Protect against partial commits, stale sessions, duplicates, accidental malformed or corrupted backup, exact source drift, quota and invalid data shapes. Use explicit restore confirmation and quarantine inactive candidates. Data resides in browser storage and export in clear text. Same-origin script, an extension or a person with full profile access can read, tamper or delete it. Audit and SHA-256 detect inconsistencies or accidental corruption; they do not prove authenticity or protect against an attacker who can rewrite a whole book. Storage can be evicted, manually reset or lost with its profile. Purge clears managed V5 records and retains nonfinancial markers. V4 sources, exported files and other origins or partitions are separate. No PIN, CVV, full PAN, credentials or new IBAN fields are accepted by the structured Phase 01 account contract; future UI needs additional privacy controls before commercial distribution.

## License & Asset Inventory

| Item | Status |
|---|---|
| Wealth OS source and current icon | Existing tracked material. No LICENSE or NOTICE located in the baseline. Ownership, external contributions and terms require verification by the Product Owner before commercial redistribution. |
| Phase 01 implementation, docs and fixtures | New repository source and synthetic working data. No project license assigned. |
| Fonts and artwork | V4 uses installed system font stacks; Phase 01 packages no new fonts, icon, screenshots or other artwork. Existing icon provenance not certified here. |
| Runtime | Native browser modules, IndexedDB, optional BroadcastChannel, Intl, Web Crypto for checksums. No paid or remote runtime dependency. |
| Dev/test | Node test runner; pre-existing Playwright 1.65.2, Apache-2.0 metadata; Chromium distributed with its own notices and third-party licenses. Toolchain outside the runtime bundle. |

Commercial Ready in this phase means portable data contract, repeatable evidence, local execution and separable components. Commercial rights, privacy obligations and commercial security validation remain independent release decisions.
