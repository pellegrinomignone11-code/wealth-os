import assert from 'node:assert/strict'
import { test } from 'node:test'
import { duplicateRisk, frequentCategories, repeatLast, suggest } from './quick-entry.js'
import { monthFigures, metric } from './metric-quality.js'

const item = (id, merchant, minor, date, hour, extra = {}) => ({ id, merchant, minor, date, hour,
  weekday: new Date(date + 'T12:00:00Z').getUTCDay(), at: `${date}T${String(hour).padStart(2, '0')}:10:00.000Z`,
  categoryId: 'bar', method: 'debit', ...extra })
const now = { date: '2026-12-11', hour: 8, weekday: 5, at: '2026-12-11T08:05:00.000Z' }
const history = [
  ...['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']
    .map((d, i) => item('c' + i, 'Bar Centrale', i === 3 ? '120' : '150', d, 8)),
  item('g1', 'Esselunga', '6420', '2026-12-06', 18, { categoryId: 'groceries', method: 'credit' }),
  item('g2', 'Esselunga', '5810', '2026-11-29', 18, { categoryId: 'groceries', method: 'credit' }),
  item('f1', 'Q8', '6000', '2026-12-05', 19, { categoryId: 'fuel' }),
  item('old', 'Vecchio bar', '200', '2026-06-01', 8)
]

test('G1 morning: the usual coffee comes first, with its usual amount, method and reasons', () => {
  const [first, second] = suggest(history, now)
  assert.equal(first.merchant, 'Bar Centrale')
  assert.deepEqual(first.prefill, { merchant: 'Bar Centrale', minor: '150', categoryId: 'bar', method: 'debit' })
  assert.deepEqual(first.reasons, ['8 volte negli ultimi 30 giorni', 'di solito verso le 8', 'importo abituale 1,50 €'])
  assert.notEqual(second.merchant, 'Vecchio bar', 'outside the 90-day window')
})

test('G2 evening: groceries outrank coffee at 18', () => {
  assert.equal(suggest(history, { ...now, hour: 18 })[0].merchant, 'Esselunga')
})

test('G3 deterministic: same history, same order; ties broken by name', () => {
  assert.deepEqual(suggest(history, now), suggest([...history].reverse(), now))
  const tie = [item('a', 'B', '100', '2026-12-10', 12), item('b', 'A', '100', '2026-12-10', 12)]
  assert.deepEqual(suggest(tie, { ...now, hour: 12 }).map(s => s.merchant), ['A', 'B'])
})

test('G4 repeat, categories and duplicate guard', () => {
  assert.equal(repeatLast(history).merchant, 'Bar Centrale')
  assert.deepEqual(frequentCategories(history, now).slice(0, 2), ['bar', 'groceries'])
  const draft = { merchant: 'Bar Centrale', minor: '150', method: 'debit' }
  const just = [...history, item('x', 'Bar Centrale', '150', '2026-12-11', 8, { at: '2026-12-11T08:04:00.000Z' })]
  assert.deepEqual(duplicateRisk(just, draft, now), { itemId: 'x', seconds: 60 })
  assert.equal(duplicateRisk(just, { ...draft, minor: '120' }, now), null, 'a different amount is a different purchase')
  assert.equal(duplicateRisk(history, draft, now), null)
})

test('G5 D25 metric quality: gaps are explicit, derived figures become N/D, no percentages of confidence', () => {
  const clean = monthFigures({ income: '250000', expenses: '180000', unexplained: '0', fullMonths: 2 })
  assert.equal(clean.income.quality, 'recorded')
  assert.equal(clean.savingsRate.value, '28.0')
  assert.equal(clean.freedomClock.quality, 'unavailable')
  const gap = monthFigures({ income: '250000', expenses: '180000', unexplained: '1240' })
  assert.equal(gap.expenses.quality, 'incomplete')
  assert.equal(gap.expenses.gap, '1240')
  assert.equal(gap.savingsRate.value, null)
  assert.equal(gap.savingsRate.limitation, 'Differenze da classificare nel mese')
  assert.throws(() => metric({ id: 'x', label: 'x', value: '1', quality: 'unavailable', limitation: 'r' }), { code: 'UNAVAILABLE_WITH_VALUE' })
  assert.throws(() => metric({ id: 'x', label: 'x', value: '1', quality: 'incomplete' }), { code: 'INCOMPLETE_WITHOUT_GAP' })
  assert.throws(() => metric({ id: 'x', label: 'x', value: '1', quality: 'probable' }), { code: 'INVALID_METRIC_QUALITY' })
})

test('G6 recurring: monthly charges are expected with their reason; irregular merchants are not', async () => {
  const { expectedRecurring } = await import('./quick-entry.js')
  const monthly = [item('n1', 'Netflix', '1399', '2026-10-12', 6), item('n2', 'Netflix', '1399', '2026-11-12', 6)]
  const got = expectedRecurring([...monthly, ...history], { ...now, date: '2026-12-01' })
  assert.deepEqual(got.map(g => [g.merchant, g.date, g.minor]), [['Netflix', '2026-12-12', '1399']])
  assert.equal(got[0].reason, 'ogni mese intorno al giorno 12 · 2 volte')
  assert.deepEqual(expectedRecurring(monthly, { ...now, date: '2026-12-13' }), [], 'past expectations are not shown')
})
