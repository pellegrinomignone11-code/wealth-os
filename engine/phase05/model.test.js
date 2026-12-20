// Phase 05 · models: amortization (P05-D03/D04), simulations (P05-S01/S02), correction preview (P05-P06) and a small
// independent oracle on random operation sequences (§ 13: «oracolo che non importa le formule di produzione»).
// The oracle below re-derives cost, quantity, overlay and results with its own exact arithmetic (fractions of BigInt),
// rounding only where the contract says so. Synthetic data only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installment, schedule } from './amortization.js'
import { compareStrategies, simulatePrepayment } from './simulate.js'
import { correctionPreview, replayPosition, results } from './positions.js'
import { decimal, ONE } from './decimal.js'

test('P05-D03 · zero rate 1.000 / 4: 250 each, last closes exactly; extra 200 after two dues → 300', () => {
  assert.equal(installment(100000n, 0n, 12, 4), 25000n)
  const s = schedule({ balance: 100000n, firstDue: '2026-02-15', m: 12, n: 4, versions: [{ from: '2026-01-01', rate: 0n }] })
  assert.deepEqual(s.rows.map(r => r.principal), [25000n, 25000n, 25000n, 25000n])
  assert.equal(s.rows.at(-1).balance, 0n)
  const after = schedule({ balance: 50000n - 20000n, firstDue: '2026-04-15', m: 12, n: 2, versions: [{ from: '2026-01-01', rate: 0n }], payment: 25000n })
  assert.deepEqual(after.rows.map(r => r.principal), [25000n, 5000n], 'the last installment absorbs the residue')
})

test('P05-D04 · fixed, variable with cap, balloon, impossible model', () => {
  // 100.000 € at 3% nominal, 240 monthly dues: the textbook installment is 554,60 €.
  assert.equal(installment(10000000n, decimal('0.03'), 12, 240), 55460n)
  const s = schedule({ balance: 10000000n, firstDue: '2026-01-31', m: 12, n: 240, versions: [{ from: '2025-01-01', rate: decimal('0.03') }] })
  assert.equal(s.rows.length, 240); assert.equal(s.rows.at(-1).balance, 0n)
  assert.equal(s.rows.reduce((t, r) => t + r.principal, 0n), 10000000n, 'principal repaid = capital, to the cent')
  assert.equal(s.rows[1].date, '2026-02-28', 'month ends follow the calendar')
  // Variable: 3% then 6% capped at 4% from 2027-01-01: the installment is recomputed on the balance at 4%.
  const v = schedule({ balance: 10000000n, firstDue: '2026-01-31', m: 12, n: 240, versions: [{ from: '2025-01-01', rate: decimal('0.03') },
    { from: '2027-01-01', rate: decimal('0.06'), cap: decimal('0.04'), floor: null }] })
  const before = v.rows.find(r => r.date === '2026-12-31'), after = v.rows.find(r => r.date === '2027-01-31')
  assert.equal(before.rate, decimal('0.03')); assert.equal(after.rate, decimal('0.04'))
  assert.ok(after.payment > before.payment)
  assert.equal(v.rows.at(-1).balance, 0n)
  // Certain balloon: falls on the last due with the residue; the regular installment is lower.
  const b = schedule({ balance: 2000000n, firstDue: '2026-01-31', m: 12, n: 36, versions: [{ from: '2025-01-01', rate: decimal('0.05') }], balloon: 800000n })
  assert.ok(b.rows.at(-1).principal >= 800000n && b.rows.at(-1).balloon)
  assert.ok(b.payment < installment(2000000n, decimal('0.05'), 12, 36))
  // A fixed installment below the interest: N/D, never a negative amortization.
  assert.equal(schedule({ balance: 10000000n, firstDue: '2026-01-31', m: 12, n: 240, versions: [{ from: '2025-01-01', rate: decimal('0.05') }], payment: 30000n }).nd, 'NEGATIVE_AMORTIZATION')
  assert.equal(schedule({ balance: 100n, firstDue: '2026-01-31', m: 12, n: 2, versions: [{ from: '2027-01-01', rate: 0n }] }).nd, 'RATE_MISSING')
})

const loan = (balance = 100000n, rate = 0n, n = 4) => ({ input: { balance, firstDue: '2026-07-15', m: 12, n, versions: [{ from: '2026-01-01', rate }] }, mode: 'term' })
test('P05-S01 · extra repayment: «riduci la durata» keeps the installment and ends earlier; «riduci la rata» keeps the dues', () => {
  const input = { balance: 10000000n, firstDue: '2026-01-31', m: 12, n: 240, versions: [{ from: '2025-01-01', rate: decimal('0.03') }], payment: 55460n }
  const term = simulatePrepayment({ loan: { input }, extra: 1000000n, mode: 'term', available: null })
  assert.equal(term.before.dues, 240); assert.ok(term.after.dues >= 200 && term.after.dues <= 215, String(term.after.dues)) // about 31 dues fewer at 3%
  assert.equal(term.after.payment, 55460n)
  const pay = simulatePrepayment({ loan: { input }, extra: 1000000n, mode: 'payment', available: null })
  assert.equal(pay.after.dues, 240); assert.equal(pay.after.payment, installment(9000000n, decimal('0.03'), 12, 240))
  assert.ok(term.interestSaved > pay.interestSaved && pay.interestSaved > 0n)
})

test('P05-S01 · same capital, horizon and budget; repaying or investing at cost leaves PN unchanged; fee once', () => {
  // Immediate horizon: 1.000 € free, debt 1.000 € at zero rate.
  const r0 = compareStrategies({ capital: 100000n, horizon: 0, loan: loan(), invest: { rate: 0n, upfront: 0n, annualFee: 0n },
    strategies: { cash: { debt: 0n, invest: 0n }, debt: { debt: 50000n, invest: 0n }, invest: { debt: 0n, invest: 50000n } } })
  assert.equal(r0.cash.netWorth, 0n); assert.equal(r0.debt.netWorth, 0n); assert.equal(r0.invest.netWorth, 0n)
  assert.equal(r0.debt.cash, 50000n); assert.equal(r0.debt.debt, 50000n)
  const fee = compareStrategies({ capital: 100000n, horizon: 0, loan: loan(), invest: { rate: 0n, upfront: decimal('0.01'), annualFee: 0n }, strategies: { invest: { debt: 0n, invest: 50000n } } })
  assert.equal(fee.invest.netWorth, -500n, 'the difference comes from the fee, not from moving capital')
  // 12 months, 6% nominal on 1.000 € invested, 1% upfront: same budget for both, saved installments are simulated cash.
  const r12 = compareStrategies({ capital: 100000n, horizon: 12, loan: loan(100000n, 0n, 4), invest: { rate: decimal('0.06'), upfront: decimal('0.01'), annualFee: 0n },
    strategies: { debt: { debt: 100000n, invest: 0n }, invest: { debt: 0n, invest: 100000n } } })
  assert.equal(r12.debt.debt, 0n); assert.equal(r12.debt.cash, 12n * 25000n, 'no installment left: the whole budget stays cash')
  assert.equal(r12.invest.debt, 0n); assert.equal(r12.invest.cash, 12n * 25000n - 100000n)
  assert.equal(r12.invest.fees, 1000n)
  assert.ok(r12.invest.investment > 99000n && r12.invest.investment < 99000n * 107n / 100n)
})
test('P05-S02 · payoff beyond the residual, missing return, deficit: explicit, never a real commitment', () => {
  assert.equal(compareStrategies({ capital: 300000n, horizon: 1, loan: loan(), invest: null, strategies: { debt: { debt: 200000n, invest: 0n } } }).debt.refused, 'PREPAYMENT_EXCEEDS_BALANCE')
  assert.equal(compareStrategies({ capital: 100n, horizon: 1, loan: null, invest: { rate: null }, strategies: { i: { debt: 0n, invest: 100n } } }).i.nd, 'RETURN_MISSING')
  assert.throws(() => compareStrategies({ capital: 100n, horizon: 1, loan: null, invest: null, strategies: { x: { debt: 60n, invest: 60n } } }), { code: 'SIMULATION_CAPITAL_EXCEEDED' })
  const p = simulatePrepayment({ loan: loan(), extra: 20000n, mode: 'term', available: 10000n })
  assert.equal(p.liquidity.deficit, true); assert.equal(p.after.dues, 4)
  assert.equal(simulatePrepayment({ loan: loan(), extra: 200000n, mode: 'term', available: null }).refused, 'PREPAYMENT_EXCEEDS_BALANCE')
  assert.equal(simulatePrepayment({ loan: null, extra: 1n, mode: 'term', available: 0n }).nd, 'TERMS_MISSING')
})

test('P05-A03 · legacy opening: carrying from the ledger, cost known or not, never a purchase', () => {
  const known = results(replayPosition([{ type: 'adopt', date: '2026-01-01', quantity: '12', amount: '300000', cost: '250000' }]))
  assert.equal(known.cost, 250000n); assert.equal(known.unrealized, 50000n); assert.equal(known.carrying, 300000n)
  assert.equal(known.realizedGross, null, 'history before the legacy opening is N/D')
  const unknown = results(replayPosition([{ type: 'adopt', date: '2026-01-01', quantity: '12', amount: '300000', cost: null }]))
  assert.equal(unknown.cost, null); assert.equal(unknown.unrealized, null); assert.equal(unknown.total, null); assert.equal(unknown.carrying, 300000n)
})

test('P05-P06 · correction preview: chain recomputed, negative intermediate quantity blocks', () => {
  const ops = [{ type: 'buy', date: '2026-01-01', quantity: '10', amount: '100000', fee: '0' }, { type: 'sell', date: '2026-02-01', quantity: '8', amount: '96000', fee: '0' }]
  const ok = correctionPreview(ops, 0, { amount: '90000' })
  assert.equal(ok.ok, true); assert.equal(ok.new.realizedGross, 96000n - 72000n); assert.equal(ok.old.realizedGross, 96000n - 80000n)
  const ko = correctionPreview(ops, 0, { quantity: '5' })
  assert.equal(ko.ok, false); assert.equal(ko.reason, 'POSITION_QUANTITY_EXCEEDED')
})

// ---- independent oracle ----
// Exact fractions: cost and overlay as BigInt cents, released by the contract «part(x, q, n) = x if q = n else round(x·q/n)»
// implemented here with its own rounding (half away from zero on the absolute value).
const hround = (num, den) => { const neg = (num < 0n) !== (den < 0n); const a = num < 0n ? -num : num, b = den < 0n ? -den : den; const q = (2n * a + b) / (2n * b); return neg ? -q : q }
function oracle(ops) {
  let qty = 0n, cost = 0n, ov = 0n, realized = 0n, fees = 0n, income = 0n
  for (const o of ops) {
    const q = o.q
    if (o.type === 'buy') { qty += q; cost += o.amount; fees += o.fee }
    if (o.type === 'sell') { const c = q === qty ? cost : hround(cost * q, qty), v = q === qty ? ov : hround(ov * q, qty); qty -= q; cost -= c; ov -= v; realized += o.amount - c; fees += o.fee }
    if (o.type === 'value') ov = o.amount - cost
    if (o.type === 'income') income += o.amount
  }
  return { qty, cost, ov, carrying: cost + ov, total: ov + realized + income - fees }
}
test('Oracle · 400 random sequences of buy, sell, value and income: same quantity, cost, carrying and result', () => {
  let seed = 7
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  for (let c = 0; c < 400; c++) {
    const ops = [], mine = []
    let held = 0n
    for (let k = 0; k < 2 + rnd(12); k++) {
      const date = `2026-01-${String(1 + k).padStart(2, '0')}`
      const kind = held === 0n ? 'buy' : ['buy', 'sell', 'value', 'income'][rnd(4)]
      if (kind === 'buy') { const q = BigInt(1 + rnd(5000)) * ONE / 1000n, amount = BigInt(1 + rnd(900000)), fee = BigInt(rnd(500)); held += q
        ops.push({ type: 'buy', q, amount, fee }); mine.push({ type: 'buy', date, quantity: text(q), amount: String(amount), fee: String(fee) }) }
      if (kind === 'sell') { const q = rnd(3) === 0 ? held : held * BigInt(1 + rnd(99)) / 100n || held, amount = BigInt(1 + rnd(900000)), fee = BigInt(rnd(300)); held -= q
        ops.push({ type: 'sell', q, amount, fee }); mine.push({ type: 'sell', date, quantity: text(q), amount: String(amount), fee: String(fee), tax: '0' }) }
      if (kind === 'value') { const amount = BigInt(rnd(1200000)); ops.push({ type: 'value', amount }); mine.push({ type: 'value', date, amount: String(amount) }) }
      if (kind === 'income') { const amount = BigInt(1 + rnd(5000)); ops.push({ type: 'income', amount }); mine.push({ type: 'income', date, amount: String(amount), tax: '0' }) }
    }
    const o = oracle(ops), s = replayPosition(mine), r = results(s)
    assert.equal(s.qty, o.qty, `case ${c} qty`); assert.equal(s.cost, o.cost, `case ${c} cost`)
    assert.equal(s.carrying, o.carrying, `case ${c} carrying`); assert.equal(r.total, o.total, `case ${c} result`)
    assert.ok(s.qty >= 0n && s.cost >= 0n)
    if (s.qty === 0n) assert.equal(s.cost, 0n, `case ${c}: nothing left once sold`)
  }
})
const text = units => { const w = units / ONE, f = (units % ONE).toString().padStart(8, '0').replace(/0+$/, ''); return w + (f ? '.' + f : '') }
