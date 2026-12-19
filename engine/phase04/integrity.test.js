// Phase 04 · Targeted Financial Integrity Closure (PHASE04-DECISIONS.md D99–D102): the cumulative limit of financial
// coverages, reserve recovery, budget completeness and projection, autonomy without double counting. Node, in-memory
// port; the native IndexedDB race is in qa/native.test.mjs (P04-N2). Synthetic data only.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { command, openAccount, send } from '../accounts/fixtures.js'
import { coverage } from '../phase03/coverage.js'
import { PHASE04 } from './index.js'
import { reserveLedger } from './reserves.js'
import { allocate, dueCoverage } from './coverage.js'
import { autonomy, budgetStatus, planningSnapshot, safeToSpend, simulate } from './planning.js'

const day = today => () => ({ today, timestamp: today + 'T10:00:00.000Z' })
async function book({ bank = '100000', today = '2026-06-10', port = memoryStore({ extraStores: PHASE04.stores }) } = {}) {
  const engine = createEngine(port, { accountsEnabled: true, clock: day(today), phase03: PHASE04 })
  const expected = await engine.context()
  const candidate = await engine.stageEmpty('p04-int', 'Europe/Rome', expected)
  await engine.activate(candidate.bookId, expected, candidate.checksum)
  for (const [id, cls] of [['equity', 'equity'], ['food', 'expense'], ['home', 'expense']])
    await send(engine, command('acc-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await send(engine, { ...openAccount('bank', 'current', bank), account: { id: 'bank', label: 'bank', class: 'asset', monetary: true, currency: 'EUR', openingDate: '2026-05-01' } })
  return { port, engine }
}
const scoped = async (engine, cmd, ctx) => { ctx ??= await engine.context(); return engine.dispatch({ ...cmd, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx) }
const code = async f => { try { await f(); return 'OK' } catch (e) { return e.code ?? e.message } }
const records = async port => port.transaction(['control', 'records'], 'readonly', async tx => tx.list('records', [(await tx.get('control', 'active')).activeBookId]))
// The engine's own reading of the facts is exercised through commands; here the ledger is read with the facts the app
// derives (spent − refunded, reversal) from the engine history.
async function ledgerOf(engine, port) {
  const facts = new Map()
  const rows = await records(port)
  for (const r of rows.filter(x => x.kind === 'reserve-use')) {
    const id = r.value.eventId
    const ev = await port.transaction(['control', 'journal', 'claims'], 'readonly', async tx => {
      const b = (await tx.get('control', 'active')).activeBookId
      return { event: await tx.get('journal', [b, id], 'eventId'), reversal: await tx.get('claims', [b, 'reversal', id]), refund: await tx.get('claims', [b, 'refund-total', id]) }
    })
    const gross = ev.event.postings.filter(p => ['food', 'home'].includes(p.accountId)).reduce((t, p) => t + BigInt(p.minor), 0n)
    const refunded = Object.values(ev.refund?.value ?? {}).reduce((t, v) => t + BigInt(v), 0n)
    facts.set(id, { reversed: Boolean(ev.reversal), net: gross - refunded, replaced: false })
  }
  return reserveLedger(rows, facts)
}
const reserve = (id, key, value = {}) => ({ id, action: 'plan.reserve', key, op: 'put', expectedVersion: 0,
  value: { kind: 'reserve', label: key, target: null, months: null, date: null, recurrenceId: null, usable: false, ...value } })
const allocateCmd = (id, reserveId, minor) => ({ id, action: 'plan.reserveMove', op: 'allocate', reserveId, minor })
const link = (id, eventId, reserveId, minor) => ({ id, action: 'plan.reserveUse', op: 'link', eventId, reserveId, minor })
const expense = (id, minor, categoryId = 'food') => command(id, 'money.record', { movement: { type: 'expense', date: '2026-06-09', accountId: 'bank', categoryId, minor, reason: 'Spesa sintetica' } })
async function twoReserves(engine, each = '5000') {
  await scoped(engine, reserve('ra', 'a')); await scoped(engine, reserve('rb', 'b'))
  await scoped(engine, allocateCmd('ma', 'a', each)); await scoped(engine, allocateCmd('mb', 'b', each))
}
const effectiveOn = (ledger, eventId) => [...ledger.values()].flatMap(e => e.uses.filter(u => u.eventId === eventId)).reduce((t, u) => t + u.effective, 0n)

// ---------------------------------------------------------------- the shared allocation rule
test('D99 · allocate: whole parts within the need; proportional split above it, largest remainder, ties by id', () => {
  assert.deepEqual([...allocate(10000n, [{ id: 'a', minor: 4000n }, { id: 'b', minor: 6000n }])], [['a', 4000n], ['b', 6000n]])
  assert.deepEqual([...allocate(1000n, [{ id: 'a', minor: 2000n }, { id: 'b', minor: 2000n }])], [['a', 500n], ['b', 500n]])
  // 1 cent over two equal parts: the lexically first id takes it (D11).
  assert.deepEqual([...allocate(1n, [{ id: 'b', minor: 5n }, { id: 'a', minor: 5n }])], [['b', 0n], ['a', 1n]])
  assert.deepEqual([...allocate(1001n, [{ id: 'x', minor: 1000n }, { id: 'y', minor: 2000n }])], [['x', 334n], ['y', 667n]])
  assert.deepEqual([...allocate(-5n, [{ id: 'a', minor: 3n }])], [['a', 0n]])
})

// Independent model of cumulative allocations: exhaustive small cases checked against the invariants, not the code.
test('D99 · allocate: invariants on every small case (sum, bounds, monotony in the need, determinism)', () => {
  for (let need = 0n; need <= 12n; need++)
    for (let a = 0n; a <= 6n; a++) for (let b = 0n; b <= 6n; b++) for (let c = 0n; c <= 4n; c++) {
      const parts = [{ id: 'r2', minor: b }, { id: 'r1', minor: a }, { id: 'r3', minor: c }]
      const out = allocate(need, parts)
      const sum = [...out.values()].reduce((t, v) => t + v, 0n)
      const total = a + b + c
      assert.equal(sum, need < total ? need : total, `Σ = min(need, Σ parts) · ${need} ${a} ${b} ${c}`)
      for (const p of parts) assert.ok(out.get(p.id) >= 0n && out.get(p.id) <= p.minor, 'each 0 ≤ a_i ≤ part_i')
      // Proportionality: no allocation is more than one cent away from the exact proportional share.
      if (total > need) for (const p of parts) { const exact = need * p.minor; const got = out.get(p.id) * total; assert.ok(got <= exact + total && got >= exact - total, 'within one cent of the exact share') }
      // D11 largest remainders: a smaller need lowers the total by its difference and no part by more than that.
      if (need > 0n) { const less = allocate(need - 1n, parts); const drop = [...out].reduce((t, [id, v]) => t + v - less.get(id), 0n); assert.ok(drop === (need <= total ? 1n : 0n)) }
      assert.deepEqual([...allocate(need, [...parts].reverse())].sort(), [...out].sort(), 'independent of the order of the parts')
    }
})

// ---------------------------------------------------------------- P04-I01: one expense, several reserves
test('P04-I01 · 23,10 € expense covered twice: the second link is refused, nothing written', async () => {
  const { engine, port } = await book()
  await twoReserves(engine)
  await send(engine, expense('e1', '2310'))
  assert.equal(await code(() => scoped(engine, link('u1', 'e1', 'a', '2310'))), 'OK')
  const before = await engine.exportBackup()
  assert.equal(await code(() => scoped(engine, link('u2', 'e1', 'b', '2310'))), 'RESERVE_USE_EXCEEDS_EXPENSE')
  assert.equal(await code(() => scoped(engine, link('u3', 'e1', 'b', '1'))), 'RESERVE_USE_EXCEEDS_EXPENSE', 'not even one cent above the net')
  assert.equal(await engine.exportBackup(), before, 'a refused link writes nothing')
  const l = await ledgerOf(engine, port)
  assert.equal(effectiveOn(l, 'e1'), 2310n)
  assert.deepEqual([l.get('a').accumulated, l.get('b').accumulated], [2690n, 5000n])
  // Unlinked, the other reserve may take it; the retired link is history, not coverage.
  assert.equal(await code(() => scoped(engine, { id: 'x1', action: 'plan.reserveUse', op: 'unlink', eventId: 'e1', reserveId: 'a' })), 'OK')
  assert.equal(await code(() => scoped(engine, link('u4', 'e1', 'b', '2310'))), 'OK')
  assert.equal(await code(() => scoped(engine, link('u5', 'e1', 'a', '1'))), 'RESERVE_USE_EXCEEDS_EXPENSE')
  await engine.verify()
})

test('P04-I01 · two legitimate coverages within the net are kept (20 + 20 on 40, 10 + 30 on 40)', async () => {
  const { engine, port } = await book()
  await twoReserves(engine)
  await send(engine, expense('e1', '4000'))
  await send(engine, expense('e2', '4000'))
  for (const [id, ev, r, m] of [['u1', 'e1', 'a', '2000'], ['u2', 'e1', 'b', '2000'], ['u3', 'e2', 'a', '1000'], ['u4', 'e2', 'b', '3000']])
    assert.equal(await code(() => scoped(engine, link(id, ev, r, m))), 'OK', id)
  const l = await ledgerOf(engine, port)
  assert.deepEqual([effectiveOn(l, 'e1'), effectiveOn(l, 'e2'), l.get('a').accumulated, l.get('b').accumulated], [4000n, 4000n, 2000n, 0n])
  assert.ok([...l.values()].every(e => e.uses.every(u => u.status === 'valid')))
})

test('P04-I01 · retries and concurrent confirmations: same id → stored result; two links on one context → one passes', async () => {
  const { engine, port } = await book()
  await twoReserves(engine)
  await send(engine, expense('e1', '2310'))
  const ctx = await engine.context()
  const out = await Promise.allSettled([scoped(engine, link('c1', 'e1', 'a', '2310'), ctx), scoped(engine, link('c2', 'e1', 'b', '2310'), ctx)])
  assert.deepEqual(out.map(o => o.status === 'fulfilled' ? 'OK' : o.reason.code).sort(), ['OK', 'STALE_CONTEXT'])
  const [winner, loser] = out[0].status === 'fulfilled' ? [link('c1', 'e1', 'a', '2310'), link('c2', 'e1', 'b', '2310')] : [link('c2', 'e1', 'b', '2310'), link('c1', 'e1', 'a', '2310')]
  assert.equal((await scoped(engine, winner)).retry, true, 'the same command again: its stored result, no second write')
  assert.equal(await code(() => scoped(engine, loser)), 'RESERVE_USE_EXCEEDS_EXPENSE', 'resent on the new context: refused by the cumulative rule')
  assert.equal(effectiveOn(await ledgerOf(engine, port), 'e1'), 2310n)
})

// ---------------------------------------------------------------- D100: reserve recovery
test('D100 · 40 € covered 20 + 20, refund 30: coverage 5 + 5 (never above the net); refund reversed: 20 + 20 again', async () => {
  const { engine, port } = await book()
  await twoReserves(engine)
  await send(engine, expense('e1', '4000'))
  await scoped(engine, link('u1', 'e1', 'a', '2000')); await scoped(engine, link('u2', 'e1', 'b', '2000'))
  await send(engine, command('rf', 'money.record', { movement: { type: 'refund', date: '2026-06-10', originalId: 'e1', minor: '3000', reason: 'Reso', accountId: 'bank', categoryId: 'food' } }))
  let l = await ledgerOf(engine, port)
  assert.equal(effectiveOn(l, 'e1'), 1000n, 'the reserves cover together the net of 10 €, not 20 €')
  assert.deepEqual(l.get('a').uses.map(u => [u.minor, u.effective, u.status]), [[2000n, 500n, 'reduced']])
  assert.deepEqual([l.get('a').accumulated, l.get('b').accumulated], [4500n, 4500n], '15 € back to each reserve')
  // The engine reads the same: 45 € can be released from a, not 45,01 €.
  assert.equal(await code(() => scoped(engine, { id: 'p1', action: 'plan.reserveMove', op: 'release', reserveId: 'a', minor: '4501' })), 'RESERVE_INSUFFICIENT')
  // The refund reversed: the expense costs 40 € again, the original links come back whole (records untouched).
  await scoped(engine, command('rv', 'money.reverse', { originalId: 'rf', date: '2026-06-10', reason: 'Reso annullato' }))
  l = await ledgerOf(engine, port)
  assert.equal(effectiveOn(l, 'e1'), 4000n)
  assert.deepEqual([l.get('a').accumulated, l.get('b').accumulated], [3000n, 3000n])
  await engine.verify()
})

test('D100 · refund reversed after a release: never a negative reserve, never an automatic coverage above capacity', async () => {
  const { engine, port } = await book()
  await twoReserves(engine)
  await send(engine, expense('e1', '4000'))
  await scoped(engine, link('u1', 'e1', 'a', '2000')); await scoped(engine, link('u2', 'e1', 'b', '2000'))
  await send(engine, command('rf', 'money.record', { movement: { type: 'refund', date: '2026-06-10', originalId: 'e1', minor: '3000', reason: 'Reso', accountId: 'bank', categoryId: 'food' } }))
  assert.equal(await code(() => scoped(engine, { id: 'p1', action: 'plan.reserveMove', op: 'release', reserveId: 'a', minor: '4500' })), 'OK')
  await scoped(engine, command('rv', 'money.reverse', { originalId: 'rf', date: '2026-06-10', reason: 'Reso annullato' }))
  const l = await ledgerOf(engine, port)
  // a: 50 − 45 released = 5 € that can still cover; its share (20 €) is cut to 5 €, said «short».
  assert.deepEqual(l.get('a').uses.map(u => [u.effective, u.short, u.status]), [[500n, 1500n, 'short']])
  assert.equal(l.get('a').accumulated, 0n)
  assert.equal(effectiveOn(l, 'e1'), 2500n, 'covered 25 € of 40: the rest is the person’s own money, nothing invented')
  assert.ok([...l.values()].every(e => e.accumulated >= 0n))
})

test('D100 · expense reversal and correction: coverages void, reserves whole again, history kept', async () => {
  const { engine, port } = await book()
  await twoReserves(engine)
  await send(engine, expense('e1', '4000')); await send(engine, expense('e2', '3000'))
  await scoped(engine, link('u1', 'e1', 'a', '2000')); await scoped(engine, link('u2', 'e1', 'b', '2000'))
  await scoped(engine, link('u3', 'e2', 'a', '3000'))
  await scoped(engine, command('rv', 'money.reverse', { originalId: 'e1', date: '2026-06-10', reason: 'Annullo' }))
  await scoped(engine, command('cr', 'money.correct', { originalId: 'e2', reason: 'Importo', movement: { type: 'expense', date: '2026-06-09', minor: '3000', accountId: 'bank', categoryId: 'home', reason: 'Spesa sintetica' } }))
  const l = await ledgerOf(engine, port)
  assert.deepEqual([effectiveOn(l, 'e1'), effectiveOn(l, 'e2'), l.get('a').accumulated, l.get('b').accumulated], [0n, 0n, 5000n, 5000n])
  assert.equal((await records(port)).filter(r => r.kind === 'reserve-use' && r.state === 'active').length, 3, 'the links stay as history')
  // A corrected (replaced) expense takes no new coverage: the replacement is linked instead.
  assert.equal(await code(() => scoped(engine, link('u4', 'e2', 'b', '1'))), 'RESERVE_USE_REVERSED')
})

test('D100 · deterministic split of a reduced net: 3 reserves, odd cents, same result on every replay', () => {
  const rows = [
    ...['a', 'b', 'c'].map(k => ({ kind: 'reserve', key: k, state: 'active', version: 1, value: { kind: 'reserve' } })),
    ...['a', 'b', 'c'].map(k => ({ kind: 'reserve-move', key: 'm' + k, state: 'active', value: { op: 'allocate', reserveId: k, minor: '10000', date: '2026-06-01' } })),
    ...[['c', '3333'], ['a', '3333'], ['b', '3334']].map(([k, m]) => ({ kind: 'reserve-use', key: 'e:' + k, state: 'active', value: { eventId: 'e', reserveId: k, minor: m, date: '2026-06-02' } }))]
  const facts = new Map([['e', { reversed: false, net: 1001n, replaced: false }]])
  const one = reserveLedger(rows, facts), two = reserveLedger([...rows].reverse(), facts)
  const eff = l => ['a', 'b', 'c'].map(k => l.get(k).uses[0].effective)
  assert.deepEqual(eff(one), [334n, 334n, 333n])
  assert.deepEqual(eff(two), eff(one), 'independent of the order of the records')
  assert.equal(eff(one).reduce((t, v) => t + v, 0n), 1001n)
})

// ---------------------------------------------------------------- P04-I02: several reserves, one due
const res = (id, accumulated, recurrenceId = 'rent', usable = false) => ({ id, state: 'active', def: { kind: 'reserve', label: id, recurrenceId, usable }, accumulated, history: [], uses: [] })
const rent = (amount, date = '2026-12-15') => ({ key: 'rent|' + date, recurrenceId: 'rent', due: date, date, amount, estimated: false, kind: 'due', essential: true, label: 'Affitto' })
const input = extra => ({ today: '2026-12-10', horizon: 'month', salaryDate: null, L: 9000n, complete: true, monthConfirmed: true, items: [rent(6000n)], reserves: [res('a', 5000n), res('b', 5000n)], ...extra })

test('P04-I02 · two 50 € reserves on one 60 € due, liquidity 90 €: deficit 10 €, daily 0, excess stays set aside', () => {
  const s = planningSnapshot(input()).sts
  assert.deepEqual([s.status, s.deficit?.amount, s.daily, s.free], ['future', 1000n, 0n, -1000n])
  assert.deepEqual([s.coveredByItems, s.reserved, s.reservedGross], [6000n, 4000n, 10000n], '60 € covered once, 40 € still reserved')
  assert.deepEqual(s.reserves.map(r => [r.id, r.covering, r.counted]), [['a', 3000n, 2000n], ['b', 3000n, 2000n]])
  // The chart path is the same computation: it crosses zero on the due and ends at free.
  assert.equal(s.path.at(-1).minor, s.free)
  assert.ok(s.path.some(p => p.minor < 0n))
})

test('P04-I02 · partial payment of the due: the coverage follows the open residue (30 €), the rest stays reserved', () => {
  const s = planningSnapshot(input({ items: [rent(3000n)] })).sts
  assert.deepEqual([s.coveredByItems, s.reserved, s.free, s.deficit], [3000n, 7000n, -1000n, { date: '2026-12-15', amount: 1000n, current: false }])
  const ok = planningSnapshot(input({ items: [rent(3000n)], L: 12000n })).sts
  assert.deepEqual([ok.status, ok.free], ['ok', 2000n])
})

test('P04-I02 · coverage never above the due, for every grouping (independent check)', () => {
  for (let a = 0n; a <= 8000n; a += 1000n) for (let b = 0n; b <= 8000n; b += 1000n) for (const amount of [0n, 1n, 2500n, 6000n, 12000n]) {
    const c = dueCoverage([{ id: 'a', accumulated: a, dueKey: 'k' }, { id: 'b', accumulated: b, dueKey: 'k' }, { id: 'z', accumulated: 700n, dueKey: null }], [{ key: 'k', amount }])
    const want = a + b < amount ? a + b : amount
    assert.equal(c.total, want)
    assert.ok((c.byReserve.get('a') ?? 0n) <= a && (c.byReserve.get('b') ?? 0n) <= b && !c.byReserve.has('z'))
    const s = safeToSpend({ today: '2026-12-10', end: '2026-12-31', L: 20000n, items: [{ key: 'k', date: '2026-12-12', amount, kind: 'due' }],
      reserves: [{ id: 'a', accumulated: a, dueKey: 'k' }, { id: 'b', accumulated: b, dueKey: 'k' }, { id: 'z', accumulated: 700n, dueKey: null }] })
    assert.equal(s.free, 20000n - amount - (a + b + 700n - want), 'L − C − (reserves − coverage)')
  }
})

test('M4 · the simulation of the same scenario is the same computation (D96, D99)', () => {
  const base = input()
  // A purchase of 20 € funded by reserve a (destined to the due): a can cover 10 € less of the due, the due stays.
  const r = simulate(base, { amount: 2000n, categoryId: 'food', reserveId: 'a' })
  assert.deepEqual([r.before.sts.deficit.amount, r.used, r.after.sts.deficit.amount, r.after.sts.coveredByItems, r.after.sts.reserved], [1000n, 2000n, 1000n, 6000n, 2000n])
  const plain = simulate(base, { amount: 1000n })
  assert.deepEqual([plain.after.sts.deficit.amount, plain.after.sts.daily], [2000n, 0n])
  assert.deepEqual(r.after.sts, planningSnapshot({ ...base, L: 7000n, reserves: [{ ...res('a', 3000n), history: [{ date: '2026-12-10', delta: -2000n, op: 'use', ref: 'simulation' }] }, res('b', 5000n)] }).sts)
})

// ---------------------------------------------------------------- D102: autonomy
const auto = extra => planningSnapshot({ today: '2026-12-10', horizon: 'month', L: 30000n, complete: true, monthConfirmed: true,
  items: [rent(10000n, '2026-12-20')], reserves: [res('a', 10000n)],
  autonomy: { months: ['2026-09', '2026-10', '2026-11'], unclassified: 0n, expenses: 30000n, essential: [10000n, 10000n, 10000n] }, ...extra }).autonomy

test('D102 · L 300, reserve 100 on an essential commitment of 100, E 100/month: 2 months after 30 days, not 1', () => {
  const a = auto()
  assert.deepEqual([a.E, a.W, a.M30, a.V30, a.free, a.freeAfter30, a.emergency, a.emergencyAfter30], [10000n, 20000n, 10000n, 10000n, 20, 20, 20, 20])
  // A usable reserve: back in We already, not added twice.
  const u = auto({ reserves: [res('a', 10000n, 'rent', true)] })
  assert.deepEqual([u.We, u.V30n, u.emergency, u.emergencyAfter30, u.freeAfter30], [30000n, 0n, 30, 20, 20])
  // Without a destined reserve: the commitment is paid from liquidity → 2 months (300 − 100 − 0 reserve … − E).
  const none = auto({ reserves: [] })
  assert.deepEqual([none.W, none.freeAfter30], [30000n, 20])
  // A reserve not destined: kept apart (free), the commitment is subtracted.
  const apart = auto({ reserves: [res('a', 10000n, null)] })
  assert.deepEqual([apart.W, apart.freeAfter30, apart.V30], [20000n, 10, 0n])
  // Two reserves on the commitment: covered once (100), the excess stays a reserve.
  const two = auto({ reserves: [res('a', 10000n), res('b', 5000n)] })
  assert.deepEqual([two.W, two.V30, two.freeAfter30], [15000n, 10000n, 15])
})

test('D102 · the autonomy formula against the model: freeAfter30 = (L − K − R − M30 + V30) / E', () => {
  for (const L of [0n, 15000n, 30000n, 90000n]) for (const A of [0n, 4000n, 10000n, 14000n]) for (const due of [0n, 6000n, 10000n]) {
    const a = autonomy({ L, reservesTotal: A, months: ['a', 'b', 'c'], expenses: 1n, essential: [10000n, 10000n, 10000n], C30: due, C30e: due, V30: A < due ? A : due })
    const want = L - A - (due + (10000n - due > 0n ? 10000n - due : 0n)) + (A < due ? A : due)
    assert.equal(a.freeAfter30, want <= 0n ? 0 : Number(want * 10n / 10000n))
  }
})

// ---------------------------------------------------------------- P04-I03: completeness, pace, projection
test('P04-I03 · a month in progress fully declared up to today has a pace; reasons for N/D are stated', () => {
  const c = coverage({ today: '2026-12-18', firstData: '2026-01-01', declaration: { since: '2026-01-01', until: null, gaps: [] } })
  const r = c.range('2026-12-01', '2026-12-18')
  assert.deepEqual([r.status, r.complete, r.ended], ['partial', true, false], 'complete up to today, not closed')
  const lines = [{ class: 'expense', month: '2026-12', categoryId: 'food', minor: 54000n }]
  const b = budgetStatus({ month: '2026-12', today: '2026-12-18', value: { total: '170000', lines: [] }, lines, paceAvailable: r.complete,
    recurring: () => ({ toDate: 12000n, month: 20000n, recorded: 12000n, open: 8000n }) })
  assert.ok(b.pace, 'pace available while the month runs')
  assert.equal(b.paceReason, null)
  const nd = budgetStatus({ month: '2026-12', today: '2026-12-18', value: { total: '170000', lines: [] }, lines, paceAvailable: false, paceReason: 'coverage' })
  assert.deepEqual([nd.pace, nd.paceReason, nd.projection.available, nd.projection.reason], [null, 'coverage', false, 'coverage'])
  // Differences still to classify: pace and estimate stay, said «Incompleto» with the amount (D25), not N/D.
  const gap = budgetStatus({ month: '2026-12', today: '2026-12-18', value: { total: '170000', lines: [] }, lines, paceAvailable: true, incomplete: 4400n,
    recurring: () => ({ toDate: 12000n, month: 20000n, recorded: 12000n, open: 8000n }) })
  assert.deepEqual([Boolean(gap.pace), gap.projection.available, gap.incomplete], [true, true, 4400n])
  // Days not declared in the month: N/D with its reason (a closed month is not needed, a declared one is).
  const half = coverage({ today: '2026-12-18', firstData: '2026-01-01', declaration: { since: '2026-12-10', until: null, gaps: [] } }).range('2026-12-01', '2026-12-18')
  assert.equal(half.confirmedDays === half.days, false)
})

test('P04-I03 · end-of-month projection: an estimate, deterministic, from the 7th day, with its parts', () => {
  const lines = [{ class: 'expense', month: '2026-12', categoryId: 'food', minor: 54000n }]
  const at = (today, spent = 54000n) => budgetStatus({ month: '2026-12', today, value: { total: '170000', lines: [] }, lines: [{ ...lines[0], minor: spent }],
    recurring: () => ({ toDate: 12000n, month: 20000n, recorded: 12000n, open: 8000n }) }).projection
  const p = at('2026-12-18')
  // S 540 + dues to come (200 − 120) 80 + variable (540 − 120 = 420) × 13 / 18 = 303,33 → 923,33 €
  assert.deepEqual([p.available, p.quality, p.minor, p.coming, p.variable, p.extension, p.state, p.versus], [true, 'estimate', 92333n, 8000n, 42000n, 30333n, 'within', -77667n])
  assert.deepEqual(at('2026-12-18'), p, 'deterministic')
  assert.deepEqual(at('2026-12-06'), { available: false, reason: 'days', elapsed: 6, required: 7 })
  assert.equal(at('2026-12-31').extension, 0n, 'on the last day the projection is what was spent plus what is still due')
  assert.equal(budgetStatus({ month: '2026-11', today: '2026-12-18', value: null, lines }).projection.reason, 'month')
})

// ---------------------------------------------------------------- compatibility: replay, backup, restore, old books
test('Compatibility · coverages after refund: verify, backup → restore identical, same ledger', async () => {
  const { engine, port } = await book()
  await twoReserves(engine)
  await send(engine, expense('e1', '4000'))
  await scoped(engine, link('u1', 'e1', 'a', '2000')); await scoped(engine, link('u2', 'e1', 'b', '2000'))
  await send(engine, command('rf', 'money.record', { movement: { type: 'refund', date: '2026-06-10', originalId: 'e1', minor: '3000', reason: 'Reso', accountId: 'bank', categoryId: 'food' } }))
  await engine.verify()
  const raw = await engine.exportBackup()
  const port2 = memoryStore({ extraStores: PHASE04.stores })
  const e2 = createEngine(port2, { accountsEnabled: true, clock: day('2026-06-11'), phase03: PHASE04 })
  const p = await e2.previewRestore(raw)
  const staged = await e2.stageRestore({ raw, bookId: 'restored', expected: p.expected, confirmation: p.confirmation })
  await e2.activate('restored', p.expected, staged.checksum)
  assert.equal(await e2.exportBackup(), raw)
  const eff = l => [...l.values()].map(e => [e.id, e.accumulated, e.uses.map(u => u.effective)])
  assert.deepEqual(eff(await ledgerOf(e2, port2)), eff(await ledgerOf(engine, port)))
})

// A book of the previous build (21c92f4) holding a double coverage of 23,10 €: the rule of this build cannot replay it.
// D83: protected before any write, nothing changed; its backup is refused by restore (replay), never normalized.
function loadOld() {
  const dump = JSON.parse(readFileSync(new URL('./fixtures/p04-double-coverage-21c92f4.json', import.meta.url)))
  const port = memoryStore({ extraStores: PHASE04.stores })
  const engine = createEngine(port, { accountsEnabled: true, clock: day(dump.today), phase03: PHASE04 })
  return { dump, port, engine, ready: port.transaction(Object.keys(dump.rows), 'readwrite', async tx => { for (const [s, rows] of Object.entries(dump.rows)) for (const r of rows) await tx.put(s, r) }) }
}
test('Compatibility · D83: a 21c92f4 book with a double coverage is protected; its backup is not restored', async () => {
  const { dump, port, engine, ready } = loadOld(); await ready
  const recordsBefore = await port.transaction(['records'], 'readonly', tx => tx.list('records', []))
  const g = await PHASE04.guard(engine, port)
  assert.deepEqual([g.state, g.kind, g.reason], ['protected', 'economic', 'Replay non riuscito: RESERVE_USE_EXCEEDS_EXPENSE'])
  assert.deepEqual((await port.transaction(['records'], 'readonly', tx => tx.list('records', []))).filter(r => r.id !== 'protection:book'), recordsBefore)
  assert.equal(await code(() => scoped(engine, allocateCmd('late', 'a', '1'))), 'BOOK_PROTECTED')
  // Even in this protected book the reading never shows more coverage than the net.
  const l = reserveLedger(recordsBefore, new Map([['e1', { reversed: false, net: 2310n, replaced: false }]]))
  assert.equal(effectiveOn(l, 'e1'), 2310n)
  const fresh = createEngine(memoryStore({ extraStores: PHASE04.stores }), { accountsEnabled: true, clock: day(dump.today), phase03: PHASE04 })
  assert.equal(await code(() => fresh.previewRestore(dump.backup)), 'RESERVE_USE_EXCEEDS_EXPENSE')
})

test('Compatibility · a 21c92f4 planning book without double coverage stays compatible and writable', async () => {
  const { engine, port } = await book()
  await twoReserves(engine)
  await send(engine, expense('e1', '4000'))
  await scoped(engine, link('u1', 'e1', 'a', '2000'))
  const g = await PHASE04.guard(engine, port)
  assert.deepEqual([g.state, g.verified], ['compatible', true])
  assert.equal(await code(() => scoped(engine, link('u2', 'e1', 'b', '2000'))), 'OK')
})

// ---------------------------------------------------------------- D101 final targeted fix: parts of the dues
test('D101 · recorded recurring = expense lines of the month of linked payments (refund, reversal), never transfers or replacements', async () => {
  const { recordedRecurring, openDues } = await import('./planning.js')
  const L = (id, minor, extra = {}) => ({ id, rootId: id, kind: 'expense', class: 'expense', month: '2026-12', categoryId: 'home', minor, ...extra })
  const lines = [L('p1', 10000n), L('r1', -3000n, { rootId: 'p1', kind: 'refund' }), L('v1', 2500n), L('p2', 4000n, { month: '2026-11' }),
    L('x1', -4000n, { rootId: 'p2', kind: 'reversal' }), L('c1', 5000n, { rootId: 'p3', kind: 'expense' }), L('t1', 9000n, { class: 'asset' }), L('p4', 800n, { categoryId: 'food' })]
  const payments = new Set(['p1', 'p2', 'p3', 'p4', 't1'])
  // p1 100 − refund 30; p2 (paid in November) reversed in December −40; c1 is a replacement (not a payment); t1 no expense.
  assert.equal(recordedRecurring(lines, payments, '2026-12'), 10000n - 3000n - 4000n + 800n)
  assert.equal(recordedRecurring(lines, payments, '2026-12', 'home'), 3000n)
  const items = [{ sign: -1n, settled: false, date: '2026-12-05', amount: 10000n }, { sign: -1n, settled: false, date: '2026-12-28', amount: 6000n },
    { sign: -1n, settled: true, date: '2026-12-03', amount: 3900n }, { sign: -1n, settled: false, date: '2027-01-05', amount: 7000n },
    { sign: 1n, settled: false, date: '2026-12-27', amount: 245000n }, { sign: -1n, settled: false, date: '2026-11-20', amount: 1500n }]
  assert.equal(openDues(items, '2026-12-31'), 10000n + 6000n + 1500n, 'overdue of any age and the rest of the month; never settled, January or incomes')
})
test('D101 · P = S + O + ⌊max(0, S − Rc)·(G − g)/g⌋: an unpaid due adds itself once, a paid one is never extended', () => {
  const at = (S, recorded, open) => budgetStatus({ month: '2026-12', today: '2026-12-18', value: { total: '170000', lines: [] },
    lines: [{ class: 'expense', month: '2026-12', categoryId: 'food', minor: S }], recurring: () => ({ toDate: 0n, month: 0n, recorded, open }) }).projection.minor
  const p0 = at(87299n, 0n, 1099n)
  assert.equal(p0, 151447n)
  assert.equal(at(87299n, 0n, 11099n) - p0, 10000n, 'overdue unpaid 100 €: + 100 €')
  assert.equal(at(97299n, 10000n, 1099n) - p0, 10000n, 'paid 100 €: + 100 €, not extended')
  assert.equal(at(91299n, 4000n, 7099n) - p0, 10000n, 'partial 40 of 100: + 100 € in all')
  assert.equal(at(88398n, 1099n, 0n), p0, 'the due of today paid: the same estimate')
})
