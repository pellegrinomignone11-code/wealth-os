// D36 — Atomic Reconciliation. engine.previewPlan / engine.dispatchPlan write existing commands in ONE transaction.
// Synthetic data only. The native IndexedDB part (real connections, abort, quota) is in qa/d36-native.test.mjs.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { decodeBackup } from '../application/snapshot.js'
import { memoryStore } from '../persistence/memory.js'
import { reconciliationToken } from './commands.js'
import { clock, command, date, seed, send } from './fixtures.js'

const fresh = async (port = memoryStore(), options = {}) => {
  const engine = createEngine(port, { accountsEnabled: true, clock, ...options })
  await seed(engine) // bank 100,00 €
  return engine
}
const observation = (minor = '7000') => ({ accountId: 'bank', date, minor, source: 'Estratto sintetico', kind: 'statement-eod' })
const expense = (id, minor = '3000', fields = {}) => command(id, 'money.record', { movement: { type: 'expense', date, minor,
  accountId: 'bank', categoryId: 'expense', ...fields } })
const verification = (id, decision = 'matched', fields = {}) => command(id, 'reconcile.record', { observation: observation(),
  decision, effectiveDate: date, equityId: 'equity', reason: decision === 'adjusted' ? 'Differenza sintetica' : '', ...fields })
// The canonical plan: a missing 30 € expense, then the verification of the statement (70 €).
const plan = key => [expense(key + ':movement'), verification(key + ':reconcile')]
const state = async engine => ({ context: await engine.context(), backup: await engine.exportBackup(), view: await engine.accountsView() })

async function confirm(engine, steps) {
  const preview = await engine.previewPlan(steps, await engine.context())
  return { preview, run: (overrides = {}) => engine.dispatchPlan(overrides.commands ?? preview.commands,
    overrides.expected ?? preview.expected, overrides.token ?? preview.token) }
}

test('D36-01 preview writes nothing and derives the evidence the verification will see after the expense', async () => {
  const e = await fresh()
  const before = await state(e)
  const { preview } = await confirm(e, plan('k'))
  assert.deepEqual(await state(e), before, 'the preview transaction is always rolled back')
  assert.equal(preview.commands[1].evidence.delta, '0', 'after the 30 € expense the statement matches')
  assert.equal(preview.results.length, 2)
})

test('D36-02 the plan commits atomically and is equivalent to the same commands dispatched one by one', async () => {
  const atomic = await fresh()
  const { preview, run } = await confirm(atomic, plan('k'))
  const result = await run()
  assert.equal(result.retry, false)
  assert.notEqual(result.results[0].revision, result.results[1].revision)
  assert.equal(result.results[1].revision, (await atomic.context()).revision, 'success reported with the committed revision')
  const sequential = await fresh()
  await send(sequential, preview.commands[0])
  const expected = await sequential.context()
  await sequential.dispatch(preview.commands[1], expected, reconciliationToken(expected, preview.commands[1]))
  const [a, b] = await Promise.all([decodeBackup(await atomic.exportBackup()), decodeBackup(await sequential.exportBackup())])
  // Same commands, clocks and order; the only addition is the plan identity on the first step (F002-1).
  assert.deepEqual(a.snapshot.log.map(({ plan, ...entry }) => entry), b.snapshot.log, 'replay unchanged')
  assert.deepEqual(a.snapshot.log.map(entry => entry.plan ?? null).slice(-2), [{ size: 2 }, null])
  assert.deepEqual(a.compiled.totals, b.compiled.totals)
  assert.deepEqual(await atomic.context(), await sequential.context(), 'one revision per command, as sequential dispatch')
  assert.deepEqual((await atomic.accountsView()).reconciliations, (await sequential.accountsView()).reconciliations)
})

test('D36-03 a failure at every single write of the plan rolls everything back; then the plan commits once', async () => {
  let failAt = 0
  let writes = 0
  const port = memoryStore({ beforeOperation: ({ action }) => {
    if (['put', 'add'].includes(action) && failAt && ++writes === failAt) throw Object.assign(new Error('INJECTED'), { code: 'INJECTED' })
  } })
  const e = await fresh(port)
  const { run } = await confirm(e, plan('k'))
  const before = await state(e)
  let n = 1
  for (; ; n++) {
    failAt = n; writes = 0
    try { await run(); break } catch (error) { assert.equal(error.code, 'INJECTED', 'write ' + n) }
    failAt = 0
    assert.deepEqual(await state(e), before, 'write ' + n + ': no partial state')
  }
  failAt = 0
  assert.ok(n > 10, 'every write of both commands was interrupted once: ' + (n - 1))
  assert.equal((await e.query()).totals.expenses, '3000')
})

test('D36-04 a planner refusal in any step refuses the whole plan (closed period, previous reconciliation, category)', async () => {
  const july = { clock: () => ({ today: '2026-07-02', timestamp: '2026-07-02T10:00:00.000Z' }) }
  // Closed period: the second step is dated in a closed month.
  const closed = await fresh(memoryStore(), july)
  await send(closed, command('close-june', 'close', { month: '2026-06', anomalies: [], reason: '' }))
  const before = await state(closed)
  await assert.rejects(closed.previewPlan([expense('ok', '100', { date: '2026-07-01' }), expense('late')], await closed.context()),
    { code: 'PERIOD_CLOSED' })
  assert.deepEqual(await state(closed), before)
  // A statement already resolved: the expense of the same plan is not kept.
  const resolved = await fresh()
  await (await confirm(resolved, plan('first'))).run()
  const after = await state(resolved)
  await assert.rejects(resolved.previewPlan([expense('again', '100'), verification('again-r', 'adjusted')], await resolved.context()),
    { code: 'RECONCILIATION_ALREADY_RESOLVED' })
  assert.deepEqual(await state(resolved), after)
  // Previous reconciliation reversed and resolved again inside one plan (D17), atomically.
  const adjusted = await fresh()
  const shown = await adjusted.previewReconciliation(observation())
  const adjust = verification('adj', 'adjusted', { evidence: shown.evidence })
  await adjusted.dispatch(adjust, shown.expected, reconciliationToken(shown.expected, adjust))
  await (await confirm(adjusted, [command('undo', 'reconcile.reverse', { reconciliationId: 'adj', date, reason: 'Classificata' }),
    expense('found'), verification('redo')])).run()
  const view = await adjusted.accountsView()
  assert.deepEqual(view.reconciliations.map(r => r.decision).sort(), ['adjusted', 'matched', 'reversed'])
  assert.equal((await adjusted.query()).totals.expenses, '3000')
  // Invalid category in the first step.
  const e = await fresh()
  await assert.rejects(e.previewPlan([expense('bad', '3000', { categoryId: 'income' }), verification('v')], await e.context()))
})

test('D36-05 identical retry returns the stored results; a changed step is refused; the token binds the plan', async () => {
  const e = await fresh()
  const { preview, run } = await confirm(e, plan('k'))
  const first = await run()
  const after = await state(e)
  const again = await run()
  assert.equal(again.retry, true)
  assert.deepEqual(again.results.map(r => r.reconciliationId ?? null), first.results.map(r => r.reconciliationId ?? null))
  assert.deepEqual(await state(e), after, 'a retry writes nothing, even with a stale context')
  const changed = [expense('k:movement', '2999'), preview.commands[1]]
  await assert.rejects(e.dispatchPlan(changed, preview.expected, preview.token), { code: 'COMMAND_PAYLOAD_MISMATCH' })
  await assert.rejects(e.previewPlan([expense('k:movement', '2999'), verification('k:reconcile')], await e.context()), { code: 'COMMAND_PAYLOAD_MISMATCH' })
  // Preview again with the same steps: the whole plan is recognised as stored.
  assert.equal((await e.previewPlan(plan('k'), await e.context())).retry, true)
  // Token and context.
  const other = await fresh()
  const p = await confirm(other, plan('t'))
  await assert.rejects(p.run({ token: 'forged' }), { code: 'INVALID_PLAN_TOKEN' })
  await assert.rejects(p.run({ commands: [expense('t:movement', '2000'), { ...p.preview.commands[1] }] }), { code: 'INVALID_PLAN_TOKEN' })
  await send(other, expense('meanwhile', '100'))
  await assert.rejects(p.run(), { code: 'STALE_CONTEXT' })
  assert.equal((await other.query()).totals.expenses, '100')
})

test('D36-06 a plan only partly present (pre-D36 books) is reported, never completed silently; invalid plans are refused', async () => {
  const e = await fresh()
  await send(e, expense('k:movement'))
  const before = await state(e)
  await assert.rejects(e.previewPlan(plan('k'), await e.context()), error => error.code === 'PLAN_PARTIALLY_APPLIED' &&
    error.completed.join() === 'k:movement' && error.pending.join() === 'k:reconcile')
  assert.deepEqual(await state(e), before)
  const ctx = await e.context()
  for (const bad of [[], [expense('a'), expense('a')], [command('x', 'close', { month: '2026-05', anomalies: [], reason: '' })],
    Array.from({ length: 17 }, (_, i) => expense('many-' + i, '1')), [{ ...expense('bad id'), id: 'bad id' }]]) {
    await assert.rejects(e.previewPlan(bad, ctx), error => ['INVALID_PLAN', 'INVALID_ID'].includes(error.code) || /ID/.test(error.code))
  }
  await assert.rejects(e.dispatchPlan(plan('n'), ctx, 'x'), { code: 'INVALID_PLAN' }) // reconcile.record without evidence
  assert.deepEqual(await state(e), before)
})

test('D36-07 a restored book keeps plan idempotency: the same plan after restore is a retry', async () => {
  const e = await fresh()
  const { preview } = await confirm(e, plan('k'))
  await e.dispatchPlan(preview.commands, preview.expected, preview.token)
  const raw = await e.exportBackup()
  const device = createEngine(memoryStore(), { accountsEnabled: true, clock })
  const p = await device.previewRestore(raw)
  const staged = await device.stageRestore({ raw, bookId: 'copy', expected: p.expected, confirmation: p.confirmation })
  await device.activate('copy', p.expected, staged.checksum)
  // As with dispatch(), a retry is recognised within the current generation of the book.
  const retry = await device.dispatchPlan(preview.commands, await device.context(), preview.token)
  assert.equal(retry.retry, true)
  assert.deepEqual((await device.query()).totals, (await e.query()).totals)
})
