// Phase 05 · the independent oracle of the position contract (D10, D111): written apart from positions.js, with its own
// rounding, used by the generative tests of model.test.js and of the C3 corrections (core.test.js). Test code only.
import { ONE } from './decimal.js'

// Exact fractions: cost and overlay as BigInt cents, released by the contract «part(x, q, n) = x if q = n else round(x·q/n)»
// implemented here with its own rounding (half away from zero on the absolute value).
export const hround = (num, den) => { const neg = (num < 0n) !== (den < 0n); const a = num < 0n ? -num : num, b = den < 0n ? -den : den; const q = (2n * a + b) / (2n * b); return neg ? -q : q }
export function oracle(ops) {
  let qty = 0n, cost = 0n, ov = 0n, realized = 0n, fees = 0n, income = 0n
  for (const o of ops) {
    const q = o.q
    if (o.type === 'buy') { qty += q; cost += o.amount; fees += o.fee }
    if (o.type === 'sell') { const c = q === qty ? cost : hround(cost * q, qty), v = q === qty ? ov : hround(ov * q, qty); qty -= q; cost -= c; ov -= v; realized += o.amount - c; fees += o.fee }
    if (o.type === 'value') ov = o.amount - cost
    if (o.type === 'income') income += o.amount
  }
  return { qty, cost, ov, realized, carrying: cost + ov, total: ov + realized + income - fees }
}
export const text = units => { const w = units / ONE, f = (units % ONE).toString().padStart(8, '0').replace(/0+$/, ''); return w + (f ? '.' + f : '') }
