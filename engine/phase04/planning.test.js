// Phase 04 · the planning formulas against results computed independently: hand-worked numeric examples (the expected
// figures are written here, not computed by the code under test) and a brute-force model of the daily amount (search
// over cents, day by day), compared on generated cases. Synthetic data only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { autonomy, budgetStatus, budgetSuggestion, goalProgress, horizons, planningSnapshot, safeToSpend, simulate, P04_THRESHOLDS } from './planning.js'
import { cardDebits, debitFor, lastClosing, termsAt } from './cards.js'
import { reserveLedger, useEffect } from './reserves.js'

const E = v => BigInt(Math.round(v * 100)) // euros → cents (test notation)
const due = (key, date, euros, extra = {}) => ({ key, date, amount: E(euros), kind: 'due', estimated: false, ...extra })

test('Safe to Spend · mandate examples: overdraft netted, one-day horizon, today = end of the horizon', () => {
  // 2.000 € on one account, another overdrawn by 500 €: L = 1.500 (liquidity.js); no commitment.
  const s = safeToSpend({ today: '2026-12-31', end: '2026-12-31', L: E(1500) })
  assert.deepEqual([s.free, s.daily, s.days, s.status], [E(1500), E(1500), 1, 'ok'])
  assert.deepEqual(horizons('2026-12-31').map(h => h.end), ['2026-12-31', null, '2027-01-29'])
  const one = safeToSpend({ today: '2026-12-30', end: '2026-12-31', L: E(1000), items: [due('a', '2026-12-31', 400)] })
  assert.deepEqual([one.free, one.daily, one.days], [E(600), E(300), 2]) // min(1000/1, 600/2) = 300
})

test('Safe to Spend · design example (18 dic): composition, destined reserve counted once, card debt at its date', () => {
  const items = [due('enel', '2026-12-20', 78.40), due('netflix', '2026-12-22', 12.99), due('rent', '2026-12-27', 850), due('ins', '2026-12-28', 108.61),
    { key: 'card:credit', date: '2027-01-15', amount: E(380), kind: 'card', estimated: false }]
  const reserves = [{ id: 'em', accumulated: E(900), dueKey: null }, { id: 'trip', accumulated: E(450), dueKey: null }, { id: 'annual', accumulated: E(150), dueKey: 'ins' }]
  const s = safeToSpend({ today: '2026-12-18', end: '2026-12-31', L: E(3840), items, reserves })
  assert.equal(s.commitments, E(1050))
  assert.equal(s.cards, E(380))
  assert.equal(s.reserved, E(1391.39))        // 900 + 450 + (150 − 108,61)
  assert.equal(s.coveredByItems, E(108.61))
  assert.equal(s.free, E(1018.61))            // 3.840 − 380 − 1.050 − 1.391,39
  assert.equal(s.daily, E(72.75))             // ⌊101.861 / 14⌋ cents
  assert.equal(s.days, 14)
  assert.equal(s.reliability, 'confirmed')
})

test('Safe to Spend · deficits: already present, intermediate (before the end), estimated or unknown data', () => {
  const current = safeToSpend({ today: '2026-12-10', end: '2026-12-31', L: E(-100) })
  assert.deepEqual([current.status, current.deficit.amount, current.daily], ['current', E(100), 0n])
  const mid = safeToSpend({ today: '2026-12-10', end: '2026-12-31', L: E(1000), items: [due('rent', '2026-12-15', 1200)] })
  assert.deepEqual([mid.status, mid.deficit.date, mid.deficit.amount, mid.daily], ['future', '2026-12-15', E(200), 0n])
  // The tightest day is before a large commitment, not the end: 600 € must last until rent on day 5 of 5 days.
  const tight = safeToSpend({ today: '2026-12-01', end: '2026-12-31', L: E(2100), items: [due('rent', '2026-12-05', 1500)] })
  assert.equal(tight.daily, E(19.35))         // min(2100/k for k<5, 600/5=120, …, 600/31=19,35)
  assert.equal(safeToSpend({ today: '2026-12-01', end: '2026-12-31', L: null }).status, 'unknown')
  const est = safeToSpend({ today: '2026-12-01', end: '2026-12-31', L: E(100), complete: false, items: [{ key: 'card:x', date: null, amount: E(10), kind: 'card' }] })
  assert.deepEqual([est.reliability, est.reasons], ['estimated', ['account', 'card-date']])
  // An overdue due (date before today) and an unknown card date count today.
  const od = safeToSpend({ today: '2026-12-10', end: '2026-12-10', L: E(100), items: [due('old', '2026-11-30', 30)] })
  assert.equal(od.free, E(70))
})

// Independent model: the largest d (cents) with L − C(t) − R − d·n(t) ≥ 0 for every day, found by binary search.
function model({ today, end, L, items, reserves }) {
  const day = d => Math.round((Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))) / 864e5)
  const H = day(end)
  const pos = i => i.date === null || day(i.date) < 0 ? 0 : i.kind === 'card' && day(i.date) > H ? H : day(i.date)
  const inside = items.filter(i => pos(i) <= H)
  // D99 · P04-I02: the reserves destined to one item cover it TOGETHER up to its amount; the rest stays set aside.
  let R = reserves.reduce((t, r) => t + r.accumulated, 0n)
  for (const it of inside) { const g = reserves.filter(r => r.dueKey === it.key).reduce((t, r) => t + r.accumulated, 0n); R -= g < it.amount ? g : it.amount }
  const F = t => L - inside.filter(i => pos(i) <= t).reduce((s, i) => s + i.amount, 0n) - R
  const ok = d => { for (let t = 0; t <= H; t++) if (F(t) - d * BigInt(t + 1) < 0n) return false; return true }
  if (!ok(0n)) return { free: F(H), daily: 0n }
  let lo = 0n, hi = (L > 0n ? L : 0n) + 1n
  while (lo < hi) { const mid = (lo + hi + 1n) / 2n; if (ok(mid)) lo = mid; else hi = mid - 1n }
  return { free: F(H), daily: lo }
}
test('Safe to Spend · generated cases equal the brute-force model (300 cases)', () => {
  let seed = 7
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  for (let c = 0; c < 300; c++) {
    const today = `2026-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`
    const span = Math.floor(rnd() * 35)
    const end = new Date(Date.parse(today) + span * 864e5).toISOString().slice(0, 10)
    const items = Array.from({ length: Math.floor(rnd() * 6) }, (_, k) => ({ key: 'i' + k, kind: rnd() < 0.2 ? 'card' : 'due',
      date: rnd() < 0.1 ? null : new Date(Date.parse(today) + Math.floor(rnd() * 50 - 5) * 864e5).toISOString().slice(0, 10), amount: BigInt(1 + Math.floor(rnd() * 90000)) }))
    const reserves = Array.from({ length: Math.floor(rnd() * 3) }, (_, k) => ({ id: 'r' + k, accumulated: BigInt(Math.floor(rnd() * 50000)), dueKey: rnd() < 0.5 && items.length ? 'i' + Math.floor(rnd() * items.length) : null }))
    const L = BigInt(Math.floor(rnd() * 400000) - 50000)
    const got = safeToSpend({ today, end, L, items, reserves }), want = model({ today, end, L, items, reserves })
    assert.deepEqual([got.free, got.daily], [want.free, want.daily], `case ${c}`)
    assert.ok(got.daily * BigInt(got.days) <= (got.free > 0n ? got.free : 0n), 'no money created: daily × days ≤ free')
    assert.equal(got.path.length, got.days, `case ${c}: one path point per day`)
    assert.equal(got.path.at(-1).minor, got.free - got.daily * BigInt(got.days), `case ${c}: path ends at free − d·n`)
    if (!got.deficit) assert.ok(got.path.every(p => p.minor >= 0n), `case ${c}: spending d a day never goes below zero`)
    else assert.ok(got.path.some(p => p.minor < 0n), `case ${c}: a deficit shows in the path`)
  }
})

test('Smart Budget · no double count (group, subcategory, total), pace, thresholds, reserves, suggestion', () => {
  const parentOf = id => ({ fuel: 'car', parking: 'car' })[id]
  const l = (categoryId, euros, month = '2026-12') => ({ class: 'expense', month, categoryId, minor: E(euros) })
  const lines = [l('fuel', 196.5), l('parking', 20), l('car', 10), l('food', 312.4), l('other', 61.21), { class: 'income', month: '2026-12', categoryId: 'salary', minor: E(2450) }]
  const b = budgetStatus({ month: '2026-12', today: '2026-12-18', lines, parentOf, value: { total: '150000', lines: [{ target: 'car', minor: '25000' }, { target: 'fuel', minor: '22000' }, { target: 'food', minor: '50000' }] },
    fromReserves: new Map([['parking', E(20)]]) })
  assert.equal(b.spent, E(600.11))           // every expense once: 196,50 + 20 + 10 + 312,40 + 61,21
  const car = b.rows.find(r => r.target === 'car'), fuel = b.rows.find(r => r.target === 'fuel')
  assert.deepEqual([car.spent, car.topLevel, fuel.topLevel], [E(226.5), true, false]) // fuel is inside car: a sub-limit
  assert.equal(b.unassigned, E(750))          // 1.500 − (250 + 500), fuel not added again
  assert.equal(b.unbudgetedSpent, E(61.21))
  assert.deepEqual([fuel.state, fuel.shareBp], ['near', 8931])   // 89 % ≥ 80 % (R-02)
  assert.equal(car.fromReserves, E(20))
  // Pace: 18 of 31 days, no recurring dues: expected 250 × 18/31 = 145,16; 226,50 is ahead beyond the 5 % tolerance.
  assert.deepEqual([car.pace.expected, car.pace.state], [E(145.16), 'ahead'])
  const exact = budgetStatus({ month: '2026-12', today: '2026-12-18', lines: [l('food', 400)], value: { total: null, lines: [{ target: 'food', minor: '50000' }] } })
  assert.equal(exact.rows[0].state, 'near')   // 80 % exactly is near
  const s = budgetSuggestion([l('fuel', 214.2, '2026-09'), l('fuel', 196.8, '2026-10'), l('fuel', 231.4, '2026-11')], ['2026-09', '2026-10', '2026-11'], 'fuel')
  assert.deepEqual([s.available, s.median, s.minor], [true, E(214.2), E(215)])
  assert.equal(budgetSuggestion([], ['2026-10', '2026-11'], 'fuel').available, false)
  assert.equal(P04_THRESHOLDS.budgetNearBp, 8000)
})

test('Goals & reserves · progress, needed monthly saving, rhythm, estimate and delay; effects of uses', () => {
  const entry = { def: { kind: 'goal', target: '240000', date: '2027-06-30' }, accumulated: E(450),
    history: [{ date: '2026-09-15', delta: E(0) }, { date: '2026-09-18', delta: E(0) }, { date: '2026-10-01', delta: E(450) }] }
  entry.history = [{ date: '2026-08-10', delta: E(0) }, { date: '2026-09-18', delta: E(0) }, { date: '2026-10-01', delta: E(150) }, { date: '2026-11-01', delta: E(150) }, { date: '2026-12-01', delta: E(150) }]
  const g = goalProgress(entry, '2026-12-18')
  assert.deepEqual([g.missing, g.shareBp, g.monthsLeft, g.needed, g.rhythm, g.estimate, g.delay, g.status],
    [E(1950), 1875, 6, E(325), E(150), '2028-01', 7, 'late'])
  const em = goalProgress({ def: { kind: 'emergency', months: 6 }, accumulated: E(900), history: [{ date: '2026-01-01', delta: E(900) }] }, '2026-12-18', E(1590))
  assert.deepEqual([em.target, em.missing], [E(9540), E(8640)])
  assert.equal(goalProgress({ def: { kind: 'emergency', months: 6 }, accumulated: 0n, history: [] }, '2026-12-18', null).status, 'nd')
  assert.deepEqual(useEffect({ minor: '30000' }, { reversed: false, net: E(250) }), { effective: E(250), status: 'reduced' })
  assert.deepEqual(useEffect({ minor: '30000' }, { reversed: true, net: E(500), replaced: true }), { effective: 0n, status: 'relink' })
  const rows = [{ kind: 'reserve', key: 'a', state: 'active', version: 1, value: {} },
    { kind: 'reserve-move', key: 'm1', value: { op: 'allocate', reserveId: 'a', minor: '10000', date: '2026-12-01' } },
    { kind: 'reserve-use', key: 'e1:a', state: 'active', value: { eventId: 'e1', reserveId: 'a', minor: '8000', date: '2026-12-02' } },
    { kind: 'reserve-move', key: 'm2', value: { op: 'release', reserveId: 'a', minor: '2000', date: '2026-12-03' } }]
  const led = reserveLedger(rows, new Map([['e1', { reversed: false, net: 12000n }]]))
  assert.equal(led.get('a').accumulated, 0n)
  // The expense costs more than covered later? never more than covered. Reserve never negative: a short use instead.
  const short = reserveLedger(rows.slice(0, 3).concat([{ kind: 'reserve-move', key: 'm2', value: { op: 'release', reserveId: 'a', minor: '9000', date: '2026-12-03' } }]), new Map([['e1', { reversed: false, net: 12000n }]]))
  assert.deepEqual([short.get('a').accumulated, short.get('a').uses[0].status, short.get('a').uses[0].short], [0n, 'short', 7000n])
})

test('Emergency fund · months covered in tenths, rounded down (the ring)', () => {
  const entry = m => ({ def: { kind: 'emergency', months: 6 }, accumulated: m, history: [], uses: [] })
  assert.equal(goalProgress(entry(300000n), '2026-12-18', 150000n).coveredTenths, 20)   // 3.000 € / 1.500 € = 2,0 months
  assert.equal(goalProgress(entry(299999n), '2026-12-18', 150000n).coveredTenths, 19)   // never rounded up
  assert.equal(goalProgress(entry(0n), '2026-12-18', 150000n).coveredTenths, 0)
  assert.equal(goalProgress(entry(300000n), '2026-12-18', null).coveredTenths, undefined) // E unknown: N/D, no figure
})
test('Autonomy · independent numeric example, no double subtraction, 10 % exact admitted, zero, negative, insufficient', () => {
  const base = { L: E(10000), cardDebt: E(1000), reservesTotal: E(3000), usableReserves: E(2000), months: ['2026-09', '2026-10', '2026-11'],
    unclassified: E(1000), expenses: E(10000), essential: [E(1500), E(1500), E(1800)], C30: E(1200), C30e: E(900), goalMonths: 6, emergencyAccumulated: E(900) }
  const a = autonomy(base)
  // E = 1.600; W = 10.000 − 1.000 − 3.000 = 6.000 → 3,75 → 3,7; We = 8.000 → 5,0.
  // M30 = 1.200 + (1.600 − 900) = 1.900: rent (essential) is not subtracted twice. After 30 days: 4.100/1.600 = 2,56 → 2,5; 6.100 → 3,8.
  assert.deepEqual([a.E, a.free, a.emergency, a.M30, a.freeAfter30, a.emergencyAfter30, a.capital, a.distance],
    [E(1600), 37, 50, E(1900), 25, 38, E(9600), E(8700)])
  assert.equal(autonomy({ ...base, unclassified: E(1000.01) }).reason, 'classification')
  assert.equal(autonomy({ ...base, essential: [0n, 0n, 0n] }).reason, 'zero')
  assert.equal(autonomy({ ...base, months: ['2026-10', '2026-11'] }).reason, 'months')
  const neg = autonomy({ ...base, L: E(500) })
  assert.deepEqual([neg.status, neg.free, neg.emergency], ['negative', 0, 0])
  assert.equal(autonomy({ ...base, L: null }).reason, 'liquidity')
})

test('Posso permettermelo? · recomputed on the simulated situation, every kind of reserve, nothing shared with the input', () => {
  const ins = due('ins', '2026-12-28', 500, { recurrenceId: 'insurance' })
  const reserve = (id, accumulated, def = {}) => ({ id, state: 'active', accumulated: E(accumulated), history: [{ date: '2026-01-01', delta: E(accumulated) }], def: { kind: 'reserve', usable: false, ...def } })
  const input = (reserves, items = [ins]) => ({ today: '2026-12-18', horizon: 'month', L: E(2000), complete: true, items, reserves, monthConfirmed: true,
    budget: { value: { total: '100000', lines: [{ target: 'shopping', minor: '30000' }] }, lines: [], fromReserves: new Map() } })
  // A reserve of 500 destined to the insurance (fully committed), used for another purchase of 300: its coverage is lost,
  // the insurance stays a commitment. Free money falls by the WHOLE 300, not by x − u = 0.
  const full = simulate(input([reserve('r', 500, { recurrenceId: 'insurance' })]), { amount: E(300), categoryId: 'shopping', reserveId: 'r' })
  assert.deepEqual([full.before.sts.free, full.after.sts.free, full.used], [E(1500), E(1200), E(300)])
  assert.ok(full.after.sts.items.some(i => i.key === 'ins'), 'the insurance remains in the forecast')
  // A free reserve: the purchase is covered, free money unchanged; the reserve falls by 300.
  const free = simulate(input([reserve('r', 500)], []), { amount: E(300), categoryId: 'shopping', reserveId: 'r' })
  assert.deepEqual([free.before.sts.free, free.after.sts.free], [E(1500), E(1500)])
  // Partially committed: 500 destined to a due of 300 (200 free part): after using 300 → 200 left, all needed by the due.
  const part = simulate(input([reserve('r', 500, { recurrenceId: 'insurance' })], [due('ins', '2026-12-28', 300, { recurrenceId: 'insurance' })]), { amount: E(300), reserveId: 'r' })
  assert.deepEqual([part.before.sts.free, part.after.sts.free], [E(1500), E(1400)])
  // Insufficiently covered: 100 for a due of 500; using it all → free money − 100 (the purchase beyond 100 is the gap).
  const thin = simulate(input([reserve('r', 100, { recurrenceId: 'insurance' })]), { amount: E(300), reserveId: 'r' })
  assert.deepEqual([thin.used, thin.before.sts.free, thin.after.sts.free], [E(100), E(1500), E(1200)])
  // Linked to a goal: the goal moves back.
  const goal = simulate(input([reserve('g', 500, { kind: 'goal', target: '100000' })], []), { amount: E(200), categoryId: 'shopping', reserveId: 'g' })
  assert.deepEqual([goal.before.goals[0].accumulated, goal.after.goals[0].accumulated], [E(500), E(300)])
  // Budget: the whole amount counts (D-03), the reserve coverage is said apart.
  assert.deepEqual([free.before.budget.spent, free.after.budget.spent, free.after.budget.fromReserves], [0n, E(300), E(300)])
  // In memory: the input objects are unchanged.
  const inp = input([reserve('r', 500)]); const copy = JSON.stringify(inp, (k, v) => typeof v === 'bigint' ? v.toString() : v)
  simulate(inp, { amount: E(10), reserveId: 'r' })
  assert.equal(JSON.stringify(inp, (k, v) => typeof v === 'bigint' ? v.toString() : v), copy)
  assert.ok(planningSnapshot(inp).sts)
})

test('F-6 · card debits: statement and current cycle, versions, unknown terms, never the debt twice', () => {
  const terms = [{ closingDay: 14, debitDay: 15, since: '2026-01-01' }]
  assert.equal(lastClosing(terms[0], '2026-12-18'), '2026-12-14')
  assert.equal(debitFor(terms[0], '2026-12-14'), '2026-12-15')
  assert.equal(debitFor({ closingDay: 25, debitDay: 10 }, '2026-12-25'), '2027-01-10')
  const d = cardDebits({ id: 'credit', label: 'Carta', funding: 'bank', due: E(380) }, terms, '2026-12-18', () => E(120))
  assert.deepEqual(d.map(x => [x.part, x.date, x.amount]), [['statement', '2026-12-18', E(260)], ['current', '2027-01-15', E(120)]])
  assert.equal(d.reduce((t, x) => t + x.amount, 0n), E(380), 'the two parts sum to the debt, once')
  assert.deepEqual(cardDebits({ id: 'c', due: E(50) }, [], '2026-12-18', () => 0n).map(x => [x.date, x.known]), [[null, false]])
  assert.equal(termsAt([{ closingDay: 1, debitDay: 2, since: '2026-01-01' }, { closingDay: 10, debitDay: 20, since: '2026-06-01' }], '2026-07-01').closingDay, 10)
})
