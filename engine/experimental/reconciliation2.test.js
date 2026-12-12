import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { clock, date, send, command } from '../accounts/fixtures.js'
import { seed } from '../accounts/fixtures.js'
import { classifyUnexplained, ensureSuspense, explainDifference, monthMetrics, resolveDifference, SUSPENSE } from './reconciliation2.js'

// Book: bank 100,00 €, salary 1.000,00 € in June. Statement of 1 June says 70,00 € before the salary.
// The workflow takes ctx = { engine, port } and a confirmation bound to the preview the user saw (Codex P1 CAS).
async function book() {
  const port = memoryStore()
  const engine = createEngine(port, { accountsEnabled: true, clock })
  await seed(engine)
  await ensureSuspense(engine)
  return { engine, port }
}
const resolve = async (ctx, { observation: seen, ...rest }) => resolveDifference(ctx, { ...rest, preview: await explainDifference(ctx, seen) })
const observation = (minor = '7000') => ({ accountId: 'bank', date, minor, source: 'Estratto sintetico', kind: 'statement-eod' })
const totals = async ctx => (await ctx.engine.query()).totals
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
  const result = await resolve(e, { key: 'r1', observation: observation(), choice: 'missing-expense', date, categoryId: 'expense' })
  assert.equal(result.decision, 'matched')
  assert.deepEqual(await totals(e), { cash: '7000', assets: '7000', liabilities: '0', netWorth: '7000', expenses: '3000', income: '0' })
  const metrics = await monthMetrics(e, month)
  assert.deepEqual({ ...metrics, differences: undefined }, { month, income: '0', expenses: '3000', quality: 'Registrato', differences: undefined,
    unexplained: '0', complete: true, savingsRate: null, savingsRateNote: 'N/D: nessuna entrata nel mese' })
})

test('C3 unexplained: balance aligned, NOT spending, month flagged incomplete', async () => {
  const e = await book()
  await send(e.engine, command('salary', 'money.record', { movement: { type: 'income', date, minor: '100000', accountId: 'bank', categoryId: 'income' } }))
  const result = await resolve(e, { key: 'r1', observation: observation('107000'), choice: 'unexplained' })
  assert.equal(result.unexplained, '-3000')
  const t = await totals(e)
  assert.equal(t.cash, '107000'); assert.equal(t.netWorth, '107000'); assert.equal(t.expenses, '0'); assert.equal(t.income, '100000')
  const metrics = await monthMetrics(e, month)
  assert.equal(metrics.complete, false)
  assert.equal(metrics.unexplained, '3000')
  // D25: recorded flows stay visible and flagged; the derived savings rate becomes N/D.
  assert.equal(metrics.quality, 'Incompleto')
  assert.equal(metrics.savingsRate, null)
  assert.equal(metrics.savingsRateNote, 'N/D: differenze da classificare nel mese')
})

test('C4 later classification: suspense reversed (D17), expense recorded once, history kept', async () => {
  const e = await book()
  await send(e.engine, command('salary', 'money.record', { movement: { type: 'income', date, minor: '100000', accountId: 'bank', categoryId: 'income' } }))
  const first = await resolve(e, { key: 'r1', observation: observation('107000'), choice: 'unexplained' })
  await classifyUnexplained(e, { key: 'r2', reconciliationId: first.reconciliationId, choice: 'missing-expense', date, categoryId: 'expense', reason: 'Cena dimenticata' })
  const t = await totals(e)
  assert.equal(t.cash, '107000', 'cash moved once')
  assert.equal(t.expenses, '3000')
  const metrics = await monthMetrics(e, month)
  assert.equal(metrics.complete, true)
  assert.equal(metrics.savingsRate, 97)
  const history = (await e.engine.accountHistory(SUSPENSE.id)).map(ev => ev.kind)
  assert.deepEqual(history.sort(), ['adjustment', 'reversal'], 'suspense adjustment and its reversal both stay in the journal')
  const view = await e.engine.accountsView()
  assert.deepEqual(view.reconciliations.map(r => r.decision), ['adjusted', 'reversed', 'matched'])
})

test('C5 partial explanation: the remainder stays unexplained, nothing is invented', async () => {
  const e = await book()
  await resolve(e, { key: 'r1', observation: observation(), choice: 'missing-expense', date, categoryId: 'expense', amount: '2000' })
  const t = await totals(e)
  assert.equal(t.cash, '7000'); assert.equal(t.expenses, '2000')
  assert.equal((await monthMetrics(e, month)).unexplained, '1000')
})

test('C6 guards: wrong direction, amount above difference, movement after the statement, retries', async () => {
  const e = await book()
  await assert.rejects(resolve(e, { key: 'x', observation: observation(), choice: 'missing-income', date, categoryId: 'income' }), { code: 'CHOICE_AGAINST_DIFFERENCE' })
  await assert.rejects(resolve(e, { key: 'x', observation: observation(), choice: 'missing-expense', date, categoryId: 'expense', amount: '3001' }), { code: 'AMOUNT_ABOVE_DIFFERENCE' })
  await assert.rejects(resolve(e, { key: 'x', observation: observation(), choice: 'missing-expense', date: '2026-06-02', categoryId: 'expense' }), { code: 'MOVEMENT_AFTER_STATEMENT' })
  const before = await totals(e)
  assert.deepEqual(before, (await book().then(totals)))
  const shown = await explainDifference(e, observation())
  const first = await resolveDifference(e, { key: 'r1', preview: shown, choice: 'missing-expense', date, categoryId: 'expense' })
  const once = await totals(e)
  // A retry with the same key returns the durable outcome instead of failing (Codex P2 retry).
  const retry = await resolveDifference(e, { key: 'r1', preview: shown, choice: 'missing-expense', date, categoryId: 'expense' })
  assert.deepEqual(retry, first)
  assert.deepEqual(await totals(e), once, 'a retry never records the movement twice')
})

test('C7 opening correction keeps today’s behaviour (equity, no spending)', async () => {
  const e = await book()
  await resolve(e, { key: 'r1', observation: observation(), choice: 'opening' })
  const t = await totals(e)
  assert.equal(t.cash, '7000'); assert.equal(t.expenses, '0')
  assert.equal((await monthMetrics(e, month)).complete, true, 'an explicit opening correction is not an unexplained difference')
})

test('C8 backup round trip keeps the classification', async () => {
  const e = await book()
  await resolve(e, { key: 'r1', observation: observation(), choice: 'unexplained' })
  const raw = await e.engine.exportBackup()
  const p = await e.engine.previewRestore(raw)
  const staged = await e.engine.stageRestore({ raw, bookId: 'copy', expected: p.expected, confirmation: p.confirmation })
  await e.engine.activate('copy', p.expected, staged.checksum)
  assert.equal((await monthMetrics(e, month)).unexplained, '3000')
})
