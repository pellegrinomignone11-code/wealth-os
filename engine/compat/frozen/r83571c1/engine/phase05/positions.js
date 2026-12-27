// Phase 05 · positions (D10, D105, D106, D111; P05-WEALTH.md § 4). Pure replay of the operations of ONE position:
// a broker+instrument pair (M2) or an asset with its ownership share (M3: quantity = share at scale 8, price = value of
// the whole asset in EUR). The ledger account of the position carries cost + overlay; this module splits the two.
//
//   buy     q, I, F      qty += q · cost += I · fees += F                     (ledger: investmentPurchase)
//   sell    q, R, F, T   C_rel = part(cost, q, qty) · O_rel = part(overlay, q, qty) · realized += R − C_rel
//                        fees += F · taxes += T · qty −= q · cost −= C_rel · overlay −= O_rel   (ledger: sale)
//   value   V            overlay = V − cost (the carrying amount becomes V)          (ledger: valuation of V − carrying)
//   income  G, T         incomeGross += G · withheld += T                            (ledger: dividend)
//   adopt   q, C?, B     legacy opening of an account already in the ledger: qty = q, cost = C (null = unknown), overlay = B − C
//   open    q, V         an asset already owned: qty = q, cost unknown, carrying V   (ledger: opening against equity)
//   dispose              the whole carrying amount leaves the perimeter               (ledger: adjustment against equity)
//
// part(x, q, n) = x when q = n (the last unit takes the exact residue), else x·q/n half away from zero.
// Unrealized = overlay = carrying − cost. Cumulative result = unrealized + realized + incomeGross − withheld − fees − taxes:
// each fee once. Unknown cost (legacy / owned asset) makes cost-based figures N/D, never zero.
import { requireThat } from '../domain/money.js'
import { decimal, partOf } from './decimal.js'

export const OP_TYPES = ['buy', 'sell', 'value', 'income', 'adopt', 'open', 'dispose']
const big = v => v === null || v === undefined ? null : BigInt(v)

export function emptyPosition() {
  return { qty: 0n, cost: 0n, costKnown: true, overlay: 0n, carrying: 0n, realized: 0n, realizedKnown: true, fees: 0n, saleFees: 0n, taxes: 0n,
    incomeGross: 0n, withheld: 0n, lastValue: null, lastTrade: null, lastDate: null, ops: 0, disposed: false }
}

// One step. Returns the new state and, for a sale, the released cost and overlay (written in the op record at confirmation
// and checked again on replay). Refuses what the ledger could not carry: negative quantity, sale of an empty position.
export function step(state, op) {
  const s = { ...state, ops: state.ops + 1 }
  requireThat(OP_TYPES.includes(op.type), 'POSITION_OP_INVALID')
  requireThat(!state.lastDate || op.date >= state.lastDate, 'POSITION_OUT_OF_ORDER')
  s.lastDate = op.date
  const q = op.quantity === undefined || op.quantity === null ? null : decimal(op.quantity), amount = big(op.amount), fee = big(op.fee) ?? 0n, tax = big(op.tax) ?? 0n
  switch (op.type) {
    case 'adopt': case 'open':
      requireThat(state.ops === 0 && q > 0n && amount >= 0n, 'POSITION_OP_INVALID')
      s.qty = q
      s.costKnown = op.cost !== null && op.cost !== undefined
      s.cost = s.costKnown ? BigInt(op.cost) : 0n
      s.carrying = amount
      s.overlay = s.costKnown ? amount - s.cost : 0n
      s.realizedKnown = op.type === 'open' ? s.costKnown : false // history before a legacy opening is unknown
      s.lastValue = { date: op.date, price: op.price ?? null, fx: op.fx ?? null, value: amount, kind: op.type }
      return { state: s }
    case 'buy':
      requireThat(q > 0n && amount > 0n && fee >= 0n, 'POSITION_OP_INVALID')
      s.qty += q; s.cost += amount; s.carrying += amount; s.fees += fee
      s.lastTrade = { date: op.date, price: op.price, fx: op.fx ?? null }
      return { state: s }
    case 'sell': {
      requireThat(q > 0n && amount > 0n && fee >= 0n && tax >= 0n, 'POSITION_OP_INVALID')
      requireThat(q <= state.qty, 'POSITION_QUANTITY_EXCEEDED')
      const costRel = partOf(state.cost, q, state.qty), overlayRel = partOf(state.overlay, q, state.qty)
      s.qty -= q; s.cost -= costRel; s.overlay -= overlayRel; s.carrying -= costRel + overlayRel
      s.realized += amount - costRel
      if (!state.costKnown) s.realizedKnown = false
      s.fees += fee; s.saleFees += fee; s.taxes += tax
      s.lastTrade = { date: op.date, price: op.price, fx: op.fx ?? null }
      return { state: s, release: { cost: costRel, overlay: overlayRel } }
    }
    case 'value':
      requireThat(amount >= 0n && state.qty > 0n, 'POSITION_OP_INVALID')
      s.overlay = amount - state.cost; s.carrying = amount
      s.lastValue = { date: op.date, price: op.price ?? null, fx: op.fx ?? null, value: amount, kind: 'value' }
      return { state: s, delta: amount - state.carrying }
    case 'income':
      requireThat(amount > 0n && tax >= 0n && tax < amount, 'POSITION_OP_INVALID')
      s.incomeGross += amount; s.withheld += tax
      return { state: s }
    case 'dispose':
      requireThat(state.qty > 0n, 'POSITION_OP_INVALID')
      s.realized -= state.costKnown ? state.cost : 0n
      if (!state.costKnown) s.realizedKnown = false
      s.qty = 0n; s.cost = 0n; s.overlay = 0n; s.carrying = 0n; s.disposed = true
      return { state: s, release: { cost: state.cost, overlay: state.overlay } }
  }
}

export function replayPosition(ops) {
  let state = emptyPosition()
  for (const op of ops) state = step(state, op).state
  return state
}

// Figures of a position for the reader (D111): every result with its components; N/D (null) where the cost is unknown.
export function results(s) {
  const unrealized = s.costKnown ? s.overlay : null
  const incomeNet = s.incomeGross - s.withheld
  const total = s.costKnown && s.realizedKnown ? s.overlay + s.realized + incomeNet - s.fees - s.taxes : null
  return { quantity: s.qty, cost: s.costKnown ? s.cost : null, carrying: s.carrying, unrealized,
    realizedGross: s.realizedKnown ? s.realized : null, realizedNet: s.realizedKnown ? s.realized - s.saleFees - s.taxes : null,
    incomeGross: s.incomeGross, withheld: s.withheld, incomeNet, fees: s.fees, taxes: s.taxes, total,
    averageCost: s.costKnown && s.qty > 0n ? { cost: s.cost, quantity: s.qty } : null }
}

// D10 correction preview (P05-P06): the chain of the position recomputed from the corrected operation in a scratch
// projection; old and new figures side by side. Any intermediate negative quantity, or an operation that no longer fits,
// blocks the correction. Applying it needs the core (typed reversal of investment events, P05-CORE-MANDATE.md C3): the
// command is refused explicitly; nothing is ever silently rerun or replaced.
export function correctionPreview(ops, index, replacement) {
  const old = replayPosition(ops)
  const changed = ops.map((op, i) => i === index ? { ...op, ...replacement } : op)
  try {
    let s = emptyPosition()
    const releases = []
    for (const [i, op] of changed.entries()) {
      const r = step(s, op)
      if (i >= index && r.release) releases.push({ index: i, ...r.release })
      s = r.state
    }
    return { ok: true, old: results(old), new: results(s), firstAffected: index, releases }
  } catch (error) {
    return { ok: false, reason: error.code ?? 'POSITION_OP_INVALID', old: results(old), firstAffected: index }
  }
}
