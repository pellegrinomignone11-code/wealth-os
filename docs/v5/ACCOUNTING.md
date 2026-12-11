# Phase 01 · Data Model, Accounting Contract and Precision

## Schema

One namespace per application origin and database name. Version 1 stores below. `B` is the book ID; `sequence` is a monotonically increasing, safe integer within the book; command and event IDs are independent stable strings.

| Store | PK | Index / persisted values |
|---|---|---|
| control | id = active | activeBookId, global revision and generation, dataset version, purge job and last marker |
| books | id | lineageId, timezone, candidate/active/retained status, preparation revision/generation, checksum, counters, closed periods and V4 guard |
| accounts | B,id | immutable class, monetary flag, EUR, opening date and label |
| journal | B,sequence | unique B,eventId; B,date,sequence. Immutable date, kind, reason, commandId, UTC creation, arguments and exact postings |
| postings | B,sequence,line | B,accountId,date,sequence,line. Separate rows for indexed future ledger reads |
| balances | B,accountId | exact projection; full replay verifies this independently |
| claims | B,type,key | command, source, opening, posted, reversal and cumulative refund claims; enforced in the application and by primary key |
| audit | B,sequence | immutable command, clock and durable result; close contains cutoff and incompleteness, reopen contains invalidated months |
| archives | B,id | V4 raw key snapshot and reconciliation plan, source fingerprint and preview provenance |
| retired | id | nonfinancial book and lineage tombstones; no financial records |

Tables proposed for final Accounts & Cards, portfolio, envelope, reconciliation, recurring items, budgets and final closing are future model contracts. Phase 01 creates only stores used by the implemented commands and verification. Closure here is a period guard with cutoff audit. Future Phase 05 snapshots and UI are separate.

## Ledger contract

Dare is positive; avere is negative. At least two nonzero EUR postings to at least two valid accounts; sum exactly zero. Balances derive from postings, with assets/costs normally positive and liabilities/income normally negative. Opening pairs an asset or liability with equity and can occur once before that account has any events. Actual posting never accepts a date after the injected local civil date. A reversal points to the original and uses exact opposite signs; a permitted replacement is in the same commit, with the original retained. A planned period close can reject blocking integrity anomalies and records explicit acceptance of informational deficiencies. Reopening retains audit and invalidates affected later closures. Reversals of closed originals require an open effective period; replacement of a closed original requires reopen. This guard covers the interval through the most recent closed month.

Transfers do not change the aggregate cash inside a fixed monetary perimeter, except separately posted fees. Credit purchase recognizes cost and liability; credit payment pays down liability without recognizing the cost again. Loan principal reduces cash and debt equally; interest lowers equity/net worth. Prepaid funds are one separate monetary account at the ledger level. Investment purchase separates invested amount and fee. No virtual envelope command creates postings. Real expenses can leave reserve capacity negative.

Refunds link to the original expense or card purchase, reject cumulative amounts above the original by expense account and exclude reversed originals. The original with refunds cannot be reversed by a generic correction. A future workflow must handle dependent operations explicitly. Confirmed source identity uses a namespaced claim; identical amounts/date alone do not prohibit two operations. Future CSV mapping is outside scope.

## Portfolio correction policy for Phase 05 (D10)

Track moving average separately per broker and instrument, with exact quantity and residual cost, fees expensed and overlays separate. Proposed marks are observations until approved; default stale price after seven days, configurable. Missing price shows explicitly separate cost estimate. Sales release cost and overlay proportionally with deterministic remainder; realized and unrealized effects remain distinct. Net dividend credits reconcile gross dividend and withheld tax. No representation as fiscal cost, no shorts, margin or corporate actions in this scope.

Phase 01 rejects generic corrections of investment purchases, valuations, sales and dividends with `CORRECTION_REQUIRES_DOMAIN_WORKFLOW`. The future workflow must build dependency chains per broker/instrument using effective date + sequence, find earliest affected trade, recompute quantity/cost/overlay and later realized results in a scratch projection, show old/new deltas and require confirmation. If the sequence changes an intermediate quantity below zero or a required historical event is missing, block. For open periods, compensate affected postings and append corrected events atomically with links, use largest remainders for partial disposals, and close the final residual exactly. For closed periods, require motivated reopen and reclose dependent months or explicitly post a current-period adjustment whose historical accounting basis is documented. Never silently rerun and replace past sales.

## Money & Precision Policy (D11)

All ledger and projection storage amounts are canonical signed integer strings; no zero posting, negative zero, exponent or separators. BigInt cents; maximum absolute 999,999,999,999,999 per posting and materialized account balance. Aggregate portfolio metrics and intermediates have a separate absolute bound of 10^40−1. Quantity and price accept at most eight decimals and reject extra digits before conversion. Multiply at exact scale, then round half-away-from-zero for conversion. Split cents by largest remainders with lexical ID tie-break and explicit signs. Denominator must be positive. Imported V4 cents are safe integer Number values and converted to BigInt without rounding; out-of-bound components and legacy history are rejected to resolve explicitly. Account as-of projections enforce chronological balance bounds, including retroactive postings. UTC timestamps are audit times, never a substitute for civil effective date.

The current core exposes cash, assets, liabilities, net worth and accounting costs/income; it does not calculate the user-facing financial suite. A Free Cash projection primitive excludes overlapping commitments once. Caller must supply the relevant horizon (future UI default 30 days), account scope, reserves and complete facts. Future autonomy will show separate free-cash and emergency-use scenarios. Fees and interest affect economic savings; taxes already deducted from income cannot be counted twice. N/D and coverage are requirements for future user-facing metrics.

## Quality Gate clarifications

A transfer must have a positive net amount on a monetary account and a negative net amount on a different monetary account. Gross opposite lines on the same account cannot simulate a transfer, even with a fee.

A correction with replacement reverses on the original effective date. The replacement can use another permitted open date, including an earlier date if the corrected fact belongs there. This prevents a period with both the original and a later replacement still posted before the reversal. A standalone reversal can still take effect in a later open period. Retroactive workflows must still pass date ordering, open-period and historical balance limits.

Every audit clock must pair its UTC timestamp with the civil date of that timestamp in the book's timezone. Dispatch and backup replay share this validation.
