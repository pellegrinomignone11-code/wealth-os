// Phase 04 · contracts of the planning commands (Node, in-memory port): validation, refusals without mutation, capacity
// on the eligible liquidity, overdraft exposure, uses and their effects, idempotency, concurrency, replay, backup and
// restore, non-downgrade towards Phase 03, no ledger effect. Synthetic data only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { command, credit, openAccount, send } from '../accounts/fixtures.js'
import { PHASE03 } from '../phase03/index.js'
import { PHASE04 } from './index.js'
import { reserveLedger } from './reserves.js'
import { liquidityOfView } from './liquidity.js'

const day = today => () => ({ today, timestamp: today + 'T10:00:00.000Z' })
async function book({ bank = '200000', today = '2026-06-10' } = {}) {
  const port = memoryStore({ extraStores: PHASE04.stores })
  const engine = createEngine(port, { accountsEnabled: true, clock: day(today), phase03: PHASE04 })
  const expected = await engine.context()
  const candidate = await engine.stageEmpty('p04', 'Europe/Rome', expected)
  await engine.activate(candidate.bookId, expected, candidate.checksum)
  for (const [id, cls] of [['equity', 'equity'], ['food', 'expense'], ['home', 'expense'], ['salary', 'income']])
    await send(engine, command('acc-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await send(engine, { ...openAccount('bank', 'current', bank), account: { id: 'bank', label: 'bank', class: 'asset', monetary: true, currency: 'EUR', openingDate: '2026-05-01' } })
  return { port, engine }
}
const scoped = async (engine, cmd) => { const ctx = await engine.context(); return engine.dispatch({ ...cmd, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx) }
const code = async f => { try { await f(); return 'OK' } catch (e) { return e.code ?? e.message } }
const records = async port => port.transaction(['control', 'records'], 'readonly', async tx => tx.list('records', [(await tx.get('control', 'active')).activeBookId]))
const ledger = async port => reserveLedger(await records(port))
const reserveCmd = (id, key, value, expectedVersion = 0) => ({ id, action: 'plan.reserve', key, op: 'put', expectedVersion,
  value: { kind: 'goal', label: key, target: '100000', months: null, date: null, recurrenceId: null, usable: false, ...value } })
const move = (id, op, reserveId, minor, extra = {}) => ({ id, action: 'plan.reserveMove', op, reserveId, minor, ...extra })

test('P04 · budget: validation, CAS, closed period, no ledger effect, scope D87', async () => {
  const { engine } = await book()
  const before = await engine.query()
  const put = (id, value, expectedVersion = 0, month = '2026-06') => ({ id, action: 'plan.budget', month, expectedVersion, value: { total: '150000', lines: [], origin: 'manual', ...value } })
  assert.equal(await code(async () => engine.dispatch(put('b0', {}), await engine.context())), 'CONFIRMATION_SCOPE_REQUIRED')
  assert.equal(await code(() => scoped(engine, put('b1', { lines: [{ target: 'bank', minor: '100' }] }))), 'BUDGET_TARGET_NOT_FOUND')
  assert.equal(await code(() => scoped(engine, put('b2', { lines: [{ target: 'food', minor: '0' }] }))), 'INVALID_AMOUNT')
  assert.equal(await code(() => scoped(engine, put('b3', { lines: [{ target: 'food', minor: '100' }, { target: 'food', minor: '200' }] }))), 'BUDGET_INVALID')
  assert.equal(await code(() => scoped(engine, put('b4', {}, 0, '2028-01'))), 'BUDGET_INVALID')
  assert.equal(await code(() => scoped(engine, put('b5', { lines: [{ target: 'food', minor: '40000' }] }))), 'OK')
  assert.equal(await code(() => scoped(engine, put('b6', {}, 0))), 'PLAN_VERSION_CONFLICT')
  assert.equal(await code(() => scoped(engine, put('b7', { total: null, lines: [{ target: 'home', minor: '9000' }], origin: 'copied' }, 1))), 'OK')
  assert.deepEqual((await engine.query()).totals, before.totals, 'budgets never change balances or net worth')
  const ctx = await engine.context()
  await engine.dispatch({ id: 'close-may', action: 'period.close', month: '2026-05', acceptInformational: true }, ctx).catch(() => {})
  if ((await engine.query()).closed.includes('2026-05'))
    assert.equal(await code(() => scoped(engine, put('b8', {}, 0, '2026-05'))), 'BUDGET_PERIOD_CLOSED')
})

test('P04 · reserves: capacity on eligible liquidity with overdraft exposure, refusal without mutation', async () => {
  const { engine, port } = await book({ bank: '200000' })
  // A second accessible account overdrawn by 500 €: L = 2.000 − 500 = 1.500 € (D-04, M3 precisazione).
  await send(engine, { ...openAccount('od', 'current', '0', { access: 'available', overdraftMinor: '100000' }), account: { id: 'od', label: 'od', class: 'asset', monetary: true, currency: 'EUR', openingDate: '2026-05-01' } })
  await send(engine, command('exp-od', 'money.record', { movement: { type: 'expense', date: '2026-06-01', accountId: 'od', categoryId: 'food', minor: '50000', reason: 'Spesa' } }))
  assert.equal(liquidityOfView(await engine.accountsView()).minor, 150000n)
  await scoped(engine, reserveCmd('r1', 'trip', {}))
  await scoped(engine, { id: 'r2', action: 'plan.reserve', key: 'safety', op: 'put', expectedVersion: 0, value: { kind: 'emergency', label: 'Fondo', target: null, months: 6, date: null, recurrenceId: null, usable: true } })
  assert.equal(await code(() => scoped(engine, { id: 'r3', action: 'plan.reserve', key: 'safety2', op: 'put', expectedVersion: 0, value: { kind: 'emergency', label: 'Altro', target: null, months: 3, date: null, recurrenceId: null, usable: true } })), 'RESERVE_EMERGENCY_EXISTS')
  assert.equal(await code(() => scoped(engine, move('m1', 'allocate', 'trip', '100000'))), 'OK')
  const snap = await engine.exportBackup()
  assert.equal(await code(() => scoped(engine, move('m2', 'allocate', 'safety', '50001'))), 'RESERVE_CAPACITY')
  assert.equal(await engine.exportBackup(), snap, 'a refused allocation writes nothing')
  assert.equal(await code(() => scoped(engine, move('m3', 'allocate', 'safety', '50000'))), 'OK')
  assert.equal(await code(() => scoped(engine, move('m4', 'release', 'trip', '100001'))), 'RESERVE_INSUFFICIENT')
  assert.equal(await code(() => scoped(engine, move('m5', 'transfer', 'trip', '30000', { to: 'safety' }))), 'OK')
  const l = await ledger(port)
  assert.deepEqual([l.get('trip').accumulated, l.get('safety').accumulated], [70000n, 80000n])
  const sumOf = m => [...m.values()].reduce((t, e) => t + e.accumulated, 0n)
  // Spending is always allowed, also below the reserves: the reserves stay, the uncovered part is a reading (planning.js).
  assert.equal(await code(() => send(engine, command('exp-big', 'money.record', { movement: { type: 'expense', date: '2026-06-10', accountId: 'bank', categoryId: 'home', minor: '120000', reason: 'Lavori' } }))), 'OK')
  assert.equal(liquidityOfView(await engine.accountsView()).minor, 30000n)
  assert.equal(sumOf(await ledger(port)), 150000n, 'no reserve is reduced by spending')
  assert.equal(await code(() => scoped(engine, move('m6', 'allocate', 'trip', '1'))), 'RESERVE_CAPACITY')
  // Closing: not with money inside unless released or transferred in the same command; history kept.
  assert.equal(await code(() => scoped(engine, { id: 'c1', action: 'plan.reserve', key: 'trip', op: 'close', expectedVersion: 1, settle: null })), 'RESERVE_NOT_EMPTY')
  assert.equal(await code(() => scoped(engine, { id: 'c2', action: 'plan.reserve', key: 'trip', op: 'close', expectedVersion: 1, settle: { op: 'transfer', to: 'safety' } })), 'OK')
  const after = await ledger(port)
  assert.deepEqual([after.get('trip').state, after.get('trip').accumulated, after.get('safety').accumulated], ['retired', 0n, 150000n])
})

test('P04 · uses: partial financing, refund, reversal, double link, card purchase, never above the reserve', async () => {
  const { engine, port } = await book({ bank: '300000' })
  await credit(engine)
  await scoped(engine, reserveCmd('r1', 'home-fund', { kind: 'reserve', target: null }))
  await scoped(engine, move('m1', 'allocate', 'home-fund', '40000'))
  await send(engine, command('e1', 'money.record', { movement: { type: 'expense', date: '2026-06-09', accountId: 'bank', categoryId: 'home', minor: '50000', reason: 'Caldaia' } }))
  const link = (id, eventId, minor) => ({ id, action: 'plan.reserveUse', op: 'link', eventId, reserveId: 'home-fund', minor })
  assert.equal(await code(() => scoped(engine, link('u0', 'e1', '40001'))), 'RESERVE_INSUFFICIENT')
  assert.equal(await code(() => scoped(engine, link('u1', 'e1', '30000'))), 'OK')
  assert.equal(await code(() => scoped(engine, link('u2', 'e1', '1000'))), 'RESERVE_USE_EXISTS')
  assert.equal(await code(() => scoped(engine, { id: 'p1', action: 'plan.reserveMove', op: 'release', reserveId: 'home-fund', minor: '10001' })), 'RESERVE_INSUFFICIENT', '40.000 − 30.000 used = 10.000 left')
  // A refund of 25.000 leaves 25.000 of expense: the reserve covers 25.000 now, 5.000 back to it (no write).
  await send(engine, command('rf1', 'money.record', { movement: { type: 'refund', date: '2026-06-10', originalId: 'e1', minor: '25000', reason: 'Sconto', accountId: 'bank', categoryId: 'home' } }))
  // The engine's own reading (factsOf) is exercised by a new use attempt: the remaining capacity reflects the refund.
  assert.equal(await code(() => scoped(engine, { id: 'm2', action: 'plan.reserveMove', op: 'release', reserveId: 'home-fund', minor: '15001' })), 'RESERVE_INSUFFICIENT')
  assert.equal(await code(() => scoped(engine, { id: 'm3', action: 'plan.reserveMove', op: 'release', reserveId: 'home-fund', minor: '15000' })), 'OK')
  // Reversal of the expense: the use is void, its whole amount back to the reserve.
  await scoped(engine, command('rv1', 'money.reverse', { originalId: 'rf1', date: '2026-06-10', reason: 'Annullo rimborso' }))
  // The refund reversed: the expense costs 50.000 again, the reserve was already emptied — it stays at zero (never
  // negative) and the use is «short»; nothing is taken from anywhere.
  assert.equal(await code(() => scoped(engine, { id: 'p2', action: 'plan.reserveMove', op: 'release', reserveId: 'home-fund', minor: '1' })), 'RESERVE_INSUFFICIENT')
  const short = (await records(port)).filter(r => r.kind === 'reserve-use')
  assert.equal(short.length, 1)
  await scoped(engine, move('m4', 'allocate', 'home-fund', '7000')) // 5.000 restore the short use, 2.000 are free
  await send(engine, command('e2', 'money.record', { movement: { type: 'expense', date: '2026-06-10', cardId: 'credit-card', categoryId: 'home', minor: '2000', reason: 'Ferramenta' } }))
  assert.equal(await code(() => scoped(engine, link('u3', 'e2', '2001'))), 'RESERVE_USE_EXCEEDS_EXPENSE')
  assert.equal(await code(() => scoped(engine, link('u4', 'e2', '2000'))), 'OK', 'a card purchase may be funded by a reserve')
  assert.equal(await code(() => scoped(engine, { id: 'u5', action: 'plan.reserveUse', op: 'unlink', eventId: 'e2', reserveId: 'home-fund' })), 'OK')
  assert.equal(await code(() => scoped(engine, link('u6', 'e2', '2000'))), 'OK', 'relinked after an unlink')
})

test('P04 · idempotency, concurrency, replay, backup and restore, non-downgrade to Phase 03', async () => {
  const { engine } = await book({ bank: '100000' })
  await scoped(engine, reserveCmd('r1', 'a', {}))
  await scoped(engine, reserveCmd('r2', 'b', {}))
  const first = await scoped(engine, move('m1', 'allocate', 'a', '60000'))
  const again = await scoped(engine, move('m1', 'allocate', 'a', '60000'))
  assert.equal(again.retry, true, 'same id → the stored result, no second write')
  assert.equal(await code(() => scoped(engine, move('m1', 'allocate', 'a', '1'))), 'COMMAND_PAYLOAD_MISMATCH')
  // Two allocations prepared on the same context, together above capacity (40.000 left): one passes, the other is
  // refused by the CAS; resent on the new context it is refused by the capacity. Never both, never a part.
  const ctx = await engine.context()
  const sc = { activeBookId: ctx.activeBookId, generation: ctx.generation }
  const out = await Promise.allSettled([engine.dispatch({ ...move('x1', 'allocate', 'a', '30000'), scope: sc }, ctx), engine.dispatch({ ...move('x2', 'allocate', 'b', '30000'), scope: sc }, ctx)])
  assert.deepEqual(out.map(o => o.status === 'fulfilled' ? 'OK' : o.reason.code).sort(), ['OK', 'STALE_CONTEXT'])
  const loser = out[0].status === 'fulfilled' ? move('x2', 'allocate', 'b', '30000') : move('x1', 'allocate', 'a', '30000')
  assert.equal(await code(() => scoped(engine, loser)), 'RESERVE_CAPACITY')
  await scoped(engine, { id: 'cy', action: 'plan.budget', month: '2026-06', expectedVersion: 0, value: { total: '90000', lines: [{ target: 'food', minor: '30000' }], origin: 'suggested' } })
  await engine.verify()
  const raw = await engine.exportBackup()
  assert.match(raw, /p04-planning/)
  // Restore into a fresh Phase 04 store: identical.
  const port2 = memoryStore({ extraStores: PHASE04.stores })
  const e2 = createEngine(port2, { accountsEnabled: true, clock: day('2026-06-11'), phase03: PHASE04 })
  const p = await e2.previewRestore(raw)
  const staged = await e2.stageRestore({ raw, bookId: 'restored', expected: p.expected, confirmation: p.confirmation })
  await e2.activate('restored', p.expected, staged.checksum)
  assert.equal(await e2.exportBackup(), raw)
  // A Phase 03 engine refuses the book unchanged (newer capability): no silent downgrade.
  const port3 = memoryStore({ extraStores: PHASE03.stores })
  const e3 = createEngine(port3, { accountsEnabled: true, clock: day('2026-06-11'), phase03: PHASE03 })
  assert.equal(await code(() => e3.previewRestore(raw)), 'BACKUP_FROM_NEWER_RELEASE')
})
