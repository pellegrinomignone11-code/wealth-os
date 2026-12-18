// M3 · Financial Radar — pure, deterministic functions (no storage, no clock): schedules of recurrences, occurrences,
// detection of periodic patterns in the history, subscription metrics and the liquidity forecast. Forecasts never
// become ledger events by themselves: an occurrence turns into a movement only through a confirmed engine command.
// Amounts: BigInt cents. Dates: civil 'YYYY-MM-DD' strings (no time zones involved).

import { dueBook, dueView, versionsOf } from './dues.js'
import { settlement } from './settlement.js'

export const FREQUENCIES = Object.freeze({ weekly: { days: 7 }, monthly: { months: 1 }, quarterly: { months: 3 },
  semiannual: { months: 6 }, annual: { months: 12 } })
export const KINDS = Object.freeze(['income', 'salary', 'pension', 'mortgage', 'loan', 'leasing', 'insurance', 'subscription',
  'bill', 'expense', 'other'])
export const INCOME_KINDS = new Set(['income', 'salary', 'pension'])

const pad = n => String(n).padStart(2, '0')
export const daysInMonth = (y, m) => [31, (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
const parts = date => date.split('-').map(Number)
export function addDays(date, n) {
  const [y, m, d] = parts(date)
  const t = new Date(Date.UTC(y, m - 1, d) + n * 86400000)
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}
export const dayDiff = (a, b) => { const [y1, m1, d1] = parts(a), [y2, m2, d2] = parts(b); return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000) }
// k-th monthly step from the ANCHOR (never from the previous occurrence): 31 Jan → 28/29 Feb → 31 Mar.
export function addMonthsAnchored(anchor, months) {
  const [y, m, d] = parts(anchor)
  const index = (m - 1) + months
  const year = y + Math.floor(index / 12), month = ((index % 12) + 12) % 12 + 1
  return `${year}-${pad(month)}-${pad(Math.min(d, daysInMonth(year, month)))}`
}

// The n-th due date of a schedule { anchor, frequency, interval }; custom = every `interval` days / months.
export function nth(schedule, n) {
  const { anchor, frequency, interval = 1 } = schedule
  if (frequency === 'custom-days') return addDays(anchor, n * interval)
  if (frequency === 'custom-months') return addMonthsAnchored(anchor, n * interval)
  const f = FREQUENCIES[frequency]
  return f.days ? addDays(anchor, n * f.days * interval) : addMonthsAnchored(anchor, n * f.months * interval)
}
export const monthlyFactor = schedule => {
  const { frequency, interval = 1 } = schedule
  if (frequency === 'weekly') return [52n * 1n, 12n * BigInt(interval)] // 52/12 per week
  if (frequency === 'custom-days') return [365n, 12n * BigInt(interval)]
  const months = frequency === 'custom-months' ? interval : FREQUENCIES[frequency].months * interval
  return [1n, BigInt(months)]
}
// Index of the last due on or before `date` (−1 if none): an estimate from the calendar, corrected by at most a few steps.
export function floorIndex(schedule, date) {
  const { anchor, frequency, interval = 1 } = schedule
  if (date < anchor) return -1
  const days = frequency === 'custom-days' ? interval : FREQUENCIES[frequency]?.days ? FREQUENCIES[frequency].days * interval : null
  let n
  if (days) n = Math.floor(dayDiff(anchor, date) / days)
  else {
    const months = frequency === 'custom-months' ? interval : FREQUENCIES[frequency].months * interval
    const [ay, am] = anchor.split('-').map(Number), [dy, dm] = date.split('-').map(Number)
    n = Math.floor(((dy * 12 + dm) - (ay * 12 + am)) / months)
  }
  while (n >= 0 && nth(schedule, n) > date) n--
  while (nth(schedule, n + 1) <= date) n++
  return n
}
// Due dates in [from, to] (inclusive), never before the anchor, never after `until`, at most `limit`.
// FC-05 (D88): the walk starts at the first due on or after `from` (floorIndex), never at the anchor: how many dues came
// before the window has no bearing on which dues fall inside it (no cap on the history). `n` stays the schedule's index.
export function occurrences(schedule, from, to, { until = null, limit = 400 } = {}) {
  const out = []
  if (from > to) return out
  for (let n = Math.max(0, floorIndex(schedule, addDays(from, -1)) + 1); out.length < limit; n++) {
    const due = nth(schedule, n)
    if (until && due > until) break
    if (due > to) break
    if (due >= from) out.push({ n, due })
  }
  return out
}

// ---------- Occurrence states (from the engine's records and claims) ----------
// Structural Hardening: the lifecycle of dues lives in dues.js and the residue rule in settlement.js; these exports keep
// their signatures for the callers of earlier builds and delegate to them (one rule, no copy).
// state of one occurrence: 'confirmed' (movement recorded), 'linked' (existing movement), 'skipped', 'postponed'
// (to `date`), 'partial', 'verify' (still owed after a reversal or refund, or incoherent), or none → 'due' (future),
// 'overdue' (past, not decided), 'today'.
export function occurrenceView(recurrence, due, today, decided, minor = recurrence.minor) {
  return dueView(recurrence, due, today, decided?.[due] ?? null, BigInt(minor))
}
// D77: the state of a recorded association, read against the movements as they are now (settlement.js).
export function associationState(recurrence, claim, facts) {
  const s = settlement(recurrence, claim, facts)
  return s && { ok: s.ok, covered: s.covered, reason: s.reason, paidOn: s.paidOn, obligation: s.obligation, residue: s.residue, worths: s.worths }
}
// Calendar for [today, today + days]: every matured due still owed (whatever its age and whatever the recurrence's state
// now) and the planned dues of the window, kept apart by `phase`. Undecided matured dues beyond MATURED_LIMIT come as
// one aggregated row so that the forecast still counts them. options: { versions: id → version rows, changedOn: id →
// date of the plan's last change } (dues.js). A recurrence with `retired: true` (deleted on `retiredOn`) keeps its dues
// matured up to that day and still owed, decided or not (FC-01, D86); nothing after it.
export function calendar(recurrences, today, days, decisions = {}, options = {}) {
  const to = addDays(today, days)
  const items = []
  for (const r of recurrences) {
    const versions = versionsOf(r, options.versions?.[r.id] ?? [], options.changedOn?.[r.id] ?? null)
    const book = dueBook(r, { decisions: decisions[r.id] ?? {}, today, to, versions, retired: r.retired === true, retiredOn: r.retiredOn ?? null })
    items.push(...book.matured, ...book.planned)
    if (book.aggregated) items.push({ recurrenceId: r.id, due: 'aggregated', date: today, phase: 'matured', status: 'overdue', aggregated: book.aggregated,
      confirmed: false, settled: false, estimated: r.estimate === true, amount: book.aggregated.amount, expected: book.aggregated.amount, paid: 0n,
      sign: INCOME_KINDS.has(r.kind) ? 1n : -1n, eventId: null, paidOn: null, difference: null, reason: null, payments: [],
      label: r.label, kind: r.kind, accountId: r.accountId ?? null, cardId: r.cardId ?? null })
  }
  return items.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.label < b.label ? -1 : a.label > b.label ? 1 : a.due < b.due ? -1 : 1)
}

// ---------- Subscription intelligence ----------
export function subscriptionView(r, history = []) {
  const [num, den] = monthlyFactor(r.schedule)
  const amount = BigInt(r.minor)
  const monthly = amount * num / den
  const changes = []
  for (let i = 1; i < history.length; i++) if (history[i].minor !== history[i - 1].minor)
    changes.push({ date: history[i].date, from: BigInt(history[i - 1].minor), to: BigInt(history[i].minor), observed: true })
  return { id: r.id, label: r.label, amount, monthly, annual: monthly * 12n, state: r.state, estimated: r.estimate === true,
    increases: changes.filter(c => c.to > c.from), changes }
}

// ---------- Detection (deterministic, explainable) ----------
// Groups past movements by normalised description and direction; a group with ≥ 3 occurrences whose gaps are
// regular (monthly 28–31 d, weekly 7 d, quarterly, annual, ± tolerance) and amounts stable (≤ 10 % spread, or exact)
// is suggested, with its reason. Groups already covered by a recurrence, or dismissed, are not suggested again.
const PERIODS = [['weekly', 7, 1], ['monthly', 30.4, 3], ['quarterly', 91.3, 6], ['semiannual', 182.6, 8], ['annual', 365.2, 10]]
export function detect(movements, { normalize, covered = new Set(), dismissed = new Set(), today }) {
  const groups = new Map()
  for (const m of movements) {
    if (!['expense', 'cardPurchase', 'income'].includes(m.kind) || m.reversedBy || m.historical) continue
    const key = (m.effect < 0n ? 'out:' : 'in:') + normalize(m.reason)
    if (key.endsWith(':')) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(m)
  }
  const out = []
  for (const [key, list] of groups) {
    if (list.length < 3 || covered.has(key) || dismissed.has(key)) continue
    const sorted = [...list].sort((a, b) => a.date < b.date ? -1 : 1)
    const gaps = sorted.slice(1).map((m, i) => dayDiff(sorted[i].date, m.date))
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length
    const period = PERIODS.find(([, days, tol]) => gaps.every(g => Math.abs(g - days) <= tol + (days > 20 ? 3 : 0)) && Math.abs(mean - days) <= tol + 1)
    if (!period) continue
    const amounts = sorted.map(m => m.effect < 0n ? -m.effect : m.effect)
    const min = amounts.reduce((a, b) => a < b ? a : b), max = amounts.reduce((a, b) => a > b ? a : b)
    if ((max - min) * 10n > max) continue
    const last = sorted.at(-1)
    const anchor = period[0] === 'weekly' ? last.date : sorted[0].date
    const schedule = { anchor, frequency: period[0], interval: 1 }
    const next = occurrences(schedule, addDays(last.date, 1), addDays(last.date, 400), { limit: 1 })[0]?.due ?? null
    const kind = key.startsWith('in:') ? 'income' : period[0] === 'monthly' && max === min ? 'subscription' : 'expense'
    out.push({ key, kind, label: last.reason, schedule, minor: amounts.at(-1), estimate: max !== min, count: sorted.length,
      accountId: last.money.find(a => a.minor !== 0n)?.id ?? null, cardId: last.cardId ?? null, categoryId: last.categories[0]?.id ?? null,
      next, overdue: next !== null && today !== undefined && next < today,
      reason: `${sorted.length} movimenti «${last.reason}» a intervalli di ${gaps.join(', ')} giorni; importo ${max === min ? 'costante' : 'variabile entro il 10%'}` })
  }
  return out.sort((a, b) => a.key < b.key ? -1 : 1)
}

// ---------- Liquidity forecast ----------
// Finding 3 (Final Differential, D78): the starting point of the forecast. Home's prudential availability counts the
// money owned and clamps every account at zero; it stays as it is. The forecast starts from it MINUS the exposure
// already due today: what the accessible accounts are overdrawn by (booked − committed below zero). Counted once: an
// overdrawn balance is never a planned item; card debts are planned items and are not part of this exposure.
// prudential null (availability unknown) → null: no forecast (N/D).
export function startingLiquidity(prudential, cash) {
  if (prudential === null || prudential === undefined) return null
  const exposure = cash.filter(a => a.profile?.terms?.access === 'available').reduce((t, a) => {
    const free = BigInt(a.booked) - BigInt(a.committed ?? '0')
    return free < 0n ? t - free : t
  }, 0n)
  return (BigInt(prudential) - exposure).toString()
}
// Effective liquidity (engine, prudent) + planned occurrences not yet confirmed, day by day until `horizon` days.
// Card purchases are already in the card debt; their settlement is the planned outflow (settlements are passed as
// planned items by the caller from card contracts, never derived again from purchases). Confirmed/linked
// occurrences are already in the effective balance: never counted twice. Insufficient data → null fields (N/D).
// D78: the effective availability of today is the first point of the forecast. Outcomes, kept apart:
//   status 'current'   — deficit already present today (current: true), with the recovery date if one is planned;
//   status 'future'    — no deficit today, a deficit expected on a date (and its recovery, if any);
//   status 'none'      — no deficit detected within the horizon (never «no deficit» beyond what the data shows);
//   available: false   — availability unknown: no forecast, no reassurance.
export function forecast(effective, items, today, horizon) {
  if (effective === null || effective === undefined) return { available: false, status: 'unknown' }
  const to = addDays(today, horizon)
  const planned = items.filter(i => !i.confirmed && i.status !== 'skipped' && i.date <= to)
  const start = BigInt(effective)
  let balance = start, minimum = balance, deficit = null, recovery = null
  if (start < 0n) deficit = { date: today, amount: -start, current: true, causes: [] }
  const days = []
  const byDate = new Map()
  for (const i of planned) { const d = i.date < today ? today : i.date; byDate.set(d, [...(byDate.get(d) ?? []), i]) }
  for (const date of [...byDate.keys()].sort()) {
    const list = byDate.get(date)
    for (const i of list) balance += i.sign * i.amount
    days.push({ date, balance, items: list })
    if (balance < minimum) minimum = balance
    if (deficit === null && balance < 0n) deficit = { date, amount: -balance, current: false,
      causes: [...planned.filter(i => (i.date < today ? today : i.date) <= date && i.sign < 0n)].sort((a, b) => b.amount > a.amount ? 1 : -1).slice(0, 3) }
    else if (deficit && balance < 0n && -balance > deficit.amount && recovery === null) deficit.amount = -balance // the deepest point before recovering
    if (deficit && recovery === null && balance >= 0n && date >= deficit.date && (deficit.current || date > deficit.date)) recovery = { date, balance }
  }
  const nextIncome = planned.find(i => i.sign > 0n) ?? null
  const untilIncome = nextIncome ? days.filter(d => d.date < nextIncome.date).reduce((m, d) => d.balance < m ? d.balance : m, start) : null
  return { available: true, status: deficit ? (deficit.current ? 'current' : 'future') : 'none', effective: start, balance, minimum, deficit, recovery, nextIncome, untilIncome, days,
    estimated: planned.some(i => i.estimated) }
}
