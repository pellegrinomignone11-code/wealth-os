// Phase 05 · contracts of the wealth commands (Node, in-memory port) on the acceptance matrix of the Master Specification
// § 13. Expected figures are written by hand from the specification, never computed with the production formulas.
// Synthetic data only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { command, openAccount, send } from '../accounts/fixtures.js'
import { PHASE04 } from '../phase04/index.js'
import { PHASE05 } from './index.js'
import { readRows, wealthModel, periodBridge, history } from './read.js'
import { decimal } from './decimal.js'

const day = today => () => ({ today, timestamp: today + 'T10:00:00.000Z' })
export async function book({ bank = '300000', today = '2026-06-10', extension = PHASE05 } = {}) {
  const port = memoryStore({ extraStores: extension.stores })
  const engine = createEngine(port, { accountsEnabled: true, clock: day(today), phase03: extension })
  const expected = await engine.context()
  const candidate = await engine.stageEmpty('p05', 'Europe/Rome', expected)
  await engine.activate(candidate.bookId, expected, candidate.checksum)
  for (const [id, cls] of [['equity', 'equity'], ['food', 'expense'], ['fees', 'expense'], ['salary', 'income']])
    await send(engine, command('acc-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await send(engine, { ...openAccount('bank', 'current', bank), account: { id: 'bank', label: 'bank', class: 'asset', monetary: true, currency: 'EUR', openingDate: '2026-01-01' } })
  return { port, engine }
}
export const scoped = async (engine, cmd) => { const ctx = await engine.context(); return engine.dispatch({ ...cmd, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx) }
export const code = async f => { try { await f(); return 'OK' } catch (e) { return e.code ?? e.message } }
export async function setupAll(engine) {
  for (const [role, label] of [['gains', 'Plusvalenze realizzate'], ['losses', 'Minusvalenze realizzate'], ['income', 'Proventi finanziari'], ['taxes', 'Imposte trattenute'], ['interest', 'Interessi passivi'], ['costs', 'Costi dei finanziamenti']])
    await scoped(engine, { id: 'setup-' + role, action: 'wealth.setup', role, accountId: 'p5-' + role, label, openingDate: '2026-01-01' })
}
export const buy = (id, pid, { date = '2026-06-01', quantity, price, amount, fee = '0', version = 0, create = true, currency = 'EUR', fx, type = 'etf', label = 'ETF Mondo' }) =>
  ({ id, action: 'wealth.trade', positionId: pid, expectedVersion: version,
    op: { type: 'buy', date, quantity, price, currency, ...(fx ? { fx } : {}), amount, fee, settlementId: 'bank', ...(fee !== '0' ? { feeAccountId: 'fees' } : {}) },
    ...(create ? { create: { class: 'instrument', type, label, broker: 'Broker A', currency } } : {}) })
const model = async (port, today = '2026-06-10') => wealthModel(await readRows(port), today)
const pos = (m, id) => m.positions.find(p => p.id === id)
const core = async engine => (await engine.query()).totals

test('P05-P01/P02 · D10 control: cost, fee, unrealized, income, partial sale, total liquidation', async () => {
  const { engine, port } = await book()
  await setupAll(engine)
  const pn0 = (await core(engine)).netWorth
  await scoped(engine, buy('t1', 'etf', { quantity: '10', price: '100', amount: '100000', fee: '500' }))
  let m = await model(port)
  assert.equal(pos(m, 'etf').results.cost, 100000n)
  assert.equal(m.now.netWorth, BigInt(pn0) - 500n, 'PN falls by the fee only')
  assert.equal(m.now.netWorth, BigInt((await core(engine)).netWorth), 'same net worth as Home (core)')
  // New value 1.200 € (120/unit), confirmed with the delta seen in the preview.
  await scoped(engine, { id: 'v1', action: 'wealth.value', positionId: 'etf', expectedVersion: 1, equityId: 'equity',
    op: { date: '2026-06-05', price: '120', currency: 'EUR', amount: '120000' }, confirmed: { delta: '20000' } })
  await scoped(engine, { id: 'd1', action: 'wealth.income', positionId: 'etf', expectedVersion: 2, op: { date: '2026-06-06', gross: '3000', tax: '0', accountId: 'bank' } })
  m = await model(port)
  let r = pos(m, 'etf').results
  assert.equal(r.cost, 100000n); assert.equal(r.unrealized, 20000n); assert.equal(r.total, 22500n, 'result 225 € (200 + 30 − 5)')
  const bank = (await readRows(port)).balances.get('bank')
  assert.equal(bank, 300000n - 100500n + 3000n, 'cash −1.005 + 30: −975 € from before the purchase')
  // Sell 4 at 120 €, fee 2 €: released cost 400, overlay 80; realized gross 80, net 78.
  assert.equal(await code(() => scoped(engine, { id: 's0', action: 'wealth.trade', positionId: 'etf', expectedVersion: 3, equityId: 'equity',
    op: { type: 'sell', date: '2026-06-07', quantity: '4', price: '120', currency: 'EUR', amount: '48000', fee: '200', settlementId: 'bank', feeAccountId: 'fees' },
    confirmed: { cost: '40001', overlay: '8000' } })), 'WEALTH_PREVIEW_CHANGED')
  await scoped(engine, { id: 's1', action: 'wealth.trade', positionId: 'etf', expectedVersion: 3, equityId: 'equity',
    op: { type: 'sell', date: '2026-06-07', quantity: '4', price: '120', currency: 'EUR', amount: '48000', fee: '200', settlementId: 'bank', feeAccountId: 'fees' },
    confirmed: { cost: '40000', overlay: '8000' } })
  m = await model(port)
  r = pos(m, 'etf').results
  assert.equal(r.cost, 60000n); assert.equal(r.unrealized, 12000n); assert.equal(pos(m, 'etf').carrying, 72000n)
  assert.equal(r.realizedGross, 8000n); assert.equal(r.realizedNet, 7800n)
  assert.equal(r.total, 22300n, 'cumulative 223 € = 80 + 120 + 30 − 5 − 2, not 303 €')
  assert.ok(pos(m, 'etf').consistent, 'ledger carrying = cost + overlay')
  assert.equal(m.now.netWorth, BigInt((await core(engine)).netWorth))
  // Liquidation of the rest at 120: quantity, cost and overlay exactly zero.
  await scoped(engine, { id: 's2', action: 'wealth.trade', positionId: 'etf', expectedVersion: 4, equityId: 'equity',
    op: { type: 'sell', date: '2026-06-08', quantity: '6', price: '120', currency: 'EUR', amount: '72000', fee: '0', settlementId: 'bank' },
    confirmed: { cost: '60000', overlay: '12000' } })
  m = await model(port)
  const p = pos(m, 'etf')
  assert.equal(p.s.qty, 0n); assert.equal(p.s.cost, 0n); assert.equal(p.s.overlay, 0n); assert.equal(p.carrying, 0n)
  assert.equal(await code(() => scoped(engine, { id: 's3', action: 'wealth.trade', positionId: 'etf', expectedVersion: 5, equityId: 'equity',
    op: { type: 'sell', date: '2026-06-09', quantity: '1', price: '120', currency: 'EUR', amount: '12000', fee: '0', settlementId: 'bank' }, confirmed: { cost: '0', overlay: '0' } })), 'POSITION_QUANTITY_EXCEEDED')
  await scoped(engine, { id: 'a1', action: 'wealth.archive', positionId: 'etf', expectedVersion: 5 })
})

test('P05-P03/P04/P05 · two brokers, fractional quantities, FX never retroactive, idempotent retry, oversell refused', async () => {
  const { engine, port } = await book()
  await setupAll(engine)
  // Same instrument, two brokers: two positions, two average costs (never merged).
  await scoped(engine, buy('b1', 'x-a', { quantity: '1.5', price: '100.33', amount: '15050', label: 'Azione X' })) // 150,495 → 150,50 €
  await scoped(engine, buy('b2', 'x-a', { quantity: '0.25', price: '90', amount: '2250', create: false, version: 1 }))
  await scoped(engine, buy('b3', 'x-a', { quantity: '2.125', price: '110.1', amount: '23396', create: false, version: 2 })) // 233,9625 → 233,96 €
  await scoped(engine, buy('b4', 'x-b', { quantity: '3', price: '80', amount: '24000', label: 'Azione X' }))
  let m = await model(port)
  assert.equal(pos(m, 'x-a').s.cost, 15050n + 2250n + 23396n)
  assert.equal(pos(m, 'x-b').s.cost, 24000n)
  // Partial then final sale: released costs add up to the original cost, never a negative quantity.
  await scoped(engine, { id: 'b5', action: 'wealth.trade', positionId: 'x-a', expectedVersion: 3, equityId: 'equity',
    op: { type: 'sell', date: '2026-06-02', quantity: '1.3', price: '100', currency: 'EUR', amount: '13000', fee: '0', settlementId: 'bank' },
    confirmed: { cost: String(Math.round(40696 * 1.3 / 3.875)), overlay: '0' } }) // 13652,9… → 13653
  await scoped(engine, { id: 'b6', action: 'wealth.trade', positionId: 'x-a', expectedVersion: 4, equityId: 'equity',
    op: { type: 'sell', date: '2026-06-03', quantity: '2.575', price: '100', currency: 'EUR', amount: '25750', fee: '0', settlementId: 'bank' },
    confirmed: { cost: String(40696 - 13653), overlay: '0' } })
  m = await model(port)
  assert.equal(pos(m, 'x-a').s.qty, 0n); assert.equal(pos(m, 'x-a').s.cost, 0n); assert.equal(pos(m, 'x-a').carrying, 0n)
  // FX: 2 × 100 USD at 0,90 EUR/USD = 180 €; without a rate the operation is refused (N/D, never an implicit rate).
  const usd = buy('u1', 'us', { quantity: '2', price: '100', amount: '18000', currency: 'USD', fx: '0.9', label: 'US Corp', type: 'stock' })
  const { fx: _fx, ...noFx } = usd.op
  assert.equal(await code(() => scoped(engine, { ...usd, id: 'u0', op: noFx })), 'WEALTH_FX_REQUIRED')
  const first = await scoped(engine, usd)
  // Idempotent retry: same id, same payload → the stored receipt; same id, other payload → refused.
  const again = await scoped(engine, usd)
  assert.equal(again.retry, true); assert.deepEqual(again.eventIds, first.eventIds); assert.equal(again.op, first.op)
  assert.notEqual(await code(() => scoped(engine, { ...usd, op: { ...usd.op, quantity: '3', amount: '27000' } })), 'OK')
  // A new rate today values the position, the purchase stays at 180 €.
  await scoped(engine, { id: 'u2', action: 'wealth.value', positionId: 'us', expectedVersion: 1, equityId: 'equity',
    op: { date: '2026-06-09', price: '100', currency: 'USD', fx: '0.95', amount: '19000' }, confirmed: { delta: '1000' } })
  m = await model(port)
  assert.equal(pos(m, 'us').s.cost, 18000n); assert.equal(pos(m, 'us').carrying, 19000n)
  assert.equal(pos(m, 'us').ops[0].amount, '18000')
  // Oversell refused without mutation.
  const before = await readRows(port)
  assert.equal(await code(() => scoped(engine, { id: 'u3', action: 'wealth.trade', positionId: 'us', expectedVersion: 2, equityId: 'equity',
    op: { type: 'sell', date: '2026-06-10', quantity: '3', price: '100', currency: 'USD', fx: '0.95', amount: '28500', fee: '0', settlementId: 'bank' }, confirmed: { cost: '0', overlay: '0' } })), 'POSITION_QUANTITY_EXCEEDED')
  const after = await readRows(port)
  assert.equal(after.events.length, before.events.length); assert.equal(after.records.length, before.records.length)
  // A future price is refused (D110).
  assert.equal(await code(() => scoped(engine, { id: 'u4', action: 'wealth.value', positionId: 'us', expectedVersion: 2, equityId: 'equity',
    op: { date: '2026-06-11', price: '100', currency: 'USD', fx: '0.95', amount: '19000' }, confirmed: { delta: '0' } })), 'FUTURE_EVENT')
})

test('P05-A01 · B01 · D02 · D07 · net worth 30k, shares, equity, installment split, leasing not owned', async () => {
  const { engine, port } = await book({ bank: '3000000', today: '2026-06-10' })
  await setupAll(engine)
  await scoped(engine, buy('i1', 'etf', { quantity: '50', price: '100', amount: '500000' }))
  // House already owned: whole value 224.000 €, share 50% → 112.000 € (the ledger holds the personal share).
  await scoped(engine, { id: 'h1', action: 'wealth.asset', positionId: 'casa', mode: 'open', create: { type: 'property', label: 'Casa' },
    date: '2026-06-02', share: '0.5', wholeValue: '22400000', amount: '11200000', equityId: 'equity' })
  // Mortgage that existed before: imputable 90.000 €; personal loan 22.000 €.
  await scoped(engine, { id: 'f1', action: 'wealth.financing', financingId: 'mutuo', expectedVersion: 0,
    value: { nature: 'mortgage', label: 'Mutuo', contractTotal: '18000000', responsibility: '0.5', assets: [{ positionId: 'casa', portion: '1' }] },
    open: { date: '2026-06-02', balance: '9000000', equityId: 'equity' },
    terms: { from: '2026-06-02', rate: '0.0227', rateType: 'fixed', m: 12, n: 300, firstDue: '2026-06-05', payment: '42000', cost: '0' } })
  await scoped(engine, { id: 'f2', action: 'wealth.financing', financingId: 'prestito', expectedVersion: 0,
    value: { nature: 'loan', label: 'Prestito', assets: [] }, open: { date: '2026-06-02', balance: '2200000', equityId: 'equity' } })
  await scoped(engine, { id: 'f3', action: 'wealth.financing', financingId: 'auto', expectedVersion: 0, value: { nature: 'leasing', label: 'Leasing auto', assets: [] },
    terms: { from: '2026-06-01', rate: '0', rateType: 'fixed', m: 12, n: 36, firstDue: '2026-06-15', payment: '35000', cost: '0', buyout: '1200000' } })
  assert.equal(await code(() => scoped(engine, { id: 'f4', action: 'wealth.financing', financingId: 'auto2', expectedVersion: 0, value: { nature: 'leasing', label: 'x', assets: [] },
    open: { date: '2026-06-02', balance: '100', equityId: 'equity' } })), 'FINANCING_LEASING_NOT_OWNED')
  let m = await model(port)
  // Cash 30.000 − 5.000 invested = 25.000 € + 5.000 € ETF: the specification's 25k cash + 5k securities.
  assert.equal(m.now.assets, 2500000n + 500000n + 11200000n)
  assert.equal(m.now.liabilities, 11200000n)
  assert.equal(m.now.netWorth, 3000000n, 'PN 30.000 €; assets 142.000, liabilities 112.000; the leasing is not owned')
  assert.equal(m.now.netWorth, BigInt((await core(engine)).netWorth))
  const casa = m.assets.find(a => a.id === 'casa')
  assert.equal(casa.carrying, 11200000n); assert.equal(casa.equity, 2200000n, 'equity 112k − 90k imputed')
  // D02: installment 420 € = 250 principal + 170 interest. Cash −420, debt −250, PN −170; due paid once.
  const pn = m.now.netWorth, cash = (await readRows(port)).balances.get('bank')
  await scoped(engine, { id: 'r1', action: 'wealth.installment', financingId: 'mutuo', expectedVersion: 1, dueKey: '2026-06-05', date: '2026-06-05',
    principal: '25000', interest: '17000', cost: '0', settlementId: 'bank' })
  m = await model(port)
  assert.equal((await readRows(port)).balances.get('bank'), cash - 42000n)
  assert.equal(m.financings.find(f => f.id === 'mutuo').owed, 9000000n - 25000n)
  assert.equal(m.now.netWorth, pn - 17000n)
  assert.equal(m.financings.find(f => f.id === 'mutuo').dues[0].state, 'paid')
  assert.equal(await code(() => scoped(engine, { id: 'r2', action: 'wealth.installment', financingId: 'mutuo', expectedVersion: 2, dueKey: '2026-06-05', date: '2026-06-06',
    principal: '25000', interest: '17000', cost: '0', settlementId: 'bank' })), 'INSTALLMENT_DUE_PAID')
  // Reversal of the payment (generic correction of a debtPayment): the due is open again and can be paid once more.
  await scoped(engine, { id: 'rv1', action: 'money.reverse', originalId: 'r1', date: '2026-06-07', reason: 'errore banca' })
  m = await model(port)
  assert.equal(m.financings.find(f => f.id === 'mutuo').owed, 9000000n)
  assert.equal(m.financings.find(f => f.id === 'mutuo').dues[0].state, 'overdue')
  assert.equal(await code(() => scoped(engine, { id: 'r3', action: 'wealth.installment', financingId: 'mutuo', expectedVersion: 2, dueKey: '2026-06-05', date: '2026-06-08',
    principal: '25000', interest: '17000', cost: '0', settlementId: 'bank' })), 'OK')
  // Principal beyond the balance is refused.
  assert.equal(await code(() => scoped(engine, { id: 'r4', action: 'wealth.prepay', financingId: 'prestito', expectedVersion: 1, date: '2026-06-08', amount: '2200001', settlementId: 'bank' })), 'PREPAYMENT_EXCEEDS_BALANCE')
  // B01: another house, 50% of 112.000 €, with 60.000 € of debt imputed by contract → equity −4.000 € (never 50% of the
  // debt deduced from 50% of the house).
  await scoped(engine, { id: 'h2', action: 'wealth.asset', positionId: 'casa2', mode: 'open', create: { type: 'property', label: 'Casa 2' },
    date: '2026-06-02', share: '0.5', wholeValue: '11200000', amount: '5600000', equityId: 'equity' })
  await scoped(engine, { id: 'f5', action: 'wealth.financing', financingId: 'mutuo2', expectedVersion: 0,
    value: { nature: 'mortgage', label: 'Mutuo 2', contractTotal: '9000000', responsibility: null, assets: [{ positionId: 'casa2', portion: '1' }] },
    open: { date: '2026-06-02', balance: '6000000', equityId: 'equity' } })
  m = await model(port)
  assert.equal(m.assets.find(a => a.id === 'casa2').carrying, 5600000n)
  assert.equal(m.assets.find(a => a.id === 'casa2').equity, -400000n)
  assert.equal(await code(() => scoped(engine, { id: 'f6', action: 'wealth.financing', financingId: 'mutuo3', expectedVersion: 0,
    value: { nature: 'mortgage', label: 'x', assets: [{ positionId: 'casa', portion: '0.6' }, { positionId: 'casa2', portion: '0.5' }] } })), 'FINANCING_PORTIONS_EXCEED')
  // D07: leasing has dues (commitments), no liability and no asset.
  const lease = m.financings.find(f => f.id === 'auto')
  assert.equal(lease.owed, null); assert.equal(lease.dues[0].expected, 35000n)
  assert.ok(!m.now.lines.some(l => l.label === 'Leasing auto'))
})

test('P05-D01 · D03 · D06 · zero-rate model, unknown split in verification, alignment refused on a paid due', async () => {
  const { engine, port } = await book({ bank: '100000' })
  await setupAll(engine)
  // D01: a new disbursement is a `wealth.financing` with `disburse` (core mandate C1, core.test.js); no separate action.
  assert.equal(await code(() => scoped(engine, { id: 'x', action: 'wealth.disburse' })), 'INVALID_COMMAND')
  await scoped(engine, { id: 'f1', action: 'wealth.financing', financingId: 'p', expectedVersion: 0, value: { nature: 'loan', label: 'Prestito zero', assets: [] },
    open: { date: '2026-01-15', balance: '100000', equityId: 'equity' },
    terms: { from: '2026-01-15', rate: '0', rateType: 'fixed', m: 12, n: 4, firstDue: '2026-02-15', payment: '25000', cost: '0' } })
  for (const [i, d] of [[1, '2026-02-15'], [2, '2026-03-15']]) await scoped(engine, { id: 'r' + i, action: 'wealth.installment', financingId: 'p', expectedVersion: i, dueKey: d, date: d,
    principal: '25000', interest: '0', cost: '0', settlementId: 'bank' })
  let m = await model(port)
  const f = m.financings[0]
  assert.equal(f.owed, 50000n, '500 € after two installments')
  assert.deepEqual(f.plan.rows.map(r => r.principal), [25000n, 25000n], 'the declared model closes exactly')
  await scoped(engine, { id: 'x1', action: 'wealth.prepay', financingId: 'p', expectedVersion: 3, date: '2026-04-01', amount: '20000', settlementId: 'bank' })
  m = await model(port)
  assert.equal(m.financings[0].owed, 30000n, 'extra 200 € → 300 €')
  // D04: new terms only from their effective date, after the previous ones; the effective balance never moves.
  assert.equal(await code(() => scoped(engine, { id: 't0', action: 'wealth.terms', financingId: 'p', expectedVersion: 4,
    terms: { from: '2026-01-01', rate: '0.01', rateType: 'variable', cap: '0.02', m: 12, n: 2, firstDue: '2026-04-15', payment: '15000' } })), 'FINANCING_TERMS_ORDER')
  await scoped(engine, { id: 't1', action: 'wealth.terms', financingId: 'p', expectedVersion: 4,
    terms: { from: '2026-04-02', rate: '0.03', rateType: 'variable', cap: '0.02', m: 12, n: 2, firstDue: '2026-04-15', payment: '15000' } })
  m = await model(port)
  assert.equal(m.financings[0].owed, 30000n, 'terms never change the effective balance')
  assert.equal(m.financings[0].plan.rows[0].rate, 2000000n, 'the cap bounds the rate of the model')
  // D05: a partial payment of a due leaves its residual owed, counted once in the commitments.
  await scoped(engine, { id: 'pp', action: 'wealth.installment', financingId: 'p', expectedVersion: 5, dueKey: '2026-05-15', date: '2026-05-16',
    principal: '5000', interest: '0', cost: '0', settlementId: 'bank' })
  m = await model(port)
  const d5 = m.financings[0].dues.find(d => d.key === '2026-05-15')
  assert.equal(d5.state, 'partial'); assert.equal(d5.expected - d5.paid, 10000n)
  // D06: a payment already recorded as a generic expense, principal share unknown → «in verifica», no split invented.
  await send(engine, command('e1', 'money.record', { movement: { type: 'expense', date: '2026-04-15', accountId: 'bank', categoryId: 'food', minor: '25000', reason: 'Addebito banca' } }))
  await scoped(engine, { id: 'v1', action: 'wealth.verify', financingId: 'p', expectedVersion: 6, eventId: 'e1', dueKey: '2026-04-15' })
  m = await model(port)
  assert.equal(m.financings[0].owed, 25000n, 'debt not reduced by an unknown split')
  assert.equal(m.financings[0].dues[2].state, 'verify')
  assert.equal(await code(() => scoped(engine, { id: 'v2', action: 'wealth.verify', financingId: 'p', expectedVersion: 7, eventId: 'e1', dueKey: null })), 'INSTALLMENT_EVENT_LINKED')
  // Core mandate C2 (PO directive of 20/12/2026, replaces the earlier explicit refusal): an imported expense can be aligned
  // into a split installment, but never onto a due that already has a payment (here the partial of 15 May).
  await send(engine, command('e2', 'money.record', { movement: { type: 'expense', date: '2026-05-15', accountId: 'bank', categoryId: 'food', minor: '25000', reason: 'Rata importata' } }))
  assert.equal(await code(() => scoped(engine, { id: 'al1', action: 'wealth.align', financingId: 'p', expectedVersion: 7, eventId: 'e2', dueKey: '2026-05-15', principal: '25000', interest: '0', cost: '0' })), 'INSTALLMENT_DUE_PAID')
})

test('P05-A02/A05 · perimeter: overdraft, card, reserve, credit limit, hold excluded; bridge reconciles exactly', async () => {
  const { engine, port } = await book({ bank: '50000' })
  await setupAll(engine)
  await send(engine, { ...openAccount('od', 'current', '0', { access: 'available', overdraftMinor: '100000' }), account: { id: 'od', label: 'od', class: 'asset', monetary: true, currency: 'EUR', openingDate: '2026-01-01' } })
  await send(engine, command('ex-od', 'money.record', { movement: { type: 'expense', date: '2026-02-01', accountId: 'od', categoryId: 'food', minor: '10000', reason: 'Scoperto' } }))
  // A credit card (limit 2.000 €) with a 40 € purchase and an open 30 € hold: the debt is a liability, the limit and the
  // hold are not wealth (the hold weighs on the availability, never on what is owned).
  await send(engine, command('contract-visa', 'card.contract', { contract: { id: 'visa', type: 'credit', label: 'Visa', funding: 'bank',
    liability: { id: 'visa-debt', openingDate: '2026-01-01' }, limitMinor: '200000' }, openingMinor: '0', equityId: 'equity' }))
  await send(engine, command('visa-card', 'card.add', { instrument: { id: 'visa-card', contractId: 'visa', medium: 'virtual', label: 'Visa', expiresMonth: '2028-03', lastFour: '1234' } }))
  await send(engine, command('cp', 'money.record', { movement: { type: 'expense', date: '2026-02-02', cardId: 'visa-card', categoryId: 'food', minor: '4000', reason: 'Spesa' } }))
  await send(engine, command('hold-1', 'hold.create', { cardId: 'visa-card', minor: '3000', expiresAt: '2026-06-20T10:00:00.000Z' }))
  // A reserve of 200 € is a plan: it never enters the net worth.
  await scoped(engine, { id: 'r1', action: 'plan.reserve', key: 'r', op: 'put', expectedVersion: 0, value: { kind: 'reserve', label: 'R', target: null, months: null, date: null, recurrenceId: null, usable: false } })
  const m = await model(port)
  // Account 500 €, overdraft 100 €, card debt 40 €: PN 360 €; reserve, limit and hold excluded.
  assert.equal(m.now.netWorth, 36000n); assert.equal(m.now.assets, 50000n); assert.equal(m.now.liabilities, 14000n)
  assert.equal(m.now.groups.overdraft, 10000n); assert.equal(m.now.groups.cardDebt, 4000n)
  assert.equal(m.now.netWorth, BigInt((await core(engine)).netWorth))
  const rows = await readRows(port)
  const b = periodBridge(rows, m, '2026-01-31', '2026-06-10')
  assert.equal(b.unattributed, 0n); assert.equal(b.delta, -14000n); assert.equal(b.buckets.consumption, -14000n)
  const h = history(rows, m, ['2025-12-31', '2026-01-31', '2026-06-10'])
  assert.equal(h[0].state, 'nd'); assert.equal(h[2].netWorth, m.now.netWorth)
})

test('P05-Q01 · a Phase 04 build refuses a Phase 05 book before staging; D87 scope and D83 protection', async () => {
  const { engine, port } = await book()
  await setupAll(engine)
  await scoped(engine, buy('t1', 'etf', { quantity: '1', price: '10', amount: '1000' }))
  assert.equal(await code(async () => engine.dispatch(buy('t2', 'etf2', { quantity: '1', price: '10', amount: '1000' }), await engine.context())), 'CONFIRMATION_SCOPE_REQUIRED')
  const backup = await engine.exportBackup((await engine.context()).activeBookId)
  const old = createEngine(memoryStore({ extraStores: PHASE04.stores }), { accountsEnabled: true, clock: day('2026-06-10'), phase03: PHASE04 })
  assert.equal(await code(() => old.previewRestore(backup)), 'BACKUP_FROM_NEWER_RELEASE')
  // Same build: export → restore gives the same projections.
  const fresh = memoryStore({ extraStores: PHASE05.stores })
  const again = createEngine(fresh, { accountsEnabled: true, clock: day('2026-06-10'), phase03: PHASE05 })
  const preview = await again.previewRestore(backup)
  const ctx = await again.context()
  const staged = await again.stageRestore({ bookId: 'restored', raw: backup, expected: ctx, confirmation: preview.confirmation })
  await again.activate(staged.bookId, await again.context(), staged.checksum)
  const a = wealthModel(await readRows(port), '2026-06-10'), b = wealthModel(await readRows(fresh), '2026-06-10')
  assert.equal(a.now.netWorth, b.now.netWorth); assert.equal(a.positions[0].results.cost, b.positions[0].results.cost)
  await again.verify(staged.bookId)
})

test('P05-B02/B03 · one mortgage on two assets, share sale, disposal, links; P05-A03/A04 legacy mapping and stale price', async () => {
  const { engine, port } = await book({ bank: '5000000', today: '2026-06-10' })
  await setupAll(engine)
  // Acquisition for real: 50% of a 200.000 € flat, notary 3.000 € as a cost, paid once.
  await scoped(engine, { id: 'h1', action: 'wealth.asset', positionId: 'flat', mode: 'acquire', create: { type: 'property', label: 'Appartamento' },
    date: '2026-03-01', share: '0.5', wholeValue: '20000000', amount: '10000000', costs: '300000', settlementId: 'bank', costAccountId: 'fees' })
  await scoped(engine, { id: 'h2', action: 'wealth.asset', positionId: 'box', mode: 'open', create: { type: 'other', label: 'Box' },
    date: '2026-03-01', share: '1', wholeValue: '2000000', amount: '2000000', equityId: 'equity' })
  let m = await model(port)
  assert.equal(m.now.netWorth, BigInt((await core(engine)).netWorth))
  assert.equal((await readRows(port)).balances.get('bank'), 5000000n - 10300000n, 'cash −(price share + costs) once')
  // The same mortgage guarantees both: one liability, exposure attributed explicitly to each.
  await scoped(engine, { id: 'f1', action: 'wealth.financing', financingId: 'm', expectedVersion: 0,
    value: { nature: 'mortgage', label: 'Mutuo', assets: [{ positionId: 'flat', portion: '0.8' }, { positionId: 'box', portion: '0.2' }] },
    open: { date: '2026-03-01', balance: '7000000', equityId: 'equity' } })
  m = await model(port)
  assert.equal(m.now.groups.loans, 7000000n, 'one liability, never summed twice')
  assert.equal(m.assets.find(a => a.id === 'flat').equity, 10000000n - 5600000n); assert.equal(m.assets.find(a => a.id === 'box').equity, 2000000n - 1400000n)
  // A revaluation is not income: PN up, bridge «assets», no cash.
  await scoped(engine, { id: 'v1', action: 'wealth.value', positionId: 'flat', expectedVersion: 1, equityId: 'equity',
    op: { date: '2026-05-01', price: '210000', currency: 'EUR', amount: '10500000' }, confirmed: { delta: '500000' } })
  m = await model(port)
  const br = periodBridge(await readRows(port), m, '2026-04-30', '2026-06-10')
  assert.equal(br.buckets.assets, 500000n); assert.equal(br.buckets.income, 0n); assert.equal(br.unattributed, 0n)
  // A rent received, linked once to the flat; a second link of the same movement is refused.
  await send(engine, command('rent', 'money.record', { movement: { type: 'income', date: '2026-05-05', accountId: 'bank', categoryId: 'salary', minor: '80000', reason: 'Affitto' } }))
  await scoped(engine, { id: 'l1', action: 'wealth.link', positionId: 'flat', eventId: 'rent', role: 'income' })
  assert.equal(await code(() => scoped(engine, { id: 'l2', action: 'wealth.link', positionId: 'box', eventId: 'rent', role: 'income' })), 'WEALTH_LINK_EXISTS')
  // Selling half of our share (25% of the flat) at 210.000 € for the whole: proceeds 52.500 €, cost released 50.000 €.
  const bank0 = (await readRows(port)).balances.get('bank')
  await scoped(engine, { id: 's1', action: 'wealth.trade', positionId: 'flat', expectedVersion: 2, equityId: 'equity',
    op: { type: 'sell', date: '2026-06-01', quantity: '0.25', price: '210000', currency: 'EUR', amount: '5250000', fee: '0', settlementId: 'bank' },
    confirmed: { cost: '5000000', overlay: '250000' } })
  m = await model(port)
  const flat = m.assets.find(a => a.id === 'flat')
  assert.equal(flat.share, decimal('0.25')); assert.equal(flat.carrying, 5250000n); assert.equal(flat.results.realizedGross, 250000n)
  assert.equal((await readRows(port)).balances.get('bank'), bank0 + 5250000n)
  assert.equal(m.financings[0].owed, 7000000n, 'the debt is not reduced by a sale unless repaid')
  // Disposal of the box: tracked, PN −20.000 €, never a deletion; the history keeps it.
  const pn = m.now.netWorth
  await scoped(engine, { id: 'd1', action: 'wealth.dispose', positionId: 'box', expectedVersion: 1, date: '2026-06-02', equityId: 'equity', reason: 'Ceduto', confirmed: { carrying: '2000000' } })
  m = await model(port)
  assert.equal(m.now.netWorth, pn - 2000000n)
  assert.equal(m.assets.find(a => a.id === 'box').ops.length, 2)
  // Legacy: an investment account from V4.2 enriched with quantity and unknown cost, no second asset, no cash effect.
  // A non-monetary asset account already in the ledger (as the V4.2 migration leaves an aggregate; the planners of this book
  // cannot post its opening, so it has no balance here — the carrying/overlay split of a funded one is in model.test.js).
  await send(engine, command('acc-leg', 'account', { account: { id: 'legacy', class: 'asset', label: 'Investimenti', currency: 'EUR', openingDate: '2026-01-01', monetary: false } }))
  m = await model(port)
  const before = m.now.netWorth
  await scoped(engine, { id: 'ad1', action: 'wealth.adopt', positionId: 'leg', accountId: 'legacy', date: '2026-06-03', quantity: '12', cost: null,
    create: { class: 'instrument', type: 'fund', label: 'Fondo legacy', currency: 'EUR' } })
  assert.equal(await code(() => scoped(engine, { id: 'ad2', action: 'wealth.adopt', positionId: 'leg2', accountId: 'legacy', date: '2026-06-03', quantity: '1', cost: null,
    create: { class: 'instrument', type: 'fund', label: 'Doppio', currency: 'EUR' } })), 'WEALTH_ACCOUNT_MAPPED')
  m = await model(port)
  assert.equal(m.now.netWorth, before, 'mapping a legacy account never adds an asset')
  const leg = m.instruments.find(p => p.id === 'leg')
  assert.equal(leg.results.cost, null); assert.equal(leg.results.total, null, 'unknown cost: N/D, never zero')
  // Stale price: a valuation 20 days old is «obsoleto» with its date, still used; none at all is N/D.
  await scoped(engine, buy('t1', 'bond', { date: '2026-05-01', quantity: '10', price: '100', amount: '100000', type: 'bond', label: 'BTP' }))
  await scoped(engine, { id: 'v2', action: 'wealth.value', positionId: 'bond', expectedVersion: 1, equityId: 'equity',
    op: { date: '2026-05-20', price: '101', currency: 'EUR', amount: '101000' }, confirmed: { delta: '1000' } })
  m = await model(port)
  const bond = m.instruments.find(p => p.id === 'bond')
  assert.equal(bond.quality.state, 'stale'); assert.equal(bond.quality.since, '2026-05-20'); assert.equal(bond.carrying, 101000n)
  // A valuation dated before the last operation of the position is refused (never retrodated into the chain).
  assert.equal(await code(() => scoped(engine, { id: 'v3', action: 'wealth.value', positionId: 'bond', expectedVersion: 2, equityId: 'equity',
    op: { date: '2026-05-10', price: '99', currency: 'EUR', amount: '99000' }, confirmed: { delta: '-2000' } })), 'POSITION_OUT_OF_ORDER')
})

test('P05-Q01 · a Phase 04 book restores into Phase 05 unchanged: same balances and net worth, no double balance', async () => {
  const { engine, port } = await book({ extension: PHASE04 })
  await scoped(engine, { id: 'r1', action: 'plan.reserve', key: 'r', op: 'put', expectedVersion: 0, value: { kind: 'reserve', label: 'R', target: null, months: null, date: null, recurrenceId: null, usable: false } })
  await send(engine, command('ex1', 'money.record', { movement: { type: 'expense', date: '2026-02-01', accountId: 'bank', categoryId: 'food', minor: '1234', reason: 'Spesa' } }))
  const backup = await engine.exportBackup((await engine.context()).activeBookId)
  const fresh = memoryStore({ extraStores: PHASE05.stores })
  const p5 = createEngine(fresh, { accountsEnabled: true, clock: day('2026-06-10'), phase03: PHASE05 })
  const preview = await p5.previewRestore(backup)
  const staged = await p5.stageRestore({ bookId: 'from-p04', raw: backup, expected: await p5.context(), confirmation: preview.confirmation })
  await p5.activate(staged.bookId, await p5.context(), staged.checksum)
  await p5.verify(staged.bookId)
  const a = wealthModel(await readRows(port), '2026-06-10'), b = wealthModel(await readRows(fresh), '2026-06-10')
  assert.equal(b.now.netWorth, a.now.netWorth); assert.equal(b.now.netWorth, BigInt((await p5.query()).totals.netWorth))
  assert.deepEqual([...(await readRows(fresh)).balances], [...(await readRows(port)).balances])
  // The restored book takes Phase 05 commands; once it does, a Phase 04 build refuses it.
  await setupAll(p5)
  await scoped(p5, buy('t1', 'etf', { quantity: '1', price: '10', amount: '1000' }))
  const newer = await p5.exportBackup((await p5.context()).activeBookId)
  const p4 = createEngine(memoryStore({ extraStores: PHASE04.stores }), { accountsEnabled: true, clock: day('2026-06-10'), phase03: PHASE04 })
  assert.equal(await code(() => p4.previewRestore(newer)), 'BACKUP_FROM_NEWER_RELEASE')
})

test('P05-Q03 · every wealth command needs the D87 scope live, none writes on a D83-protected book, closed period refused', async () => {
  const { engine, port } = await book()
  await setupAll(engine)
  await scoped(engine, buy('t1', 'etf', { quantity: '1', price: '10', amount: '1000', date: '2026-02-10' }))
  const { P05_ACTIONS } = await import('./commands.js')
  for (const action of P05_ACTIONS) assert.equal(await code(async () => engine.dispatch({ id: 'ns-' + action, action }, await engine.context())), 'CONFIRMATION_SCOPE_REQUIRED', action)
  // Closed period (core guard): an operation dated in a closed month is refused, the records untouched.
  for (const month of ['2026-01', '2026-02']) await engine.dispatch({ id: 'close-' + month, action: 'close', month, reason: '', anomalies: [] }, await engine.context())
  assert.deepEqual((await engine.query()).closed, ['2026-01', '2026-02'])
  const records0 = (await readRows(port)).records.length
  const refused = await code(() => scoped(engine, buy('t2', 'etf', { quantity: '1', price: '10', amount: '1000', date: '2026-02-20', create: false, version: 1 })))
  assert.notEqual(refused, 'OK', 'an operation in a closed month is refused by the core')
  assert.equal((await readRows(port)).records.length, records0, 'no record written on refusal')
  await scoped(engine, { id: 'prot', action: 'book.protect', rule: 'D83', reason: 'Prova' })
  const before = await readRows(port)
  for (const action of P05_ACTIONS) assert.equal(await code(() => scoped(engine, { id: 'p-' + action, action })), 'BOOK_PROTECTED', action)
  const after = await readRows(port)
  assert.equal(after.events.length, before.events.length); assert.equal(after.records.length, before.records.length)
})

test('P05-B01 · whole 112.000 €, 50% owned: personal 56.000 €; 45.000 € imputed → equity 11.000 €; 60.000 € → −4.000 €', async () => {
  const { engine, port } = await book()
  for (const [pid, fid, debt] of [['h45', 'f45', '4500000'], ['h60', 'f60', '6000000']]) {
    await scoped(engine, { id: 'a-' + pid, action: 'wealth.asset', positionId: pid, mode: 'open', create: { type: 'property', label: pid },
      date: '2026-06-01', share: '0.5', wholeValue: '11200000', amount: '5600000', equityId: 'equity' })
    await scoped(engine, { id: 'f-' + fid, action: 'wealth.financing', financingId: fid, expectedVersion: 0,
      value: { nature: 'mortgage', label: fid, contractTotal: '9000000', responsibility: null, assets: [{ positionId: pid, portion: '1' }] },
      open: { date: '2026-06-01', balance: debt, equityId: 'equity' } })
  }
  const m = await model(port)
  assert.equal(m.assets.find(a => a.id === 'h45').carrying, 5600000n)
  assert.equal(m.assets.find(a => a.id === 'h45').equity, 1100000n)
  assert.equal(m.assets.find(a => a.id === 'h60').equity, -400000n)
  assert.equal(m.now.netWorth, BigInt((await core(engine)).netWorth))
})
