// Phase 05 · net worth, history and wealth bridge (D104, D110, D113, D115; P05-WEALTH.md § 3). Pure reads of the
// canonical ledger: Phase 05 never keeps a balance of its own. Net worth is a CLASSIFICATION of the asset and liability
// balances of the ledger (identical to the core `position().netWorth` of Home, checked by `reconciles`), never a sum of
// aggregates added to them. The records of Phase 05 only say what an account is (an instrument, an asset, a loan).
//
//   A(t) = positive monetary + card credits + investments + assets for the share owned + other assets
//   D(t) = overdrafts + card debts + imputable loans + other liabilities
//   PN(t) = A(t) − D(t) = Σ asset and liability balances at the end of t
//
// The share of an asset is applied when it is recorded: its ledger account holds the personal share (D106), and a loan's
// liability account holds the personally imputable debt. Reserves, credit limits, overdraft lines, holds and future
// income are not in the ledger balance: they never enter A or D (D104).
import { divRound } from './decimal.js'

export const ASSET_CLASSES = ['property', 'vehicle', 'other']
export const INSTRUMENT_TYPES = ['stock', 'etf', 'bond', 'crypto', 'fund', 'other']
export const BUCKETS = ['income', 'consumption', 'investments', 'assets', 'finance', 'perimeter']

// map: accountId → { role: 'instrument' | 'asset' | 'financing', id, cls } from the Phase 05 records.
export function roles({ positions = [], financings = [] }) {
  const map = new Map()
  for (const p of positions) if (p.value.accountId) map.set(p.value.accountId, { role: p.value.class === 'instrument' ? 'instrument' : 'asset', id: p.key, cls: p.value.type })
  for (const f of financings) if (f.value.liabilityId) map.set(f.value.liabilityId, { role: 'financing', id: f.key, cls: f.value.nature })
  return map
}

// Classification of the balances at one instant (D104). `profiles`: accountProfiles rows (access), `cards`: card
// liability ids. Every line keeps its account: the reader can go back to the source (D109).
export function classify({ accounts, balances, profiles = [], cards = new Set(), roleOf = new Map() }) {
  const lines = []
  const access = new Map(profiles.map(p => [p.id, p.access ?? 'available']))
  for (const a of accounts) {
    if (a.class !== 'asset' && a.class !== 'liability') continue
    const v = balances.get(a.id) ?? 0n
    if (v === 0n) continue
    const role = roleOf.get(a.id)
    let side, group
    if (a.class === 'asset' && a.monetary) {
      side = v > 0n ? 'A' : 'D'
      group = v > 0n ? (access.get(a.id) === 'restricted' ? 'restricted' : 'liquidity') : 'overdraft'
    } else if (a.class === 'asset') {
      side = 'A'
      group = role?.role === 'instrument' ? 'investments' : role?.role === 'asset' ? role.cls : 'otherAssets'
    } else if (cards.has(a.id)) {
      side = v < 0n ? 'D' : 'A'; group = v < 0n ? 'cardDebt' : 'cardCredit'
    } else {
      side = v < 0n ? 'D' : 'A'
      group = v < 0n ? (role?.role === 'financing' ? 'loans' : 'otherLiabilities') : 'otherCredits'
    }
    lines.push({ accountId: a.id, label: a.label, side, group, minor: side === 'A' ? v : -v, role: role ?? null })
  }
  const sum = side => lines.filter(l => l.side === side).reduce((t, l) => t + l.minor, 0n)
  const groups = {}
  for (const l of lines) groups[l.group] = (groups[l.group] ?? 0n) + l.minor
  const A = sum('A'), D = sum('D')
  return { assets: A, liabilities: D, netWorth: A - D, groups, lines }
}
// The invariant with the core (Home): the same balances give the same net worth.
export const reconciles = (classified, core) => classified.netWorth === core.netWorth

// Balances at the end of each requested date, from the events in date order (one pass). `points` ascending dates.
// The ledger is the truth: a valuation is in the balance from its economic date on; nothing later is used before it.
export function balancesAt(events, points) {
  const sorted = events.slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.sequence ?? 0) - (b.sequence ?? 0))
  const running = new Map(), out = []
  let i = 0
  for (const t of points) {
    while (i < sorted.length && sorted[i].date <= t) {
      for (const p of sorted[i].postings) running.set(p.accountId, (running.get(p.accountId) ?? 0n) + BigInt(p.minor))
      i++
    }
    out.push(new Map(running))
  }
  return out
}

// Quality of a valued line at t (D110, D112): the last observation known at t, never a later one.
//   effective: valued at t within the threshold · estimated: carried at cost or trades after the last valuation ·
//   stale: last valuation older than the threshold (still used, with its date) · nd: no value at all.
export function quality(lastValueDate, lastTradeDate, t, thresholdDays) {
  if (!lastValueDate && !lastTradeDate) return { state: 'nd' }
  const ref = lastValueDate ?? null
  if (!ref) return { state: 'estimated', since: lastTradeDate }
  if (lastTradeDate && lastTradeDate > ref) return { state: 'estimated', since: ref }
  const days = Math.round((Date.parse(t + 'T00:00:00Z') - Date.parse(ref + 'T00:00:00Z')) / 86400000)
  return { state: days > thresholdDays ? 'stale' : 'effective', since: ref, days }
}

// Wealth bridge between the end of t0 and the end of t1 (D115). Each event of (t0, t1] changes PN by the sum of its
// asset/liability postings = − the sum of its income/expense/equity postings. Each of those postings is attributed to ONE
// bucket: the sum of the buckets is exactly PN(t1) − PN(t0). Own transfers, principal repayments and reserve moves have no
// such posting: they are neutral by construction. Fees and interest are attributed once.
//   eventRole: eventId → 'investments' | 'assets' (Phase 05 operations); financeAccounts: expense accounts of financing costs.
export function bridge({ events, accounts, t0, t1, roleOf = new Map(), eventRole = new Map(), financeAccounts = new Set() }) {
  const cls = new Map(accounts.map(a => [a.id, a]))
  const buckets = Object.fromEntries(BUCKETS.map(b => [b, 0n]))
  let delta = 0n
  for (const e of events) {
    if (e.date <= t0 || e.date > t1) continue
    let own = eventRole.get(e.id) ?? eventRole.get(e.originalId) ?? null
    if (!own) for (const p of e.postings) {
      const r = roleOf.get(p.accountId)
      if (r?.role === 'instrument') own = 'investments'
      else if (r?.role === 'asset') own = 'assets'
      else if (r?.role === 'financing' && !own) own = 'finance'
    }
    for (const p of e.postings) {
      const a = cls.get(p.accountId), m = BigInt(p.minor)
      if (!a) continue
      if (a.class === 'asset' || a.class === 'liability') { delta += m; continue }
      let b
      if (own === 'investments' || own === 'assets' || own === 'perimeter') b = own
      else if (a.class === 'expense' && (financeAccounts.has(a.id) || own === 'finance')) b = 'finance'
      else if (a.class === 'income') b = 'income'
      else if (a.class === 'expense') b = 'consumption'
      else b = 'perimeter'
      buckets[b] -= m
    }
  }
  const attributed = Object.values(buckets).reduce((t, v) => t + v, 0n)
  return { buckets, delta, unattributed: delta - attributed }
}

// Ratios (D109): percentage in basis points with the denominator declared; null (N/D) for a denominator ≤ 0.
export const ratio = (num, den) => den > 0n ? Number(divRound(num * 10000n, den)) : null
