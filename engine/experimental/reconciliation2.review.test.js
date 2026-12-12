// Codex independent review of PR #4 (commit f7ff637). One regression per finding, reviewer numbering.
// D24: the suspense account is technical; differences are individually identifiable; opposite ones never cancel.
// D25: recorded flows show incompleteness; derived figures become N/D.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { clock, command, date, seed, send } from '../accounts/fixtures.js'
import { classifyUnexplained, ensureSuspense, explainDifference, monthMetrics, resolveDifference, suspenseDifferences } from './reconciliation2.js'

async function book() {
  const port = memoryStore()
  const engine = createEngine(port, { accountsEnabled: true, clock })
  await seed(engine) // bank 100,00 €
  await ensureSuspense(engine)
  return { engine, port, ctx: { engine, port } }
}
const observation = (minor = '7000', day = date) => ({ accountId: 'bank', date: day, minor, source: 'Estratto sintetico', kind: 'statement-eod' })
const expense = (id, minor) => command(id, 'money.record', { movement: { type: 'expense', date, minor, accountId: 'bank', categoryId: 'expense' } })
const totals = async engine => (await engine.query()).totals
// Interrupts the workflow after its N-th own write, as a crash or a closed tab would.
function crashAfter(engine, writes) {
  let count = 0
  return { ...engine, dispatch: async (...args) => {
    if (count === writes) throw Object.assign(new Error('INTERRUPTED'), { code: 'INTERRUPTED' })
    count++
    return engine.dispatch(...args)
  } }
}

test('P1 CAS: a concurrent expense between preview and confirmation is never recorded twice', async () => {
  const { engine, ctx } = await book()
  const shown = await explainDifference(ctx, observation())       // user sees: 30 € missing
  await send(engine, expense('other-tab', '3000'))                 // another tab records those 30 €
  await assert.rejects(resolveDifference(ctx, { key: 'r1', preview: shown, choice: 'missing-expense', date, categoryId: 'expense' }),
    { code: 'STALE_CONTEXT' })
  const t = await totals(engine)
  assert.equal(t.cash, '7000')
  assert.equal(t.expenses, '3000', 'spending is 30 €, not 60 €')
})

test('P1 classification: an invalid category or a non-suspense reconciliation is refused before any write', async () => {
  const { engine, ctx } = await book()
  const shown = await explainDifference(ctx, observation())
  const first = await resolveDifference(ctx, { key: 'r1', preview: shown, choice: 'unexplained' })
  const before = { totals: await totals(engine), context: await engine.context() }
  await assert.rejects(classifyUnexplained(ctx, { key: 'r2', reconciliationId: first.reconciliationId, choice: 'missing-expense', date, categoryId: 'ghost' }),
    { code: 'INVALID_CATEGORY' })
  await assert.rejects(classifyUnexplained(ctx, { key: 'r3', reconciliationId: first.reconciliationId, choice: 'missing-expense', date, categoryId: 'income' }),
    { code: 'INVALID_CATEGORY' })
  assert.deepEqual(await totals(engine), before.totals, 'cash stays 70 €: no reversal was committed')
  assert.deepEqual(await engine.context(), before.context)
  // An opening correction against equity is not a suspense difference and cannot be classified as one.
  const other = await book()
  const opening = await resolveDifference(other.ctx, { key: 'o1', preview: await explainDifference(other.ctx, observation()), choice: 'opening' })
  await assert.rejects(classifyUnexplained(other.ctx, { key: 'o2', reconciliationId: opening.reconciliationId, choice: 'missing-expense', date, categoryId: 'expense' }),
    { code: 'NOT_A_SUSPENSE_DIFFERENCE' })
})

test('P1 classification: interrupted after any step, the same call resumes and moves cash exactly once', async () => {
  for (const writes of [1, 2]) {
    const { engine, ctx } = await book()
    const first = await resolveDifference(ctx, { key: 'r1', preview: await explainDifference(ctx, observation()), choice: 'unexplained' })
    const args = { key: 'r2', reconciliationId: first.reconciliationId, choice: 'missing-expense', date, categoryId: 'expense' }
    await assert.rejects(classifyUnexplained({ ...ctx, engine: crashAfter(engine, writes) }, args), { code: 'INTERRUPTED' })
    const resumed = await classifyUnexplained(ctx, args)
    assert.equal(resumed.decision, 'matched', 'after ' + writes)
    const t = await totals(engine)
    assert.equal(t.cash, '7000', 'after ' + writes); assert.equal(t.expenses, '3000', 'after ' + writes)
    assert.deepEqual((await suspenseDifferences(ctx)).map(d => d.reconciliationId), [], 'nothing left to classify')
  }
})

test('P2 retry: interrupted between the expense and the verification, the same call completes the verification', async () => {
  const { engine, ctx } = await book()
  const shown = await explainDifference(ctx, observation())
  for (const [amount, decision] of [[undefined, 'matched'], ['2000', 'adjusted']]) {
    const { engine: e, ctx: c } = amount ? await book() : { engine, ctx }
    const preview = amount ? await explainDifference(c, observation()) : shown
    const args = { key: 'r1', preview, choice: 'missing-expense', date, categoryId: 'expense', amount }
    await assert.rejects(resolveDifference({ ...c, engine: crashAfter(e, 1) }, args), { code: 'INTERRUPTED' })
    const done = await resolveDifference(c, args)
    assert.equal(done.decision, decision)
    assert.equal((await totals(e)).cash, '7000', 'balance verified: ' + decision)
    assert.equal((await e.accountsView()).reconciliations.length, 1, 'exactly one verification')
    assert.deepEqual(await resolveDifference(c, args), done, 'a further retry returns the same outcome')
  }
})

test('P2 retry: a write by someone else during an interrupted workflow stops it instead of reconciling blindly', async () => {
  const { engine, ctx } = await book()
  const args = { key: 'r1', preview: await explainDifference(ctx, observation()), choice: 'missing-expense', date, categoryId: 'expense' }
  await assert.rejects(resolveDifference({ ...ctx, engine: crashAfter(engine, 1) }, args), { code: 'INTERRUPTED' })
  await send(engine, expense('meanwhile', '100'))
  await assert.rejects(resolveDifference(ctx, args), error => error.code === 'RECONCILIATION_INTERRUPTED' &&
    error.completed.includes('r1:movement') && error.pending.includes('r1:reconcile'))
  assert.equal((await engine.accountsView()).reconciliations.length, 0, 'the verification is left to a fresh preview')
})

test('P2 metrics: opposite differences never cancel; each stays identifiable; an unreadable history is an error, not zero', async () => {
  const { engine, port, ctx } = await book()
  await resolveDifference(ctx, { key: 'a', preview: await explainDifference(ctx, observation('7000')), choice: 'unexplained' })
  await resolveDifference(ctx, { key: 'b', preview: await explainDifference(ctx, observation('10000')), choice: 'unexplained' })
  const metrics = await monthMetrics(ctx, date.slice(0, 7))
  assert.equal(metrics.complete, false, '−30 € and +30 € are two open differences, not zero')
  assert.deepEqual(metrics.differences.map(d => [d.reconciliationId, d.delta]), [['a:reconcile', '-3000'], ['b:reconcile', '3000']])
  assert.equal(metrics.unexplained, '6000')
  assert.equal(metrics.savingsRate, null)
  const broken = { engine, port: { transaction: () => { throw Object.assign(new Error('STORAGE_ERROR'), { code: 'STORAGE_ERROR' }) } } }
  await assert.rejects(monthMetrics(broken, date.slice(0, 7)), { code: 'STORAGE_ERROR' })
})

test('P2 metrics: no 100-movement limit on the suspense history', async () => {
  const { engine, ctx } = await book()
  for (let i = 0; i < 120; i++) await send(engine, command('pad-' + i, 'money.record', { movement: { type: 'expense', date, minor: '1',
    accountId: 'bank', categoryId: 'expense' } }))
  const first = await resolveDifference(ctx, { key: 'early', preview: await explainDifference(ctx, observation('9000')), choice: 'unexplained' })
  // 120 later suspense-account postings: the early difference would fall outside a "last 100" window.
  for (let i = 0; i < 120; i++) {
    await resolveDifference(ctx, { key: 'step' + i, preview: await explainDifference(ctx, observation(String(9001 + i))), choice: 'unexplained' })
  }
  const open = await suspenseDifferences(ctx)
  assert.ok(open.some(d => d.reconciliationId === first.reconciliationId))
  assert.equal(open.length, 121)
})
