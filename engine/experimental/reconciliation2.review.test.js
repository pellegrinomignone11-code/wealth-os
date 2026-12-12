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
// D36 — interrupts the workflow INSIDE the transaction that writes the plan (the second write transaction of a
// call; the first is the rolled-back previewPlan): the n-th put/add fails, as a crash, an abort or a full quota would.
// Returns the port and a probe telling whether the fault fired.
function faultInCommit(port, n) {
  let transactions = 0
  const probe = { fired: false }
  return { probe, port: { ...port, transaction: (stores, mode, action) => {
    if (mode !== 'readwrite') return port.transaction(stores, mode, action)
    const index = ++transactions
    let writes = 0
    return port.transaction(stores, mode, tx => action({ ...tx,
      put: async (...args) => { if (index === 2 && ++writes === n) { probe.fired = true; throw Object.assign(new Error('INTERRUPTED'), { code: 'INTERRUPTED' }) } return tx.put(...args) },
      add: async (...args) => { if (index === 2 && ++writes === n) { probe.fired = true; throw Object.assign(new Error('INTERRUPTED'), { code: 'INTERRUPTED' }) } return tx.add(...args) }
    }))
  } } }
}
// The whole durable state a partial write could alter.
const snapshotOf = async engine => ({ context: await engine.context(), totals: (await engine.query()).totals,
  backup: await engine.exportBackup(), view: await engine.accountsView() })

// Runs `call(ctx)` with a fault at every write of the plan's transaction in turn, until a run completes untouched.
// Each failed run must leave the book exactly as it was; returns the number of writes the plan needed.
async function everyStepFails(engine, port, call) {
  for (let n = 1; ; n++) {
    const before = await snapshotOf(engine)
    const fault = faultInCommit(port, n)
    const faulty = { engine: createEngine(fault.port, { accountsEnabled: true, clock }), port: fault.port }
    let error
    try { await call(faulty) } catch (caught) { error = caught }
    if (!fault.probe.fired) {
      assert.equal(error, undefined, 'a run without fault succeeds')
      return n - 1
    }
    assert.equal(error?.code, 'INTERRUPTED', 'write ' + n)
    assert.deepEqual(await snapshotOf(engine), before, 'write ' + n + ' failed: no partial state')
    if (n > 200) throw new Error('runaway')
  }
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

test('P1 classification (D36): a failure at any write of the plan leaves no partial state; the same call then completes once', async () => {
  const { engine, port, ctx } = await book()
  const first = await resolveDifference(ctx, { key: 'r1', preview: await explainDifference(ctx, observation()), choice: 'unexplained' })
  const args = { key: 'r2', reconciliationId: first.reconciliationId, choice: 'missing-expense', date, categoryId: 'expense' }
  // reverse + expense + verification: every write of the single transaction is tried; the last run commits.
  const writes = await everyStepFails(engine, port, faulty => classifyUnexplained(faulty, args))
  assert.ok(writes >= 15, 'the plan writes all three commands in one transaction: ' + writes)
  const resumed = await classifyUnexplained(ctx, args)
  assert.equal(resumed.decision, 'matched')
  const t = await totals(engine)
  assert.equal(t.cash, '7000'); assert.equal(t.expenses, '3000')
  assert.deepEqual((await suspenseDifferences(ctx)).map(d => d.reconciliationId), [], 'nothing left to classify')
})

test('P2 retry (D36): a failure at any write between the expense and the verification never leaves the expense alone', async () => {
  for (const [amount, decision] of [[undefined, 'matched'], ['2000', 'adjusted']]) {
    const { engine, port, ctx } = await book()
    const args = { key: 'r1', preview: await explainDifference(ctx, observation()), choice: 'missing-expense', date, categoryId: 'expense', amount }
    await everyStepFails(engine, port, faulty => resolveDifference(faulty, args))
    const done = await resolveDifference(ctx, args)
    assert.equal(done.decision, decision)
    assert.equal((await totals(engine)).cash, '7000', 'balance verified: ' + decision)
    assert.equal((await engine.accountsView()).reconciliations.length, 1, 'exactly one verification')
    assert.deepEqual(await resolveDifference(ctx, args), done, 'a further retry returns the same outcome')
  }
})

test('P2 retry (D36): after a failed plan, a write by someone else makes the shown preview stale; nothing is recorded', async () => {
  const { engine, port, ctx } = await book()
  const args = { key: 'r1', preview: await explainDifference(ctx, observation()), choice: 'missing-expense', date, categoryId: 'expense' }
  const fault = faultInCommit(port, 3)
  await assert.rejects(resolveDifference({ engine: createEngine(fault.port, { accountsEnabled: true, clock }), port: fault.port }, args), { code: 'INTERRUPTED' })
  await send(engine, expense('meanwhile', '100'))
  await assert.rejects(resolveDifference(ctx, args), { code: 'STALE_CONTEXT' })
  assert.equal((await engine.accountsView()).reconciliations.length, 0, 'the verification is left to a fresh preview')
  assert.equal((await totals(engine)).expenses, '100', 'only the other write exists')
})

test('D36 compatibility: a book where a pre-D36 workflow wrote only its first step resumes atomically (no attested retry afterwards), or stops if someone wrote since', async () => {
  for (const foreign of [false, true]) {
    const { engine, ctx } = await book()
    const args = { key: 'r1', preview: await explainDifference(ctx, observation()), choice: 'missing-expense', date, categoryId: 'expense' }
    // The step the previous prototype committed alone, with the id and payload it used.
    await send(engine, command('r1:movement', 'money.record', { movement: { type: 'expense', date, minor: '3000', accountId: 'bank',
      categoryId: 'expense', reason: 'Rilevata in verifica saldo' } }))
    if (foreign) {
      await send(engine, expense('meanwhile', '100'))
      await assert.rejects(resolveDifference(ctx, args), error => error.code === 'RECONCILIATION_INTERRUPTED' &&
        error.completed.includes('r1:movement') && error.pending.includes('r1:reconcile'))
      assert.equal((await engine.accountsView()).reconciliations.length, 0)
      continue
    }
    const done = await resolveDifference(ctx, args)
    assert.equal(done.decision, 'matched')
    assert.equal((await totals(engine)).expenses, '3000', 'the stored expense is not recorded again')
    // F002-1: the two steps were not committed as one unit (the first was written alone before D36), so a retry of
    // the whole workflow cannot be attested as success. It is refused, and nothing is written.
    const before = await engine.exportBackup()
    await assert.rejects(resolveDifference(ctx, args), { code: 'PLAN_IDENTITY_UNPROVEN' })
    assert.equal(await engine.exportBackup(), before)
  }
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

// Codex review of bcd9881 (second round). Probes reproduced as regressions.
test('R2-P1 an impossible civil date or an account constraint is refused before the first commit; nothing is reversed', async () => {
  const { engine, ctx } = await book()
  const first = await resolveDifference(ctx, { key: 'r1', preview: await explainDifference(ctx, observation()), choice: 'unexplained' })
  const before = { totals: await totals(engine), context: await engine.context() }
  for (const day of ['2026-02-30', '2026-06-31', '2000-01-01']) { // impossible, impossible, before the account was opened
    await assert.rejects(classifyUnexplained(ctx, { key: 'k-' + day, reconciliationId: first.reconciliationId, choice: 'missing-expense', date: day, categoryId: 'expense' }),
      error => typeof error.code === 'string' && error.code !== 'INTERRUPTED', day)
    assert.deepEqual(await totals(engine), before.totals, day + ': cash stays 70 €, the difference is not reversed')
    assert.deepEqual(await engine.context(), before.context, day)
  }
  const other = await book()
  const shown = await explainDifference(other.ctx, observation())
  const ctxBefore = await other.engine.context()
  await assert.rejects(resolveDifference(other.ctx, { key: 'd1', preview: shown, choice: 'missing-expense', date: '2026-02-30', categoryId: 'expense' }), { code: 'INVALID_DATE' })
  assert.deepEqual(await other.engine.context(), ctxBefore)
})

test('R2-P2 the same key with another payload is a different request: refused, and the answer comes from the book', async () => {
  const { engine, ctx } = await book()
  const shown = await explainDifference(ctx, observation())                 // 30 € missing
  const done = await resolveDifference(ctx, { key: 'k', preview: shown, choice: 'missing-expense', date, categoryId: 'expense', amount: '1000' })
  assert.equal(done.unexplained, '-2000', 'durable remainder: 20 €')
  await assert.rejects(resolveDifference(ctx, { key: 'k', preview: shown, choice: 'missing-expense', date, categoryId: 'expense', amount: '2000' }),
    { code: 'RECONCILIATION_KEY_REUSED' })
  const t = await totals(engine)
  assert.equal(t.expenses, '1000'); assert.equal(t.cash, '7000')
  const again = await resolveDifference(ctx, { key: 'k', preview: shown, choice: 'missing-expense', date, categoryId: 'expense', amount: '1000' })
  assert.deepEqual(again, done, 'an identical retry reads back the same durable outcome')
})
