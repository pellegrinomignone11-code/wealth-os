// Phase 05 · core mandate C1–C5 (P05-CORE-MANDATE.md, PO directive of 20/12/2026). Contract tests on the real engine
// (in-memory port): every expected figure is written by hand from the mandate, never computed with production formulas.
// Replay, backup and the independent oracle (oracle.test-util.js) are checked on the same books. Synthetic data only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { command, instrument, openAccount, send } from '../accounts/fixtures.js'
import { readRadar, conditionsIn } from '../phase03/read.js'
import { calendar } from '../phase03/radar.js'
import { PHASE05 } from './index.js'
import { CAPABILITIES } from './schema.js'
import { readRows, wealthModel, periodBridge } from './read.js'
import { correctionResult } from './commands.js'
import { decimal, ONE } from './decimal.js'
import { hround, oracle, text } from './oracle.test-util.js'

const TODAY = '2026-06-10'
const day = today => () => ({ today, timestamp: today + 'T10:00:00.000Z' })
// legacy: the book starts as a Foundation (pre-accounts) book holding an aggregate «Investimenti» of 5.000 €, then is
// promoted to the accounts dataset (stagePromotion), as a book coming from V4 would: the only way such an aggregate exists.
async function book({ bank = '300000', today = TODAY, legacy = false } = {}) {
  const port = memoryStore({ extraStores: PHASE05.stores })
  const engine = createEngine(port, { accountsEnabled: true, clock: day(today), phase03: PHASE05 })
  const technical = [['equity', 'equity'], ['food', 'expense'], ['fees', 'expense'], ['salary', 'income'], ['home', 'expense']]
  if (legacy) {
    const foundation = createEngine(port, { clock: day(today) })
    const e0 = await foundation.context()
    const c0 = await foundation.stageEmpty('legacy', 'Europe/Rome', e0)
    await foundation.activate(c0.bookId, e0, c0.checksum)
    await send(foundation, command('acc-equity', 'account', { account: { id: 'equity', class: 'equity', label: 'equity', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
    await send(foundation, command('legacy', 'account', { account: { id: 'inv-legacy', class: 'asset', label: 'Investimenti (aggregato)', currency: 'EUR', openingDate: '2026-01-01', monetary: false } }))
    await send(foundation, command('legacy-open', 'post', { event: { id: 'legacy-open', kind: 'opening', date: '2026-01-01', reason: 'Saldo legacy', postings: [{ accountId: 'inv-legacy', minor: '500000' }, { accountId: 'equity', minor: '-500000' }] } }))
    const e1 = await engine.context()
    const promoted = await engine.stagePromotion('p05', e1)
    await engine.activate(promoted.bookId, e1, promoted.checksum)
    technical.shift()
  } else {
    const expected = await engine.context()
    const candidate = await engine.stageEmpty('p05', 'Europe/Rome', expected)
    await engine.activate(candidate.bookId, expected, candidate.checksum)
  }
  for (const [id, cls] of technical)
    await send(engine, command('acc-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await send(engine, { ...openAccount('bank', 'current', bank), account: { id: 'bank', label: 'bank', class: 'asset', monetary: true, currency: 'EUR', openingDate: '2026-01-01' } })
  for (const [role, label] of [['gains', 'Plusvalenze'], ['losses', 'Minusvalenze'], ['income', 'Proventi'], ['taxes', 'Imposte'], ['interest', 'Interessi passivi'], ['costs', 'Costi dei finanziamenti']])
    await scoped(engine, { id: 'setup-' + role, action: 'wealth.setup', role, accountId: 'p5-' + role, label, openingDate: '2026-01-01' })
  return { port, engine }
}
const scoped = async (engine, cmd) => { const ctx = await engine.context(); return engine.dispatch({ ...cmd, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx) }
const code = async f => { try { await f(); return 'OK' } catch (e) { return e.code ?? e.message } }
const rows = port => readRows(port)
const model = async (port, today = TODAY) => wealthModel(await rows(port), today)
const bal = async (port, id) => (await rows(port)).balances.get(id) ?? 0n
const core = async engine => BigInt((await engine.query()).totals.netWorth)
const dump = async port => { const r = await rows(port); return JSON.stringify([[...r.balances].map(([k, v]) => [k, String(v)]).sort(), r.records.map(x => [x.id, x.state, x.version]).sort(), r.events.length]) }
// The book replays identically from its backup (same balances, records and events): the replay of every new command.
async function replays(engine, port) {
  const backup = await engine.exportBackup((await engine.context()).activeBookId)
  const fresh = memoryStore({ extraStores: PHASE05.stores })
  const other = createEngine(fresh, { accountsEnabled: true, clock: day(TODAY), phase03: PHASE05 })
  const preview = await other.previewRestore(backup)
  const staged = await other.stageRestore({ bookId: 'replayed', raw: backup, expected: await other.context(), confirmation: preview.confirmation })
  await other.activate(staged.bookId, await other.context(), staged.checksum)
  await other.verify(staged.bookId)
  assert.equal(await dump(fresh), await dump(port), 'backup → restore → same book')
  return backup
}
const loan = (id, extra = {}) => ({ id, action: 'wealth.financing', financingId: 'nuovo', expectedVersion: 0, value: { nature: 'loan', label: 'Prestito nuovo', assets: [] },
  disburse: { date: '2026-06-01', debt: '100000', costs: '1000', received: '99000', settlementId: 'bank' },
  terms: { from: '2026-06-01', rate: '0', rateType: 'fixed', m: 12, n: 4, firstDue: '2026-07-01', payment: '25000', cost: '0' }, ...extra })

// ---------------------------------------------------------------- C1
test('C1 · P05-D01: 990 € received, 1.000 € owed, 10 € costs → PN −10 €, never income; atomic and idempotent', async () => {
  const { engine, port } = await book()
  const pn0 = await core(engine)
  // Refused before anything is written: costs that are not the difference, a leasing, an income account as cost.
  assert.equal(await code(() => scoped(engine, loan('bad1', { disburse: { date: '2026-06-01', debt: '100000', costs: '1000', received: '100000', settlementId: 'bank' } }))), 'DISBURSEMENT_INVALID')
  assert.equal(await code(() => scoped(engine, loan('bad2', { value: { nature: 'leasing', label: 'L', assets: [] } }))), 'FINANCING_LEASING_NOT_OWNED')
  assert.equal(await code(() => scoped(engine, loan('bad3', { disburse: { date: '2026-06-01', debt: '100000', costs: '1000', received: '99000', settlementId: 'bank', costAccountId: 'salary' } }))), 'ACCOUNT_NOT_AVAILABLE')
  assert.ok(!(await rows(port)).accounts.some(a => a.id === 'p5.nuovo'), 'atomic: no liability account left by a refused command')
  const r = await scoped(engine, loan('d1'))
  const m = await model(port)
  const f = m.financings.find(x => x.id === 'nuovo')
  assert.equal(await bal(port, 'bank'), 300000n + 99000n, 'cash + 990 €')
  assert.equal(f.owed, 100000n, 'debt 1.000 €')
  assert.equal(await bal(port, 'p5-costs'), 1000n, 'costs 10 € on the costs account')
  assert.equal(m.now.netWorth - pn0, -1000n, 'PN − 10 €')
  assert.equal(await core(engine), m.now.netWorth, 'same PN as Home')
  for (const id of ['salary', 'p5-income', 'p5-gains']) assert.equal(await bal(port, id), 0n, `no income on ${id}`)
  const b = periodBridge(await rows(port), m, '2026-05-31', TODAY)
  assert.equal(b.buckets.income, 0n); assert.equal(b.buckets.finance, -1000n); assert.equal(b.unattributed, 0n)
  // Idempotent: the same command returns its receipt; the same id with another content is refused.
  const again = await scoped(engine, loan('d1'))
  assert.equal(again.retry, true); assert.deepEqual(again.eventIds, r.eventIds)
  assert.notEqual(await code(() => scoped(engine, loan('d1', { disburse: { date: '2026-06-01', debt: '200000', costs: '1000', received: '199000', settlementId: 'bank' } }))), 'OK')
  assert.equal(await bal(port, 'bank'), 399000n, 'nothing posted twice')
  // A second disbursement of the same financing is not a new one (identity never moves).
  assert.equal(await code(() => scoped(engine, loan('d2', { expectedVersion: 1 }))), 'FINANCING_INVALID')
  await replays(engine, port)
})

test('C1 · reversal: generic correction refused; domain reversal only while the debt has no repayment', async () => {
  const { engine, port } = await book()
  const pn0 = await core(engine)
  await scoped(engine, loan('d1'))
  assert.equal(await code(() => scoped(engine, { id: 'g1', action: 'money.reverse', originalId: 'd1', date: TODAY, reason: 'Storno' })), 'CORRECTION_REQUIRES_DOMAIN_WORKFLOW')
  await scoped(engine, { id: 'i1', action: 'wealth.installment', financingId: 'nuovo', expectedVersion: 1, dueKey: '2026-07-01', date: '2026-06-05', principal: '25000', interest: '0', cost: '0', settlementId: 'bank' })
  assert.equal(await code(() => scoped(engine, { id: 'c1', action: 'wealth.cancel', financingId: 'nuovo', expectedVersion: 2, date: TODAY, reason: 'Annullato' })), 'DISBURSEMENT_HAS_REPAYMENTS')
  // The repayment is reversed first (its own traceable correction), then the disbursement can be reversed.
  await scoped(engine, { id: 'g2', action: 'money.reverse', originalId: 'i1', date: TODAY, reason: 'Rata annullata' })
  await scoped(engine, { id: 'c1', action: 'wealth.cancel', financingId: 'nuovo', expectedVersion: 2, date: TODAY, reason: 'Annullato' })
  const m = await model(port)
  const f = m.financings.find(x => x.id === 'nuovo')
  assert.equal(f.state, 'cancelled'); assert.equal(f.owed, 0n); assert.deepEqual(f.open, [])
  assert.deepEqual(f.pending, []); assert.equal(m.indicators.serviceMonthly, 0n, 'a cancelled loan has no debt service')
  assert.equal(await bal(port, 'bank'), 300000n); assert.equal(await core(engine), pn0, 'everything back: nothing left of the loan')
  assert.equal(await code(() => scoped(engine, { id: 'c2', action: 'wealth.cancel', financingId: 'nuovo', expectedVersion: 3, date: TODAY, reason: 'Ancora' })), 'FINANCING_NOT_FOUND')
  await replays(engine, port)
})

// ---------------------------------------------------------------- C2
async function mortgage(engine, { balance = '100000' } = {}) {
  await scoped(engine, { id: 'f1', action: 'wealth.financing', financingId: 'mutuo', expectedVersion: 0, value: { nature: 'mortgage', label: 'Mutuo', assets: [] },
    open: { date: '2026-01-01', balance, equityId: 'equity' },
    terms: { from: '2026-01-01', rate: '0.02', rateType: 'fixed', m: 12, n: 24, firstDue: '2026-05-10', payment: '42000', cost: '0' } })
}
test('C2 · 420 € expense aligned to 250 € principal + 170 € interest: no new outflow, debt −250, spending 170, one installment', async () => {
  const { engine, port } = await book()
  await mortgage(engine)
  await send(engine, command('e1', 'money.record', { movement: { type: 'expense', date: '2026-05-10', accountId: 'bank', categoryId: 'home', minor: '42000', reason: 'Addebito rata' } }))
  await scoped(engine, { id: 'v1', action: 'wealth.verify', financingId: 'mutuo', expectedVersion: 1, eventId: 'e1', dueKey: '2026-05-10' })
  const bank0 = await bal(port, 'bank'), pn0 = await core(engine)
  const align = { id: 'al1', action: 'wealth.align', financingId: 'mutuo', expectedVersion: 2, eventId: 'e1', dueKey: null, principal: '25000', interest: '17000', cost: '0' }
  assert.equal(await code(() => scoped(engine, { ...align, principal: '25000', interest: '16000' })), 'ALIGN_TOTAL_MISMATCH')
  const r = await scoped(engine, align)
  const m = await model(port)
  const f = m.financings.find(x => x.id === 'mutuo')
  assert.equal(await bal(port, 'bank'), bank0, 'no new cash outflow')
  assert.equal(f.owed, 75000n, 'debt − 250 €')
  assert.equal(await bal(port, 'home'), 0n, 'the generic expense of 420 € is reversed')
  assert.equal(await bal(port, 'p5-interest'), 17000n, 'effective spending 170 €')
  assert.equal(await core(engine) - pn0, 25000n, 'PN: the 250 € of principal were never a cost')
  const due = f.dues.find(d => d.key === '2026-05-10')
  assert.equal(due.state, 'paid'); assert.equal(due.paid, 42000n, 'one installment of 420 € for the due')
  assert.equal(f.installments.filter(i => !i.reversed).length, 1, 'the «in verifica» row is superseded: one installment counted')
  assert.equal(f.verifying, 0)
  const again = await scoped(engine, align)
  assert.equal(again.retry, true, 'idempotent retry'); assert.deepEqual(again.eventIds, r.eventIds)
  assert.equal(await code(() => scoped(engine, { ...align, id: 'al2', expectedVersion: 3 })), 'ALIGN_INVALID', 'already aligned (reversed original)')
  await replays(engine, port)
})

test('C2 · never on a movement held by another contract or in a closed period', async () => {
  const { engine, port } = await book()
  await mortgage(engine)
  const exp = (id, date = '2026-05-20', extra = {}) => send(engine, command(id, 'money.record', { movement: { type: 'expense', date, accountId: 'bank', categoryId: 'home', minor: '42000', reason: 'Spesa', ...extra } }))
  const align = (id, eventId, v = 1) => scoped(engine, { id, action: 'wealth.align', financingId: 'mutuo', expectedVersion: v, eventId, dueKey: null, principal: '25000', interest: '17000', cost: '0' })
  // Refunded movement.
  await exp('e-ref')
  await send(engine, command('r-ref', 'money.record', { movement: { type: 'refund', date: '2026-05-21', originalId: 'e-ref', accountId: 'bank', categoryId: 'home', minor: '1000', reason: 'Rimborso' } }))
  assert.equal(await code(() => align('a1', 'e-ref')), 'ALIGN_NOT_ALLOWED')
  // Card movement (debit card: an expense with a card claim).
  await send(engine, command('k1', 'card.contract', { contract: { id: 'deb', type: 'debit', label: 'Debito', funding: 'bank', liability: null, limitMinor: null }, openingMinor: '0' }))
  await send(engine, command('k2', 'card.add', { instrument: instrument('deb-card', 'deb') }))
  await send(engine, command('e-card', 'money.record', { movement: { type: 'expense', date: '2026-05-22', cardId: 'deb-card', categoryId: 'home', minor: '42000', reason: 'Carta' } }))
  assert.equal(await code(() => align('a2', 'e-card')), 'ALIGN_NOT_ALLOWED')
  // A due of a Radar recurrence (D77).
  await scoped(engine, { id: 'rec', action: 'meta.put', kind: 'recurrence', key: 'bolletta', contract: 'lifecycle', expectedVersion: 0, value: recurrence('bolletta', '2026-05-23', '42000') })
  await exp('e-d77', '2026-05-23')
  const st = await readRadar(port, (await engine.context()).activeBookId)
  await scoped(engine, { id: 'lk', action: 'plan.occurrence', contract: 'd77', recurrenceId: 'bolletta', due: '2026-05-23', decision: 'link', eventId: 'e-d77', confirmed: conditionsIn(st, 'bolletta', '2026-05-23') })
  assert.equal(await code(() => align('a3', 'e-d77')), 'ALIGN_NOT_ALLOWED')
  // Not an expense; a closed period (the core keeps the original's month closed).
  assert.equal(await code(() => align('a4', 'f1')), 'ALIGN_INVALID')
  await exp('e-old', '2026-03-10')
  await send(engine, command('close-3', 'close', { month: '2026-01', anomalies: [], reason: '' }))
  await send(engine, command('close-4', 'close', { month: '2026-02', anomalies: [], reason: '' }))
  await send(engine, command('close-5', 'close', { month: '2026-03', anomalies: [], reason: '' }))
  assert.equal(await code(() => align('a5', 'e-old')), 'CLOSED_ORIGINAL')
  assert.equal((await model(port)).financings[0].installments.length, 0, 'nothing written by any refused alignment')
})

// ---------------------------------------------------------------- C3
const trade = (id, version, op, create) => ({ id, action: 'wealth.trade', positionId: 'etf', expectedVersion: version, equityId: 'equity',
  op: { currency: 'EUR', settlementId: 'bank', ...(op.fee && op.fee !== '0' ? { feeAccountId: 'fees' } : {}), ...op }, ...(create ? { create: { class: 'instrument', type: 'etf', label: 'ETF Mondo', broker: 'A', currency: 'EUR' } } : {}) })
async function portfolio(engine) {
  await scoped(engine, trade('b1', 0, { type: 'buy', date: '2026-06-01', quantity: '10', price: '100', amount: '100000', fee: '500' }, true))
  await scoped(engine, { id: 'v1', action: 'wealth.value', positionId: 'etf', expectedVersion: 1, equityId: 'equity', op: { date: '2026-06-05', price: '120', currency: 'EUR', amount: '120000' }, confirmed: { delta: '20000' } })
  await scoped(engine, { id: 'i1', action: 'wealth.income', positionId: 'etf', expectedVersion: 2, op: { date: '2026-06-06', gross: '3000', tax: '0', accountId: 'bank' } })
  await scoped(engine, { ...trade('s1', 3, { type: 'sell', date: '2026-06-07', quantity: '4', price: '120', amount: '48000', fee: '200', tax: '0' }), confirmed: { cost: '40000', overlay: '8000' } })
  return { cmd: (id, replacement, confirmed, extra = {}) => ({ id, action: 'wealth.correct', positionId: 'etf', expectedVersion: 4, op: 1, replacement, confirmed, reason: 'Quantità errata', ...extra }) }
}
test('C3 · D10: a wrong purchase corrected; the chain (valuation, income, sale) recomputed; compensated, traceable, replayable', async () => {
  const { engine, port } = await book()
  const { cmd } = await portfolio(engine)
  const before = await model(port)
  const bank0 = await bal(port, 'bank')
  // Hand computation: buy 12 @ 100 = 1.200 (fee 5); value at 120 → 1.440 (overlay 240); sell 4: released cost 400,
  // overlay 80, realized gross 480 − 400 = 80; left 8, cost 800, overlay 160, carrying 960.
  const confirmed = { quantity: '8', carrying: '96000', realized: '8000' }
  // The preview the app shows (correctionResult, the command's own rules on the read model) gives the hand figures.
  assert.deepEqual(correctionResult(before.positions[0].ops, 1, { quantity: '12' }).confirmed, confirmed)
  assert.throws(() => correctionResult(before.positions[0].ops, 1, { quantity: '3' }), { code: 'POSITION_QUANTITY_EXCEEDED' })
  assert.equal(await code(() => scoped(engine, cmd('c1', { quantity: '12' }, { ...confirmed, carrying: '1' }))), 'WEALTH_PREVIEW_CHANGED')
  await scoped(engine, cmd('c1', { quantity: '12' }, confirmed))
  const m = await model(port)
  const p = m.positions.find(x => x.id === 'etf')
  assert.equal(p.results.quantity, 8n * ONE); assert.equal(p.results.cost, 80000n); assert.equal(p.results.unrealized, 16000n)
  assert.equal(p.results.realizedGross, 8000n); assert.equal(p.carrying, 96000n); assert.equal(p.consistent, true, 'ledger = recomputed chain')
  assert.equal(p.results.fees, 700n, 'fees once each'); assert.equal(p.results.incomeGross, 3000n, 'income unchanged')
  assert.equal(await bal(port, 'bank') - bank0, -20000n, 'cash: only the 2 more units bought (−200 €)')
  // Old figures (before): 6 left, realized 80 (= 480 − 400): the correction moved what depends on the quantity only.
  assert.equal(before.positions[0].results.quantity, 6n * ONE)
  // Nothing rewritten: the old operations stay (void, with who voided them), the old events are reversed on their dates.
  const r = await rows(port)
  const ops = r.records.filter(x => x.kind === 'p5-op' && x.key.startsWith('etf:'))
  assert.deepEqual(ops.filter(o => o.state === 'void').map(o => o.key).sort(), ['etf:1', 'etf:2', 'etf:3', 'etf:4'])
  for (const id of ['b1', 'v1']) assert.ok(r.reversed.has(id), `${id} compensated`)
  // The sale releases 400 € of cost and 80 € of overlay in both chains (4/10 of 1.000 and 200, 4/12 of 1.200 and 240):
  // its postings do not change, so its event is kept, like the income's. Only what changed is compensated.
  for (const id of ['s1', 'i1']) assert.ok(!r.reversed.has(id), `${id} unaffected: its event is kept`)
  assert.equal(r.events.find(e => e.id === 'c1.r1').date, '2026-06-01', 'the purchase is compensated on its own date')
  assert.equal(await core(engine), m.now.netWorth)
  await replays(engine, port)
})

test('C3 · blocked: negative quantity at a date, closed period, generic reversal; nothing written', async () => {
  const { engine, port } = await book()
  const { cmd } = await portfolio(engine)
  const d0 = await dump(port)
  assert.equal(await code(() => scoped(engine, cmd('c1', { quantity: '3' }, { quantity: '0', carrying: '0', realized: null }))), 'POSITION_QUANTITY_EXCEEDED')
  assert.equal(await code(() => scoped(engine, { id: 'g', action: 'money.reverse', originalId: 's1', date: TODAY, reason: 'x' })), 'CORRECTION_REQUIRES_DOMAIN_WORKFLOW')
  assert.equal(await code(() => scoped(engine, { ...cmd('c2', { quantity: '12' }, { quantity: '8', carrying: '96000', realized: '8000' }), op: 4, replacement: { quantity: '20' } })), 'POSITION_QUANTITY_EXCEEDED')
  assert.equal(await dump(port), d0, 'refused corrections leave the book unchanged')
  const { engine: e2, port: p2 } = await book({ today: '2026-07-15' })
  const c = await portfolio(e2)
  await send(e2, command('close-1', 'close', { month: '2026-01', anomalies: [], reason: '' }))
  for (const mm of ['02', '03', '04', '05', '06']) await send(e2, command('close-' + mm, 'close', { month: '2026-' + mm, anomalies: [], reason: '' }))
  assert.equal(await code(() => scoped(e2, c.cmd('c1', { quantity: '12' }, { quantity: '8', carrying: '96000', realized: '8000' }))), 'PERIOD_CLOSED')
  void p2
})

test('C3 · generative: 40 positions, a random operation corrected; the ledger and the model match the independent oracle', async () => {
  let seed = 11
  // Park–Miller: exact in double precision (48271 · 2^31 < 2^53), so every kind of operation is drawn.
  const rnd = n => { seed = (seed * 48271) % 2147483647; return seed % n }
  const kinds = new Set(), outcomes = { OK: 0, blocked: 0 }
  for (let c = 0; c < 40; c++) {
    const { engine, port } = await book({ bank: '90000000' })
    const ops = []
    let held = 0n, version = 0
    const n = 3 + rnd(6)
    for (let k = 0; k < n; k++) {
      const date = `2026-05-${String(1 + k * 2).padStart(2, '0')}`
      const kind = held === 0n ? 'buy' : ['buy', 'sell', 'value', 'income'][rnd(4)]
      const price = String(10 + rnd(200))
      if (kind === 'buy') { const q = BigInt(1 + rnd(40)) * ONE; held += q; ops.push({ type: 'buy', date, q, price }) }
      if (kind === 'sell') { const q = rnd(3) === 0 ? held : (held * BigInt(1 + rnd(90)) / 100n / ONE) * ONE || held; held -= q; ops.push({ type: 'sell', date, q, price }) }
      if (kind === 'value') ops.push({ type: 'value', date, price })
      if (kind === 'income') ops.push({ type: 'income', date, amount: BigInt(1 + rnd(5000)) })
    }
    // Recorded through the real commands.
    let q = 0n
    const rin = []
    for (const [k, o] of ops.entries()) {
      const cents = qq => hround(qq * decimal(o.price) * 100n, ONE * ONE)
      if (o.type === 'buy' || o.type === 'sell') {
        // A sale is confirmed with the cost and overlay the independent oracle releases, not with the engine's preview.
        const held = oracle(rin)
        const confirmed = o.type === 'sell' ? { confirmed: { cost: String(o.q === held.qty ? held.cost : hround(held.cost * o.q, held.qty)), overlay: String(o.q === held.qty ? held.ov : hround(held.ov * o.q, held.qty)) } } : {}
        await scoped(engine, { ...trade(`t${k}`, version, { type: o.type, date: o.date, quantity: text(o.q), price: o.price, amount: String(cents(o.q)), fee: '100', tax: '0' }, version === 0), ...confirmed })
        rin.push({ type: o.type, q: o.q, amount: cents(o.q), fee: 100n })
        q += o.type === 'buy' ? o.q : -o.q
        kinds.add(o.type)
      }
      if (o.type === 'income') { rin.push({ type: 'income', amount: o.amount }); kinds.add('income') }
      if (o.type === 'value') {
        if (q === 0n) continue
        rin.push({ type: 'value', amount: cents(q) }); kinds.add('value')
        const p = wealthModel(await rows(port), TODAY).positions[0]
        await scoped(engine, { id: `t${k}`, action: 'wealth.value', positionId: 'etf', expectedVersion: version, equityId: 'equity', op: { date: o.date, price: o.price, currency: 'EUR', amount: String(cents(q)) }, confirmed: { delta: String(cents(q) - p.carrying) } })
      }
      if (o.type === 'income') await scoped(engine, { id: `t${k}`, action: 'wealth.income', positionId: 'etf', expectedVersion: version, op: { date: o.date, gross: String(o.amount), tax: '0', accountId: 'bank' } })
      version++
    }
    // A random buy or sell gets another quantity (the chain must stay ≥ 0 at every date for the oracle case).
    const recorded = wealthModel(await rows(port), TODAY).positions[0].ops
    const targets = recorded.filter(o => o.type === 'buy')
    const t = targets[rnd(targets.length)]
    const newQ = BigInt(1 + rnd(40)) * ONE
    const corrected = recorded.map(o => o.n === t.n ? { ...o, quantity: text(newQ) } : o)
    // Oracle input: quantities and values recomputed by hand from the price of each operation.
    let hq = 0n, valid = true
    const oin = []
    for (const o of corrected) {
      const qq = o.quantity ? decimal(o.quantity) : 0n
      const cents = x => hround(x * decimal(o.price ?? '0') * 100n, ONE * ONE)
      if (o.type === 'buy') { hq += qq; oin.push({ type: 'buy', q: qq, amount: cents(qq), fee: 100n }) }
      if (o.type === 'sell') { if (qq > hq) valid = false; hq -= qq; oin.push({ type: 'sell', q: qq, amount: cents(qq), fee: 100n }) }
      if (o.type === 'value') { if (hq === 0n) valid = false; oin.push({ type: 'value', amount: cents(hq) }) }
      if (o.type === 'income') oin.push({ type: 'income', amount: BigInt(o.amount) })
    }
    const result = valid ? oracle(oin) : null
    const confirmed = result ? { quantity: text(result.qty), carrying: String(result.carrying), realized: String(result.realized) } : { quantity: '0', carrying: '0', realized: null }
    const out = await code(() => scoped(engine, { id: 'fix', action: 'wealth.correct', positionId: 'etf', expectedVersion: version, op: t.n, replacement: { quantity: text(newQ) }, confirmed, reason: 'Correzione' }))
    if (!valid) { assert.equal(out, 'POSITION_QUANTITY_EXCEEDED', `case ${c}: blocked`); outcomes.blocked++; continue }
    assert.equal(out, 'OK', `case ${c}`); outcomes.OK++
    const p = wealthModel(await rows(port), TODAY).positions[0]
    assert.equal(p.s.qty, result.qty, `case ${c} qty`); assert.equal(p.s.cost, result.cost, `case ${c} cost`)
    assert.equal(p.carrying, result.carrying, `case ${c} ledger carrying`); assert.equal(p.results.total, result.total, `case ${c} result`)
    assert.equal(p.consistent, true); assert.equal(await core(engine), wealthModel(await rows(port), TODAY).now.netWorth)
  }
  // Not vacuous: every kind of operation was recorded, and both outcomes (recomputed, blocked) occurred.
  assert.deepEqual([...kinds].sort(), ['buy', 'income', 'sell', 'value'])
  assert.ok(outcomes.OK >= 10 && outcomes.blocked >= 1, JSON.stringify(outcomes))
})

// ---------------------------------------------------------------- C4
function recurrence(label, anchor, minor, extra = {}) {
  return { label, kind: 'bill', minor, estimate: false, schedule: { anchor, frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null,
    categoryId: 'home', state: 'active', until: null, endedOn: null, ...extra }
}
async function bound(engine, port) {
  await mortgage(engine, { balance: '1000000' })
  await scoped(engine, { id: 'rec', action: 'meta.put', kind: 'recurrence', key: 'rata', contract: 'lifecycle', expectedVersion: 0, value: recurrence('Rata mutuo (Radar)', '2026-05-10', '42000') })
  const state = async () => readRadar(port, (await engine.context()).activeBookId)
  const radar = async (days = 45) => { const s = await state(); return calendar(s.recurrences, TODAY, days, s.decisions, { versions: s.versions, changedOn: s.changedOn }) }
  const pay = async (id, version, due, date, principal, interest, difference) => scoped(engine, { id, action: 'wealth.installment', financingId: 'mutuo', expectedVersion: version, dueKey: due, date,
    principal, interest, cost: '0', settlementId: 'bank', occurrence: { ...(difference ? { difference } : {}), confirmed: conditionsIn(await state(), 'rata', due) } })
  return { radar, pay, state }
}
const openOut = items => items.filter(i => i.sign < 0n && !i.settled && !i.confirmed)
test('C4 · a 420 € installment (250 + 170) covers a 420 € Radar due: cash 420, debt −250, spending 170; one commitment', async () => {
  const { engine, port } = await book()
  const { radar, pay, state } = await bound(engine, port)
  // Before the binding the same installment would be two commitments (the financing's own calendar and the recurrence).
  let m = await model(port)
  assert.ok(m.financings[0].open.some(d => d.key === '2026-06-10'), 'own calendar: the June due is a commitment of the financing')
  assert.equal(await code(() => scoped(engine, { id: 'bx', action: 'wealth.bind', financingId: 'mutuo', expectedVersion: 1, recurrenceId: 'nessuna', from: '2026-05-01' })), 'FINANCING_BIND_INVALID')
  await scoped(engine, { id: 'bind', action: 'wealth.bind', financingId: 'mutuo', expectedVersion: 1, recurrenceId: 'rata', from: '2026-05-01' })
  m = await model(port)
  assert.deepEqual(m.financings[0].open, [], 'from the binding on, no commitment of the financing\'s own calendar')
  assert.equal(m.financings[0].pending.length > 0, true, 'the model still knows the dues (simulations, plan)')
  const bank0 = await bal(port, 'bank'), pn0 = await core(engine)
  await pay('i5', 2, '2026-05-10', '2026-05-10', '25000', '17000')
  m = await model(port)
  assert.equal(bank0 - await bal(port, 'bank'), 42000n, 'cash flow 420 €')
  assert.equal(m.financings[0].owed, 1000000n - 25000n, 'debt − 250 €')
  assert.equal(await bal(port, 'p5-interest'), 17000n, 'economic spending 170 €')
  assert.equal(pn0 - await core(engine), 17000n, 'PN − 170 €')
  const st = (await state()).decisions.rata['2026-05-10']
  assert.equal(st.rule, 'p05-c4'); assert.equal(st.integrity.covered, 42000n, 'the 420 € due is paid in full by the installment')
  assert.equal(st.integrity.residue, 0n)
  assert.ok(!openOut(await radar()).some(i => i.recurrenceId === 'rata' && i.due === '2026-05-10'), 'no longer owed in the Radar')
  assert.equal(m.financings[0].dues.find(d => d.key === '2026-05-10').state, 'paid')
  // The due is paid once: a second installment on it is refused by D77.
  assert.equal(await code(() => pay('i5b', 3, '2026-05-10', '2026-05-11', '25000', '17000')), 'OCCURRENCE_ALREADY_DECIDED')
  // Radar items for June: one per due (the recurrence), the financing adds none.
  const june = openOut(await radar()).filter(i => i.due === '2026-06-10')
  assert.equal(june.length, 1); assert.equal(june[0].amount, 42000n)
  await replays(engine, port)
})

test('C4 · partial, advance, late, reversal; D77 decisions recorded before keep their rule', async () => {
  const { engine, port } = await book()
  const { radar, pay, state } = await bound(engine, port)
  // A decision recorded before the binding on another plan keeps the D77 rule: an expense, no C4 marker.
  await scoped(engine, { id: 'rec2', action: 'meta.put', kind: 'recurrence', key: 'luce', contract: 'lifecycle', expectedVersion: 0, value: recurrence('Luce', '2026-05-15', '5000') })
  await send(engine, command('e-luce', 'money.record', { movement: { type: 'expense', date: '2026-05-15', accountId: 'bank', categoryId: 'home', minor: '5000', reason: 'Luce' } }))
  await scoped(engine, { id: 'lk', action: 'plan.occurrence', contract: 'd77', recurrenceId: 'luce', due: '2026-05-15', decision: 'link', eventId: 'e-luce', confirmed: conditionsIn(await state(), 'luce', '2026-05-15') })
  await scoped(engine, { id: 'bind', action: 'wealth.bind', financingId: 'mutuo', expectedVersion: 1, recurrenceId: 'rata', from: '2026-05-01' })
  // A plain D77 link of an installment (without the binding's rule) is refused: the old rule never takes a debtPayment.
  await scoped(engine, { id: 'free', action: 'wealth.prepay', financingId: 'mutuo', expectedVersion: 2, date: '2026-05-12', amount: '1000', settlementId: 'bank' })
  assert.equal(await code(async () => scoped(engine, { id: 'lk2', action: 'plan.occurrence', contract: 'd77', recurrenceId: 'rata', due: '2026-06-10', decision: 'link', eventId: 'free', confirmed: conditionsIn(await state(), 'rata', '2026-06-10') })), 'OCCURRENCE_LINK_DIRECTION')
  // Late (May due paid 3 June) and partial: 200 € then the rest.
  await pay('p1', 3, '2026-05-10', '2026-06-03', '10000', '10000', 'partial')
  let s = await state()
  assert.equal(s.decisions.rata['2026-05-10'].state, 'partial'); assert.equal(s.decisions.rata['2026-05-10'].integrity.residue, 22000n)
  assert.equal(openOut(await radar()).find(i => i.recurrenceId === 'rata' && i.due === '2026-05-10').amount, 22000n, 'residue 220 € owed, once')
  await pay('p2', 4, '2026-05-10', '2026-06-04', '15000', '7000')
  s = await state()
  assert.equal(s.decisions.rata['2026-05-10'].integrity.residue, 0n)
  // Advance: the July due paid on 8 June.
  await pay('p3', 5, '2026-07-10', '2026-06-08', '25000', '17000')
  assert.equal((await state()).decisions.rata['2026-07-10'].integrity.covered, 42000n)
  // Reversal of the installment: the due is owed again (D77), the debt goes back.
  await scoped(engine, { id: 'rv', action: 'money.reverse', originalId: 'p3', date: TODAY, reason: 'Addebito respinto' })
  s = await state()
  assert.equal(s.decisions.rata['2026-07-10'].integrity.residue, 42000n)
  assert.equal(s.decisions.rata['2026-07-10'].rule, 'p05-c4')
  assert.equal(s.decisions.luce['2026-05-15'].rule, undefined, 'the earlier decision keeps the D77 rule')
  assert.equal(s.decisions.luce['2026-05-15'].integrity.covered, 5000n)
  const m = await model(port)
  assert.equal(m.financings[0].owed, 1000000n - 1000n - 25000n, 'principal of the reversed advance back')
  await replays(engine, port)
})

// ---------------------------------------------------------------- C5
test('C5 · legacy aggregate 5.000 € → ETF 3.000, stocks 1.000, crypto 1.000: PN and liquidity unchanged, traceable', async () => {
  const { engine, port } = await book({ legacy: true })
  const pn0 = await core(engine), bank0 = await bal(port, 'bank')
  const part = (positionId, type, label, amount, quantity, cost = null) => ({ positionId, create: { class: 'instrument', type, label, currency: 'EUR' }, amount, quantity, cost })
  const split = (id, parts, balance = '500000') => ({ id, action: 'wealth.split', sourceAccountId: 'inv-legacy', parts, confirmed: { balance }, reason: 'Scomposizione' })
  const parts = [part('etf-l', 'etf', 'ETF', '300000', '30'), part('stk-l', 'stock', 'Azioni', '100000', '50'), part('btc-l', 'crypto', 'Cripto', '100000', '0.02')]
  assert.equal(await code(() => scoped(engine, split('s0', [...parts, part('x', 'bond', 'Bond', '1', '1')]))), 'SPLIT_EXCEEDS_SOURCE')
  assert.equal(await code(() => scoped(engine, split('s0', parts, '400000'))), 'WEALTH_PREVIEW_CHANGED')
  assert.ok(!(await rows(port)).accounts.some(a => a.id === 'p5.etf-l'), 'atomic: no position account left')
  assert.deepEqual((await model(port)).legacy, [{ id: 'inv-legacy', label: 'Investimenti (aggregato)', balance: 500000n }], 'the aggregate is offered for the split')
  const r = await scoped(engine, split('s1', parts))
  const m = await model(port)
  assert.deepEqual(m.legacy, [], 'nothing left to split')
  assert.equal(await core(engine), pn0, 'PN unchanged'); assert.equal(await bal(port, 'bank'), bank0, 'liquidity unchanged')
  assert.equal(await bal(port, 'inv-legacy'), 0n)
  assert.deepEqual(['etf-l', 'stk-l', 'btc-l'].map(id => m.positions.find(p => p.id === id).carrying), [300000n, 100000n, 100000n])
  assert.equal(m.totalInvestments, 500000n, 'total 5.000 €, no duplication')
  const etf = m.positions.find(p => p.id === 'etf-l')
  assert.equal(etf.origin, 'split'); assert.equal(etf.from, 'inv-legacy'); assert.equal(etf.results.cost, null, 'purchase cost never invented: N/D')
  const b = periodBridge(await rows(port), m, '2026-06-09', TODAY)
  assert.deepEqual(Object.values(b.buckets).filter(v => v !== 0n), [], 'no artificial income or expense'); assert.equal(b.delta, 0n)
  assert.ok((await rows(port)).records.some(x => x.kind === 'p5-split' && x.value.sourceAccountId === 'inv-legacy' && x.value.total === '500000'))
  const again = await scoped(engine, split('s1', parts))
  assert.equal(again.retry, true, 'idempotent'); assert.deepEqual(again.eventIds, r.eventIds)
  assert.equal(await code(() => scoped(engine, split('s2', [part('more', 'etf', 'Altro', '1', '1')], '0'))), 'SPLIT_EXCEEDS_SOURCE')
  // An account already adopted as one position is not split again (D117).
  assert.equal(await code(() => scoped(engine, { ...split('s3', [part('y', 'etf', 'Y', '1', '1')], '300000'), sourceAccountId: 'p5.etf-l' })), 'WEALTH_ACCOUNT_MAPPED')
  await replays(engine, port)
})

// ---------------------------------------------------------------- compatibility
test('Q · capabilities: a build without the C1–C5 capabilities refuses a book that uses them, before staging', async () => {
  const { engine, port } = await book()
  await scoped(engine, loan('d1'))
  const backup = await replays(engine, port)
  const before = CAPABILITIES.filter(c => !['p05-disbursement', 'p05-align', 'p05-correct', 'p05-bind', 'p05-split'].includes(c))
  const older = { ...PHASE05, capabilities: before, canonicalCapabilities: list => { for (const n of list) if (!before.includes(n)) throw Object.assign(new Error('x'), { code: 'BACKUP_FROM_NEWER_RELEASE' }); return list } }
  const p = createEngine(memoryStore({ extraStores: PHASE05.stores }), { accountsEnabled: true, clock: day(TODAY), phase03: older })
  assert.equal(await code(() => p.previewRestore(backup)), 'BACKUP_FROM_NEWER_RELEASE')
  const caps = (await rows(port)) && JSON.parse(backup).payload.capabilities
  assert.ok(caps.includes('p05-disbursement') && !caps.includes('p05-split'), 'a book declares exactly the operations it used')
})

// ---------------------------------------------------------------- Final Targeted Financial Closure (F05-01 … F05-04)
// Codex certification of 3202dee. Every figure by hand; the commitments of a due are its own residual (read model `open`)
// plus what the Radar still shows of it — together never less and never more than what is still owed.
import { compareStrategies } from './simulate.js'
import { schedule } from './amortization.js'

const ownOf = (m, key) => { const d = m.financings[0].open.find(x => x.key === key); return d ? d.expected - d.paid : 0n }
const radarOf = (items, due) => items.filter(i => i.recurrenceId === 'rata' && i.due === due && i.sign < 0n && !i.settled).reduce((t, i) => t + i.amount, 0n)

test('F05-01 · an incompatible recurrence is refused at binding (257,45 € vs 100 €, two 420 € dues vs one 100 € due): nothing written', async () => {
  const { engine, port } = await book()
  await scoped(engine, { id: 'pl', action: 'wealth.financing', financingId: 'mutuo', expectedVersion: 0, value: { nature: 'loan', label: 'Prestito personale', assets: [] },
    open: { date: '2026-01-01', balance: '500000', equityId: 'equity' },
    terms: { from: '2026-01-01', rate: '0.05', rateType: 'fixed', m: 12, n: 24, firstDue: '2026-06-20', payment: '25745', cost: '0' } })
  const put = (key, value) => scoped(engine, { id: 'r-' + key, action: 'meta.put', kind: 'recurrence', key, contract: 'lifecycle', expectedVersion: 0, value })
  await put('cento', recurrence('Promemoria 100 €', '2026-06-20', '10000'))
  await put('breve', recurrence('Una sola scadenza', '2026-06-11', '25745', { until: '2026-06-11' }))
  await put('trim', recurrence('Trimestrale', '2026-06-20', '25745', { schedule: { anchor: '2026-06-20', frequency: 'quarterly', interval: 1 } }))
  await put('giusta', recurrence('Rata prestito', '2026-06-20', '25745'))
  const before = await dump(port)
  for (const rid of ['cento', 'breve', 'trim'])
    assert.equal(await code(() => scoped(engine, { id: 'b-' + rid, action: 'wealth.bind', financingId: 'mutuo', expectedVersion: 1, recurrenceId: rid, from: '2026-06-01' })), 'FINANCING_BIND_MISMATCH', rid)
  assert.equal(await dump(port), before, 'a refused binding writes nothing')
  const own = (await model(port)).financings[0].open.filter(d => d.date <= '2026-07-24').map(d => [d.date, d.expected - d.paid])
  assert.deepEqual(own, [['2026-06-20', 25745n], ['2026-07-20', 25745n]], 'every due stays a commitment of the financing')
  // The same installment, frequency and term: accepted.
  await scoped(engine, { id: 'b-ok', action: 'wealth.bind', financingId: 'mutuo', expectedVersion: 1, recurrenceId: 'giusta', from: '2026-06-01' })
  // The effective debt (5.000 € at 5%) is repaid before the 24th due: every due is the Radar's up to the final one,
  // smaller than 257,45 € (75,90 €), which stays the financing's own at its date; the three later contractual dues are
  // extinguished (F05-02). The Radar withholds its occurrences on those days, reported for the person to end the plan.
  const f = (await model(port)).financings[0]
  assert.deepEqual(f.open.map(d => [d.date, d.conflict, d.expected]), [['2028-02-20', 'amount', 7590n]])
  assert.deepEqual(f.conflicts.withheld.filter(w => !w.afterContract).map(w => w.due), ['2028-02-20', '2028-03-20', '2028-04-20', '2028-05-20'])
  await replays(engine, port)
})

test('F05-01 · a later change of the bound recurrence (100 € instead of 420 €): each due stays at its date, once, payable; realign and unbind', async () => {
  const { engine, port } = await book()
  const { radar, pay, state } = await bound(engine, port)
  await scoped(engine, { id: 'bind', action: 'wealth.bind', financingId: 'mutuo', expectedVersion: 1, recurrenceId: 'rata', from: '2026-05-01' })
  // The person lowers the Radar plan to 100 € from today (a version of the plan, D86): June and July are owed 420 € each.
  await scoped(engine, { id: 'rec-100', action: 'meta.put', kind: 'recurrence', key: 'rata', contract: 'lifecycle', expectedVersion: 1, value: recurrence('Rata mutuo (Radar)', '2026-05-10', '10000') })
  const figures = async () => { const m = await model(port), items = await radar()
    return Object.fromEntries(['2026-05-10', '2026-06-10', '2026-07-10'].map(k => [k, [ownOf(m, k), radarOf(items, k)]])) }
  assert.deepEqual(await figures(), { '2026-05-10': [0n, 42000n], '2026-06-10': [42000n, 0n], '2026-07-10': [42000n, 0n] },
    'May: the Radar represents the 420 € due; June and July: 420 € of the financing at their dates, the 100 € occurrences withheld — never more')
  let f = (await model(port)).financings[0]
  assert.deepEqual(f.conflicts.dues.filter(c => c.date <= '2026-07-10').map(c => [c.date, c.conflict, c.radar]), [['2026-06-10', 'amount', 10000n], ['2026-07-10', 'amount', 10000n]])
  assert.equal(f.conflicts.dues.length, 23, 'every later due too, each at its date')
  assert.ok(f.conflicts.withheld.some(w => w.due === '2026-06-10' && w.amount === 10000n), 'the withheld occurrence is reported, not deleted')
  // Late: May (represented) paid on 5 June through the Radar due.
  await pay('late', 2, '2026-05-10', '2026-06-05', '25000', '17000')
  // June (a conflict) stays payable on the financing alone: through the Radar it is refused, without it accepted.
  const own = (id, version, due, date, principal, interest) => scoped(engine, { id, action: 'wealth.installment', financingId: 'mutuo', expectedVersion: version, dueKey: due, date, principal, interest, cost: '0', settlementId: 'bank' })
  assert.equal(await code(() => pay('part-x', 3, '2026-06-10', '2026-06-10', '5000', '0', 'partial')), 'INSTALLMENT_INVALID')
  await own('part', 3, '2026-06-10', '2026-06-10', '5000', '0')
  assert.deepEqual(await figures(), { '2026-05-10': [0n, 0n], '2026-06-10': [37000n, 0n], '2026-07-10': [42000n, 0n] }, 'June: 370 € still owed')
  // Advance: July paid in full on 8 June.
  await own('adv', 4, '2026-07-10', '2026-06-08', '25000', '17000')
  assert.deepEqual(await figures(), { '2026-05-10': [0n, 0n], '2026-06-10': [37000n, 0n], '2026-07-10': [0n, 0n] })
  // Reversal of the partial payment: June owed 420 € again.
  await scoped(engine, { id: 'rv', action: 'money.reverse', originalId: 'part', date: TODAY, reason: 'Addebito respinto' })
  assert.deepEqual(await figures(), { '2026-05-10': [0n, 0n], '2026-06-10': [42000n, 0n], '2026-07-10': [0n, 0n] })
  await replays(engine, port)
  // Realign: the plan back to 420 € — the Radar represents June again (no payment on it); July, paid on the financing,
  // stays paid and its occurrence stays withheld (never a second commitment).
  await scoped(engine, { id: 'rec-420', action: 'meta.put', kind: 'recurrence', key: 'rata', contract: 'lifecycle', expectedVersion: 2, value: recurrence('Rata mutuo (Radar)', '2026-05-10', '42000') })
  assert.deepEqual(await figures(), { '2026-05-10': [0n, 0n], '2026-06-10': [0n, 42000n], '2026-07-10': [0n, 0n] })
  // Unbind: the plan's occurrences are the plan's again, the financing's dues its own; history untouched.
  const journal = (await engine.exportBackup()).length
  f = (await model(port)).financings[0]
  await scoped(engine, { id: 'unbind', action: 'wealth.unbind', financingId: 'mutuo', expectedVersion: f.version })
  f = (await model(port)).financings[0]
  assert.equal(f.binding, undefined); assert.deepEqual(f.unbound.map(u => [u.recurrenceId, u.from, u.until]), [['rata', '2026-05-01', TODAY]])
  assert.ok(f.open.some(d => d.date === '2026-06-10' && d.expected - d.paid === 42000n))
  assert.equal(radarOf(await radar(), '2026-06-10'), 42000n, 'the plan is independent again: the person decides what it is')
  assert.equal(await code(() => scoped(engine, { id: 'unbind2', action: 'wealth.unbind', financingId: 'mutuo', expectedVersion: f.version })), 'FINANCING_NOT_BOUND')
  assert.ok((await engine.exportBackup()).length > journal)
  await replays(engine, port)
  void state
})

test('F05-02 · full payoff of 1.000 €: no future due anywhere; history kept; reversal and partial repayment', async () => {
  const { engine, port } = await book()
  await scoped(engine, loan('ln'))
  await scoped(engine, { id: 'exit', action: 'wealth.prepay', financingId: 'nuovo', expectedVersion: 1, date: TODAY, amount: '100000', cost: '0', settlementId: 'bank' })
  let f = (await model(port)).financings[0]
  assert.equal(f.owed, 0n)
  assert.deepEqual(f.open, []); assert.deepEqual(f.pending, [])
  assert.deepEqual(f.dues.map(d => [d.date, d.state]), [['2026-07-01', 'extinguished'], ['2026-08-01', 'extinguished'], ['2026-09-01', 'extinguished'], ['2026-10-01', 'extinguished']], 'the schedule stays as history')
  await replays(engine, port)
  // Reload from the backup: the same (no future due).
  assert.deepEqual((await model(port)).financings[0].open, [])
  // Reversal of the payoff: debt 1.000 € and the four dues of 250 € again.
  await scoped(engine, { id: 'rv', action: 'money.reverse', originalId: 'exit', date: TODAY, reason: 'Bonifico respinto' })
  f = (await model(port)).financings[0]
  assert.equal(f.owed, 100000n)
  assert.deepEqual(f.open.map(d => d.expected - d.paid), [25000n, 25000n, 25000n, 25000n])
  // Partial repayment of 600 €: 400 € left → 250 € and 150 €, the last two dues extinguished.
  await scoped(engine, { id: 'part', action: 'wealth.prepay', financingId: 'nuovo', expectedVersion: 2, date: TODAY, amount: '60000', cost: '0', settlementId: 'bank' })
  f = (await model(port)).financings[0]
  assert.equal(f.owed, 40000n)
  assert.deepEqual(f.open.map(d => [d.date, d.expected - d.paid]), [['2026-07-01', 25000n], ['2026-08-01', 15000n]])
  assert.equal(f.open[1].contractual, 25000n, 'the contractual installment kept apart')
  assert.deepEqual(f.dues.slice(2).map(d => d.state), ['extinguished', 'extinguished'])
  await replays(engine, port)
})

test('F05-02 · a bound financing: payoff refused while its Radar recurrence goes on; once ended, no future due in the Radar nor in the financing', async () => {
  const { engine, port } = await book()
  const { radar } = await bound(engine, port)
  await scoped(engine, { id: 'bind', action: 'wealth.bind', financingId: 'mutuo', expectedVersion: 1, recurrenceId: 'rata', from: '2026-05-01' })
  const owed = String((await model(port)).financings[0].owed)
  const before = await dump(port)
  assert.equal(await code(() => scoped(engine, { id: 'exit', action: 'wealth.prepay', financingId: 'mutuo', expectedVersion: 2, date: TODAY, amount: owed, settlementId: 'bank' })), 'FINANCING_BOUND_PAYOFF')
  assert.equal(await dump(port), before)
  await scoped(engine, { id: 'end', action: 'meta.put', kind: 'recurrence', key: 'rata', contract: 'lifecycle', expectedVersion: 1, value: recurrence('Rata mutuo (Radar)', '2026-05-10', '42000', { until: '2026-06-09' }) })
  await scoped(engine, { id: 'exit2', action: 'wealth.prepay', financingId: 'mutuo', expectedVersion: 2, date: TODAY, amount: owed, settlementId: 'bank' })
  const f = (await model(port)).financings[0]
  assert.equal(f.owed, 0n); assert.deepEqual(f.open, [])
  assert.deepEqual((await radar()).filter(i => i.recurrenceId === 'rata' && i.date > TODAY && !i.settled), [], 'no future due in the Radar')
  await replays(engine, port)
})

test('F05-03 · simulation: four quarterly dues of 250 € from 1 July; July–August → 750 € owed, July–October → 500 €', () => {
  const input = { balance: 100000n, firstDue: '2026-07-01', m: 4, n: 4, versions: [{ from: '2026-01-01', rate: 0n }], payment: 25000n }
  const run = horizon => compareStrategies({ asOf: '2026-06-10', capital: 30000n, horizon, loan: { input, mode: 'term' }, invest: { rate: 0n },
    strategies: { cash: { debt: 0n, invest: 0n }, advance: { debt: 10000n, invest: 0n } } })
  const two = run(2)
  assert.equal(two.cash.debt, 75000n); assert.equal(two.advance.debt, 65000n)
  assert.equal(two.cash.cash, 30000n + 2n * 25000n - 25000n, 'the same budget every month, one due paid')
  assert.equal(run(4).cash.debt, 50000n)
  // Monthly plans unchanged: one due a month.
  const monthly = compareStrategies({ asOf: '2026-06-10', capital: 30000n, horizon: 2, loan: { input: { ...input, m: 12 }, mode: 'term' }, invest: { rate: 0n }, strategies: { cash: { debt: 0n, invest: 0n } } })
  assert.equal(monthly.cash.debt, 50000n)
  // No origin, no horizon: never the first due by default.
  assert.equal(compareStrategies({ capital: 30000n, horizon: 2, loan: { input, mode: 'term' }, invest: { rate: 0n }, strategies: { cash: { debt: 0n, invest: 0n } } }).cash.nd, 'ORIGIN_MISSING')
})

test('F05-04 · balloon on the contractual last due: 200, 200, 200, 400 — no fifth due; quarterly too; the forecast agrees', async () => {
  const rows = m => schedule({ balance: 100000n, firstDue: '2026-07-01', m, n: 4, versions: [{ from: '2026-01-01', rate: 0n }], payment: 20000n, balloon: 20000n }).rows.map(x => [x.date, x.payment, x.balloon])
  assert.deepEqual(rows(12), [['2026-07-01', 20000n, false], ['2026-08-01', 20000n, false], ['2026-09-01', 20000n, false], ['2026-10-01', 40000n, true]])
  assert.deepEqual(rows(4), [['2026-07-01', 20000n, false], ['2026-10-01', 20000n, false], ['2027-01-01', 20000n, false], ['2027-04-01', 40000n, true]])
  // Without a balloon a fixed installment still runs until the balance is repaid (unchanged).
  assert.deepEqual(schedule({ balance: 100000n, firstDue: '2026-07-01', m: 12, n: 4, versions: [{ from: '2026-01-01', rate: 0n }], payment: 25000n }).rows.map(x => x.payment), [25000n, 25000n, 25000n, 25000n])
  // Forecast: the financing's own dues carry the balloon on the 4th.
  const { engine, port } = await book()
  await scoped(engine, loan('ln', { terms: { from: '2026-06-01', rate: '0', rateType: 'fixed', m: 12, n: 4, firstDue: '2026-07-01', payment: '20000', cost: '0', balloon: '20000' } }))
  const f = (await model(port)).financings[0]
  assert.deepEqual(f.open.map(d => [d.date, d.expected]), [['2026-07-01', 20000n], ['2026-08-01', 20000n], ['2026-09-01', 20000n], ['2026-10-01', 40000n]])
  assert.deepEqual(f.plan.rows.map(r => r.payment), [20000n, 20000n, 20000n, 40000n])
})
