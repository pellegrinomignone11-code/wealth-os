import test from 'node:test'
import assert from 'node:assert/strict'
import { event, project, targetCapital } from './project.js'
import { compare } from './scenarios.js'
import { snapshot, stress, events, contributions, noIncome } from '../../app/src/p06/demo.js'

const base = { ...snapshot, accounts: [{ id: 'demo', cash: 10000n }], assets: 0n, debt: 0n, reserved: 0n }
const movement = (type, minor, day, extra = {}) => event({ id: type + day, type, minor, date: '2027-01-' + day, account: 'demo', ...extra })

test('P06-F01/S01 · independent monthly cash and equity oracle against the approved demo', () => {
  const opening = project(snapshot, events, 0)
  assert.deepEqual(opening.opening, opening.closing)
  assert.equal(opening.days.length, 0)
  for (const months of [3, 6, 12, 24, 60]) {
    const [normal, adverse] = compare(snapshot, events, [stress], months, { preserve: false })
    const n = BigInt(months)
    const costs = 50000n * BigInt(Math.min(months, 3)) + 20000n * BigInt(Math.min(months, 12))
    assert.equal(normal.closing.cash, 1200000n + n * 30000n)
    assert.equal(normal.closing.debt, 6000000n - n * 40000n)
    assert.equal(normal.closing.pn, 6200000n + n * 100000n)
    assert.equal(normal.closing.bridge, n * 100000n)
    assert.equal(adverse.closing.cash, normal.closing.cash - costs)
    assert.equal(adverse.closing.pn, normal.closing.pn - costs)
    assert.equal(adverse.minimum.free, 1080000n)
    assert.equal(adverse.minimum.date, '2027-03-20')
  }
})

test('P06-F02/F03 · cash, principal and interest; a card is expensed only once', () => {
  const book = { ...base, debt: 100000n }
  const r = project(book, [movement('credit', 10000n, '01'), movement('settlement', 10000n, '02'),
    movement('installment', 42000n, '03', { principal: 25000n, interest: 17000n })], 3)
  assert.deepEqual(r.days.map(d => [d.cash, d.debt, d.pn]), [
    [10000n, 110000n, -100000n], [0n, 100000n, -100000n], [-42000n, 75000n, -117000n],
  ])
})

test('P06-F04/F06/F07 · stable IDs, intermediate deficit, separate account and prudential intra-day order', () => {
  const payments = [movement('expense', 30000n, '02'), movement('income', 50000n, '05')]
  const r = project(base, payments, 3)
  assert.equal(r.first.date, '2027-01-02')
  assert.equal(r.minimum.free, -20000n)
  assert.equal(r.closing.cash, 30000n)
  assert.throws(() => project(base, [payments[0], payments[0]], 3), /DUPLICATE_FORECAST_EVENT/)
  const sameDay = project(base, [movement('income', 50000n, '02'), payments[0], { ...payments[0], id: 'other due', date: '2027-01-03' }], 3)
  assert.equal(sameDay.first.date, '2027-01-02')
  assert.equal(sameDay.days[0].cash, 30000n)
  assert.equal(sameDay.days[1].cash, 0n)
  const ordered = project(base, [{ ...movement('income', 50000n, '02'), order: 0 }, { ...payments[0], order: 1 }], 3)
  assert.equal(ordered.first, null)
  const separate = project({ ...base, accounts: [{ id: 'A', cash: -10000n }, { id: 'B', cash: 30000n }] }, [], 3)
  assert.equal(separate.opening.cash, 20000n)
  assert.equal(separate.firstAccountDeficit.account, 'A')
})

test('P06-F09/Q01 · unknown remains unknown, leap year and inclusive cutoff', () => {
  const unknown = project(base, [movement('expense', null, '02')], 3)
  assert.equal(unknown.closing.cash, null)
  assert.equal(unknown.maximumDeficit, null)
  assert.equal(unknown.partial, true)
  const a = event({ type: 'income', minor: 100n, account: 'demo', id: 'a', date: '2028-04-30' })
  const r = project({ ...base, date: '2028-01-31' }, [a, { ...a, id: 'b', date: '2028-05-01' }], 3)
  assert.deepEqual(r.points.map(p => p.date), ['2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30'])
  assert.equal(r.closing.cash, 10100n)
})

test('P06-S03/S04/Q02 · deterministic comparisons, scope identity, no snapshot mutation', () => {
  const before = structuredClone(snapshot)
  for (let i = 0; i < 100; i++) {
    const [b, s] = compare(snapshot, events, [{ id: 'new', scope: snapshot, edits: [] }], 3)
    assert.deepEqual(b.closing, s.closing)
  }
  assert.deepEqual(snapshot, before)
  for (const key of ['bookId', 'generation', 'revision', 'date']) {
    assert.throws(() => compare(snapshot, events, [{ id: 'new', scope: { ...snapshot, [key]: 'different' } }], 3), /STALE_FORECAST_SCENARIO/)
  }
})

test('P06-G01/G02/G03 · synthetic reserve, first deficit without income and explicit withdrawal rate', () => {
  const goal = project(snapshot, [...events, ...contributions(25000n)], 12)
  assert.deepEqual([goal.closing.cash, goal.closing.pn, goal.closing.reserved, goal.closing.free], [1560000n, 7400000n, 600000n, 960000n])
  assert.equal(goal.days.find(d => d.reserved >= 600000n).date, '2027-12-31')
  const [, income] = compare(snapshot, events, [noIncome], 12)
  assert.equal(income.first.date, '2027-05-08')
  assert.equal(income.first.free, -40000n)
  assert.equal(income.points.slice(1).filter(p => p.date < income.first.date).length, 4)
  assert.equal(project(base, [movement('reserve', 10001n, '02')], 3).covered, false)
  assert.equal(targetCapital(1800000n, null, 1000000n), null)
  assert.deepEqual(targetCapital(1800000n, '0.04', 1000000n), { capital: 45000000n, gap: 44000000n })
  assert.throws(() => targetCapital(1800000n, '0', 1000000n))
})

test('P06-F06/Q01 · seeded daily oracle with mid-period minimum and unmodified reserve', () => {
  for (let seed = 1; seed <= 40; seed++) {
    let x = seed, balance = 10000n, min = 10000n, first = null
    const list = []
    for (let day = 1; day <= 28; day++) {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0
      const signed = BigInt(x % 20001 - 10000)
      const date = String(day).padStart(2, '0')
      list.push(movement(signed < 0n ? 'expense' : 'income', signed < 0n ? -signed : signed, date))
      balance += signed
      if (balance < min) min = balance
      if (balance < 0n && first === null) first = '2027-01-' + date
    }
    const r = project(base, list.reverse(), 3)
    assert.equal(r.closing.cash, balance, 'seed ' + seed)
    assert.equal(r.minimum.free, min, 'seed ' + seed)
    assert.equal(r.first?.date ?? null, first, 'seed ' + seed)
  }
})
