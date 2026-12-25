// C2 § 4 — pure, exact allocation helpers, shared by the engine (which decides) and the app (which previews).
// Integers only (BigInt cents); deterministic: the result depends on the amount, the residuals and their order only.
import { requireThat } from '../domain/money.js'

const big = value => typeof value === 'bigint' ? value : BigInt(value)

// Effective parts of an expense event: its positive expense lines merged by category in posting order, or the
// D72 claim when the original was reclassified. `classOf(id)` returns the account class.
export function effectiveParts(original, classOf, reclassification = null) {
  if (reclassification) return reclassification.effective.map(part => ({ categoryId: part.categoryId, minor: big(part.minor) }))
  const parts = []
  for (const line of original.postings) {
    const amount = big(line.minor)
    if (classOf(line.accountId) !== 'expense' || amount <= 0n) continue
    const found = parts.find(part => part.categoryId === line.accountId)
    if (found) found.minor += amount
    else parts.push({ categoryId: line.accountId, minor: amount })
  }
  return parts
}

// Residuals r_i = effective_i − net refunded_i, in effective order (C2 § 3, N1–N2, N7).
export function residuals(parts, refundTotals = {}) {
  return parts.map(part => {
    const refunded = big(refundTotals[part.categoryId] ?? '0')
    requireThat(refunded >= 0n && refunded <= part.minor, 'INTEGRITY_ERROR')
    return { categoryId: part.categoryId, minor: part.minor - refunded }
  })
}

// Largest remainder (C2 § 4): q_i = floor(A·r_i/R); k = A − Σq_i; if k > 0, +1 cent to the first k parts ordered by
// remainder desc, residual desc, position asc. With every remainder zero, k = 0. Parts with r_i = 0 get 0.
export function allocateRefund(amount, list) {
  const A = big(amount)
  const R = list.reduce((sum, part) => sum + part.minor, 0n)
  requireThat(A > 0n && R > 0n && A <= R, 'REFUND_EXCEEDS_RESIDUAL')
  const rows = list.map((part, index) => ({ index, categoryId: part.categoryId, r: part.minor,
    q: A * part.minor / R, e: (A * part.minor) % R }))
  let k = A - rows.reduce((sum, row) => sum + row.q, 0n)
  if (k > 0n) {
    const order = [...rows].sort((a, b) => a.e !== b.e ? (b.e > a.e ? 1 : -1) : a.r !== b.r ? (b.r > a.r ? 1 : -1) : a.index - b.index)
    for (const row of order) { if (k === 0n) break; row.q += 1n; k -= 1n }
  }
  return rows.map(row => ({ categoryId: row.categoryId, minor: row.q }))
}

// Explicit allocation (C2 § 3): categories of the original, distinct, each 0 < part ≤ residual, sum = amount.
export function explicitRefund(amount, list, parts) {
  const A = big(amount)
  requireThat(Array.isArray(parts) && parts.length >= 1 && parts.length <= list.length, 'REFUND_ALLOCATION_INVALID')
  const seen = new Set()
  let sum = 0n
  const result = parts.map(part => {
    requireThat(part && typeof part.categoryId === 'string' && !seen.has(part.categoryId), 'REFUND_ALLOCATION_INVALID')
    seen.add(part.categoryId)
    const residual = list.find(row => row.categoryId === part.categoryId)
    requireThat(residual, 'REFUND_CATEGORY_NOT_IN_ORIGINAL')
    const value = big(part.minor)
    requireThat(value > 0n, 'REFUND_ALLOCATION_INVALID')
    requireThat(value <= residual.minor, 'REFUND_EXCEEDS_CATEGORY')
    sum += value
    return { categoryId: part.categoryId, minor: value }
  })
  requireThat(sum === A, 'REFUND_ALLOCATION_INVALID')
  // Lines in the order of the original's categories (C2 § 3).
  return list.map(row => result.find(part => part.categoryId === row.categoryId)).filter(Boolean)
}

export const text = list => list.map(part => ({ categoryId: part.categoryId, minor: part.minor.toString() }))
