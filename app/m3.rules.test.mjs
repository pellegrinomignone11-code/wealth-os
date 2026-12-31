// M3 · annual plan, wishes, payment comparison: the rules on hand-made figures, to the cent.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as R from './src/plan/rules.js'

const today = '2026-12-20'
const month = (m, income, expenses, status = 'confirmed') => ({ month: m, complete: m < '2026-12', available: true, coverage: { status }, partial: status !== 'confirmed', income: BigInt(income), expenses: BigInt(expenses), saving: BigInt(income - expenses) })
test('capacità di risparmio: media dei mesi confermati; con meno di 3 è N/D', () => {
  const s = [month('2026-08', 100, 900, 'partial'), month('2026-09', 200000, 150000), month('2026-10', 200000, 170000), month('2026-11', 230000, 160000), month('2026-12', 0, 99999)]
  assert.equal(R.savingCapacity(s).monthly, 50000n); assert.equal(R.savingCapacity(s.slice(0, 3)).available, false)
})
test('anno: mesi più onerosi; confronto solo sui mesi confermati in entrambi', () => {
  const s = [month('2025-09', 100000, 100000), month('2025-10', 100000, 80000, 'partial'), month('2026-09', 110000, 120000), month('2026-10', 100000, 90000), month('2026-11', 100000, 150000)]
  const y = R.yearView(s, '2026')
  assert.deepEqual(y.heaviest.map(x => x.month), ['2026-11', '2026-09', '2026-10']); assert.deepEqual(y.comparison.months, ['09']); assert.equal(y.comparison.expenses.bp, 2000); assert.equal(R.yearView(s, '2025').comparison, null); assert.equal(R.yearView(s, '2025').heaviest, null)
})
test('scadenze dell’anno: pagate, saltate ed entrate escluse; le scadute cadono nel mese in corso', () => {
  const i = (date, amount, over = {}) => ({ date, amount, sign: -1n, status: 'due', ...over })
  const d = R.dueYear([i('2026-11-30', 100n, { status: 'overdue' }), i('2027-01-05', 200n), i('2027-01-06', 1n, { confirmed: true }), i('2027-01-07', 1n, { status: 'skipped' }), i('2027-01-08', 1n, { sign: 1n }), i('2027-12-20', 999n)], today)
  assert.equal(d.length, 12); assert.equal(d[0].minor, 100n); assert.equal(d[1].minor, 200n); assert.equal(d.reduce((t, x) => t + x.minor, 0n), 300n)
})
test('spese rare: quota mensile arrotondata per eccesso, al netto della riserva già destinata; le mensili non entrano', () => {
  const rec = (id, frequency, interval = 1) => ({ id, label: id, state: 'active', schedule: { frequency, interval } }), item = (id, date, amount) => ({ recurrenceId: id, date, amount, sign: -1n, status: 'due' })
  const list = R.provisions([rec('bollo', 'annual'), rec('luce', 'monthly'), rec('rc', 'custom-months', 6)], [item('bollo', '2027-05-31', 20000n), item('luce', '2027-01-01', 5000n), item('rc', '2027-03-10', 30000n)], [{ id: 'r1', def: { recurrenceId: 'rc' }, accumulated: 10000n }], today)
  assert.deepEqual(list.map(p => [p.id, p.monthly, p.missing]), [['rc', 6667n, 20000n], ['bollo', 4000n, 20000n]])
})
test('ripartizione: mai più della capacità; scadenze, poi date, poi priorità; quel che manca è dichiarato', () => {
  const cap = { available: true, monthly: 50000n }, g = (id, date, needed, missing, priority) => ({ id, def: { label: id, date }, needed, missing, priority })
  const p = R.allocationPlan(cap, [{ id: 'rc', label: 'rc', monthly: 10000n, reserveId: null }], [g('tardi', '2028-01-01', 30000n, 90000n), g('presto', '2027-03-01', 20000n, 60000n), g('bassa', null, null, 999999n, 'bassa'), g('alta', null, null, 999999n, 'alta')])
  assert.deepEqual(p.lines.map(l => [l.id, l.minor, l.short]), [['rc', 10000n, 0n], ['presto', 20000n, 0n], ['tardi', 20000n, 10000n]]); assert.equal(p.left, 0n)
  assert.equal(R.allocationPlan({ available: false }, [], []).available, false); assert.ok(R.allocationPlan({ available: true, monthly: -5n }, [], [g('x', null, null, 1n)]).lines.length === 0)
})
test('prima data sostenibile di un desiderio', () => {
  const capacity = { available: true, monthly: 50000n }
  assert.deepEqual([R.wishTiming({ missing: 90000n, capacity, othersNeeded: 20000n, today }).month, R.wishTiming({ missing: 0n, capacity, othersNeeded: 0n, today }).state, R.wishTiming({ missing: 1n, capacity, othersNeeded: 50000n, today }).state, R.wishTiming({ missing: 1n, capacity: { available: false }, othersNeeded: 0n, today }).state], ['2027-03', 'ready', 'never', 'nd'])
})
test('pagamenti: le rate sommano al prezzo, il finanziamento rispetta il piano certificato, la liquidità minima è quella del Radar', () => {
  const items = [{ recurrenceId: 'a', due: '2027-01-10', date: '2027-01-10', amount: 50000n, sign: -1n, status: 'due', confirmed: false }]
  const [now, three, loan] = R.paymentOptions({ price: 100000n, today, three: { fee: 500n }, effective: 120000n, items, loan: { down: 10000n, setup: 2000n, monthlyFee: 100n, months: 12, rate: 6000000n } })
  assert.equal(now.total, 100000n); assert.equal(now.minimum, -30000n); assert.equal(now.deficit.date, '2027-01-10')
  assert.deepEqual(three.rows.map(r => r.minor), [33834n, 33333n, 33333n]); assert.equal(three.total, 100500n); assert.equal(three.last, '2027-02-20'); assert.equal(three.minimum, 120000n - 100500n - 50000n)
  assert.equal(loan.total, 100000n + loan.interest + loan.fees); assert.equal(loan.fees, 3200n); assert.equal(loan.monthly, 7746n + 100n, '900 € a 12 mesi, TAN 6 %'); assert.equal(loan.rows.length, 13); assert.equal(loan.today, 12000n)
  assert.equal(R.paymentOptions({ price: 100n, today, effective: null, items: [], loan: null })[0].minimum, null)
})
