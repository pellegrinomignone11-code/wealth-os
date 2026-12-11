# Phase 01 · T01–T42 test matrix

PASS denotes behavior asserted in the named environment and scope. DEFERRED denotes product or end-to-end coverage intentionally assigned to later phases. BLOCKED denotes a required real environment or capability unavailable here. A partial primitive observed in a deferred row is marked explicitly.

**N** Node 24, deterministic index/transaction reference adapter or pure domain. **C** Chromium headless with native IndexedDB in the loopback harness. Reproduction:

```sh
node engine/qa/core.test.js
PLAYWRIGHT_BROWSERS_PATH=/workspace/.wealth-os-playwright node engine/qa/browser.test.mjs
npm test
PLAYWRIGHT_BROWSERS_PATH=/workspace/.wealth-os-playwright npm run test:browser
```

| ID | Preconditions / input | Expected | Actual / environment | Status / reproducible evidence |
|---|---|---|---|---|
| T01 | Open synthetic book; sum off by one cent; zero-line variant | Abort and no row/revision mutation | Both values rejected, query and replay unchanged, N/C | PASS · core T01; browser T01 |
| T02 | Two monetary accounts, transfer 200 with fee 2 | Cash and net worth drop only by fee | Both drop 200 cents, N | PASS · core T02 |
| T03 | Credit purchase 50 then payment 50 | Cost once and credit balance reduced | Cost 5,000 cents unchanged at payment, N; hold UI later | PASS · core T03 |
| T04 | Loan payment 120, principal 100 | Principal/cash delta and interest 20 | Typed legs/replay agree, N | PASS · core T04 |
| T05 | Investment 100 and fee 1 | Asset +100 and separate cost 1 | Portfolio and expense balances match, N | PASS · core T05 |
| T06 | Prepaid account and own-account top-up | Cumulative cash/net worth unchanged | Combined move neutral, N | PASS · core T02/T06 |
| T07 | Two tabs create same recurring instance | Only one confirmed event | Occurrence persistence/UI not implemented | DEFERRED · Phase 03 |
| T08 | CSV reimport or reordered provider rows | No silent duplicate | Strong source claim tested, N; CSV path not implemented | DEFERRED · Phase 03 |
| T09 | Equal legitimate expenses | Both permitted | Two identical payload amounts with unique IDs post; reused namespaced source rejected, N | PASS · core `Firma fonte forte` |
| T10 | Expense 80 corrected to 60 | Original retained, exact reversal and replacement | Original 8,000 and reversal −8,000 retained; final expense 6,000, N | PASS · core T10 |
| T11 | Closed March/April, blocking and informational anomalies | Reject closed period, audit reopen and dependent invalidation | Both months invalidated on explicit reopen; final release close snapshot not part of this phase, N | PASS primitive · core T10/T11 |
| T12 | 100 cash, reserve 70, request 40 | Reject reserve; real expense still allowed | Capacity guard rejects, ordinary expense posts and deficit remains, N | PASS primitive · core T12/T13 |
| T13 | Virtual allocation and overlapping commitments | No journal mutation; free cash exact | Totals unchanged and overlap deducted once, N | PASS primitive · core T12/T13 |
| T14 | Discrepancy −50 and changed ledger | Preview, no write without consent | Full reconciliation flow deferred; typed adjustment exists | DEFERRED · Phase 02 |
| T15 | V4 cash 100, legacy spend 20 | Opening 100, exact overall parity, archived movement | Cash 10,000 cents; net worth 47,500 cents; six openings; zero legacy posted, N/C | PASS · core T15; browser T15 |
| T16 | Interrupt native IDB after posting insertion; reopen staged candidate | No partial active state | Actual duplicate key after first native posting aborts; pending candidate persists across page close and activates on recovery, C. Physical power loss untested | PASS for injected abort and reopen · browser T01/T15 |
| T17 | Active book, old session, purge marker | Stale context blocked and no active resurrection | Reopen before cleanup yields no active book; stale mutation rejected; retired backup blocked, N/C scope | PASS · core T17; browser T17 |
| T18 | Feb in leap/century years, anchor 31, Europe/Rome DST | Correct clamp and original anchor | Feb 29, then March 31; exact local date near DST, N | PASS · core T18 |
| T19 | Excess precision, overflow, signed half ties and split | Reject or calculate exact cents | Stored balance overflow aborts; canonical integer and split assertions passed, N | PASS · core T01/T19 |
| T20 | Malformed/future/modified backup, valid preview then restore | Reject non-destructively; exact roundtrip | Checksum, shape and replay path verified before staging; existing book retained, N/C | PASS · core T20; browser T20 |
| T21 | Missing market price or zero income | N/D and coverage | Complete published metrics outside Phase 01 | DEFERRED · Phase 05/06 |
| T22 | Forecast and user draft | No ledger effect | Future date rejected; full workflow deferred | DEFERRED · Phase 06 |
| T23 | QA origin under /wealth-os/, install then offline profile reopen | Cached boot and same committed finance data; coordinated upgrade later | Chromium persistent profile relaunched offline and balance verified; Phase 01 QA worker does not claim production update/rollback certification | DEFERRED full gate · browser T23 smoke PASS |
| T24 | Safari iPhone and standalone | Install, persist, offline, storage and keyboard | No iOS physical run and WebKit binary unavailable; desktop Chromium separately tested | BLOCKED · IPHONE-QA.md |
| T25 | Two tabs use same original context, no Web Locks | Exactly one write wins | One fulfilled, one stale; unchanged after abort, N/C | PASS · core T25; browser T25 |
| T26 | Same command and payload retried, then different payload | Original result returned; mismatch rejected | Recorded claim used; mismatch rejected in Node, retry confirmed natively | PASS · core T26; browser T26 |
| T27 | V4 mutated before and immediately after staged activation | Refuse before; latch divergence after | Preflight cutover refused in Node; native post-commit mutation disables writes | PASS · core T27; browser T27 |
| T28 | V4 tombstone with leftover key; restore a purged V5 lineage | Neither resurrects | Both rejected in Node; native marker/reopen/cleanup tested | PASS · core T28; browser T28 |
| T29 | V4 malformed, mapping mismatch or funds uncovered | Blocking explicit diagnostics; preserve source | Rejected and no V4 writes; original preserved, N. Resolving corrupted source remains user workflow | PASS blocking path · core T27/T29 |
| T30 | Prior backup, then additional new writes and restore | Old active state retained; no implicit downgrade | Old book retained and exportable, newer writes preserved there; V5→V4 conversion is not provided | PASS recovery primitive · core T20/T30 |
| T31 | Native transaction fault QuotaExceededError and configured disk quota | Abort and retained active book | DOMException injection in real IDB write verified; physical quota override ignored by Chromium runtime (estimated quota remained ~10 GB) | PASS injected recovery, BLOCKED physical saturation · browser T31; opt-in WEALTH_REAL_QUOTA=1 |
| T32 | Old connection, blocked future schema, V1 reader | Close on versionchange; report blocked; refuse future schema | Native versionchange, blocked, close and VersionError observed | PASS · browser T32 |
| T33 | Sale after market mark with overlay release | Accurate realized vs unrealized | Full position lot/average bookkeeping not implemented, plan documented | DEFERRED · Phase 05 |
| T34 | Partial fractional sales until position empty | Zero residue and balanced postings | Proportional money primitive tested; portfolio workflow deferred | DEFERRED · Phase 05 |
| T35 | Inside/outside dividend and related refund | Perimeter and no duplicate cost | Linked refund and cap tested in N; investment performance workflow deferred | DEFERRED · Phase 05/06 |
| T36 | Reserve overlaps part of obligation | Count coverage once | Pure formula tested; persistent allocations deferred | PASS primitive · core T12/T13 |
| T37 | Mixed-version deployment and out-of-scope clients | Guard upgrade and retain bozza | Native version guard + offline QA scope observed; full release certification deferred | DEFERRED · Phase 07 |
| T38 | XSS, export CSV, large backup, masking/AX | No exposure, formula injection or silent mutation | Size guard and canonical JSON in core; CSV/visual/AX coverage deferred | DEFERRED · Phase 03/06/07 |
| T39 | Seed 7237, 400 expenses | Sums balance, replay and canonical digest stable | All deterministic assertions passed, N | PASS · core T39 |
| T40 | EUR with foreign quote and missing conversion | Require explicit quote source/rate/valued EUR | Precision primitive exists; mark workflow deferred | DEFERRED · Phase 05 |
| T41 | Reconciliation missing or stale asset on final close | Classification and motivated exception policy | Integrity anomalies block and informational acceptance is audited; final sources deferred | DEFERRED · Phase 05 |
| T42 | Large dataset, mobile restart and quota pressure | Measured p50/p95/recovery on approved iPhone | Desktop benchmark separate; physical iPhone and real quota limits still unverified | BLOCKED hardware · PERFORMANCE.md and IPHONE-QA.md |
