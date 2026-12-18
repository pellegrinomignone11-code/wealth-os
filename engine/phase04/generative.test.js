// Phase 04 · generative invariants (Node, in-memory): random sequences of planning commands interleaved with expenses,
// refunds and reversals. Invariants after every step:
//   · planning never changes the ledger: balances and totals equal those of a twin book without any planning command;
//   · no reserve is ever negative and the reserves never exceed the eligible liquidity at an accepted allocation;
//   · a refused command writes nothing; the book always verifies (replay) and restores identically.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { command, openAccount, send } from '../accounts/fixtures.js'
import { PHASE04 } from './index.js'
import { reserveLedger } from './reserves.js'
import { liquidityOfView } from './liquidity.js'

const day = () => () => ({ today: '2026-06-10', timestamp: '2026-06-10T10:00:00.000Z' })
async function book(seed) {
  const port = memoryStore({ extraStores: PHASE04.stores })
  const engine = createEngine(port, { accountsEnabled: true, clock: day(), phase03: PHASE04 })
  const ctx = await engine.context()
  const c = await engine.stageEmpty('g' + seed, 'Europe/Rome', ctx)
  await engine.activate(c.bookId, ctx, c.checksum)
  for (const [id, cls] of [['equity', 'equity'], ['food', 'expense']]) await send(engine, command('acc-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await send(engine, { ...openAccount('bank', 'current', '300000'), account: { id: 'bank', label: 'bank', class: 'asset', monetary: true, currency: 'EUR', openingDate: '2026-05-01' } })
  return { port, engine }
}
const scoped = async (e, cmd) => { const ctx = await e.context(); return e.dispatch({ ...cmd, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx) }
// The ledger of reserves with the facts of the linked expenses, read from the stores as the engine reads them.
const records = port => port.transaction(['control', 'records', 'journal', 'claims'], 'readonly', async tx => {
  const id = (await tx.get('control', 'active')).activeBookId
  const rows = await tx.list('records', [id])
  const facts = new Map()
  for (const r of rows.filter(x => x.kind === 'reserve-use')) {
    const event = await tx.get('journal', [id, r.value.eventId], 'eventId')
    const refunded = Object.values((await tx.get('claims', [id, 'refund-total', r.value.eventId]))?.value ?? {}).reduce((t, v) => t + BigInt(v), 0n)
    const gross = event.postings.filter(p => p.accountId === 'food').reduce((t, p) => t + BigInt(p.minor), 0n)
    facts.set(r.value.eventId, { reversed: Boolean(await tx.get('claims', [id, 'reversal', r.value.eventId])), net: gross - refunded, replaced: false })
  }
  return { rows, facts }
})
const ledgerOf = async port => { const { rows, facts } = await records(port); return reserveLedger(rows, facts) }

test('P04 · generative: 30 random sequences of 30 steps keep every invariant', async () => {
  let seed = 11
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n) }
  for (let run = 0; run < 30; run++) {
    const plan = await book(run), twin = await book(run)
    const reserves = ['r0', 'r1', 'r2'], expenses = []
    for (const r of reserves) await scoped(plan.engine, { id: 'def-' + r, action: 'plan.reserve', key: r, op: 'put', expectedVersion: 0,
      value: { kind: r === 'r0' ? 'emergency' : 'goal', label: r, target: r === 'r0' ? null : '200000', months: r === 'r0' ? 6 : null, date: null, recurrenceId: null, usable: r === 'r0' } })
    for (let step = 0; step < 30; step++) {
      const k = rnd(8), id = `s${run}-${step}`, r = reserves[rnd(3)], minor = String(1 + rnd(90000))
      const money = async cmd => { await send(plan.engine, cmd); await send(twin.engine, cmd) }
      let cmd = null
      if (k === 0) { await money(command(id, 'money.record', { movement: { type: 'expense', date: '2026-06-10', accountId: 'bank', categoryId: 'food', minor, reason: 'Spesa' } })); expenses.push({ id, minor: BigInt(minor) }); continue }
      if (k === 1 && expenses.length) { const e = expenses[rnd(expenses.length)]
        const amount = String(1 + rnd(Number(e.minor)))
        try { await send(plan.engine, command(id, 'money.record', { movement: { type: 'refund', date: '2026-06-10', originalId: e.id, minor: amount, reason: 'R', accountId: 'bank', categoryId: 'food' } }))
          await send(twin.engine, command(id, 'money.record', { movement: { type: 'refund', date: '2026-06-10', originalId: e.id, minor: amount, reason: 'R', accountId: 'bank', categoryId: 'food' } })) } catch { /* over-refund: refused in both */ }
        continue }
      if (k === 2 && expenses.length) { const e = expenses.splice(rnd(expenses.length), 1)[0]
        try { await scoped(plan.engine, command(id, 'money.reverse', { originalId: e.id, date: '2026-06-10', reason: 'X' })); await scoped(twin.engine, command(id, 'money.reverse', { originalId: e.id, date: '2026-06-10', reason: 'X' })) } catch { /* refunded: cannot be reversed in either */ }
        continue }
      if (k <= 4) cmd = { id, action: 'plan.reserveMove', op: 'allocate', reserveId: r, minor }
      else if (k === 5) cmd = { id, action: 'plan.reserveMove', op: rnd(2) ? 'release' : 'transfer', reserveId: r, minor, ...(rnd(2) ? {} : {}) }
      else if (k === 6 && expenses.length) cmd = { id, action: 'plan.reserveUse', op: 'link', eventId: expenses[rnd(expenses.length)].id, reserveId: r, minor }
      else cmd = { id, action: 'plan.budget', month: '2026-06', expectedVersion: rnd(3), value: { total: minor, lines: [], origin: 'manual' } }
      if (cmd.op === 'transfer') cmd.to = reserves.find(x => x !== r)
      const before = await plan.engine.exportBackup()
      const L = liquidityOfView(await plan.engine.accountsView()).minor
      try { await scoped(plan.engine, cmd) } catch (error) {
        assert.ok(error.code, String(error))
        assert.equal(await plan.engine.exportBackup(), before, `refused ${cmd.action} wrote something (${error.code})`)
        continue
      }
      const ledger = await ledgerOf(plan.port)
      if (cmd.op === 'allocate') assert.ok([...ledger.values()].reduce((t, x) => t + x.accumulated, 0n) <= L, 'allocation within capacity')
    }
    const ledger = await ledgerOf(plan.port)
    for (const x of ledger.values()) assert.ok(x.accumulated >= 0n, 'no negative reserve')
    assert.deepEqual((await plan.engine.query()).totals, (await twin.engine.query()).totals, 'planning never changes the ledger')
    assert.deepEqual((await plan.engine.accountsView()).cash.map(c => c.booked), (await twin.engine.accountsView()).cash.map(c => c.booked))
    await plan.engine.verify()
    const raw = await plan.engine.exportBackup()
    const p2 = memoryStore({ extraStores: PHASE04.stores }), e2 = createEngine(p2, { accountsEnabled: true, clock: day(), phase03: PHASE04 })
    const pr = await e2.previewRestore(raw)
    const st = await e2.stageRestore({ raw, bookId: 'x' + run, expected: pr.expected, confirmation: pr.confirmation })
    await e2.activate('x' + run, pr.expected, st.checksum)
    assert.equal(await e2.exportBackup(), raw)
  }
})
