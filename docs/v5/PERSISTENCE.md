# Phase 01 · IndexedDB, Concurrency, Migration and Recovery

## IndexedDB Persistence Contract

The unit of work reads and writes typed records using `get/list/put/add/remove/removePrefix` on declared stores. A write command captures a deep canonical copy of payload and original context before waiting. A readwrite transaction rereads control, checks generation, active book and revision, looks up the durable command claim, validates data and commits postings, balances, claims and audit together. Its sole successful write completion is IndexedDB `complete`. Aborted requests cannot change those records. IDB awaits are local to the transaction. External hash, parse and preview occur before opening the write transaction.

The memory adapter is used as a simulation and accepts injectable faults. No production boot fallback selects it. Native quota/request faults are surfaced by error codes. A future UI must explain read-only or blocked states and allow export where readable. Do not retry a stale intent automatically: reread and reconfirm.

## Concurrency & Idempotency Policy

Same command ID and semantic payload in the same active generation returns the original durable result, even if the global revision has moved. Same ID with different payload fails. Same revision racing writers can produce one winner; other non-idempotent commands return stale. Activation, retire and purge invalidate earlier generations. BroadcastChannel is an optional after-commit notice; a lost notice cannot allow a stale write. The source guard is synchronously checked within V5 writes but V4 and V5 use different storage engines.

## Migration Specification

1. Inject an explicit reader for known V4.2 keys in a synthetic origin. Preview reads only. V4 tombstone is authoritative over any remnant. The current V4 busta or an explicit schema-1 V4 standalone source can be read; V0/legacy reconstruction is outside this prototype. Preserve every original managed key, raw safety and reset data. Corrupt or out-of-bound facts are errors; uncovered funds require an explicit resolution before retrying migration.
2. Operator declares the date of the reconciled snapshot, maps each component to account labels and cents, and declares coverage for the two V4 funds. Parity is checked per component and aggregate. A provisional asset account preserves investments without quantities, quotes or inferred cost basis. Leasing stays in the archive and outside net worth. Source warnings require acknowledgment. Funds are coverage metadata in the archive in this phase; there is no live allocation workflow.
3. Preview preserves legacy transaction counts, snapshot and report metadata; month view returns legacy separately from V5 postings. Mapped accounts plus opening equity generate balanced events only. Confirm checksum and stage complete candidate in one IDB transaction; repeat after interruption is either no candidate or the same inactive candidate resumed. No cutover until explicit activation.
4. Activation checks candidate, revision, generation and unchanged raw source. After commit a second observation detects drift, preserves both sources and latches writes disabled for the migrated book. Every later mutation checks again. Export remains available. A transient read failure after an already committed activation returns compatibility unknown rather than claiming rollback. A legacy write between comparisons may only be observable after it occurs. There is no cross-storage atomicity and no guarantee of observing a transient V4 mutation that changed and changed back between checks. Keep old clients closed during migration. To investigate a divergent book, preserve both originals and recover a verified copy in an isolated QA origin; no silent normalization or merging has been provided.

## Backup & Recovery Specification

Version 1 canonical JSON envelope contains algorithm SHA-256, checksum and snapshot. Snapshot stores original lineage, timezone, format versions, command log with clocks and original archive. The export path verifies audit, journal, posting rows, claims and balances against a recreated snapshot. Restore parses canonical JSON, verifies the checksum and replays command validation and foreign keys before stage. No runtime application imports financial files automatically. Current limit is 192 MiB. That cap does not guarantee such a file fits all device quotas.

Preview returns before/after totals, count, checksum, captured revision and a confirmation bound to both. Stage requires that exact confirmation, and activation verifies the stage revision, generation and checksum. The previous active book becomes retained and can be individually exported. For a large dataset the candidate is written in bounded request batches inside one transaction; durable resume operates at candidate boundary. There is no partial persisted candidate if quota or abort interrupts a stage. Bulk resume with external cursors and streaming import are future work.

An explicit purge first writes a nonfinancial marker, clears active pointer and advances generation. Each cleanup step removes a book with all known managed records transactionally and retains old book and lineage IDs. Completion requires an empty catalog and zero remaining records in book stores. Reopening reads the durable marker. Retired IDs cannot be staged from a local saved backup after the purge. The QA prototype does not remove V4 raw keys or exported files. Its own legacy migration no longer starts after this database records a purge; this avoids revival from an old V4 snapshot. There is no last-known-data fallback after purge.

### Rollback

**Phase 01**: no integration with production. Stop the QA harness and keep the branch and artifacts. If a synthetic dataset is needed, export before disposing of the QA browser profile. V4.2 operation does not require the QA database.

**V5 release design**: before new V5 postings, use the intact V4 original plus the external backup. After new V5 postings, first export and verify V5 and preserve V4 original independently. A later explicit conversion must enumerate unsupported quantities, rights/obligations, postings, audit and periods, compare deltas and get consent; restoring only the older V4 copy does not carry forward V5 changes. Never lower IndexedDB schema in-place to perform an asset rollback. Actual V4/V5 runtime compatibility beyond the QA harness remains a release gate.

## Quality Gate recovery evidence

The native adversarial suite injects an abort after IndexedDB reports the individual control pointer request successful, before transaction completion. A second connection observes the original catalog and can retry activation. After its activation, the first connection cannot write with the prior generation. The stress suite injects quota after the 500th journal add in a native staging transaction. Catalog, active book and retained copies remain unchanged after reopen. This demonstrates transaction rollback under the injected fault. Physical quota and abrupt device shutdown require independent evidence.

At 50,000 synthetic events the desktop prototype used about 127 MB per book by origin estimate and took around 15 seconds per full staging transaction. Three copies accumulated about 382 MB. Consider bounded, resumable candidate staging with manifests, a durable cursor and an atomic final activation for a later approved iteration. Retain the single-transaction architecture for this gate.
