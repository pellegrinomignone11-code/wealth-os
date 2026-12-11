# Phase 02 · Accounts & Cards

## Scope and implementation

The QA application is under `engine/accounts/qa`, outside the V4.2 application graph. It uses a dedicated origin, worker scope `/wealth-os/phase02/`, manifest, icon, cache and IndexedDB name. Build-time fingerprints bind the canonical trailing-slash URL to the HTML. The worker refuses redirected precache responses. The out-of-scope recovery page checks the exact cache identifier before confirming activation. The release grants no permission to connect either QA harness to real books.

The original V1 engine and adapter entry points remain available for V4.2 regression tooling and the Phase 01 harness. Pass `accountsEnabled: true` only with the Phase 02 IndexedDB port or the Node reference adapter. The version-2 port creates missing stores during IndexedDB upgrade. Old connections close on versionchange; blocked upgrades do not retry writes against a different schema.

| Store | Key inside book | Meaning |
|---|---|---|
| `accountProfiles` | `id = ledger account ID` | Functional type, state, partial reference, institution and terms. Changes are logged in audit; historical labels in the original ledger stay intact. |
| `cardContracts` | `id` | Shared source, card kind, unique liability for credit, credit limit and state. Funding changes preserve earlier recorded event references. |
| `cardInstruments` | `id` | Physical/virtual support, state, expiry month, predecessor and optional four digits. |
| `holds` | `id` | Authorization, outstanding amount, expiry, card and original funding reference. Expiration changes the calculated view and does not create a transaction. |
| `reconciliations` | `id` | Observed statement, historical comparison, watermark, decision, optional adjustment or reversal reference. Evidence is ordered by command sequence. |

All rows are projections of the audit commands verified against replay. Every account opening with a nonzero amount is committed in the same transaction as the account and profile. Debit/credit/prepaid purchase and settlement are generated from the intended operation and card kind. Debit and prepaid instruments own no independent balance. Archived accounts retain all historical rows. The core records payments that already happened. Rate and fee terms are inert metadata for future features. An absent field or null is unknown; string zero is known zero.

Amounts are canonical cent strings at I/O, BigInt inside the engine, EUR only. Mapped credit contracts use a liability account. If a valid refund or expressly acknowledged external overpayment leaves that account debit-positive, classify it as a noncash card receivable in the portfolio projection. It raises assets but neither cash nor spending limit. The limit estimate subtracts positive debt and live authorizations only. For a known available bank account, the spending estimate combines the current signed balance, bank-side authorizations and explicit overdraft. Unknown overdraft contributes no extra credit to the conservative estimate and remains distinguishable from zero in metadata.

Reconciliation compares the ledger against a recorded EOD statement. Historical rows are read by account index, date and sequence watermark. Similar events appear as explained hints; no deletes or automatic merges. An explicit adjustment uses equity so the difference does not change ordinary spending. The confirmation token encodes current book, generation, revision, observation, evidence, decision, effective day, equity input and reason. CAS, validated postings, claim and evidence commit together. Nonmatching retries fail; identical successful retries return the earlier result in the current generation. Backdated events mark earlier evidence superseded. A compensating reversal preserves existing evidence. The claim currently blocks a second final resolution for the same account, date and observed amount, even after reversal. A fresh observation or a future explicit re-verification policy is needed for that case.

## Backup, recovery and rollback

1. Preserve and verify the original backup before upgrading. DB version 2 is additive; schema, dataset, backup, metrics and release versions are independent.
2. V1 backups validate and restore as V1 candidates. V1 books are readable in the Phase 02 adapter. For edits, explicitly stage a promoted V2 candidate and activate it. Classify legacy accounts explicitly; no card/hold is inferred. A V4 archive originally imported by Phase 01 retains its validated V1 migration prefix across V2 backup/restore.
3. V2 backups store canonical replayable commands plus a versioned checksum envelope. Restore validates all claims and references before staging. Preview is bound to the active context. An abort or quota error leaves active and retained books untouched. Retry only after resolving the error; a changed revision needs a fresh preview.
4. To recover after interruption, inspect the catalog. A durable candidate is inactive until explicit activation. After a successful activation the previous active copy is retained. Purge clears the active pointer, marks the new generation, removes rows in all known book stores, and leaves tombstones. Resume the same purge ID and generation if interrupted. Copies downloaded to Files and the original V4 keys are outside that action.
5. Application rollback uses a shell that understands DB 2, or a separately restored V1 backup in another database/profile. Never lower IndexedDB version in place or point a V1 binary at a DB 2 book. Export V2 before rolling back after new activity; V1 cannot represent Phase 02 metadata, holds or evidence without a separate approved conversion. Save both backups and preserve older books.

## Privacy and known boundaries

Structured objects have field allowlists. Optional account/card identifiers accept exactly four digits. Text guards reject patterns commonly associated with full PAN/IBAN and named secret fields. Free text can still contain private information, so QA must use fixtures exclusively. The browser package sends no financial data across the network. The SHA-256 checksum detects accidental corruption; the backup, audit log and local store are cleartext. Hardware compatibility goes through an explicit iPhone gate.

The QA UI handles the core workflows and exposes timings and current-session synthetic backup/restore. Manual iPhone verification, physical quota, device power loss, keyboard and VoiceOver remain open. V1 restoration/promotion and purge have isolated QA actions and native tests. Arbitrary external files are deliberately excluded from the QA file picker flow by requiring the hash of a copy generated in the same session. The Phase 03 import and recurrence flows remain separate.
