// Phase 03 · M5 Spending Intelligence — one shared set of analytic rules (pure, local, deterministic, offline).
// Every screen (Analisi, Monthly Review, Home link, QA) reads these functions; none recomputes a rule of its own.
//
// Input: the movements of the shared economic projection (app/src/history/model.js + projection.js, D69–D72). The
// atoms are `lines`: one per movement and economic category, in the month of the movement's date, exactly the policy
// of projectMonth — historical adjustments (D71/D72) apart, reclassifications neutral, transfers and settlements out,
// refunds and reversals in the month they happen, split by share, tags never multiplying anything. So every total here
// equals the Home / Movimenti / CSV total of the same period (tested), and every figure lists the movements behind it.
//
// Amounts are BigInt cents. Percentages are computed in basis points with BigInt and rounded half away from zero.
// Forecasts and hypotheses are never mixed with actual figures; insufficient data gives null (shown as N/D).

// ---------- Data-sufficiency thresholds (documented in P03-M5.md § 3, verified by insights.test.js) ----------
export const THRESHOLDS = Object.freeze({
  averageMonths: 3,          // historical average: at least 3 complete months with data
  trendMonths: 6,            // growing / declining categories: 6 complete months (3 recent vs 3 before)
  trendChangeBp: 2000,       // ±20 % …
  trendMinMinor: 1000n,      // … and at least 10 € a month
  seasonalMonths: 24,        // seasonality: two complete years
  anomalyHistory: 5,         // a category needs 5 earlier purchases in the last 12 months
  anomalyFactor: 3n,         // unusually high: ≥ 3 × the category median …
  anomalyMinMinor: 2000n,    // … and ≥ 20 €
  categoryJumpBp: 5000,      // category month ≥ +50 % over its average of the previous complete months …
  categoryJumpMinMinor: 5000n, // … and ≥ 50 €, with at least `averageMonths` months before
  increaseBp: 500,           // recurring increase: last payment ≥ 5 % above the previous ones (≥ 3 payments)
  unusualPayments: 30,       // a first payment at a new merchant above the 95th percentile of 30+ payments
  patternExpenses: 30,       // weekday patterns: 30 purchases over at least 8 weeks
  patternWeeks: 8,
  smallMinor: 1000n,         // small repeated purchases: ≤ 10 € …
  smallPerMonth: 4,          // … at least 4 a month at the same merchant, on average over 3 complete months
  lifestyleMonths: 12,       // lifestyle inflation: 12 complete months (6 recent vs 6 before)
  projectionMonths: 3,       // annual projection: at least 3 complete months for the historical part
  signalDays: 90,            // anomalies shown in Analisi: the last 90 days
  stableBp: 1000,            // recurring increase: the earlier payments within ±10 %
  unusualPercentile: 95,     // unusual payment: above the 95th percentile
  aboveBp: 1000,             // lifestyle: a month counts as «above» when ≥ 10 % over the earlier average …
  structuralMonths: 5,       // … structural change: above in ≥ 5 of the last 6 months …
  recurringMonths: 2,        // … recurring: 2–4 months; occasional: 1
  opportunityMinMinor: 500n  // an opportunity worth at least 5 € a month
})

const ECONOMIC = new Set(['income', 'expense'])
const PURCHASE = new Set(['expense', 'cardPurchase', 'fee'])
const abs = x => x < 0n ? -x : x
// Integer division rounded half away from zero.
export const divRound = (a, b) => { if (b === 0n) return null; const q = (2n * abs(a) + abs(b)) / (2n * abs(b)); return (a < 0n) !== (b < 0n) ? -q : q }
// Change in basis points (1 % = 100); null when the reference is zero or missing.
export const changeBp = (now, before) => before === null || now === null || before === 0n ? null : Number(divRound((now - before) * 10000n, abs(before)))
export const monthOf = date => date.slice(0, 7)
// Texts of evidence and hypotheses in the app's formats (§ 9): "1.234,56 €", "3/12/2026".
const eur = minor => { const v = BigInt(minor), a = v < 0n ? -v : v; return `${v < 0n ? '−' : ''}${String(a / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${String(a % 100n).padStart(2, '0')} €` }
const itDate = date => date.split('-').reverse().map((x, i) => i < 2 ? String(Number(x)) : x).join('/')
const addMonths = (month, n) => { const [y, m] = month.split('-').map(Number); const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}` }
const monthsBetween = (from, to) => { const out = []; for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m); return out }
const lastDay = month => { const [y, m] = month.split('-').map(Number); return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` }
const days = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)
const median = list => { if (!list.length) return null; const s = [...list].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2n }
const sum = list => list.reduce((a, b) => a + b, 0n)

// ---------- D76 · coverage ----------
// Every completeness-dependent figure reads the shared coverage contract (coverage.js). Without a coverage given, the
// strict default applies: no day is confirmed (observed totals only; saving, comparisons, trends, projections N/D).
import { coverage as coverageOf } from './coverage.js'
export { coverageOf as coverage }
const covOf = (all, today, opts) => opts?.coverage ?? coverageOf({ today, firstData: dataStart(all) })

// ---------- Lines ----------
/**
 * @param movements  history movements (model.js buildHistory)
 * @param classOf    id → 'income' | 'expense' | other
 * @param opts.parentOf  id → parent category id (two levels, P03-T2) or undefined
 * @param opts.merchantOf movement → merchant key (confirmed alias or exact normalised name; never a fuzzy match)
 * @param opts.structureOf (movement, categoryId) → { nature, need, origin }
 */
export function lines(movements, classOf, { parentOf = () => undefined, merchantOf = () => null, structureOf = () => ({ nature: null, need: null, origin: 'none' }) } = {}) {
  const byId = new Map(movements.map(m => [m.id, m]))
  const out = []
  for (const m of movements) {
    if (m.historical) continue // D71/D72: never consumption of the month they are recorded in
    const root = m.originalId && byId.get(m.originalId) ? byId.get(m.originalId) : m
    for (const c of m.categories) {
      const cls = classOf(c.id)
      if (!ECONOMIC.has(cls)) continue
      const minor = cls === 'expense' ? -c.minor : c.minor // expense: spent (+) / given back (−); income: received (+)
      const s = cls === 'expense' ? structureOf(root, c.id) : { nature: null, need: null, origin: 'none' }
      out.push({ id: m.id, rootId: root.id, kind: m.kind, purchase: PURCHASE.has(m.kind) && !m.reversedBy, date: m.date, month: monthOf(m.date),
        class: cls, categoryId: c.id, groupId: parentOf(c.id) ?? c.id, minor, merchant: merchantOf(root), weekday: new Date(m.date + 'T12:00:00Z').getUTCDay(),
        nature: s.nature, need: s.need, structureOrigin: s.origin, needConfirmed: s.origin === 'category' || s.origin === 'movement' })
    }
  }
  return out
}

// ---------- Periods ----------
// month 'YYYY-MM' · quarter 'YYYY-Qn' · year 'YYYY' · custom { from, to } dates. `complete`: the period ended before today.
export function period(spec, today) {
  let from, to, label
  if (spec.kind === 'month') { from = spec.value + '-01'; to = lastDay(spec.value); label = spec.value }
  else if (spec.kind === 'quarter') { const [y, q] = spec.value.split('-Q').map(Number); const first = `${y}-${String(q * 3 - 2).padStart(2, '0')}`; from = first + '-01'; to = lastDay(addMonths(first, 2)); label = spec.value }
  else if (spec.kind === 'year') { from = spec.value + '-01-01'; to = spec.value + '-12-31'; label = spec.value }
  else { from = spec.from; to = spec.to; label = `${from}…${to}` }
  if (!(from <= to)) throw Object.assign(new Error('Periodo non valido'), { code: 'PERIOD_INVALID' })
  const length = days(from, to) + 1
  return { ...spec, from, to, label, length, complete: to < today, elapsed: today < from ? 0 : Math.min(length, days(from, today) + 1) }
}
// The previous period of the same kind and length (a month before a month, a quarter before a quarter…).
export function previous(p, today) {
  if (p.kind === 'month') return period({ kind: 'month', value: addMonths(p.value, -1) }, today)
  if (p.kind === 'quarter') { const [y, q] = p.value.split('-Q').map(Number); return period({ kind: 'quarter', value: q === 1 ? `${y - 1}-Q4` : `${y}-Q${q - 1}` }, today) }
  if (p.kind === 'year') return period({ kind: 'year', value: String(Number(p.value) - 1) }, today)
  const end = new Date(Date.parse(p.from + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
  return period({ kind: 'custom', from: new Date(Date.parse(end + 'T00:00:00Z') - (p.length - 1) * 86400000).toISOString().slice(0, 10), to: end }, today)
}
const within = (l, p) => l.date >= p.from && l.date <= p.to

// The first date with data: before it, a month has no data (null), never zero spending (M5 § 2.2).
export const dataStart = all => all.reduce((min, l) => min === null || l.date < min ? l.date : min, null)

// ---------- 2.1 Overview ----------
export function totals(all, p) {
  let income = 0n, expenses = 0n
  const byCategory = new Map(), byGroup = new Map(), ids = new Set()
  for (const l of all) {
    if (!within(l, p)) continue
    ids.add(l.id)
    if (l.class === 'income') income += l.minor
    else { expenses += l.minor; byCategory.set(l.categoryId, (byCategory.get(l.categoryId) ?? 0n) + l.minor); byGroup.set(l.groupId, (byGroup.get(l.groupId) ?? 0n) + l.minor) }
  }
  const saving = income - expenses
  return { income, expenses, saving, rateBp: income > 0n ? Number(divRound(saving * 10000n, income)) : null, byCategory, byGroup, movementIds: [...ids] }
}
export function overview(all, spec, today, opts = {}) {
  const c = covOf(all, today, opts)
  const p = period(spec, today)
  const before = previous(p, today)
  const now = totals(all, p)
  const cover = c.range(p.from, p.to), previousCover = c.range(before.from, before.to)
  // Observed totals are always shown (with their coverage); saving and rate need the period covered up to today; a
  // comparison needs both periods covered (the previous one over), a period in progress being said to be partial.
  const prev = previousCover.complete && previousCover.ended && cover.complete ? totals(all, before) : null
  const groups = [...now.byGroup].filter(([, v]) => v !== 0n).sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : a[0] < b[0] ? -1 : 1))
  return { period: p, previous: before, partial: !p.complete, coverage: cover, previousCoverage: previousCover, previousAvailable: prev !== null, ...now,
    saving: cover.complete ? now.saving : null, rateBp: cover.complete ? now.rateBp : null, observedSaving: now.saving,
    change: prev ? { income: now.income - prev.income, expenses: now.expenses - prev.expenses, saving: now.saving - prev.saving,
      incomeBp: changeBp(now.income, prev.income), expensesBp: changeBp(now.expenses, prev.expenses) } : null,
    previousTotals: prev, top: groups.slice(0, 5).map(([id, minor]) => ({ id, minor, shareBp: now.expenses > 0n ? Number(divRound(minor * 10000n, now.expenses)) : null })) }
}
// Drill-down: the movements behind a figure (period, optionally a category group, a class, a merchant).
export function movementsOf(all, p, { groupId, categoryId, cls, merchant } = {}) {
  return [...new Set(all.filter(l => within(l, p) && (!groupId || l.groupId === groupId) && (!categoryId || l.categoryId === categoryId) &&
    (!cls || l.class === cls) && (!merchant || l.merchant === merchant)).map(l => l.id))]
}

// ---------- 2.2 Trends ----------
export function monthly(all, today, count = 12, opts = {}) {
  const c = covOf(all, today, opts)
  const current = monthOf(today)
  const months = monthsBetween(addMonths(current, -(count - 1)), current)
  return months.map(month => {
    const p = period({ kind: 'month', value: month }, today)
    const cover = c.month(month)
    const available = !['none', 'future'].includes(cover.status)
    const t = available ? totals(all, p) : null
    // No data or a future month: null, never 0. A month without confirmed coverage keeps its observed figures, flagged.
    return { month, complete: p.complete, partial: cover.status !== 'confirmed', available, coverage: cover,
      income: t?.income ?? null, expenses: t?.expenses ?? null, saving: t?.saving ?? null, byGroup: t?.byGroup ?? new Map() }
  })
}
// Usable for averages and comparisons: a month over, with confirmed coverage and no difference to classify.
const usable = series => series.filter(s => s.coverage.status === 'confirmed')
// The last n months that are over (calendar order), only if all of them are usable: never a gap filled by inference.
const lastConfirmed = (series, n) => { const over = series.filter(s => s.complete).slice(-n); return over.length === n && over.every(s => s.coverage.status === 'confirmed') ? over : null }
export function trends(all, today, opts = {}) {
  const series = monthly(all, today, 36, opts)
  const last12 = usable(series.filter(s => s.complete).slice(-12))
  const average = last12.length >= THRESHOLDS.averageMonths ? divRound(sum(last12.map(s => s.expenses)), BigInt(last12.length)) : null
  const lastOver = series.filter(s => s.complete).at(-1) ?? null
  const lastFull = lastOver?.coverage.status === 'confirmed' ? lastOver : null
  const sameLastYear = lastFull ? series.find(s => s.month === addMonths(lastFull.month, -12) && s.coverage.status === 'confirmed') ?? null : null
  // Categories growing or declining: the last 3 complete months against the 3 before them, all six confirmed.
  const moving = []
  const six = lastConfirmed(series, THRESHOLDS.trendMonths)
  if (six) {
    const recent = six.slice(-3), before = six.slice(0, 3)
    const groups = new Set([...recent, ...before].flatMap(s => [...s.byGroup.keys()]))
    for (const id of [...groups].sort()) {
      const a = divRound(sum(recent.map(s => s.byGroup.get(id) ?? 0n)), 3n), b = divRound(sum(before.map(s => s.byGroup.get(id) ?? 0n)), 3n)
      const bp = changeBp(a, b)
      if (bp !== null && Math.abs(bp) >= THRESHOLDS.trendChangeBp && abs(a - b) >= THRESHOLDS.trendMinMinor)
        moving.push({ id, recent: a, before: b, delta: a - b, bp, direction: a > b ? 'up' : 'down', months: { recent: recent.map(s => s.month), before: before.map(s => s.month) } })
    }
    moving.sort((x, y) => (abs(y.delta) > abs(x.delta) ? 1 : -1))
  }
  // Seasonality: with two complete years, the calendar months that are ≥ 20 % above the two-year monthly average.
  let seasonal = null
  const two = lastConfirmed(series, THRESHOLDS.seasonalMonths)
  if (two) {
    const avg = divRound(sum(two.map(s => s.expenses)), 24n)
    const byCalendar = new Map()
    for (const s of two) byCalendar.set(s.month.slice(5), [...(byCalendar.get(s.month.slice(5)) ?? []), s.expenses])
    seasonal = [...byCalendar].map(([m, v]) => ({ month: m, average: divRound(sum(v), BigInt(v.length)), years: v.length }))
      .filter(x => x.years === 2 && changeBp(x.average, avg) >= THRESHOLDS.trendChangeBp).map(x => ({ ...x, bp: changeBp(x.average, avg) }))
  }
  return { series: series.slice(-12), average, averageMonths: last12.length, lastFull,
    homogeneous: lastFull && sameLastYear ? { month: lastFull.month, now: lastFull.expenses, lastYear: sameLastYear.expenses,
      delta: lastFull.expenses - sameLastYear.expenses, bp: changeBp(lastFull.expenses, sameLastYear.expenses) } : null,
    moving, seasonal }
}

// ---------- 2.3 Anomalies ----------
// Each: stable key (for «Ignora»), observed value, historical reference, reason, the movements to verify. A statistical
// signal, never a fraud verdict.
export function anomalies(all, today, { dismissed = new Set(), within: days90 = THRESHOLDS.signalDays, from = null, to = null, coverage = undefined } = {}) {
  const out = []
  // Candidates: the last 90 days by default, or the dates [from, to] (a month in the review). Each is compared with
  // its own history only: indexed by category group and date (no scan of the whole book per candidate).
  const since = from ?? new Date(Date.parse(today + 'T00:00:00Z') - days90 * 86400000).toISOString().slice(0, 10)
  const until = to ?? today
  const inWindow = date => date >= since && date <= until
  const purchases = all.filter(l => l.class === 'expense' && l.purchase).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1)
  const byGroup = new Map()
  for (const l of purchases) byGroup.set(l.groupId, [...(byGroup.get(l.groupId) ?? []), l])
  const lower = (list, date) => { let lo = 0, hi = list.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].date < date) lo = mid + 1; else hi = mid } return lo }
  // (a) unusually high expense in its category
  for (const l of purchases) {
    if (!inWindow(l.date)) continue
    const yearBefore = new Date(Date.parse(l.date + 'T00:00:00Z') - 365 * 86400000).toISOString().slice(0, 10)
    const group = byGroup.get(l.groupId)
    const prior = group.slice(lower(group, yearBefore), lower(group, l.date)).map(x => x.minor)
    if (prior.length < THRESHOLDS.anomalyHistory) continue
    const ref = median(prior)
    if (l.minor >= THRESHOLDS.anomalyMinMinor && l.minor >= ref * THRESHOLDS.anomalyFactor)
      out.push({ key: `high:${l.id}:${l.categoryId}`, type: 'high', date: l.date, groupId: l.groupId, merchant: l.merchant, observed: l.minor, reference: ref,
        reason: `Importo pari ad almeno ${THRESHOLDS.anomalyFactor} volte la mediana della categoria negli ultimi 12 mesi (${prior.length} acquisti).`, movementIds: [l.id] })
  }
  // (b) recurring increase at the same merchant (≥ 3 payments, last ≥ 5 % above the median of the previous ones)
  const byMerchant = new Map()
  for (const l of purchases) if (l.merchant) byMerchant.set(l.merchant, [...(byMerchant.get(l.merchant) ?? []), l])
  for (const [merchant, list] of byMerchant) {
    if (list.length < 3) continue
    const last = list.at(-1)
    if (!inWindow(last.date) || out.some(o => o.movementIds[0] === last.id)) continue // one signal per payment
    const prior = list.slice(-4, -1).map(x => x.minor)
    const ref = median(prior)
    const regular = prior.every(x => abs(x - ref) * 10000n <= ref * BigInt(THRESHOLDS.stableBp)) // the earlier payments were stable
    const bp = changeBp(last.minor, ref)
    if (regular && bp !== null && bp >= THRESHOLDS.increaseBp)
      out.push({ key: `increase:${merchant}:${last.id}`, type: 'increase', date: last.date, groupId: last.groupId, merchant, observed: last.minor, reference: ref, bp,
        reason: `Pagamento periodico aumentato rispetto ai ${prior.length} precedenti, stabili.`, movementIds: [last.id, ...list.slice(-4, -1).map(x => x.id)] })
  }
  // (c) significant category variation in the last complete month
  const series = usable(monthly(all, today, 13, { coverage }))
  if (series.length > THRESHOLDS.averageMonths) {
    const last = (from ? series.filter(x => x.month === monthOf(from)).at(-1) : null) ?? series.at(-1)
    const before = series.filter(x => x.month < last.month).slice(-6)
    for (const id of (lastDay(last.month) >= since && last.month + '-01' <= until ? [...last.byGroup.keys()].sort() : [])) {
      const ref = divRound(sum(before.map(s => s.byGroup.get(id) ?? 0n)), BigInt(before.length))
      const now = last.byGroup.get(id)
      const bp = changeBp(now, ref)
      if (bp !== null && bp >= THRESHOLDS.categoryJumpBp && now - ref >= THRESHOLDS.categoryJumpMinMinor)
        out.push({ key: `category:${id}:${last.month}`, type: 'category', date: lastDay(last.month), month: last.month, groupId: id, observed: now, reference: ref, bp,
          reason: `Spesa del mese superiore di oltre il 50 % alla media dei ${before.length} mesi completi precedenti.`,
          movementIds: [...new Set(all.filter(l => l.month === last.month && l.groupId === id).map(l => l.id))] })
    }
  }
  // (d) unusual payment: first payment at a merchant never seen, above the 95th percentile of the earlier payments
  if (purchases.length >= THRESHOLDS.unusualPayments) {
    const seen = new Set()
    for (const [i, l] of purchases.entries()) {
      const first = l.merchant && !seen.has(l.merchant)
      if (l.merchant) seen.add(l.merchant)
      if (!first || !inWindow(l.date) || i < THRESHOLDS.unusualPayments) continue
      const earlier = purchases.slice(0, i).map(x => x.minor).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      const p95 = earlier[Math.floor(earlier.length * THRESHOLDS.unusualPercentile / 100)]
      if (l.minor > p95 && l.minor >= THRESHOLDS.anomalyMinMinor && !out.some(o => o.movementIds[0] === l.id))
        out.push({ key: `unusual:${l.id}`, type: 'unusual', date: l.date, groupId: l.groupId, merchant: l.merchant, observed: l.minor, reference: p95,
          reason: `Primo pagamento a questo esercente, superiore al 95 % dei ${earlier.length} pagamenti precedenti.`, movementIds: [l.id] })
    }
  }
  const hidden = typeof dismissed === 'function' ? dismissed : k => dismissed.has(k)
  return out.filter(a => !hidden(a.key)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.key < b.key ? -1 : 1))
}

// ---------- 2.4 Merchants ----------
export function merchants(all, today) {
  const map = new Map()
  for (const l of all) {
    if (l.class !== 'expense' || !l.merchant) continue
    const m = map.get(l.merchant) ?? { key: l.merchant, total: 0n, purchases: [], categories: new Map(), months: new Map(), ids: new Set() }
    m.total += l.minor
    m.ids.add(l.id)
    m.categories.set(l.groupId, (m.categories.get(l.groupId) ?? 0n) + l.minor)
    m.months.set(l.month, (m.months.get(l.month) ?? 0n) + l.minor)
    if (l.purchase && l.minor > 0n && !m.purchases.some(p => p.id === l.id)) m.purchases.push({ id: l.id, date: l.date, minor: l.minor })
    else if (l.purchase && l.minor > 0n) m.purchases.find(p => p.id === l.id).minor += l.minor
    map.set(l.merchant, m)
  }
  return [...map.values()].map(m => {
    const dates = m.purchases.map(p => p.date).sort()
    const gaps = dates.slice(1).map((d, i) => days(dates[i], d))
    const count = m.purchases.length
    return { key: m.key, total: m.total, count, average: count ? divRound(sum(m.purchases.map(p => p.minor)), BigInt(count)) : null,
      frequencyDays: gaps.length >= 2 ? Number(median(gaps.map(BigInt))) : null, last: dates.at(-1) ?? null,
      months: [...m.months].sort(), categories: [...m.categories].sort((a, b) => (b[1] > a[1] ? 1 : -1)).map(([id, minor]) => ({ id, minor })), movementIds: [...m.ids] }
  }).sort((a, b) => (b.total > a.total ? 1 : b.total < a.total ? -1 : a.key < b.key ? -1 : 1))
}

// ---------- 2.5 Patterns (only what passes its threshold is returned) ----------
const WEEKDAYS = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato']
export function patterns(all, today, opts = {}) {
  const c = covOf(all, today, opts)
  // Only confirmed days: a habit is never read from days whose movements may be missing.
  const purchases = all.filter(l => l.class === 'expense' && l.purchase && l.minor > 0n && c.isConfirmed(l.date))
  const start = dataStart(all.filter(l => c.isConfirmed(l.date))) ?? c.declaration?.since ?? null
  const weeks = start ? Math.floor(c.range(start, today).confirmedDays / 7) : 0
  const out = { sufficient: purchases.length >= THRESHOLDS.patternExpenses && weeks >= THRESHOLDS.patternWeeks, weeks, purchases: purchases.length }
  if (!out.sufficient) return out
  const byDay = Array.from({ length: 7 }, () => ({ minor: 0n, count: 0 }))
  for (const l of purchases) { byDay[l.weekday].minor += l.minor; byDay[l.weekday].count++ }
  out.weekdays = byDay.map((d, i) => ({ day: WEEKDAYS[i], minor: d.minor, count: d.count, perWeek: divRound(d.minor, BigInt(weeks)) }))
  const weekend = byDay[0].minor + byDay[6].minor, weekday = sum(byDay.slice(1, 6).map(d => d.minor))
  out.weekendPerDay = divRound(weekend, BigInt(weeks * 2))
  out.weekdayPerDay = divRound(weekday, BigInt(weeks * 5))
  out.weekendBp = changeBp(out.weekendPerDay, out.weekdayPerDay)
  out.perWeek = Math.round(purchases.length / weeks * 10) / 10
  // Small repeated purchases: ≤ 10 €, ≥ 4 a month at one merchant over the last 3 complete months.
  const months = (lastConfirmed(monthly(all, today, 4, opts), 3) ?? []).map(s => s.month)
  out.small = []
  if (months.length === 3) {
    const byMerchant = new Map()
    for (const l of purchases) if (l.merchant && l.minor <= THRESHOLDS.smallMinor && months.includes(l.month))
      byMerchant.set(l.merchant, [...(byMerchant.get(l.merchant) ?? []), l])
    for (const [merchant, list] of byMerchant) if (list.length >= THRESHOLDS.smallPerMonth * 3)
      out.small.push({ merchant, count: list.length, perMonth: Math.round(list.length / 3 * 10) / 10, monthly: divRound(sum(list.map(l => l.minor)), 3n), months, movementIds: list.map(l => l.id) })
    out.small.sort((a, b) => (b.monthly > a.monthly ? 1 : -1))
  }
  // Periods of higher spending: thirds of the month (days 1–10, 11–20, 21–end), share of the total.
  const thirds = [0n, 0n, 0n]
  for (const l of purchases) thirds[Math.min(2, Math.floor((Number(l.date.slice(8)) - 1) / 10))] += l.minor
  const total = sum(thirds)
  out.thirds = thirds.map((minor, i) => ({ label: ['1–10', '11–20', '21–fine'][i], minor, shareBp: Number(divRound(minor * 10000n, total)) }))
  // Recurring categories: present in every one of the last 3 complete months.
  out.recurringGroups = months.length === 3 ? [...new Set(purchases.filter(l => l.month === months[0]).map(l => l.groupId))]
    .filter(id => months.every(m => purchases.some(l => l.month === m && l.groupId === id))).sort() : []
  return out
}

// ---------- 2.7 Structure ----------
export function structure(all, p) {
  const nature = { fixed: 0n, variable: 0n, unclassified: 0n }, need = { essential: 0n, discretionary: 0n, unclassified: 0n }
  let suggested = 0
  for (const l of all) {
    if (l.class !== 'expense' || !within(l, p)) continue
    nature[l.nature ?? 'unclassified'] += l.minor
    need[l.need ?? 'unclassified'] += l.minor
    if (l.structureOrigin === 'suggested') suggested++
  }
  return { nature, need, suggestedLines: suggested }
}

// ---------- 2.6 Lifestyle inflation ----------
// Excludes transfers, technical corrections and patrimonial operations by construction (lines hold only income and
// expense categories). Describes changes; never attributes intentions or causes.
export function lifestyle(all, today, opts = {}) {
  const series = monthly(all, today, 24, opts)
  const full = lastConfirmed(series, THRESHOLDS.lifestyleMonths)
  if (!full) return { sufficient: false, months: usable(series.filter(s => s.complete).slice(-THRESHOLDS.lifestyleMonths)).length, required: THRESHOLDS.lifestyleMonths }
  const recent = full.slice(-6), before = full.slice(-12, -6)
  const avg = (list, f) => divRound(sum(list.map(f)), BigInt(list.length))
  const discretionary = s => sum(all.filter(l => l.month === s.month && l.class === 'expense' && l.need === 'discretionary' && l.needConfirmed).map(l => l.minor))
  const classified = recent.concat(before).every(s => all.filter(l => l.month === s.month && l.class === 'expense').every(l => l.need !== null && l.needConfirmed))
  const row = (now, then) => ({ recent: now, before: then, delta: now !== null && then !== null ? now - then : null, bp: changeBp(now, then) })
  const income = row(avg(recent, s => s.income), avg(before, s => s.income))
  const expenses = row(avg(recent, s => s.expenses), avg(before, s => s.expenses))
  const rate = list => { const i = sum(list.map(s => s.income)); return i > 0n ? Number(divRound((i - sum(list.map(s => s.expenses))) * 10000n, i)) : null }
  // Category changes: structural when ≥ 5 of the last 6 months are above the earlier average, recurring 2–4, occasional 1.
  const groups = [...new Set(full.slice(-12).flatMap(s => [...s.byGroup.keys()]))].sort()
  const categories = []
  for (const id of groups) {
    const ref = avg(before, s => s.byGroup.get(id) ?? 0n)
    const above = recent.filter(s => (s.byGroup.get(id) ?? 0n) > ref + ref * BigInt(THRESHOLDS.aboveBp) / 10000n).length
    const now = avg(recent, s => s.byGroup.get(id) ?? 0n)
    if (above === 0 || now - ref < THRESHOLDS.trendMinMinor) continue
    categories.push({ id, recent: now, before: ref, delta: now - ref, monthsAbove: above, kind: above >= THRESHOLDS.structuralMonths ? 'structural' : above >= THRESHOLDS.recurringMonths ? 'recurring' : 'occasional' })
  }
  categories.sort((a, b) => (b.delta > a.delta ? 1 : -1))
  return { sufficient: true, months: { recent: recent.map(s => s.month), before: before.map(s => s.month) }, income, expenses,
    discretionary: classified ? row(avg(recent, discretionary), avg(before, discretionary)) : null,
    rateBp: { recent: rate(recent), before: rate(before) }, categories }
}

// ---------- 2.8 Savings opportunities (hypotheses, never promises; nothing is written) ----------
export function opportunities(all, today, { subscriptions = [], dismissed = new Set(), reductionBp = 2000, coverage = undefined } = {}) {
  const opts = { coverage }
  const out = []
  const pct = BigInt(reductionBp)
  for (const s of subscriptions) {
    const inc = s.increases?.at(-1)
    if (s.state !== 'active' || !inc) continue
    const monthly = s.monthly
    out.push({ key: `subscription:${s.id}`, type: 'subscription', label: s.label, evidence: `Importo passato da ${eur(inc.from)} a ${eur(inc.to)} il ${itDate(inc.date)}.`,
      reason: 'Abbonamento aumentato: verificare se il piano è ancora quello desiderato.', monthly, annual: monthly * 12n,
      assumption: 'Ipotesi: rinuncia all’abbonamento, al costo mensile attuale.', movementIds: [] })
  }
  const p = patterns(all, today, opts)
  for (const s of p.small ?? []) {
    const monthly = divRound(s.monthly * pct, 10000n)
    out.push({ key: `small:${s.merchant}`, type: 'small', label: s.merchant, evidence: `${s.count} acquisti fino a 10,00 € in 3 mesi (${s.perMonth} al mese).`,
      reason: 'Piccole spese frequenti allo stesso esercente.', monthly, annual: monthly * 12n, base: s.monthly, reductionBp,
      assumption: `Ipotesi: riduzione del ${reductionBp / 100} % della spesa media mensile (${eur(s.monthly)}).`, movementIds: s.movementIds })
  }
  const t = trends(all, today, opts)
  for (const m of t.moving.filter(x => x.direction === 'up')) {
    const monthly = divRound(m.delta * pct, 10000n)
    out.push({ key: `growing:${m.id}`, type: 'growing', label: m.id, evidence: `Media degli ultimi 3 mesi ${eur(m.recent)} contro ${eur(m.before)} dei 3 precedenti.`,
      reason: 'Categoria in crescita.', monthly, annual: monthly * 12n, base: m.delta, reductionBp,
      assumption: `Ipotesi: riduzione del ${reductionBp / 100} % dell’aumento mensile osservato.`, movementIds: [] })
  }
  const full = lastConfirmed(monthly(all, today, 4, opts), 3) ?? []
  if (full.length === 3) {
    const disc = new Map()
    for (const l of all) if (l.class === 'expense' && l.need === 'discretionary' && l.needConfirmed && full.some(s => s.month === l.month)) disc.set(l.groupId, (disc.get(l.groupId) ?? 0n) + l.minor)
    for (const [id, total] of disc) {
      if (!full.every(s => all.some(l => l.month === s.month && l.groupId === id && l.need === 'discretionary' && l.needConfirmed))) continue
      const base = divRound(total, 3n), monthly = divRound(base * pct, 10000n)
      if (monthly < THRESHOLDS.opportunityMinMinor) continue
      out.push({ key: `discretionary:${id}`, type: 'discretionary', label: id, evidence: `Spesa discrezionale presente in ciascuno degli ultimi 3 mesi, media ${eur(base)}.`,
        reason: 'Spesa discrezionale ricorrente.', monthly, annual: monthly * 12n, base, reductionBp,
        assumption: `Ipotesi: riduzione del ${reductionBp / 100} % della media mensile.`, movementIds: [] })
    }
  }
  return out.filter(o => !dismissed.has(o.key))
}
// Editable simulation: the same evidence with another reduction; returns figures only.
export const simulate = (base, reductionBp) => { const monthly = divRound(base * BigInt(reductionBp), 10000n); return { monthly, annual: monthly * 12n } }

// ---------- 2.9 Annual projection ----------
// actual (consuntivo) = recorded expenses of the year until today; forecast = confirmed recurrences still due this year
// + the historical monthly average of the spending NOT covered by a recurrence, for the remaining months; scenario =
// forecast with an explicit hypothesis. Rounded to 10 € (never artificially precise); N/D with too little history.
export function projection(all, today, { recurring = [], coveredMerchants = new Set(), coveredIds = new Set(), scenarioBp = 0, coverage = undefined } = {}) {
  const c = covOf(all, today, { coverage })
  const year = today.slice(0, 4)
  const actual = sum(all.filter(l => l.class === 'expense' && l.date.slice(0, 4) === year && l.date <= today).map(l => l.minor))
  const full = usable(monthly(all, today, 13, { coverage }).filter(s => s.complete)) // confirmed months among the last 12 over
  // The actual figure of the year counts only if every day from 1 January is covered; otherwise it is observed only.
  const ytd = c.range(year + '-01-01', today)
  const recurrent = sum(recurring.filter(i => i.date > today && i.date.slice(0, 4) === year && i.sign < 0n).map(i => i.amount))
  const thisMonthLeft = days(today, lastDay(monthOf(today))) / (days(monthOf(today) + '-01', lastDay(monthOf(today))) + 1)
  const remainingMonths = 12 - Number(today.slice(5, 7)) + thisMonthLeft
  if (!ytd.complete) return { year, actual, actualComplete: false, recurrent, sufficient: false, reason: 'coverage', coverage: ytd, months: full.length, required: THRESHOLDS.projectionMonths }
  if (full.length < THRESHOLDS.projectionMonths) return { year, actual, actualComplete: true, recurrent, sufficient: false, reason: 'history', months: full.length, required: THRESHOLDS.projectionMonths }
  // Variable part: average monthly spending of the complete months excluding recurrence-covered lines (no double count).
  const variable = divRound(sum(full.map(s => sum(all.filter(l => l.month === s.month && l.class === 'expense' && !coveredIds.has(l.rootId) &&
    !(l.merchant && coveredMerchants.has(l.merchant))).map(l => l.minor)))), BigInt(full.length))
  const estimate = BigInt(Math.round(Number(variable) * remainingMonths))
  const round10 = x => divRound(x, 1000n) * 1000n
  const forecast = round10(actual + recurrent + estimate)
  const scenario = scenarioBp ? round10(actual + recurrent + estimate - divRound(estimate * BigInt(scenarioBp), 10000n)) : null
  return { year, actual, actualComplete: true, recurrent, variableMonthly: variable, remainingMonths: Math.round(remainingMonths * 10) / 10, forecast, scenario, scenarioBp, sufficient: true, months: full.length }
}

// ---------- 2.10 Monthly review ----------
export function review(all, month, today, { subscriptions = [], dismissedAnomalies = new Set(), dismissedOpportunities = new Set(), overdue = [], closedThrough = null, coverage = undefined } = {}) {
  const ov = overview(all, { kind: 'month', value: month }, today, { coverage })
  const flagged = anomalies(all, today, { dismissed: dismissedAnomalies, from: month + '-01', to: lastDay(month), coverage }).filter(a => monthOf(a.date) === month)
  const variations = ov.previousTotals ? [...new Set([...ov.byGroup.keys(), ...ov.previousTotals.byGroup.keys()])].map(id => {
    const now = ov.byGroup.get(id) ?? 0n, before = ov.previousTotals.byGroup.get(id) ?? 0n
    return { id, now, before, delta: now - before, bp: changeBp(now, before) }
  }).filter(v => abs(v.delta) >= THRESHOLDS.categoryJumpMinMinor).sort((a, b) => (abs(b.delta) > abs(a.delta) ? 1 : -1)).slice(0, 5) : []
  const subs = subscriptions.filter(s => s.state === 'active')
  return { month, status: closedThrough && month <= closedThrough ? 'closed' : ov.period.complete ? 'concluded' : 'current',
    overview: ov, variations, subscriptions: { count: subs.length, monthly: sum(subs.map(s => s.monthly)),
      increases: subs.filter(s => s.increases?.some(i => monthOf(i.date) === month)) },
    anomalies: flagged, opportunities: opportunities(all, today, { subscriptions, coverage }).filter(o => !(typeof dismissedOpportunities === 'function' ? dismissedOpportunities(o.key) : dismissedOpportunities.has(o.key))).slice(0, 3),
    toVerify: overdue.filter(o => monthOf(o.date) <= month) }
}

// ---------- Suggested structure (D74: editable, explained, never imposed) ----------
// Suggestions for the approved default categories; a custom category (P03-T2) is suggested from its parent category
// or, at the top level, from the icon the person chose for it. Precedence: the person's choice on the single movement,
// then on the category, then on its parent; only then a suggestion. Discretionary analyses (lifestyle, opportunities)
// read confirmed choices only (needConfirmed), never suggestions.
export const STRUCTURE_SUGGESTIONS = Object.freeze({
  groceries: { nature: 'variable', need: 'essential' }, health: { nature: 'variable', need: 'essential' },
  transport: { nature: 'variable', need: 'essential' }, fuel: { nature: 'variable', need: 'essential' },
  restaurants: { nature: 'variable', need: 'discretionary' }, leisure: { nature: 'variable', need: 'discretionary' },
  shopping: { nature: 'variable', need: 'discretionary' }, subscriptions: { nature: 'fixed', need: null }, fees: { nature: 'variable', need: null }
})
// Icons a custom category may carry (CATEGORY_ICONS) that speak of a kind of spending; the others suggest nothing.
export const ICON_SUGGESTIONS = Object.freeze({
  groceries: 'groceries', health: 'health', transport: 'transport', fuel: 'fuel', restaurants: 'restaurants', leisure: 'leisure',
  shopping: 'shopping', subscriptions: 'subscriptions', bed: 'health', percent: 'fees'
})
export function structureResolver(records, parentOf = () => undefined, { iconOf = () => undefined, labelOf = id => id } = {}) {
  const byCategory = new Map(), byMovement = new Map()
  for (const r of records) if (r.kind === 'structure' && r.state === 'active') (r.value.scope === 'category' ? byCategory : byMovement).set(r.key, r.value)
  const suggestion = categoryId => {
    const own = STRUCTURE_SUGGESTIONS[categoryId]
    if (own) return { ...own, reason: 'Suggerita per la categoria predefinita' }
    const parent = parentOf(categoryId)
    if (parent) {
      const fromParent = byCategory.get(parent)
      if (fromParent) return { nature: fromParent.nature, need: fromParent.need, reason: `Suggerita dalla scelta sulla categoria «${labelOf(parent)}»` }
      if (STRUCTURE_SUGGESTIONS[parent]) return { ...STRUCTURE_SUGGESTIONS[parent], reason: `Suggerita dalla categoria «${labelOf(parent)}»` }
    }
    const icon = ICON_SUGGESTIONS[iconOf(categoryId)] ?? (parent ? ICON_SUGGESTIONS[iconOf(parent)] : undefined)
    if (icon && STRUCTURE_SUGGESTIONS[icon]) return { ...STRUCTURE_SUGGESTIONS[icon], reason: 'Suggerita dall’icona scelta per la categoria' }
    return null
  }
  const resolve = (movement, categoryId) => {
    const own = byMovement.get(movement.id)
    if (own) return { nature: own.nature, need: own.need, origin: 'movement', reason: 'Scelta su questo movimento' }
    const cat = byCategory.get(categoryId)
    if (cat) return { nature: cat.nature, need: cat.need, origin: 'category', reason: 'Scelta sulla categoria' }
    const s = suggestion(categoryId)
    return s ? { nature: s.nature, need: s.need, origin: 'suggested', reason: s.reason } : { nature: null, need: null, origin: 'none', reason: 'Non classificata' }
  }
  resolve.suggestion = suggestion
  return resolve
}
