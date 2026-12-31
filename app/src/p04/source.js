// Phase 04 · Pianificazione — reads and writes of the app (P04-PLANNING.md). Every figure comes from ONE planning
// snapshot (engine/phase04/planning.js) built on the same bases as Analisi (insights lines, coverage D76), Radar
// (calendar of dues D77–D79, liquidity D78) and Conti (accounts view): the screens never compute economics themselves.
// Cached per book · generation · revision with the analytic base. Writes only through engine commands (data.commit).
import * as data from '../app/data.js'
import { calendar, INCOME_KINDS } from '../../../engine/phase03/radar.js'
import { analysisBase, baseScope } from '../m5/source.js'
import { setCardHook } from '../m34/source.js'
import { liquidityOfView } from '../../../engine/phase04/liquidity.js'
import { reserveLedger } from '../../../engine/phase04/reserves.js'
import { cardDebits, lastClosing, termsAt } from '../../../engine/phase04/cards.js'
import { budgetSuggestion, openDues, planningSnapshot, recordedRecurring, simulate, P04_THRESHOLDS } from '../../../engine/phase04/planning.js'
import { paymentsOf } from '../../../engine/phase03/settlement.js'
import { addDays, addMonths, daysIncl, monthEndDate } from '../../../engine/phase04/dates.js'

const nextId = prefix => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
let cache = null
export const invalidatePlanning = () => { cache = null }
export { baseScope }

// ---------- Card debits (F-6), shared with the Radar ----------
const cyclesOf = records => {
  const out = new Map()
  for (const r of records) if (r.kind === 'card-cycle-version') (out.get(r.target) ?? out.set(r.target, []).get(r.target)).push(r.value)
  return out
}
async function debitsOf(view, today, records) {
  const cycles = cyclesOf(records)
  const out = []
  for (const c of view.contracts.filter(c => c.type === 'credit')) {
    const due = BigInt(c.due ?? '0')
    // Purchases after the last closing: the liability's movements after that date that are not payments of the card.
    const afterClosing = async closing => {
      const events = await data.store.engine.accountHistory(c.liability)
      let recent = 0n
      for (const e of events) if (e.date > closing && e.kind !== 'cardSettlement' && e.kind !== 'opening')
        for (const p of e.postings) if (p.accountId === c.liability) recent -= BigInt(p.minor)
      return recent
    }
    const versions = cycles.get(c.id) ?? []
    let recent = 0n
    if (versions.length) recent = await afterClosing(lastClosing(termsAt(versions, today), today))
    out.push(...cardDebits({ id: c.id, label: c.label ?? 'Carta di credito', funding: c.funding, due }, versions, today, () => recent).map(d => ({ ...d, contractVersion: versions.length })))
  }
  return out
}
// The Radar's card items (m34/source.js radarSummary): one row per debit, on its F-6 date. Installed by installP04.
export const installCards = () => setCardHook(async (view, today, plans) => (await debitsOf(view, today, plans.records)).map(d => ({
  recurrenceId: d.key, label: (d.part === 'current' ? 'Addebito prossimo · ' : 'Addebito · ') + d.label, date: d.date ?? addDays(today, 0), due: d.scheduled ?? today,
  status: !d.known ? 'verify' : d.overdue ? 'overdue' : 'due', confirmed: false, estimated: !d.known, amount: d.amount, sign: -1n, kind: 'card', accountId: d.accountId })))

// Phase 05 (D114): the open installments of the financings, one item per financing and due key, added to the
// commitments by a Phase 05 build (never in a Phase 04 one). The same residual is counted once, here and in the Radar.
let dueHook = null
export const setDueHook = f => { dueHook = f }

// ---------- The planning base ----------
const CONFIRMED_MONTHS = 12
const FINANCING = new Set(['mortgage', 'loan', 'leasing'])
export async function planningBase() {
  const base = await analysisBase()
  const key = base.key
  if (cache?.key === key) return cache
  const today = base.today
  const view = await data.store.engine.accountsView()
  const records = base.plans.records
  const liquidity = liquidityOfView(view)
  // Reserve facts from the history (same reading as the engine: reversal, net of refunds; a corrected original → relink).
  const replaced = new Set(base.h.movements.filter(m => m.originalId && !['reversal', 'refund', 'reclassification'].includes(m.kind)).map(m => m.originalId))
  const facts = new Map()
  for (const m of base.h.movements) if (['expense', 'cardPurchase'].includes(m.kind)) facts.set(m.id, { reversed: Boolean(m.reversedBy), net: m.spent - m.refunded, replaced: replaced.has(m.id) })
  const ledger = reserveLedger(records.filter(r => ['reserve', 'reserve-move', 'reserve-use'].includes(r.kind)), facts)
  const reserves = [...ledger.values()]
  // Dues: the Radar calendar over the longest horizon, the open outflows; the confirmed salary for the salary horizon.
  const days = daysIncl(today, addDays(today, 44))
  const recs = new Map([...base.plans.recurrences, ...base.plans.retired].map(r => [r.id, r]))
  const cal = calendar([...base.plans.recurrences, ...base.plans.retired], today, days, base.plans.decisions, { versions: base.plans.versions, changedOn: base.plans.changedOn })
  const essentialOf = id => { if (!id) return false; const s = base.structureOf({ id: '__category__' }, id); return s.need === 'essential' && ['category', 'movement'].includes(s.origin) }
  const dues = cal.filter(i => i.sign < 0n && !i.confirmed && i.status !== 'skipped').map(i => {
    const r = recs.get(i.recurrenceId)
    return { key: i.recurrenceId + '|' + i.due, recurrenceId: i.recurrenceId, due: i.due, date: i.date, amount: i.amount, estimated: i.estimated, kind: 'due',
      label: i.label, categoryId: r?.categoryId ?? null, essential: essentialOf(r?.categoryId), cardId: i.cardId ?? null, status: i.status }
  })
  const debits = await debitsOf(view, today, records)
  const cards = debits.map(d => ({ key: d.key, date: d.date, amount: d.amount, estimated: !d.known, kind: 'card', label: d.label, scheduled: d.scheduled ?? null, part: d.part, known: d.known, cardId: d.cardId }))
  const confirmedSalary = r => r.kind === 'salary' && Object.values(base.plans.decisions[r.id] ?? {}).some(d => ['confirmed', 'linked'].includes(d?.state))
  const salary = cal.filter(i => i.sign > 0n && !i.confirmed && i.date > today && confirmedSalary(recs.get(i.recurrenceId) ?? {})).sort((a, b) => a.date < b.date ? -1 : 1)[0] ?? null
  // Months usable for suggestions and autonomy: over, confirmed coverage (D76), the last 12.
  const cur = today.slice(0, 7)
  const months = []
  for (let k = CONFIRMED_MONTHS; k >= 1; k--) { const m = addMonths(cur, -k); if (base.coverage.month(m).status === 'confirmed') months.push(m) }
  const usable = months.slice(-P04_THRESHOLDS.autonomyMaxMonths)
  let unclassified = 0n, expenses = 0n
  const essential = usable.map(m => base.all.filter(l => l.class === 'expense' && l.month === m && l.need === 'essential' && l.needConfirmed).reduce((t, l) => t + l.minor, 0n))
  for (const l of base.all) if (l.class === 'expense' && usable.includes(l.month)) { expenses += l.minor; if (!(l.need && l.needConfirmed)) unclassified += l.minor }
  // Budget of the month and its inputs.
  const budgets = new Map(records.filter(r => r.kind === 'budget' && r.state === 'active').map(r => [r.key, r]))
  // D101 · P04-I03: three facts kept apart — every day of the month up to today declared (completeness), the month
  // closed (ended), reconciliation differences still to classify (incomplete, with their amount, D25). The pace and the
  // estimate need the days declared; differences make them «Incompleto» with the amount, never N/D. The old reading
  // asked for «confirmed», which a month in progress can never be, so the pace was always N/D.
  const monthRange = base.coverage.range(cur + '-01', today)
  const daysDeclared = monthRange.confirmedDays === monthRange.days
  const monthConfirmed = monthRange.complete
  const paceReason = daysDeclared ? null : 'coverage'
  const fromReservesOf = month => {
    const out = new Map()
    for (const r of reserves) for (const u of r.uses) {
      const m = base.h.byId.get(u.eventId)
      if (!m || !m.date.startsWith(month) || u.effective <= 0n) continue
      const cats = m.categories.filter(c => base.classes.get(c.id) === 'expense' && c.minor < 0n)
      const total = cats.reduce((t, c) => t - c.minor, 0n)
      let left = u.effective
      cats.forEach((c, i) => { const part = i === cats.length - 1 ? left : u.effective * -c.minor / total; left -= part; out.set(c.id, (out.get(c.id) ?? 0n) + part) })
    }
    return out
  }
  const monthDues = month => cal.filter(i => i.sign < 0n && i.due?.startsWith?.(month))
  // D101: the payments linked to dues by their decisions (every recurrence, every due), for the recorded recurring part.
  const payments = new Set()
  for (const byDue of Object.values(base.plans.decisions ?? {})) for (const d of Object.values(byDue ?? {})) if (d) for (const p of paymentsOf(d)) payments.add(p.eventId)
  // M0-01: a payment recorded on a financing (its installment, fee, early repayment or disbursement costs) is a due too,
  // whether or not the financing is linked to the Radar: its interest and costs happened once, they set no daily pace.
  for (const r of records) {
    if (r.kind === 'p5-installment') payments.add(r.value.eventId)
    else if (r.kind === 'p5-financing' && r.value.disbursement) payments.add(r.value.disbursement.eventId)
  }
  const recurringOf = month => target => {
    const inLine = i => { const c = recs.get(i.recurrenceId)?.categoryId; return target === null || c === target || base.parentOf(c) === target }
    const list = monthDues(month).filter(inLine)
    const amt = i => i.expected ?? i.amount
    // Projection (D101), the perimeter of the spent: a due of an expense category (or of no category, in the total) is
    // spending; financing plans (mortgage, loan, leasing: principal is no spending) and dues of other classes are not.
    const spending = i => { const c = recs.get(i.recurrenceId)?.categoryId ?? null
      return !FINANCING.has(i.kind) && (c === null ? target === null : base.classes.get(c) === 'expense' && inLine(i)) }
    return { toDate: list.filter(i => i.due <= today).reduce((t, i) => t + amt(i), 0n), month: list.reduce((t, i) => t + amt(i), 0n),
      recorded: recordedRecurring(base.all, payments, month, target, base.parentOf), open: month === cur ? openDues(cal, monthEndDate(month), spending) : 0n }
  }
  const loans = dueHook ? await dueHook(today, addDays(today, 44)) : []
  // D101 leaves the installments still to pay out of the estimate (their split between principal and cost is known only
  // when they are paid): the Budget says so whenever there is one by the end of the month (M0-01).
  const installmentsDue = loans.some(i => i.date <= monthEndDate(cur)) ||
    openDues(cal, monthEndDate(cur), i => FINANCING.has(i.kind)) > 0n
  const input = horizon => ({ today, horizon, salaryDate: salary?.date ?? null, L: liquidity.minor, complete: liquidity.complete, items: [...dues, ...cards, ...loans], reserves,
    monthConfirmed, budget: { value: budgets.get(cur)?.value ?? null, lines: base.all, parentOf: base.parentOf, recurring: recurringOf(cur), fromReserves: fromReservesOf(cur), paceAvailable: daysDeclared, paceReason, incomplete: monthRange.gap },
    autonomy: { months: usable, unclassified, expenses, essential } })
  cache = { key, scope: base.scope, base, view, today, liquidity, ledger, reserves, records, dues, cards, salary, months: usable, budgets, input, fromReservesOf, recurringOf, monthConfirmed, monthRange, paceReason, installmentsDue,
    cycles: cyclesOf(records), essentialOf }
  return cache
}
export const snapshotOf = (pb, horizon = 'month') => planningSnapshot(pb.input(horizon))
export const simulateOn = (pb, horizon, choice) => simulate(pb.input(horizon), choice)
export const suggestionFor = (pb, target) => budgetSuggestion(pb.base.all, pb.months, target, pb.base.parentOf)

// ---------- Writes (D87: every one bound to the scope the screen was read on) ----------
const commit = (command, scope) => data.commit(command, scope)
export const saveBudget = (month, expectedVersion, value, scope) => commit({ id: nextId('p04-bud'), action: 'plan.budget', month, expectedVersion, value }, scope)
export const saveReserve = (key, expectedVersion, value, scope, confirmed = null) => data.commit({ id: nextId('p04-res'), action: 'plan.reserve', key, op: 'put', expectedVersion, value }, scope, confirmed)
export const closeReserve = (key, expectedVersion, settle, scope) => commit({ id: nextId('p04-close'), action: 'plan.reserve', key, op: 'close', expectedVersion, settle }, scope)
export const moveReserve = (id, op, reserveId, minor, to, scope) => commit({ id, action: 'plan.reserveMove', op, reserveId, minor, ...(op === 'transfer' ? { to } : {}) }, scope)
export const useReserve = (id, op, eventId, reserveId, minor, scope) => commit({ id, action: 'plan.reserveUse', op, eventId, reserveId, ...(op === 'link' ? { minor } : {}) }, scope)
export const saveCycle = (contractId, expectedVersion, value, scope) => commit({ id: nextId('p04-cyc'), action: 'plan.cardCycle', contractId, expectedVersion, value }, scope)
export const newKey = () => 'r-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
export { nextId, INCOME_KINDS }
