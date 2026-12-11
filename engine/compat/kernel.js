// Ledger kernel: the invariants a stored book must satisfy, whatever planner produced it.
// PROTOTYPE (Mandate 001, Workstream A). It deliberately imports no planner, ledger or account rule:
// business rules may change between releases, these structural invariants may not.
// Only pure money and calendar primitives are shared with the engine.
import { bounded, integer, requireThat, MAX_INTERMEDIATE } from '../domain/money.js'
import { civilDate, timestamp } from '../domain/calendar.js'

const CLASSES = new Set(['asset', 'liability', 'equity', 'income', 'expense'])
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/
const fail = (code, detail) => requireThat(false, code, `${code}: ${detail}`)
const check = (condition, code, detail) => { if (!condition) fail(code, detail) }
const id = (value, where) => { check(typeof value === 'string' && ID.test(value), 'KERNEL_ID', where); return value }
const list = (value, where) => { check(Array.isArray(value), 'KERNEL_SHAPE', where); return value }
// Hard ceilings against oversized or hostile archives (the engine's own limits; the byte limit is checked earlier).
export const LIMITS = Object.freeze({ accounts: 1000, events: 200_000, commands: 220_000, postingsPerEvent: 1000,
  claims: 1_200_000, rowsPerProjection: 100_000 })

// Returns the derived state (balances, posting rows, totals) or throws a KERNEL_* error naming the first violation.
export function verifyLedger({ meta, accounts, events, audit, claims, extras }) {
  check(meta && typeof meta === 'object', 'KERNEL_SHAPE', 'meta')
  check(list(accounts, 'accounts').length <= LIMITS.accounts && list(events, 'events').length <= LIMITS.events &&
    list(audit, 'audit').length <= LIMITS.commands && list(claims, 'claims').length <= LIMITS.claims &&
    Object.values(extras ?? {}).every(rows => list(rows, 'projection').length <= LIMITS.rowsPerProjection) &&
    events.every(event => Array.isArray(event?.postings) && event.postings.length <= LIMITS.postingsPerEvent), 'KERNEL_LIMIT', 'size')
  const byAccount = new Map()
  for (const account of list(accounts, 'accounts')) {
    id(account.id, 'account id')
    check(!byAccount.has(account.id), 'KERNEL_DUPLICATE', 'account ' + account.id)
    check(CLASSES.has(account.class) && typeof account.monetary === 'boolean' && typeof account.currency === 'string',
      'KERNEL_ACCOUNT', account.id)
    civilDate(account.openingDate)
    byAccount.set(account.id, account)
  }

  const commandIds = new Map()
  list(audit, 'audit').forEach((entry, index) => {
    check(entry.sequence === index + 1, 'KERNEL_SEQUENCE', 'audit ' + entry.sequence)
    check(entry.command && typeof entry.command === 'object', 'KERNEL_SHAPE', 'audit command ' + entry.sequence)
    const commandId = id(entry.command.id, 'command id')
    check(!commandIds.has(commandId), 'KERNEL_DUPLICATE', 'command ' + commandId)
    civilDate(entry.clock?.today)
    timestamp(entry.clock?.timestamp)
    commandIds.set(commandId, entry.sequence)
  })
  check(meta.entries === audit.length, 'KERNEL_META', 'entries')

  const byEvent = new Map()
  const balances = new Map()
  const rows = []
  list(events, 'events').forEach((event, index) => {
    check(event.sequence === index + 1, 'KERNEL_SEQUENCE', 'event ' + event.id)
    id(event.id, 'event id')
    check(!byEvent.has(event.id), 'KERNEL_DUPLICATE', 'event ' + event.id)
    civilDate(event.date)
    check(typeof event.kind === 'string' && commandIds.has(event.commandId), 'KERNEL_REFERENCE', 'event command ' + event.id)
    const lines = list(event.postings, 'postings ' + event.id)
    check(lines.length >= 2, 'KERNEL_POSTINGS', event.id)
    let sum = 0n
    const distinct = new Set()
    lines.forEach((line, n) => {
      const account = byAccount.get(line.accountId)
      check(account, 'KERNEL_REFERENCE', `posting ${event.id}/${n}`)
      check(account.openingDate <= event.date, 'KERNEL_DATE', `posting before opening ${event.id}/${n}`)
      const value = integer(line.minor)
      check(value !== 0n, 'KERNEL_POSTINGS', 'zero line ' + event.id)
      sum += value
      distinct.add(line.accountId)
      balances.set(line.accountId, bounded((balances.get(line.accountId) ?? 0n) + value))
      rows.push({ ...line, date: event.date, sequence: event.sequence, line: n })
    })
    check(sum === 0n, 'KERNEL_UNBALANCED', event.id)
    check(distinct.size >= 2, 'KERNEL_POSTINGS', 'single account ' + event.id)
    if (event.originalId !== undefined) {
      const original = byEvent.get(event.originalId)
      check(original, 'KERNEL_REFERENCE', 'original of ' + event.id)
      if (event.kind === 'reversal') check(original.postings.length === lines.length && original.postings.every((line, n) =>
        line.accountId === lines[n].accountId && integer(line.minor) === -integer(lines[n].minor)), 'KERNEL_REVERSAL', event.id)
    }
    byEvent.set(event.id, event)
  })
  check(meta.events === events.length, 'KERNEL_META', 'events')

  // Closed months: nothing may be dated in a closed month after its latest close.
  const closed = list(meta.closed ?? [], 'closed months')
  check(closed.every((month, i) => i === 0 || closed[i - 1] < month), 'KERNEL_META', 'closed order')
  for (const month of closed) {
    const close = [...audit].reverse().find(entry => entry.command.action === 'close' && entry.command.month === month)
    check(close && Number.isSafeInteger(close.result?.cutoff), 'KERNEL_CLOSE', month)
    check(events.every(event => event.date.slice(0, 7) !== month || event.sequence <= close.result.cutoff), 'KERNEL_CLOSE', month)
  }

  // Claims: the command claim must agree with the audit; references must resolve. Unknown types pass (forward compatible).
  const refs = {
    reversal: c => byEvent.has(c.key) && byEvent.has(c.value),
    'refund-total': c => byEvent.has(c.key),
    opening: c => byAccount.has(c.key) && byEvent.has(c.value),
    posted: c => byAccount.has(c.key),
    'card-event': c => byEvent.has(c.key),
    'contract-liability': c => byAccount.has(c.key)
  }
  const seen = new Set()
  for (const claim of list(claims, 'claims')) {
    const key = JSON.stringify([claim.type, claim.key])
    check(!seen.has(key), 'KERNEL_DUPLICATE', 'claim ' + key)
    seen.add(key)
    if (claim.type === 'command') check(commandIds.get(claim.key) === claim.value, 'KERNEL_REFERENCE', 'command claim ' + claim.key)
    else if (refs[claim.type]) check(refs[claim.type](claim), 'KERNEL_REFERENCE', 'claim ' + key)
  }
  check(audit.every(entry => seen.has(JSON.stringify(['command', entry.command.id]))), 'KERNEL_REFERENCE', 'missing command claim')

  // Account-and-card projections (dataset 2) must point at existing rows.
  const x = extras ?? {}
  const rowsOf = name => list(x[name] ?? [], name)
  const contracts = new Map(rowsOf('cardContracts').map(row => [row.id, row]))
  const cards = new Map(rowsOf('cardInstruments').map(row => [row.id, row]))
  for (const row of rowsOf('accountProfiles')) check(byAccount.get(row.id)?.monetary, 'KERNEL_REFERENCE', 'profile ' + row.id)
  for (const row of contracts.values()) {
    check(byAccount.get(row.funding)?.monetary, 'KERNEL_REFERENCE', 'contract funding ' + row.id)
    if (row.liability) check(byAccount.get(row.liability)?.class === 'liability', 'KERNEL_REFERENCE', 'contract liability ' + row.id)
  }
  for (const row of cards.values()) check(contracts.has(row.contractId), 'KERNEL_REFERENCE', 'card ' + row.id)
  for (const row of rowsOf('holds')) check(cards.has(row.cardId) && contracts.has(row.contractId), 'KERNEL_REFERENCE', 'hold ' + row.id)
  for (const row of rowsOf('reconciliations')) check(byAccount.has(row.accountId) &&
    (row.eventId === null || byEvent.has(row.eventId)), 'KERNEL_REFERENCE', 'reconciliation ' + row.id)

  verifySemantics({ meta, byAccount, byEvent, events, audit, claims, contracts, cards, holds: rowsOf('holds'),
    reconciliations: rowsOf('reconciliations'), balances })
  return { balances, rows, totals: totals(accounts, balances, new Set([...contracts.values()].map(c => c.liability).filter(Boolean))) }
}

// Semantic coherence (D19): identities, audit trail, and the claims that later commands rely on.
// These rules describe what the journal MEANS, not how a command was validated, so they are stable across planners.
function verifySemantics({ byAccount, byEvent, events, audit, claims, contracts, cards, holds, reconciliations, balances }) {
  // Audit ↔ journal identity: every event belongs to exactly one command and is listed in that command's result.
  const byCommand = new Map()
  for (const event of events) byCommand.set(event.commandId, [...(byCommand.get(event.commandId) ?? []), event])
  let lastSequence = 0
  for (const entry of audit) {
    const own = byCommand.get(entry.command.id) ?? []
    const listed = entry.result?.eventIds ?? []
    check(canonicalList(own.map(e => e.id)) === canonicalList(listed), 'KERNEL_AUDIT', 'events of command ' + entry.command.id)
    for (const event of own) {
      check(event.createdAt === entry.clock.timestamp, 'KERNEL_AUDIT', 'creation time of ' + event.id)
      check(event.sequence > lastSequence, 'KERNEL_AUDIT', 'order of ' + event.id)
      lastSequence = event.sequence
    }
    if (own.length && entry.result?.throughSequence !== undefined) check(entry.result.throughSequence === lastSequence,
      'KERNEL_AUDIT', 'throughSequence of ' + entry.command.id)
  }
  const claimOf = (type, key) => claims.find(c => c.type === type && c.key === key)

  // Reversals: one per original, never of a reversal, mirrored by exactly the reversal claims.
  const reversals = new Map()
  for (const event of events.filter(e => e.kind === 'reversal')) {
    check(!reversals.has(event.originalId), 'KERNEL_SEMANTIC', 'second reversal of ' + event.originalId)
    check(byEvent.get(event.originalId).kind !== 'reversal', 'KERNEL_SEMANTIC', 'reversal of a reversal ' + event.id)
    reversals.set(event.originalId, event.id)
  }
  const reversalClaims = claims.filter(c => c.type === 'reversal')
  check(reversalClaims.length === reversals.size && reversalClaims.every(c => reversals.get(c.key) === c.value),
    'KERNEL_SEMANTIC', 'reversal claims')

  // Refunds: linked to an expense or card purchase, never above the original per expense account; claims agree.
  const refunded = new Map()
  for (const event of events.filter(e => e.kind === 'refund')) {
    const original = byEvent.get(event.originalId)
    check(['expense', 'cardPurchase'].includes(original.kind) && original.date <= event.date, 'KERNEL_SEMANTIC', 'refund ' + event.id)
    const totals = refunded.get(original.id) ?? {}
    for (const line of event.postings.filter(l => byAccount.get(l.accountId).class === 'expense')) {
      const capacity = original.postings.filter(l => l.accountId === line.accountId).reduce((s, l) => s + integer(l.minor), 0n)
      const next = integer(totals[line.accountId] ?? '0') - integer(line.minor)
      check(next <= capacity, 'KERNEL_SEMANTIC', 'refund above original ' + event.id)
      totals[line.accountId] = next.toString()
    }
    refunded.set(original.id, totals)
  }
  for (const [originalId, totals] of refunded) check(canonicalList(Object.entries(totals)) ===
    canonicalList(Object.entries(claimOf('refund-total', originalId)?.value ?? {})), 'KERNEL_SEMANTIC', 'refund claim ' + originalId)
  check(claims.filter(c => c.type === 'refund-total').every(c => refunded.has(c.key)), 'KERNEL_SEMANTIC', 'orphan refund claim')

  // Openings: at most one per account, on its opening date, mirrored by the opening claim.
  const openings = new Map()
  for (const event of events.filter(e => e.kind === 'opening')) {
    const target = event.postings.find(l => byAccount.get(l.accountId).class !== 'equity').accountId
    check(!openings.has(target) && byAccount.get(target).openingDate === event.date, 'KERNEL_SEMANTIC', 'opening ' + event.id)
    openings.set(target, event.id)
    check(claimOf('opening', target)?.value === event.id, 'KERNEL_SEMANTIC', 'opening claim ' + target)
  }
  // Every account that carries a posting is marked as posted (later openings rely on it).
  for (const accountId of balances.keys()) check(claimOf('posted', accountId), 'KERNEL_SEMANTIC', 'posted claim ' + accountId)

  // Cards, holds and reconciliations.
  for (const claim of claims.filter(c => c.type === 'contract-liability')) check(contracts.get(claim.value)?.liability === claim.key,
    'KERNEL_SEMANTIC', 'contract liability claim ' + claim.key)
  for (const claim of claims.filter(c => c.type === 'card-event')) check(contracts.has(claim.value?.contractId) &&
    (!claim.value.cardId || cards.has(claim.value.cardId)), 'KERNEL_SEMANTIC', 'card event ' + claim.key)
  for (const hold of holds) {
    const amount = integer(hold.amount), remaining = integer(hold.remaining)
    check(amount > 0n && remaining >= 0n && remaining <= amount, 'KERNEL_SEMANTIC', 'hold amounts ' + hold.id)
    check(({ open: remaining === amount, partial: remaining > 0n && remaining < amount, captured: remaining === 0n,
      released: remaining === 0n })[hold.state] === true, 'KERNEL_SEMANTIC', 'hold state ' + hold.id)
  }
  const reconciliationIds = new Set(reconciliations.map(r => r.id))
  for (const row of reconciliations) {
    const expected = { matched: null, review: null, adjusted: 'adjustment', reversed: 'reversal' }[row.decision]
    check(expected !== undefined, 'KERNEL_SEMANTIC', 'reconciliation decision ' + row.id)
    check(expected === null ? row.eventId === null : byEvent.get(row.eventId)?.kind === expected, 'KERNEL_SEMANTIC', 'reconciliation event ' + row.id)
    if (row.decision === 'reversed') check(reconciliationIds.has(row.originalId), 'KERNEL_SEMANTIC', 'reversed reconciliation ' + row.id)
  }
}

const canonicalList = list => JSON.stringify([...list].map(x => JSON.stringify(x)).sort())

// Same definitions as the engine's position(): kept here so that a later metric change cannot alter archive checks.
export function totals(accounts, balances, cardLiabilities) {
  let cash = 0n, assets = 0n, liabilities = 0n, expenses = 0n, income = 0n
  for (const account of accounts) {
    const value = balances.get(account.id) ?? 0n
    if (account.monetary) cash += value
    if (account.class === 'asset') assets += value
    if (account.class === 'liability') { if (value > 0n && cardLiabilities.has(account.id)) assets += value; else liabilities -= value }
    if (account.class === 'expense') expenses += value
    if (account.class === 'income') income -= value
  }
  const b = value => bounded(value, MAX_INTERMEDIATE).toString()
  return { cash: b(cash), assets: b(assets), liabilities: b(liabilities), netWorth: b(assets - liabilities), expenses: b(expenses), income: b(income) }
}
