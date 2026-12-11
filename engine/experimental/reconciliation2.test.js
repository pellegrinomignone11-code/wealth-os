import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { clock, date, send, command } from '../accounts/fixtures.js'
import { seed } from '../accounts/fixtures.js'
import { classifyUnexplained, ensureSuspense, explainDifference, monthMetrics, resolveDifference, SUSPENSE } from './reconciliation2.js'

// Book: bank 100,00 €, salary 1.000,00 € in June. Statement of 1 June says 70,00 € before the salary.
async function book() {
  const e = createEngine(memoryStore(), { accountsEnabled: true, clock })
  await seed(e)
  await ensureSuspense(e)
  return e
}
const observation = (minor = '7000') => ({ accountId: 'bank', date, minor, source: 'Estratto sintetico', kind: 'statement-eod' })
const totals = async e => (await e.query()).totals
const month = date.slice(0, 7)

test('C1 explanation: options in plain language, ordered by likelihood', async () => {
  const e = await book()
  const view = await explainDifference(e, observation())
  assert.equal(view.delta, '-3000')
  assert.equal(view.direction, 'less-in-bank')
  assert.deepEqual(view.options.map(o => o.choice), ['missing-expense', 'unexplained', 'opening'])
  assert.deepEqual((await explainDifference(e, observation('10000'))).options, [])
})

test('C2 missing expense: counted as spending, account matched, no equity adjustment', async () => {
  const e = await book()
  const result = await resolveDifference(e, { key: 'r1', observation: observation(), choice: 'missing-expense', date, categoryId: 'expense' })
  assert.equal(result.decision, 'matched')
  assert.deepEqual(await totals(e), { cash: '7000', assets: '7000', liabilities: '0', netWorth: '7000', expenses: '3000', income: '0' })
  assert.deepEqual(await monthMetrics(e, month), { month, income: '0', expenses: '3000', unexplained: '0', complete: true,
    savingsRate: null, savingsRateNote: 'N/D: nessuna entrata nel mese' })
})

test('C3 unexplained: balance aligned, NOT spending, month flagged incomplete', async () => {
  const e = await book()
  await send(e, command('salary', 'money.record', { movement: { type: 'income', date, minor: '100000', accountId: 'bank', categoryId: 'income' } }))
  const result = await resolveDifference(e, { key: 'r1', observation: observation('107000'), choice: 'unexplained' })
  assert.equal(result.unexplained, '-3000')
  const t = await totals(e)
  assert.equal(t.cash, '107000'); assert.equal(t.netWorth, '107000'); assert.equal(t.expenses, '0'); assert.equal(t.income, '100000')
  const metrics = await monthMetrics(e, month)
  assert.equal(metrics.complete, false)
  assert.equal(metrics.unexplained, '3000')
  assert.equal(metrics.savingsRateNote, 'Incompleto: differenze da classificare nel mese')
})

test('C4 later classification: suspense reversed (D17), expense recorded once, history kept', async () => {
  const e = await book()
  await send(e, command('salary', 'money.record', { movement: { type: 'income', date, minor: '100000', accountId: 'bank', categoryId: 'income' } }))
  const first = await resolveDifference(e, { key: 'r1', observation: observation('107000'), choice: 'unexplained' })
  await classifyUnexplained(e, { key: 'r2', reconciliationId: first.reconciliationId, observation: observation('107000'),
    choice: 'missing-expense', date, categoryId: 'expense', reason: 'Cena dimenticata' })
  const t = await totals(e)
  assert.equal(t.cash, '107000', 'cash moved once')
  assert.equal(t.expenses, '3000')
  const metrics = await monthMetrics(e, month)
  assert.equal(metrics.complete, true)
  assert.equal(metrics.savingsRate, 97)
  const history = (await e.accountHistory(SUSPENSE.id)).map(ev => ev.kind)
  assert.deepEqual(history.sort(), ['adjustment', 'reversal'], 'suspense adjustment and its reversal both stay in the journal')
  const view = await e.accountsView()
  assert.deepEqual(view.reconciliations.map(r => r.decision), ['adjusted', 'reversed', 'matched'])
})

test('C5 partial explanation: the remainder stays unexplained, nothing is invented', async () => {
  const e = await book()
  await resolveDifference(e, { key: 'r1', observation: observation(), choice: 'missing-expense', date, categoryId: 'expense', amount: '2000' })
  const t = await totals(e)
  assert.equal(t.cash, '7000'); assert.equal(t.expenses, '2000')
  assert.equal((await monthMetrics(e, month)).unexplained, '1000')
})

test('C6 guards: wrong direction, amount above difference, movement after the statement, retries', async () => {
  const e = await book()
  await assert.rejects(resolveDifference(e, { key: 'x', observation: observation(), choice: 'missing-income', date, categoryId: 'income' }), { code: 'CHOICE_AGAINST_DIFFERENCE' })
  await assert.rejects(resolveDifference(e, { key: 'x', observation: observation(), choice: 'missing-expense', date, categoryId: 'expense', amount: '3001' }), { code: 'AMOUNT_ABOVE_DIFFERENCE' })
  await assert.rejects(resolveDifference(e, { key: 'x', observation: observation(), choice: 'missing-expense', date: '2026-06-02', categoryId: 'expense' }), { code: 'MOVEMENT_AFTER_STATEMENT' })
  const before = await totals(e)
  assert.deepEqual(before, (await book().then(totals)))
  await resolveDifference(e, { key: 'r1', observation: observation(), choice: 'missing-expense', date, categoryId: 'expense' })
  const once = await totals(e)
  await resolveDifference(e, { key: 'r1', observation: observation(), choice: 'missing-expense', date, categoryId: 'expense' }).catch(error => {
    assert.equal(error.code, 'NOTHING_TO_RECONCILE')
  })
  assert.deepEqual(await totals(e), once, 'a retry never records the movement twice')
})

test('C7 opening correction keeps today’s behaviour (equity, no spending)', async () => {
  const e = await book()
  await resolveDifference(e, { key: 'r1', observation: observation(), choice: 'opening' })
  const t = await totals(e)
  assert.equal(t.cash, '7000'); assert.equal(t.expenses, '0')
  assert.equal((await monthMetrics(e, month)).complete, true, 'an explicit opening correction is not an unexplained difference')
})

test('C8 backup round trip keeps the classification', async () => {
  const e = await book()
  await resolveDifference(e, { key: 'r1', observation: observation(), choice: 'unexplained' })
  const raw = await e.exportBackup()
  const p = await e.previewRestore(raw)
  const staged = await e.stageRestore({ raw, bookId: 'copy', expected: p.expected, confirmation: p.confirmation })
  await e.activate('copy', p.expected, staged.checksum)
  assert.equal((await monthMetrics(e, month)).unexplained, '3000')
})
