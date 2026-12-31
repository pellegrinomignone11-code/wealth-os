// M3 · Annual planning (B2) and wish list (B3): pure rules on figures the app already has. Nothing is written; every result
// is an estimate or a simulation and says so. The amortisation is the certified one (engine/phase05/amortization.js), the
// liquidity path is the Radar's own forecast (engine/phase03/radar.js).
import { addMonths, addMonthsToDate, monthIndex } from '../../../engine/phase04/dates.js'
import { schedule } from '../../../engine/phase05/amortization.js'
import { forecast } from '../../../engine/phase03/radar.js'
import { changeBp, divRound } from '../../../engine/phase03/insights.js'

const sum = list => list.reduce((a, b) => a + b, 0n)
const ceilDiv = (a, b) => (a + b - 1n) / b
export const CAPACITY_MONTHS = { min: 3, max: 12 }
export const HORIZON_DAYS = 90

// Months usable for averages: over and with confirmed coverage (the rule of Analisi).
export const usable = series => series.filter(m => m.complete && m.coverage.status === 'confirmed')
// What the person has saved on average, in the last 3–12 usable months. N/D with fewer.
export function savingCapacity(series) {
  const list = usable(series).slice(-CAPACITY_MONTHS.max)
  if (list.length < CAPACITY_MONTHS.min) return { available: false, months: list.length, required: CAPACITY_MONTHS.min }
  const n = BigInt(list.length)
  return { available: true, months: list.length, income: divRound(sum(list.map(m => m.income)), n), expenses: divRound(sum(list.map(m => m.expenses)), n), monthly: divRound(sum(list.map(m => m.saving)), n) }
}

// ---------- The year ----------
export function yearView(series, year) {
  const months = series.filter(m => m.month.startsWith(year))
  const shown = months.filter(m => m.available), full = usable(months)
  const total = { income: sum(shown.map(m => m.income)), expenses: sum(shown.map(m => m.expenses)) }
  const heaviest = full.length >= 3 ? [...full].sort((a, b) => b.expenses > a.expenses ? 1 : b.expenses < a.expenses ? -1 : 0).slice(0, 3).map(m => ({ month: m.month, expenses: m.expenses })) : null
  // The two years are compared only on the calendar months confirmed in both: never a full year against a part of one.
  const before = String(Number(year) - 1), prev = new Map(usable(series.filter(m => m.month.startsWith(before))).map(m => [m.month.slice(5), m]))
  const pairs = full.filter(m => prev.has(m.month.slice(5)))
  const now = sum(pairs.map(m => m.expenses)), then = sum(pairs.map(m => prev.get(m.month.slice(5)).expenses))
  const inNow = sum(pairs.map(m => m.income)), inThen = sum(pairs.map(m => prev.get(m.month.slice(5)).income))
  return { year, months, total: { ...total, saving: total.income - total.expenses }, complete: full.length === 12, partial: shown.length > full.length, usable: full.length, heaviest,
    comparison: pairs.length ? { year: before, months: pairs.map(m => m.month.slice(5)), expenses: { now, then, bp: changeBp(now, then) }, income: { now: inNow, then: inThen, bp: changeBp(inNow, inThen) } } : null }
}
// Dues of the next 12 months (this month's remainder included), by month: only what the Radar knows.
export function dueYear(items, today) {
  const first = today.slice(0, 7), months = Array.from({ length: 12 }, (_, i) => addMonths(first, i)), end = addMonths(first, 12)
  const list = items.filter(i => i.sign < 0n && !i.confirmed && !i.settled && i.status !== 'skipped' && i.date.slice(0, 7) < end)
  return months.map(month => ({ month, minor: sum(list.filter(i => (i.date < today ? first : i.date.slice(0, 7)) === month).map(i => i.amount)) }))
}
// Expenses that come a few times a year: what to set aside each month from now on to have the amount ready on the day.
// A reserve already destined to that due counts; the proposal never moves money by itself.
const RARE = new Set(['quarterly', 'semiannual', 'annual'])
export const isRare = r => RARE.has(r.schedule.frequency) || (r.schedule.frequency === 'custom-months' && r.schedule.interval >= 3)
export function provisions(recurrences, items, reserves, today) {
  return recurrences.filter(r => r.state === 'active' && isRare(r)).map(r => {
    const next = items.filter(i => i.recurrenceId === r.id && i.sign < 0n && !i.settled && !i.confirmed && i.status !== 'skipped' && i.date >= today).sort((a, b) => a.date < b.date ? -1 : 1)[0]
    if (!next) return null
    const reserve = reserves.find(x => x.def.recurrenceId === r.id) ?? null, saved = reserve?.accumulated ?? 0n
    const missing = next.amount > saved ? next.amount - saved : 0n
    const left = Math.max(1, monthIndex(next.date.slice(0, 7)) - monthIndex(today.slice(0, 7)))
    return { id: r.id, label: r.label, date: next.date, amount: next.amount, estimated: next.estimated, reserveId: reserve?.id ?? null, saved, missing, monthly: ceilDiv(missing, BigInt(left)), months: left }
  }).filter(Boolean).sort((a, b) => a.date < b.date ? -1 : 1)
}
// How the average saving could be split: first the dues to prepare, then the dated goals in order of date, then the others
// by priority. A proposal the person applies line by line; what is not covered is said.
const RANK = { alta: 0, media: 1, bassa: 2 }
export function allocationPlan(capacity, provisionList, goals) {
  if (!capacity.available) return { available: false }
  let left = capacity.monthly > 0n ? capacity.monthly : 0n
  const lines = [], take = (o, wanted) => { if (wanted <= 0n) return; const minor = wanted < left ? wanted : left; left -= minor; lines.push({ ...o, wanted, minor, short: wanted - minor }) }
  for (const p of provisionList) take({ kind: 'due', id: p.id, reserveId: p.reserveId, label: p.label, date: p.date }, p.monthly)
  const open = goals.filter(g => g.missing > 0n)
  for (const g of open.filter(g => g.def.date).sort((a, b) => a.def.date < b.def.date ? -1 : a.def.date > b.def.date ? 1 : (RANK[a.priority] ?? 1) - (RANK[b.priority] ?? 1))) take({ kind: 'goal', id: g.id, reserveId: g.id, label: g.def.label, date: g.def.date }, g.needed)
  for (const g of open.filter(g => !g.def.date).sort((a, b) => (RANK[a.priority] ?? 1) - (RANK[b.priority] ?? 1))) take({ kind: 'goal', id: g.id, reserveId: g.id, label: g.def.label, date: null }, g.missing < left ? g.missing : left)
  return { available: true, capacity: capacity.monthly, lines, left, short: sum(lines.map(l => l.short)) }
}

// ---------- Wishes ----------
// The first month in which the price is reached, saving what is left after the other dated goals. Null = never at this pace.
export function wishTiming({ missing, capacity, othersNeeded, today }) {
  if (missing <= 0n) return { state: 'ready', month: today.slice(0, 7) }
  if (!capacity.available) return { state: 'nd' }
  const free = capacity.monthly - othersNeeded
  if (free <= 0n) return { state: 'never', free }
  const months = Number(ceilDiv(missing, free))
  return months > 600 ? { state: 'never', free } : { state: 'later', free, months, month: addMonths(today.slice(0, 7), months) }
}
export const priorityOrder = list => [...list].sort((a, b) => (RANK[a.priority] ?? 1) - (RANK[b.priority] ?? 1) || ((a.def.date ?? '9999') < (b.def.date ?? '9999') ? -1 : 1))

// ---------- Now, in three installments, financed ----------
// Every option gives the same facts: what leaves today, what each month, until when, total paid, interest and fees, and the
// lowest point of the liquidity in the next 90 days with that option added to the known dues.
export function paymentOptions({ price, today, three = { fee: 0n }, loan, effective, items }) {
  const flow = (id, rows) => rows.map((r, i) => ({ recurrenceId: `sim:${id}:${i}`, due: r.date, date: r.date, amount: r.minor, sign: -1n, status: 'due', confirmed: false, estimated: true, label: 'Simulazione', kind: 'simulation' }))
  const option = (id, label, rows, { interest = 0n, fees = 0n, monthly = 0n }) => {
    const f = forecast(effective, [...items, ...flow(id, rows)], today, HORIZON_DAYS)
    return { id, label, rows, today: sum(rows.filter(r => r.date === today).map(r => r.minor)), monthly, last: rows.at(-1).date, count: rows.length, total: sum(rows.map(r => r.minor)), interest, fees,
      minimum: f.available ? f.minimum : null, deficit: f.available ? f.deficit : null, available: f.available, next90: sum(rows.filter(r => r.date <= addMonthsToDate(today, 3)).map(r => r.minor)) }
  }
  const out = [option('now', 'Subito', [{ date: today, minor: price }], {})]
  const part = price / 3n, parts = [price - part * 2n, part, part]
  out.push(option('three', 'In 3 rate', parts.map((minor, i) => ({ date: addMonthsToDate(today, i), minor: i === 0 ? minor + three.fee : minor })), { fees: three.fee, monthly: part }))
  if (loan) {
    const P = price - loan.down
    const plan = schedule({ balance: P, firstDue: addMonthsToDate(today, 1), m: 12, n: loan.months, versions: [{ from: today, rate: loan.rate, cap: null, floor: null }], cost: loan.monthlyFee })
    const first = loan.down + loan.setup
    out.push(option('loan', 'Finanziamento', [...(first > 0n ? [{ date: today, minor: first }] : []), ...plan.rows.map(r => ({ date: r.date, minor: r.payment }))],
      { interest: plan.totals.interest, fees: loan.setup + plan.totals.cost, monthly: plan.payment + loan.monthlyFee }))
  }
  return out
}
