// Phase 04 · eligible liquidity (D-04, M3 «precisazione economica»): the money of the accessible monetary accounts, net
// of the pre-authorizations the engine holds, INCLUDING what those accounts are overdrawn by. It is the D78 starting
// point of the Radar (radar.js startingLiquidity): Home's prudential availability minus the exposure already due.
//   L = Σ over accounts with access 'available' of (booked − committed)
// One account with 2.000 € and another overdrawn by 500 € give 1.500 €. Overdraft lines, card credit, restricted and
// investment accounts never count (they are debt or not accessible); an account of unknown access counts nothing and
// makes the figure incomplete (an estimate). Card debts are not here: they are planned items (cards.js), counted once.
import { pending } from '../accounts/domain.js'
import { integer } from '../domain/money.js'

// From the accounts view the app already reads (engine.accountsView()).
export function liquidityOfView(view) {
  let total = 0n, any = false
  const unknown = []
  for (const a of view.cash) {
    const access = a.profile?.terms?.access
    if (access === 'available') { total += integer(a.booked) - integer(a.committed ?? '0'); any = true }
    else if (access !== 'restricted') unknown.push(a.id)
  }
  return { minor: any ? total : null, complete: unknown.length === 0, unknown: unknown.sort() }
}

// The same figure inside a write transaction (planner reader), for the reserve capacity check. Deterministic in replay:
// balances, holds and profiles are those of the book at that command, the instant is the command's recorded clock.
export async function liquidityOfReader(reader, instant) {
  const profiles = (await reader.listExtra('accountProfiles')).filter(p => p.terms?.access === 'available')
  if (!profiles.length) return null
  const ids = profiles.map(p => p.id)
  const accounts = await reader.getAccounts(ids)
  const monetary = ids.filter(id => accounts.get(id)?.monetary)
  if (!monetary.length) return null
  const balances = await reader.getBalances(monetary)
  const contracts = await reader.listExtra('cardContracts')
  const holds = await reader.listExtra('holds')
  let total = 0n
  for (const id of monetary) {
    const committed = holds.filter(h => h.funding === id && contracts.some(c => c.id === h.contractId && c.type !== 'credit'))
      .reduce((t, h) => t + pending(h, instant), 0n)
    total += (balances.get(id) ?? 0n) - committed
  }
  return total
}
