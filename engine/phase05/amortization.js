// Phase 05 · declared amortization model (D107, Master Specification § 8.2; P05-WEALTH.md § 6). NOT the bank's plan:
// a transparent constant-installment (French) model on the nominal annual rate (TAN; the TAEG is informative and never
// replaces it). Exact rational arithmetic on BigInt: with E = 10^8, r the rate at scale 8 and m periods a year,
// 1 + j = (mE + r) / (mE), so (1+j)^n is a ratio of integers. Only the installment and each interest are rounded to cents
// (half away from zero); the last installment absorbs the residue exactly.
//
//   A = (P·N^n − B·D^n)·r / (mE·(N^n − D^n))   N = mE + r, D = mE, B = certain balloon (0 if none)    j > 0
//   A = (P − B) / n                                                                                     j = 0
//   i_k = round(B_(k−1)·r_k / (mE)) · p_k = min(B_(k−1), A − i_k) · B_k = B_(k−1) − p_k
//
// Variable rate: the rate in force on each due date (versions by effective date), bounded by cap/floor on the final rate;
// on a change the installment is recomputed on the outstanding balance for the remaining periods. A ≤ i_k → the model is
// impossible (negative amortization): N/D with the reason, never a negative installment.
import { requireThat } from '../domain/money.js'
import { divRound, ONE } from './decimal.js'
import { addMonthsToDate } from '../phase04/dates.js'

export const FREQUENCIES = { 12: 1, 6: 2, 4: 3, 2: 6, 1: 12 } // periods a year → months between dues
const pow = (b, e) => { let r = 1n; for (let i = 0; i < e; i++) r *= b; return r }

export function installment(P, rate, m, n, balloon = 0n) {
  requireThat(P > 0n && n > 0 && Object.hasOwn(FREQUENCIES, m) && rate >= 0n && balloon >= 0n && balloon < P, 'AMORTIZATION_INVALID')
  if (rate === 0n) return divRound(P - balloon, BigInt(n))
  const D = BigInt(m) * ONE, N = D + rate, Nn = pow(N, n), Dn = pow(D, n)
  return divRound((P * Nn - balloon * Dn) * rate, D * (Nn - Dn))
}
const rateAt = (versions, date) => {
  let v = null
  for (const x of versions) if (x.from <= date) v = x
  if (!v) return null
  let r = BigInt(v.rate)
  if (v.cap !== null && v.cap !== undefined && r > BigInt(v.cap)) r = BigInt(v.cap)
  if (v.floor !== null && v.floor !== undefined && r < BigInt(v.floor)) r = BigInt(v.floor)
  return r
}

// Schedule from a balance at a date: the dues after `from` (exclusive) up to the end of the contract.
// input: { balance, from, firstDue, m, n (dues left), versions:[{from, rate, cap, floor}], balloon, cost (per due), payment? }
// `payment` fixes the installment (the contract's), otherwise the model computes it. Returns { rows, totals } or { nd }.
export function schedule({ balance, firstDue, m, n, versions, balloon = 0n, cost = 0n, payment = null }) {
  if (balance <= 0n) return { rows: [], totals: { interest: 0n, principal: 0n, cost: 0n, paid: 0n }, payment: 0n }
  const months = FREQUENCIES[m]
  requireThat(months && n > 0 && n <= 1200, 'AMORTIZATION_INVALID')
  const rows = []
  let B = balance, A = null, current = null
  let interest = 0n, principal = 0n, costs = 0n
  // With a fixed installment (the contract's, or kept by a 'term' prepayment) the schedule runs until the balance is
  // repaid (up to 1.200 dues): the contract's count of dues is what the model uses only when it computes the installment.
  // F05-04: a certain balloon falls on the contract's last due (the n-th), never later: with a balloon the count of
  // dues is the contract's whatever the installment; the installment may still repay the balance earlier.
  const term = payment === null || balloon > 0n
  const limit = term ? n : 1200
  for (let k = 0; k < limit; k++) {
    const date = addMonthsToDate(firstDue, k * months)
    const r = rateAt(versions, date)
    if (r === null) return { nd: 'RATE_MISSING', rows }
    const left = n - k > 0 ? n - k : 1
    if (A === null || r !== current) {
      A = payment !== null && current === null ? payment : installment(B, r, m, left, balloon >= B ? 0n : balloon)
      current = r
    }
    const i = divRound(B * r, BigInt(m) * ONE)
    const last = k === limit - 1 || (payment !== null && A - i >= B)
    let p = last ? B : (A - i < B ? A - i : B)
    if (!last && A - i <= 0n) return { nd: 'NEGATIVE_AMORTIZATION', rows }
    if (last && balloon > 0n) p = B // the balloon falls on the last due with the residue
    B -= p; interest += i; principal += p; costs += cost
    rows.push({ k: k + 1, date, rate: r, interest: i, principal: p, cost, payment: i + p + cost, balance: B, balloon: last && balloon > 0n })
    if (B === 0n) break
  }
  return { rows, payment: A, totals: { interest, principal, cost: costs, paid: interest + principal + costs } }
}

// Extra repayment on a schedule input (M5 · scenario 1 · D108): same balance and date, the two declared variants.
// 'term' keeps the installment and shortens the duration; 'payment' keeps the dues and lowers the installment.
export function prepayment(input, extra, mode) {
  requireThat(extra > 0n, 'PREPAYMENT_INVALID')
  requireThat(extra <= input.balance, 'PREPAYMENT_EXCEEDS_BALANCE')
  const before = schedule(input)
  if (before.nd) return { nd: before.nd }
  const rest = { ...input, balance: input.balance - extra }
  const after = mode === 'term' ? schedule({ ...rest, payment: before.payment }) : schedule({ ...rest, payment: null })
  if (after.nd) return { nd: after.nd }
  return { before, after, saved: before.totals.interest - after.totals.interest }
}
