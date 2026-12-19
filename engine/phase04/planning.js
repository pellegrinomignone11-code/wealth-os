// Phase 04 · the planning formulas (pure, deterministic, integer cents). Documented in docs/v5/P04-PLANNING.md § 3 and
// verified against an independent model (planning.test.js). No function here reads or writes the book.
import { addDays, addMonths, addMonthsToDate, daysInMonth, daysIncl, monthEndDate, monthIndex, monthOfIndex } from './dates.js'
import { accumulatedAt } from './reserves.js'
import { dueCoverage } from './coverage.js'

export const P04_THRESHOLDS = /* @__PURE__ */ Object.freeze({   // R-02 (D75 register): central, never repeated in the screens
  budgetNearBp: 8000,        // a budget line is «near the limit» from 80 % spent
  paceToleranceBp: 500,      // spending pace «in line» within ±5 % of the limit
  unclassifiedMaxBp: 1000,   // autonomy N/D when unclassified spending is MORE than 10 % (10 % exact is admitted)
  suggestionMinMonths: 3,    // budget suggestions: median of 3–6 complete confirmed months
  suggestionMaxMonths: 6,
  suggestionStepMinor: 500n, // rounded up to 5 €
  autonomyMinMonths: 3,      // autonomy: at least 3 complete confirmed months
  autonomyMaxMonths: 12,
  rhythmMonths: 3,           // effective rhythm of a reserve: the last 3 months, if it is that old
  horizonDays: 30,           // «next 30 days»: today + 29
  projectionMinDays: 7       // D101: end-of-month estimate only from the 7th day of a month complete up to today
})
const T = P04_THRESHOLDS
const max0 = v => v > 0n ? v : 0n
const floorDiv = (a, b) => { const q = a / b; return (a % b !== 0n && (a < 0n) !== (b < 0n)) ? q - 1n : q }
const ceilDiv = (a, b) => -floorDiv(-a, b)
export const bp = (part, whole) => whole > 0n ? Number(floorDiv(part * 10000n, whole)) : null

// ---------------------------------------------------------------- Horizons
// end of month · day before the next confirmed salary · next 30 days (today + 29). The horizon always contains today.
export function horizons(today, salaryDate = null) {
  const out = [{ id: 'month', end: monthEndDate(today.slice(0, 7)) }, { id: 'days', end: addDays(today, T.horizonDays - 1) }]
  out.splice(1, 0, salaryDate && salaryDate > today ? { id: 'salary', end: addDays(salaryDate, -1) } : { id: 'salary', end: null })
  return out
}

// ---------------------------------------------------------------- Safe to Spend (M3)
// L: eligible liquidity (liquidity.js; null = unknown), complete: no account of unknown access.
// items: planned outflows { key, date|null, amount>0, estimated, kind: 'due'|'card', categoryId?, essential? } — dues still
//   open (or the open rest of partial ones, D77), recurrences paid by card on their date, card debits (cards.js). A date
//   before today or unknown counts today (prudent). Card debts (K) always count, at the latest at the end of the horizon:
//   F(t) = L − K(t) − C(t) − R. Future incomes are never items: no money is counted before it exists.
// reserves: [{ id, accumulated, dueKey|null }] active reserves; the reserves destined to an item within the horizon cover
//   it together up to its amount (D99 · P04-I02, coverage.js dueCoverage): only what exceeds the item stays set aside
//   (the item is already subtracted), so a coverage is never subtracted twice and never counted twice as free.
// The budget is a plan, not a debt: it is never subtracted.
export function safeToSpend({ today, end, L, complete = true, items = [], reserves = [], monthConfirmed = true }) {
  if (L === null || L === undefined) return { status: 'unknown', reliability: 'unknown', end, today }
  const H = end
  // A card debt is money already spent: counted whole (K), on its debit date (F-6) or at the end of the horizon if it is
  // debited later; a due is counted only if it falls within the horizon.
  const at = i => (i.date === null || i.date < today) ? today : i.kind === 'card' && i.date > H ? H : i.date
  const within = items.filter(i => at(i) <= H)
  const byKey = new Map(within.map(i => [i.key, i]))
  const cover = dueCoverage(reserves, within)
  let reserved = 0n, reservedGross = 0n, coveredByItems = 0n
  const reserveRows = reserves.map(r => {
    const a = r.accumulated, item = r.dueKey ? byKey.get(r.dueKey) : null
    const covering = cover.byReserve.get(r.id) ?? 0n
    const counted = a - covering
    reserved += counted; reservedGross += a; coveredByItems += covering
    return { id: r.id, accumulated: a, counted, covering, dueKey: r.dueKey ?? null, dueInHorizon: Boolean(item) }
  })
  const n = daysIncl(today, H)
  // F(t) = L − C(t) − R, for every day t of the horizon; d = the largest daily amount with F(t) − d·n(t) ≥ 0 for all t.
  const byDay = new Map()
  for (const i of within) byDay.set(at(i), (byDay.get(at(i)) ?? 0n) + i.amount)
  let C = 0n, daily = null, deficit = null, tightest = null
  const Fs = []
  for (let k = 0; k < n; k++) {
    const t = addDays(today, k)
    C += byDay.get(t) ?? 0n
    const F = L - C - reserved
    Fs.push([t, F])
    if (F < 0n && deficit === null) deficit = { date: t, amount: -F, current: k === 0 }
    const q = floorDiv(F, BigInt(k + 1))
    if (daily === null || q < daily) { daily = q; tightest = t }
  }
  const free = L - C - reserved
  const d = deficit ? 0n : max0(daily)
  // Path (Piano chart): what stays free at the end of each day spending exactly the daily estimate. Never below zero
  // when there is no deficit (that is the definition of d); with a deficit it is F(t), which crosses zero.
  const path = Fs.map(([date, F], k) => ({ date, minor: F - d * BigInt(k + 1) }))
  const cards = within.filter(i => i.kind === 'card')
  const estimated = !complete || !monthConfirmed || within.some(i => i.estimated) || within.some(i => i.kind === 'card' && i.date === null)
  return {
    status: deficit ? (deficit.current ? 'current' : 'future') : 'ok', reliability: estimated ? 'estimated' : 'confirmed', today, end: H, days: n,
    liquidity: L, commitments: C - cards.reduce((t, i) => t + i.amount, 0n), cards: cards.reduce((t, i) => t + i.amount, 0n),
    reserved, reservedGross, coveredByItems, free, daily: d, path, tightest: deficit ? deficit.date : tightest, deficit,
    items: within.map(i => ({ ...i, on: at(i) })), reserves: reserveRows,
    reasons: [...(!complete ? ['account'] : []), ...(!monthConfirmed ? ['coverage'] : []), ...(within.some(i => i.estimated) ? ['estimate'] : []),
      ...(within.some(i => i.kind === 'card' && i.date === null) ? ['card-date'] : [])]
  }
}

// ---------------------------------------------------------------- Smart Budget (M1)
// lines: insights lines (insights.js lines()); the spent of a line is the consumption of its category and of its
// subcategories in the month; the total spent is every expense of the month (the same figure as Analisi and the CSV),
// never the sum of the lines: no category, subcategory or total is counted twice.
const median = list => { const s = [...list].sort((a, b) => a < b ? -1 : a > b ? 1 : 0); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2n }
const roundUp = (v, step) => v <= 0n ? 0n : ceilDiv(v, step) * step
export function spentOf(lines, month, target = null, parentOf = () => undefined) {
  let s = 0n
  for (const l of lines) if (l.class === 'expense' && l.month === month && (target === null || l.categoryId === target || parentOf(l.categoryId) === target)) s += l.minor
  return s
}
// The proposal of a line (or of the total, target null): median of the last 3–6 complete confirmed months, rounded up to 5 €.
export function budgetSuggestion(lines, confirmedMonths, target = null, parentOf = () => undefined) {
  const months = confirmedMonths.slice(-T.suggestionMaxMonths)
  if (months.length < T.suggestionMinMonths) return { available: false, months: months.length, required: T.suggestionMinMonths }
  const values = months.map(m => ({ month: m, minor: spentOf(lines, m, target, parentOf) }))
  const med = median(values.map(v => v.minor))
  return { available: true, minor: roundUp(med, T.suggestionStepMinor), median: med, values }
}
// recurring: (categoryId|null) → { toDate, month } dues of the month falling in that line, already due by today / in total.
// D101 · P04-I03: the pace needs every day of the month up to today DECLARED (D76), not the month closed: a month in
// progress fully declared has a pace. paceAvailable false → pace null and `paceReason` says why ('coverage': days not
// declared · 'month': not the current month). Reconciliation differences still to classify do not hide the pace: they
// are returned as `incomplete` (their amount), and pace and projection are read as «Incompleto» (D25).
// projection (total only, an estimate, never a figure of the book), D101 final targeted fix: only the variable spending
// observed is extended; what dues still owe is added once.
//   P = S + O + floor(max0(S − Rc) · (G − g) / g)      from day projectionMinDays on
//   S  spent of the month (the same economic perimeter as Analisi: expense lines only);
//   Rc recurring spending RECORDED in the month: the expense lines of the month of the payments linked to dues (their
//      refunds and reversals included), whatever month the due is of (an advance or a late payment counts where it is
//      recorded) — transfers, card settlements and principal are no expense lines, so they never enter;
//   O  what dues still owe by the end of the month: open residues of matured dues (overdue, partial, reopened by a
//      reversal or a refund) and the dues still to come this month. An unpaid due is never in S, so never in Rc.
// recurring(target) gives { recorded: Rc, open: O } (and toDate / month for the pace, unchanged).
export function budgetStatus({ month, today, value, lines, parentOf = () => undefined, recurring = () => ({ toDate: 0n, month: 0n, recorded: 0n, open: 0n }),
  fromReserves = new Map(), paceAvailable = true, paceReason = null, incomplete = 0n }) {
  const G = daysInMonth(month)
  const cur = today.slice(0, 7)
  const g = month < cur ? G : month > cur ? 0 : Number(today.slice(8, 10))
  const pace = (limit, spent, dues) => {
    if (!paceAvailable || month !== cur || limit === null) return null
    const rest = max0(limit - dues.month)
    const expected = dues.toDate + rest * BigInt(g) / BigInt(G)
    const diff = spent - expected
    const tolerance = limit * BigInt(T.paceToleranceBp) / 10000n
    return { expected, diff, state: diff > tolerance ? 'ahead' : diff < -tolerance ? 'margin' : 'inline' }
  }
  const state = (limit, spent) => limit === null ? null : spent > limit ? 'over' : bp(spent, limit) >= T.budgetNearBp ? 'near' : 'ok'
  const spentTotal = spentOf(lines, month)
  const total = value?.total ? BigInt(value.total) : null
  const targets = new Set((value?.lines ?? []).map(l => l.target))
  const rows = (value?.lines ?? []).map(l => {
    const limit = BigInt(l.minor), spent = spentOf(lines, month, l.target, parentOf)
    const covered = [...fromReserves].filter(([cat]) => cat === l.target || parentOf(cat) === l.target).reduce((t, [, v]) => t + v, 0n)
    return { target: l.target, limit, spent, rest: limit - spent, shareBp: bp(spent, limit), state: state(limit, spent), fromReserves: covered,
      topLevel: !targets.has(parentOf(l.target)), pace: pace(limit, spent, recurring(l.target)) }
  })
  const assigned = rows.filter(r => r.topLevel).reduce((t, r) => t + r.limit, 0n)
  const unbudgeted = spentTotal - rows.filter(r => r.topLevel).reduce((t, r) => t + r.spent, 0n)
  const coveredTotal = [...fromReserves.values()].reduce((t, v) => t + v, 0n)
  const projection = projectionOf({ month, cur, g, G, total, spent: spentTotal, dues: recurring(null), paceAvailable, paceReason })
  return { month, days: G, elapsed: g, total, spent: spentTotal, projection, incomplete: month === cur ? BigInt(incomplete) : 0n,
    paceReason: month !== cur ? 'month' : paceAvailable ? null : (paceReason ?? 'coverage'), rest: total === null ? null : total - spentTotal, shareBp: total === null ? null : bp(spentTotal, total),
    state: state(total, spentTotal), pace: pace(total, spentTotal, recurring(null)), unassigned: total === null ? null : total - assigned,
    unbudgetedSpent: unbudgeted, fromReserves: coveredTotal, rows }
}

// D101 · the two parts of the dues for the projection (pure; read by app/src/p04/source.js).
// recordedRecurring: expense lines of `month` (in `target`, as spentOf) of the payments linked to dues — the payment
//   itself and its refunds, reversals and reclassifications; never a replacement of a corrected payment (the due is
//   open again, counted in openDues). payments: Set of the event ids linked to dues by their decisions.
const LINKED_KINDS = new Set(['refund', 'reversal', 'reclassification'])
export function recordedRecurring(lines, payments, month, target = null, parentOf = () => undefined) {
  let s = 0n
  for (const l of lines) if (l.class === 'expense' && l.month === month && (target === null || l.categoryId === target || parentOf(l.categoryId) === target) &&
    (payments.has(l.id) || (payments.has(l.rootId) && LINKED_KINDS.has(l.kind)))) s += l.minor
  return s
}
// openDues: what outflow dues still owe by `monthEnd` (calendar items, D77 residues): not settled, dated on or before the
//   end of the month (overdue of any age, partial, reopened, due later this month), in the line (`inLine`).
export const openDues = (items, monthEnd, inLine = () => true) =>
  items.filter(i => i.sign < 0n && !i.settled && i.date <= monthEnd && inLine(i)).reduce((t, i) => t + i.amount, 0n)

function projectionOf({ month, cur, g, G, total, spent, dues, paceAvailable, paceReason }) {
  if (month !== cur) return { available: false, reason: 'month' }
  if (!paceAvailable) return { available: false, reason: paceReason ?? 'coverage' }
  if (g < T.projectionMinDays) return { available: false, reason: 'days', elapsed: g, required: T.projectionMinDays }
  const variable = max0(spent - (dues.recorded ?? 0n))
  const coming = max0(dues.open ?? 0n)
  const extension = variable * BigInt(G - g) / BigInt(g)
  const minor = spent + coming + extension
  return { available: true, quality: 'estimate', minor, spent, coming, variable, extension, elapsed: g, days: G,
    versus: total === null ? null : minor - total, state: total === null ? null : minor > total ? 'over' : 'within' }
}

// ---------------------------------------------------------------- Goals & reserves (M2)
// entry: reserveLedger entry; E: essential monthly spending (emergency target = months × E), null when not available.
export function goalProgress(entry, today, E = null) {
  const def = entry.def, A = entry.accumulated
  const target = def.kind === 'emergency' ? (E === null ? null : BigInt(def.months) * E) : def.target ? BigInt(def.target) : null
  if (target === null) return { target: null, accumulated: A, missing: null, shareBp: null, status: def.kind === 'emergency' ? 'nd' : 'open' }
  const missing = max0(target - A)
  const cur = monthIndex(today.slice(0, 7))
  const monthsLeft = def.date ? Math.max(1, monthIndex(def.date.slice(0, 7)) - cur) : null
  const needed = def.date && missing > 0n ? ceilDiv(missing, BigInt(monthsLeft)) : def.date ? 0n : null
  const first = entry.history[0]?.date ?? null
  const back = addMonthsToDate(today, -T.rhythmMonths)
  const rhythm = first !== null && first <= back ? floorDiv(A - accumulatedAt(entry, back), BigInt(T.rhythmMonths)) : null
  let estimate = null
  if (missing === 0n) estimate = today.slice(0, 7)
  else if (rhythm !== null && rhythm > 0n) estimate = monthOfIndex(cur + Number(ceilDiv(missing, rhythm)))
  const delay = def.date && estimate ? Math.max(0, monthIndex(estimate) - monthIndex(def.date.slice(0, 7))) : null
  const status = missing === 0n ? 'reached' : delay > 0 ? 'late' : def.date && rhythm !== null && rhythm <= 0n ? 'stalled' : def.date && rhythm === null ? 'young' : 'ontrack'
  // coveredTenths (emergency): months of essential spending the fund covers, in tenths, rounded down (ring of the screen).
  const coveredTenths = def.kind === 'emergency' && E > 0n ? Number(A * 10n / E) : null
  return { target, accumulated: A, missing, shareBp: bp(A < target ? A : target, target), monthsLeft, needed, rhythm, estimate, delay, status, coveredTenths }
}

// ---------------------------------------------------------------- Autonomy (M3 § 8)
// «If from today I had no more income, for how long could I sustain my essential spending?»
//   E  = average monthly essential spending of the last 3–12 complete confirmed months (confirmed classification only)
//   W  = L − card debt − reserves set aside                 (free: reserves untouched)
//   We = W + usable reserves                                (emergency: the reserves usable in an emergency)
//   from today:   W / E   and   We / E  months
//   after the next 30 days: (W − M30 + V30) / E, with M30 = C30 + max(0, E − C30e) — every commitment of the next 30
//   days plus the essential spending of that month NOT already among them (C30e: commitments in essential categories),
//   so an essential expense is never subtracted twice; V30 (D102): the part of those commitments covered by reserves
//   destined to them (coverage.js dueCoverage) — already outside W as a reserve, it is not subtracted a second time.
//   Emergency: (We − M30 + V30n) / E, V30n the coverage by reserves NOT usable (the usable ones are already back in We).
//   D102 reference: L 300, reserve 100 destined to an essential commitment of 100, E 100 → free 2 months after 30 days.
// N/D: fewer than 3 confirmed months, unclassified spending above 10 %, E = 0 (nothing essential recorded).
// W ≤ 0: zero months, said as such (liquidity already committed or negative).
export const monthsTenths = (W, E) => W <= 0n ? 0 : Number(W * 10n / E)
export function autonomy({ L, cardDebt = 0n, reservesTotal = 0n, usableReserves = 0n, months = [], unclassified = 0n, expenses = 0n, essential = [], C30 = 0n, C30e = 0n, V30 = 0n, V30n = 0n, goalMonths = null, emergencyAccumulated = 0n }) {
  if (L === null || L === undefined) return { status: 'nd', reason: 'liquidity' }
  if (months.length < T.autonomyMinMonths) return { status: 'nd', reason: 'months', months: months.length, required: T.autonomyMinMonths }
  if (expenses > 0n && unclassified * 10000n > expenses * BigInt(T.unclassifiedMaxBp)) return { status: 'nd', reason: 'classification', unclassifiedBp: bp(unclassified, expenses) }
  const E = essential.reduce((t, v) => t + v, 0n) / BigInt(essential.length)
  if (E === 0n) return { status: 'nd', reason: 'zero', months: months.length }
  const W = L - cardDebt - reservesTotal, We = W + usableReserves
  const M30 = C30 + max0(E - C30e)
  const capital = goalMonths ? BigInt(goalMonths) * E : null
  return { status: W < 0n && We < 0n ? 'negative' : 'ok', E, months, unclassifiedBp: bp(unclassified, expenses), W, We, M30, V30, V30n,
    free: monthsTenths(W, E), emergency: monthsTenths(We, E), freeAfter30: monthsTenths(W - M30 + V30, E), emergencyAfter30: monthsTenths(We - M30 + V30n, E),
    capital, distance: capital === null ? null : max0(capital - emergencyAccumulated) }
}

// ---------------------------------------------------------------- One planning snapshot (and the simulation, M4)
// Every figure of the Piano screens from one set of inputs, so that a simulation is the SAME computation on a simulated
// situation — never a shortcut on the results (F' = F − (x − u) is not used: a reserve destined to a due, used for
// another purchase, loses its coverage of the due and the due stays a commitment).
//   input: { today, horizon: 'month'|'salary'|'days', salaryDate, L, complete, items, reserves (ledger entries),
//            monthConfirmed, budget: { value, lines, parentOf, recurring, fromReserves, paceAvailable },
//            autonomy: { months, unclassified, expenses, essential, goalMonths } }
export function dueKeyOf(reserve, items) {
  const rec = reserve.def?.recurrenceId
  if (!rec) return null
  return items.filter(i => i.recurrenceId === rec).sort((a, b) => (a.date ?? '') < (b.date ?? '') ? -1 : 1)[0]?.key ?? null
}
export function planningSnapshot(input) {
  const { today, items = [], reserves = [] } = input
  const active = reserves.filter(r => r.state === 'active')
  const hs = horizons(today, input.salaryDate ?? null)
  const h = hs.find(x => x.id === input.horizon && x.end) ?? hs[0]
  const reserveArgs = active.map(r => ({ id: r.id, accumulated: r.accumulated, dueKey: dueKeyOf(r, items) }))
  const sts = safeToSpend({ today, end: h.end, L: input.L, complete: input.complete, items, reserves: reserveArgs, monthConfirmed: input.monthConfirmed })
  const b = input.budget ?? null
  const budget = b ? budgetStatus({ month: today.slice(0, 7), today, ...b }) : null
  const reservesTotal = active.reduce((t, r) => t + r.accumulated, 0n)
  const usable = active.filter(r => r.def.kind === 'emergency' || r.def.usable).reduce((t, r) => t + r.accumulated, 0n)
  const emergency = active.find(r => r.def.kind === 'emergency') ?? null
  const end30 = addDays(today, T.horizonDays - 1)
  const at = i => (i.date === null || i.date < today) ? today : i.date
  const in30 = items.filter(i => at(i) <= end30)
  // D102: the commitments of the next 30 days covered by reserves destined to them (the same rule as Safe to Spend).
  const cov30 = dueCoverage(reserveArgs, in30.filter(i => i.kind !== 'card'))
  const usableIds = new Set(active.filter(r => r.def.kind === 'emergency' || r.def.usable).map(r => r.id))
  const V30n = [...cov30.byReserve].filter(([id]) => !usableIds.has(id)).reduce((t, [, v]) => t + v, 0n)
  const a = input.autonomy ?? null
  const auto = a ? autonomy({ L: input.L, cardDebt: items.filter(i => i.kind === 'card').reduce((t, i) => t + i.amount, 0n), reservesTotal, usableReserves: usable,
    months: a.months, unclassified: a.unclassified, expenses: a.expenses, essential: a.essential,
    C30: in30.filter(i => i.kind !== 'card').reduce((t, i) => t + i.amount, 0n), C30e: in30.filter(i => i.kind !== 'card' && i.essential).reduce((t, i) => t + i.amount, 0n),
    V30: cov30.total, V30n,
    goalMonths: emergency?.def.months ?? a.goalMonths ?? null, emergencyAccumulated: emergency?.accumulated ?? 0n }) : null
  const E = auto?.E ?? null
  const goals = active.map(r => ({ id: r.id, def: r.def, ...goalProgress(r, today, E) }))
  return { today, horizon: h.id, horizons: hs, sts, budget, autonomy: auto, goals, reservesTotal, usableReserves: usable, emergencyId: emergency?.id ?? null }
}
// M4 «Posso permettermelo?» — a hypothetical purchase of `amount` today in `categoryId`, `fromReserve` (≤ its
// accumulated) taken from a reserve. In memory only: the inputs are copied, nothing is written anywhere.
export function simulate(input, { amount, categoryId = null, reserveId = null, use = null }) {
  const x = BigInt(amount)
  const reserve = reserveId ? input.reserves.find(r => r.id === reserveId && r.state === 'active') : null
  const u = reserve ? (use === null ? (x < reserve.accumulated ? x : reserve.accumulated) : BigInt(use)) : 0n
  const today = input.today
  const after = {
    ...input,
    L: input.L === null || input.L === undefined ? input.L : input.L - x,
    reserves: input.reserves.map(r => r === reserve ? { ...r, accumulated: r.accumulated - u, history: [...r.history, { date: today, delta: -u, op: 'use', ref: 'simulation' }] } : r),
    budget: input.budget ? { ...input.budget, lines: [...input.budget.lines, { class: 'expense', month: today.slice(0, 7), categoryId: categoryId ?? '__simulated__', minor: x, id: 'simulation' }],
      fromReserves: reserve && categoryId ? new Map([...input.budget.fromReserves, [categoryId, (input.budget.fromReserves.get(categoryId) ?? 0n) + u]]) : input.budget.fromReserves } : null
  }
  const before = planningSnapshot(input), now = planningSnapshot(after)
  return { amount: x, used: u, extra: x - u, reserveId: reserve?.id ?? null, categoryId, before, after: now }
}
