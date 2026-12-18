// Phase 04 · D99 Unified Coverage — the one allocation rule of every financial coverage (PHASE04-DECISIONS.md D99, D100).
// Whenever several sources cover one need (reserves on one expense, reserves on one due), the part each source covers is
// computed here and nowhere else: the command that links a use, the reserve ledger, Safe to Spend, its chart, autonomy
// and the simulation all read the same numbers. Pure, deterministic, integer cents.
//
//   allocate(need, parts):
//     Σ parts ≤ need → every part whole (nothing to split);
//     Σ parts > need → the need is split in proportion to the parts (D100: the original amounts keep their ratio),
//                      floor(need · part / Σ), the cents left over to the largest remainders, ties by id (D11).
//   Invariants: every allocation 0 ≤ a_i ≤ part_i; Σ a_i = min(need, Σ parts); same input → same output.
const zero = 0n

export function allocate(need, parts) {
  const out = new Map()
  const cap = need > zero ? need : zero
  const total = parts.reduce((t, p) => t + (p.minor > zero ? p.minor : zero), zero)
  if (total <= cap) { for (const p of parts) out.set(p.id, p.minor > zero ? p.minor : zero); return out }
  const rows = parts.map(p => {
    const m = p.minor > zero ? p.minor : zero
    return { id: p.id, base: cap * m / total, rest: cap * m % total }
  })
  let left = cap - rows.reduce((t, r) => t + r.base, zero)
  // Largest remainder first; equal remainders in lexical order of the id (D11). left < rows.length by construction.
  const order = [...rows].sort((a, b) => a.rest > b.rest ? -1 : a.rest < b.rest ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  for (const r of order) { if (left === zero) break; if (r.rest > zero) { r.base += 1n; left -= 1n } }
  for (const r of rows) out.set(r.id, r.base)
  return out
}

// D99 · I02 — reserves destined to the same commitment. Every reserve carries `dueKey` (the item it is destined to, or
// null) and its accumulated amount; items are the commitments counted in the horizon ({ key, amount }). For each item
// the reserves destined to it cover together at most the item's amount (the open residue, D77): coverage =
// min(Σ A_r, amount), split by allocate. What exceeds stays set aside (it is still a reserve, counted as such).
// → { byReserve: Map id → covered, byItem: Map key → covered, total }
export function dueCoverage(reserves, items) {
  const byKey = new Map(items.map(i => [i.key, i]))
  const groups = new Map()
  for (const r of reserves) {
    if (!r.dueKey || !byKey.has(r.dueKey)) continue
    ;(groups.get(r.dueKey) ?? groups.set(r.dueKey, []).get(r.dueKey)).push({ id: r.id, minor: r.accumulated })
  }
  const byReserve = new Map(), byItem = new Map()
  let total = zero
  for (const [key, parts] of groups) {
    const shares = allocate(byKey.get(key).amount, parts)
    let covered = zero
    for (const [id, a] of shares) { byReserve.set(id, a); covered += a }
    byItem.set(key, covered); total += covered
  }
  return { byReserve, byItem, total }
}
