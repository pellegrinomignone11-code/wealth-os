// F004-2 (Unified Foundation Certification 004) — a synchronous throw while a batch of IndexedDB requests is being
// queued aborts the transaction; the requests already queued then reject with ABORTED. Those secondary rejections
// must be handled: no unhandledrejection, the original cause propagated, the book unchanged, the retry applied once.
// This Node model reproduces IndexedDB's timing (requests settle later, and reject once the transaction aborted);
// engine/accounts/qa/f004-2-native.test.mjs repeats it on Chromium's IndexedDB.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { clock, command, credit, date, seed, send } from './fixtures.js'

const SYNC = 'SYNTHETIC_SYNC_THROW'
// Write transactions whose n-th request of `kind` throws synchronously; earlier requests are still pending.
function idbLike(port, { kind = 'add', at = 0, mode: only = 'readwrite' } = {}) {
  const fault = { at, fired: false }
  return { fault, port: { ...port, transaction: (stores, mode, action) => {
    let aborted = false
    let count = 0
    return port.transaction(stores, mode, async tx => {
      const deferred = name => (...args) => {
        if (mode === only && name === kind && ++count === fault.at) {
          fault.fired = true
          throw Object.assign(new Error(SYNC), { code: SYNC })
        }
        // As IndexedDB: the request settles in a later task, and fails if the transaction aborted meanwhile.
        return new Promise((resolve, reject) => setTimeout(() => aborted
          ? reject(Object.assign(new Error('ABORTED'), { code: 'ABORTED' }))
          : tx[name](...args).then(resolve, reject), 0))
      }
      try {
        return await action({ ...tx, get: deferred('get'), list: deferred('list'), add: deferred('add'), put: deferred('put') })
      } catch (error) { aborted = true; throw error }
    })
  } } }
}
async function unhandledDuring(run) {
  const seen = []
  const record = reason => seen.push(reason?.code ?? String(reason))
  process.on('unhandledRejection', record)
  try {
    const outcome = await run().then(value => ({ value }), error => ({ error }))
    await new Promise(resolve => setTimeout(resolve, 20)) // let every queued request settle
    return { ...outcome, unhandled: seen }
  } finally { process.off('unhandledRejection', record) }
}
const expense = id => command(id, 'money.record', { movement: { type: 'expense', date, minor: '1500', accountId: 'bank', categoryId: 'expense' } })

test('F004-2: a synchronous throw at every position of the write batches leaves no unhandled rejection and no partial book', async () => {
  const base = memoryStore()
  const engine = createEngine(base, { accountsEnabled: true, clock })
  await seed(engine)
  await credit(engine)
  const before = await engine.exportBackup()
  const cmd = expense('batch')
  let positions = 0
  for (let at = 1; ; at++) {
    const { port, fault } = idbLike(base, { kind: 'add', at })
    const faulty = createEngine(port, { accountsEnabled: true, clock })
    const result = await unhandledDuring(() => send(faulty, cmd))
    if (!fault.fired) { assert.equal(result.error, undefined); positions = at - 1; break }
    assert.deepEqual(result.unhandled, [], 'add ' + at + ': secondary ABORTED rejections are handled')
    assert.equal(result.error?.code, SYNC, 'add ' + at + ': the original cause is propagated, not ABORTED')
    assert.equal(await engine.exportBackup(), before, 'add ' + at + ': atomic rollback')
  }
  assert.ok(positions >= 5, 'journal, postings (one batch of 2), audit and claims: ' + positions)
  // The successful run above committed once; a retry is recognised and writes nothing.
  const committed = await engine.exportBackup()
  assert.equal((await send(engine, cmd)).retry, true)
  assert.equal(await engine.exportBackup(), committed)
  assert.equal((await engine.verify()).totals.expenses, '1500')
})

test('F004-2: the same on parallel reads (accountsView, history), on a restore batch and with a D36 plan', async () => {
  const base = memoryStore()
  const engine = createEngine(base, { accountsEnabled: true, clock })
  await seed(engine)
  await send(engine, expense('one'))
  // Reads: a sync throw on a later list/get of a parallel group.
  for (const [kind, at, read] of [['list', 3, e => e.accountsView()], ['get', 2, e => e.accountHistory('bank')]]) {
    const { port, fault } = idbLike(base, { kind, at, mode: 'readonly' })
    const result = await unhandledDuring(() => read(createEngine(port, { accountsEnabled: true, clock })))
    assert.ok(fault.fired, kind)
    assert.deepEqual(result.unhandled, [], kind + ': no unhandled rejection')
    assert.equal(result.error?.code, SYNC, kind + ': original cause')
  }
  // Restore: staging writes every store in batches.
  const raw = await engine.exportBackup()
  const target = memoryStore()
  const device = createEngine(target, { accountsEnabled: true, clock })
  const p = await device.previewRestore(raw)
  const { port, fault } = idbLike(target, { kind: 'add', at: 4 })
  const result = await unhandledDuring(() => createEngine(port, { accountsEnabled: true, clock })
    .stageRestore({ raw, bookId: 'copy', expected: p.expected, confirmation: p.confirmation }))
  assert.ok(fault.fired)
  assert.deepEqual(result.unhandled, [])
  assert.equal(result.error?.code, SYNC)
  const staged = await device.stageRestore({ raw, bookId: 'copy', expected: p.expected, confirmation: p.confirmation })
  await device.activate('copy', p.expected, staged.checksum)
  assert.equal((await device.verify()).totals.expenses, '1500')
  // D36 plan: the same batches inside one plan transaction.
  const steps = [expense('p1'), expense('p2')]
  const preview = await engine.previewPlan(steps, await engine.context())
  const before = await engine.exportBackup()
  const plan = idbLike(base, { kind: 'add', at: 6 })
  const planned = await unhandledDuring(() => createEngine(plan.port, { accountsEnabled: true, clock })
    .dispatchPlan(preview.commands, preview.expected, preview.token))
  assert.ok(plan.fault.fired)
  assert.deepEqual(planned.unhandled, [])
  assert.equal(planned.error?.code, SYNC)
  assert.equal(await engine.exportBackup(), before)
  assert.equal((await engine.dispatchPlan(preview.commands, preview.expected, preview.token)).retry, false)
  assert.equal((await engine.dispatchPlan(preview.commands, await engine.context(), preview.token)).retry, true)
})
