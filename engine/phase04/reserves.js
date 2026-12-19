// Phase 04 · M2 Goals & Reserves — the virtual ledger of reserves (pure; PHASE04-DECISIONS.md D89–D92).
// A reserve never moves money: allocations, releases and transfers are records; a reserve «use» links an expense to the
// reserve that funds it. The accumulated amount of a reserve is derived, never stored:
//   A_r = Σ allocations − Σ releases + Σ transfers in − Σ transfers out − Σ effective uses
// effective use = 0 if the expense was reversed; else its share of the current net of the expense (a refund gives back
// to the reserves what the expense no longer costs). D99/D100: the uses of one expense together never cover more than
// its current net — when the net is below their sum it is split by coverage.js allocate (in proportion to the linked
// amounts, cents by largest remainder, ties by reserve id); the linked amounts stay as recorded, so if the net grows
// again (refund reversed) the shares come back, never above what each reserve can still give. A use is linked only up
// to A_r and up to the expense not yet covered by other reserves (commands.js). If an expense later costs more again
// (a refund reversed) after the reserve was released, the uses can no longer be fully covered: A_r stays at zero and the
// part not covered is said («short», latest uses first), never a negative reserve. Nothing here changes balances, net
// worth, income or spending.
import { allocate } from './coverage.js'
const big = v => BigInt(v)

// facts: eventId → { reversed: boolean, net: bigint (current economic amount), replaced: boolean } | undefined (missing)
// share: the part of the net allocated to this use among the uses of the same expense (D99); alone, min(covered, net).
export function useEffect(use, fact, share) {
  const covered = big(use.minor)
  if (!fact) return { effective: 0n, status: 'missing' }
  if (fact.reversed) return { effective: 0n, status: fact.replaced ? 'relink' : 'void' }
  const part = share ?? (fact.net < covered ? (fact.net > 0n ? fact.net : 0n) : covered)
  if (part < covered) return { effective: part, status: 'reduced' }
  return { effective: covered, status: 'valid' }
}

export function reserveLedger(rows, facts = new Map()) {
  const out = new Map()
  for (const r of rows) if (r.kind === 'reserve') out.set(r.key, { id: r.key, def: r.value, state: r.state, version: r.version,
    accumulated: 0n, allocated: 0n, released: 0n, inflow: 0n, outflow: 0n, used: 0n, uses: [], history: [] })
  const add = (id, date, delta, op, ref) => { const e = out.get(id); if (!e) return; e.accumulated += delta; e.history.push({ date, delta, op, ref }) }
  for (const r of rows) {
    if (r.kind !== 'reserve-move') continue
    const v = r.value, m = big(v.minor)
    if (v.op === 'allocate') { add(v.reserveId, v.date, m, 'allocate', r.key); out.get(v.reserveId) && (out.get(v.reserveId).allocated += m) }
    else if (v.op === 'release') { add(v.reserveId, v.date, -m, 'release', r.key); out.get(v.reserveId) && (out.get(v.reserveId).released += m) }
    else if (v.op === 'transfer') {
      add(v.reserveId, v.date, -m, 'transfer-out', r.key); out.get(v.reserveId) && (out.get(v.reserveId).outflow += m)
      add(v.to, v.date, m, 'transfer-in', r.key); out.get(v.to) && (out.get(v.to).inflow += m)
    }
  }
  // D99: the active uses of each expense, together, up to its current net (one allocation per expense).
  const byEvent = new Map()
  for (const r of rows) {
    if (r.kind !== 'reserve-use' || r.state !== 'active' || !out.get(r.value.reserveId)) continue
    ;(byEvent.get(r.value.eventId) ?? byEvent.set(r.value.eventId, []).get(r.value.eventId)).push(r.value)
  }
  for (const [eventId, uses] of byEvent) {
    const fact = facts.get(eventId)
    const shares = fact && !fact.reversed ? allocate(fact.net, uses.map(v => ({ id: v.reserveId, minor: big(v.minor) }))) : null
    for (const v of uses) {
      const e = useEffect(v, fact, shares?.get(v.reserveId))
      const entry = out.get(v.reserveId)
      entry.uses.push({ eventId, minor: big(v.minor), date: v.date, ...e })
      entry.used += e.effective
      add(v.reserveId, v.date, -e.effective, 'use', eventId)
    }
  }
  for (const e of out.values()) {
    if (e.accumulated >= 0n) continue
    let deficit = -e.accumulated
    for (const u of [...e.uses].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0)) {
      if (deficit === 0n) break
      const cut = u.effective < deficit ? u.effective : deficit
      u.effective -= cut; u.short = cut; u.status = 'short'; deficit -= cut; e.used -= cut
      e.history.push({ date: u.date, delta: cut, op: 'short', ref: u.eventId })
    }
    e.accumulated = 0n
  }
  for (const e of out.values()) e.history.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
  return out
}
export const totalAccumulated = ledger => [...ledger.values()].filter(e => e.state === 'active').reduce((t, e) => t + e.accumulated, 0n)
export const accumulatedAt = (entry, date) => entry.history.filter(h => h.date <= date).reduce((t, h) => t + h.delta, 0n)
