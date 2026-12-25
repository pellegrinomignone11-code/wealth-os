// Phase 05 · Unified Financial Obligations (PO directive of 22/12/2026: F05-01a/b/c, F05-02a).
// One rule for every consumer of a financing's obligations — Radar, Piano, Disponibilità libera, Autonomia, the
// simulations and the commands that pay them: an obligation appears once, at its effective (contractual) date, for its
// effective residual amount. A binding to a Radar recurrence is a representation of the financing's dues, never a payment,
// an extinction or a change of the contract.
//
//   contract dues   the financing's own calendar (its terms), paid by its recorded installments, capped by the effective
//                   debt (F05-02: an extinguished due is no obligation; history stays as it was);
//   identity        from the binding's date on, the Radar represents a due when the recurrence has an occurrence on the
//                   SAME date (the version of the plan in force on that date, D86), for the SAME obligation, paid by the
//                   SAME movements (the due's installments, none reversed). Never by month or period;
//   represented     shown once, by the Radar (its residue is the due's residue);
//   own             every other outstanding due stays a commitment of the financing at its contractual date, with the
//                   reason of the conflict (missing occurrence, other amount, other payments) and stays payable;
//   withheld        every other unsettled occurrence of the bound recurrence from the binding's date on (another day,
//                   another cadence, after the financing is extinguished) is not counted by the Radar: the read model lists
//                   it as a conflict of the binding, and the person realigns the plan (the reconciliation follows the plan)
//                   or unbinds it (wealth.unbind: the occurrences are the plan's again). Nothing is deleted or rewritten.
//
// Pure functions (no storage, no clock): the read model (read.js), the Radar state (the overlay below, applied by
// phase03/read.js radarIn) and the commands (commands.js) build the same inputs and call the same functions.
import { addMonthsToDate } from '../phase04/dates.js'
import { schedule, FREQUENCIES } from './amortization.js'
import { decimal } from './decimal.js'
import { minorAt, versionAt, versionsOf } from '../phase03/dues.js'
import { floorIndex, nth } from '../phase03/radar.js'
import { obligationOf, paymentsOf } from '../phase03/settlement.js'
import { addRadarOverlay } from '../phase03/read.js'

// The amount of the occurrence of a plan on `date`, or null when the plan has none that day: the version in force on
// that date (D86) must be active (an ended one up to its end), the date on its schedule, from the anchor to `until`; a
// deleted plan has none after the day it was deleted. The same answer for a past or a future date (no clock).
export function occursOn(recurrence, versions, date) {
  if (!recurrence || !versions?.length) return null
  if (recurrence.retired && !(recurrence.retiredOn && date <= recurrence.retiredOn)) return null
  const v = versionAt(versions, date).value
  if (v.state === 'suspended') return null
  if (v.state === 'ended' && !(v.endedOn && date <= v.endedOn)) return null
  if (v.until && date > v.until) return null
  const s = v.schedule
  if (!s?.anchor || date < s.anchor) return null
  const n = floorIndex(s, date)
  return n >= 0 && nth(s, n) === date ? BigInt(v.minor) : null
}

// What the Radar holds for the occurrence of `date`: { obligation, events, skipped, moved } or null (no occurrence, no
// decision). events: the movements its decision links, reversed ones excluded (sorted). moved: the effective date of an
// occurrence postponed to another day — the Radar shows it there, so it no longer stands for the due of `date`
// (F05-01a retest: postponing a reminder never moves the contract).
export function occurrenceAt(recurrence, versions, decision, date, isReversed) {
  const d = decision && !['postponed', 'reopened'].includes(decision.state) ? decision : null
  const base = occursOn(recurrence, versions, date)
  const moved = decision?.state === 'postponed' && decision.date && decision.date !== date ? decision.date : null
  if (moved) return { obligation: base ?? minorAt(versions, date), events: [], skipped: false, moved }
  if (base === null && !d) return null
  const obligation = d ? (d.integrity?.obligation ?? obligationOf(d, base ?? minorAt(versions, date))) : base
  const events = d ? paymentsOf(d).map(p => p.eventId).filter(id => !isReversed(id)).sort() : []
  return { obligation, events, skipped: d?.state === 'skipped' }
}

// The contract calendar: the due dates and, for a recorded payment, the due it pays. A payment belongs to the due of its
// date; one recorded on another day under an earlier binding (a date of the Radar that was not the contract's) belongs to
// the due whose period holds it — a recorded fact read as it was written, never a rule of coverage.
export function contractCalendar(terms) {
  const first = terms[0] ?? null
  if (!first) return { dates: [], ownerOf: () => -1 }
  const months = FREQUENCIES[first.m]
  const dates = Array.from({ length: first.n }, (_, k) => addMonthsToDate(first.firstDue, k * months))
  const ownerOf = key => {
    if (key === null || key === undefined) return -1
    const exact = dates.indexOf(key)
    if (exact >= 0) return exact
    for (let k = dates.length - 1; k >= 0; k--) if (dates[k] <= key) return key < addMonthsToDate(first.firstDue, (k + 1) * months) ? k : -1
    return -1
  }
  return { dates, ownerOf }
}
// The contractual amount of due k: the installment in force on its date, its costs and, with the n-th, the balloon (F05-04).
export function dueAmount(terms, dates, k) {
  const first = terms[0]
  const t = terms.filter(v => v.from <= dates[k]).at(-1) ?? first
  return t.payment !== null ? BigInt(t.payment) + BigInt(t.cost ?? '0') + (k === first.n - 1 ? BigInt(t.balloon ?? '0') : 0n) : null
}

// The financing's contract dues. f: the p5-financing record ({ state, value }); terms: its p5-terms values in order;
// installments: [{ state, dueKey, total, eventId, reversed, refunded }]; owed: the effective debt (null without a liability).
export function contractDues({ f, terms, installments, owed, today = null }) {
  const dues = []
  if (!terms.length || f.state === 'cancelled') return { dues, plan: null, unpaid: [] }
  const { dates, ownerOf } = contractCalendar(terms)
  const current = terms.at(-1)
  const byDue = new Map()
  for (const i of installments) if (!i.reversed) { const k = ownerOf(i.dueKey); if (k >= 0) (byDue.get(k) ?? byDue.set(k, []).get(k)).push(i) }
  dates.forEach((date, k) => {
    const expected = dueAmount(terms, dates, k)
    const paid = byDue.get(k) ?? []
    // C4 retest: what an installment pays is its net fact — its total less the refunds admitted on its movement — the
    // same net the Radar's settlement covers (phase03/settlement.js paymentFact).
    const paidTotal = paid.reduce((s, i) => s + netPaid(i), 0n)
    dues.push({ key: date, date, expected, paid: paidTotal, events: paid.map(i => i.eventId).sort(), estimated: expected === null,
      state: paid.length ? (paid.some(i => i.state === 'verify') ? 'verify' : expected !== null && paidTotal < expected ? 'partial' : 'paid')
        : today !== null && date < today ? 'overdue' : 'planned' })
  })
  // Declared plan (§ 8.2) from the effective balance on the dues left: an estimate, never the effective balance.
  const unpaid = dues.filter(d => !['paid', 'verify'].includes(d.state))
  let plan = null
  if ((owed ?? 0n) > 0n && f.value.nature !== 'leasing') {
    const next = unpaid[0] ?? null
    const left = next ? dues.filter(d => d.date >= next.date).length : 0
    plan = next && left > 0 ? schedule({ balance: owed, firstDue: next.date, m: current.m, n: left, versions: terms.map(v => ({ from: v.from, rate: decimal(v.rate), cap: v.cap === null ? null : decimal(v.cap), floor: v.floor === null ? null : decimal(v.floor) })),
      balloon: BigInt(current.balloon ?? '0'), cost: BigInt(current.cost ?? '0'), payment: current.payment !== null ? BigInt(current.payment) : null }) : { nd: 'NO_DUES_LEFT' }
  }
  // F05-02: the dues still to pay never ask more than the effective debt requires (all of them at zero: an extinguished
  // financing has no future due). The excess is extinguished; a capped due keeps its contractual amount apart.
  if (owed !== null && f.value.nature !== 'leasing' && !(plan && plan.nd)) {
    let room = (owed ?? 0n) > 0n ? (plan?.totals?.paid ?? 0n) : 0n
    for (const d of unpaid) {
      if (d.expected === null) continue
      const rest = d.expected - d.paid
      if (rest <= room) { room -= rest; continue }
      d.contractual = d.expected
      d.expected = d.paid + room
      if (room === 0n) d.state = 'extinguished'
      room = 0n
    }
  }
  return { dues, plan, unpaid: unpaid.filter(d => d.state !== 'extinguished') }
}

// The net amount an installment pays: its total less the refunds recorded on its movement (claim refund-total).
export const netPaid = i => BigInt(i.total) - BigInt(i.refunded ?? 0n)
const outstanding = d => !['paid', 'verify', 'extinguished'].includes(d.state)
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
// Does the Radar's occurrence o represent the contract due d? Same date (the caller's), obligation and payments.
export const represents = (o, d) => o !== null && !o.skipped && !o.moved && d.expected !== null && d.state !== 'extinguished' &&
  o.obligation === d.expected && sameList(o.events, d.events)

// The reconciliation of a financing's dues with its bound recurrence. radarAt(date) → occurrenceAt(...) of that date.
// keep: the dates the Radar represents; own: the outstanding dues the financing shows itself (a bound one with `conflict`).
export function reconcile(dues, binding, radarAt) {
  const keep = [], own = [], conflicts = []
  for (const d of dues) {
    const bound = Boolean(binding) && d.date >= binding.from
    if (!bound) { if (outstanding(d)) own.push(d); continue }
    const o = radarAt(d.date)
    if (represents(o, d)) { keep.push(d.date); continue }
    if (!outstanding(d)) continue
    const conflict = o === null || o.skipped ? 'missing' : o.moved ? 'moved' : o.obligation !== d.expected ? 'amount' : 'payments'
    conflicts.push({ date: d.date, conflict, radar: o?.obligation ?? null, moved: o?.moved ?? null, contract: d.expected === null ? null : d.expected - d.paid })
    own.push({ ...d, conflict })
  }
  return { keep, own, conflicts }
}

// The rows of one financing, from the book's records: { f, terms, installments, owed } (the same for read and Radar).
export function financingInput(f, records, balances, isReversed, refundedOf = () => 0n) {
  const terms = records.filter(t => t.kind === 'p5-terms' && t.key.startsWith(f.key + ':')).sort((a, b) => Number(a.key.split(':').pop()) - Number(b.key.split(':').pop())).map(t => t.value)
  // C2: a payment «in verifica» later aligned is superseded by its aligned installment (counted once, as that one).
  const installments = records.filter(r => r.kind === 'p5-installment' && r.key.startsWith(f.key + ':')).map(r => ({ n: Number(r.key.split(':').pop()), state: r.state, ...r.value,
    reversed: isReversed(r.value.eventId) || r.state === 'aligned', refunded: refundedOf(r.value.eventId) })).sort((a, b) => a.n - b.n)
  const owed = f.value.liabilityId ? -(balances.get(f.value.liabilityId) ?? 0n) : null
  return { f, terms, installments, owed }
}
// The obligations of one financing against the Radar state (phase03/read.js radarIn). reversed: the reversed movements.
export function obligationsOf(input, radar, reversed, today = null) {
  const { dues, plan, unpaid } = contractDues({ ...input, today })
  const binding = input.f.state === 'active' ? input.f.value.binding ?? null : null
  const r = binding && radar ? [...radar.recurrences, ...radar.retired].find(x => x.id === binding.recurrenceId) ?? null : null
  const versions = r ? versionsOf(r, radar.versions[r.id] ?? [], radar.changedOn[r.id] ?? null) : null
  const radarAt = date => r ? occurrenceAt(r, versions, radar.decisions[r.id]?.[date] ?? null, date, id => reversed.has(id)) : null
  const { keep, own, conflicts } = reconcile(dues, binding, radarAt)
  return { dues, plan, unpaid, binding, recurrence: r, versions, keep, own, conflicts }
}

// The refunds recorded on each movement (claims refund-total: { line: minor }), as phase03/read.js sums them.
export const refundTotal = value => Object.values(value ?? {}).reduce((t, v) => t + BigInt(v), 0n)
export const refundTotals = claims => new Map(claims.map(c => [c.key, refundTotal(c.value)]))

// The Radar overlay (registered with phase03/read.js; a Phase 03 or 04 build has none): each recurrence bound to an
// active financing carries its representation { financingId, from, keep } — dues.js dueBook withholds its unsettled
// occurrences from `from` on that are not kept. Same snapshot, read-only; the stored plan is never changed.
export async function representationOverlay(tx, bookId, state) {
  const financings = state.records.filter(r => r.kind === 'p5-financing' && r.state === 'active' && r.value.binding)
  if (!financings.length) return state
  const reversed = new Set((await tx.list('claims', [bookId, 'reversal'])).map(c => c.key))
  const refunds = refundTotals(await tx.list('claims', [bookId, 'refund-total']))
  const balances = new Map((await tx.list('balances', [bookId])).map(b => [b.accountId, BigInt(b.minor)]))
  const marks = new Map()
  for (const f of financings) {
    const o = obligationsOf(financingInput(f, state.records, balances, id => reversed.has(id), id => refunds.get(id) ?? 0n), state, reversed)
    if (o.recurrence) marks.set(o.recurrence.id, Object.freeze({ financingId: f.key, from: o.binding.from, keep: Object.freeze(o.keep) }))
  }
  const mark = r => marks.has(r.id) ? { ...r, represented: marks.get(r.id) } : r
  return { ...state, recurrences: state.recurrences.map(mark), retired: state.retired.map(mark) }
}
addRadarOverlay(representationOverlay)
