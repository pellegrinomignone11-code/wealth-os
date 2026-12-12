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
  // D36 (F002-1): a plan marker covers `size` consecutive reconciliation commands; markers never nest or overrun.
  let planLeft = 0
  list(audit, 'audit').forEach((entry, index) => {
    check(entry.sequence === index + 1, 'KERNEL_SEQUENCE', 'audit ' + entry.sequence)
    check(entry.command && typeof entry.command === 'object', 'KERNEL_SHAPE', 'audit command ' + entry.sequence)
    if (entry.plan !== undefined) {
      check(planLeft === 0 && entry.plan && typeof entry.plan === 'object' && Object.keys(entry.plan).join() === 'size' &&
        Number.isInteger(entry.plan.size) && entry.plan.size >= 1 && entry.plan.size <= 16, 'KERNEL_PLAN', 'audit ' + entry.sequence)
      planLeft = entry.plan.size
    }
    if (planLeft > 0) {
      check(['money.record', 'money.reverse', 'reconcile.record', 'reconcile.reverse'].includes(entry.command.action), 'KERNEL_PLAN', 'audit ' + entry.sequence)
      planLeft--
    }
    const commandId = id(entry.command.id, 'command id')
    check(!commandIds.has(commandId), 'KERNEL_DUPLICATE', 'command ' + commandId)
    civilDate(entry.clock?.today)
    timestamp(entry.clock?.timestamp)
    commandIds.set(commandId, entry.sequence)
  })
  check(planLeft === 0, 'KERNEL_PLAN', 'plan marker beyond the audit')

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

  // Meta is derived, never trusted: counters, last date and the closed periods replayed from the audit (F3).
  const closed = []
  const cutoffs = new Map()
  for (const entry of audit) {
    if (entry.command.action === 'close') { closed.push(entry.command.month); cutoffs.set(entry.command.month, entry.result?.cutoff) }
    if (entry.command.action === 'reopen') { const index = closed.indexOf(entry.command.month); check(index !== -1, 'KERNEL_CLOSE', 'reopen ' + entry.command.month); closed.splice(index) }
  }
  const lastDate = events.reduce((last, event) => event.date > last ? event.date : last, '')
  const expectedMeta = { entries: audit.length, events: events.length, accounts: accounts.length, closed, ...(lastDate ? { lastDate } : {}) }
  check(JSON.stringify(Object.keys(meta).sort()) === JSON.stringify(Object.keys(expectedMeta).sort()) &&
    Object.entries(expectedMeta).every(([key, value]) => JSON.stringify(meta[key]) === JSON.stringify(value)), 'KERNEL_META', 'meta differs from journal and audit')
  // Nothing may be dated in a closed month after its latest close (index by month, one pass).
  const lastInMonth = new Map()
  for (const event of events) lastInMonth.set(event.date.slice(0, 7), event.sequence)
  for (const month of closed) check(Number.isSafeInteger(cutoffs.get(month)) && (lastInMonth.get(month) ?? 0) <= cutoffs.get(month), 'KERNEL_CLOSE', month)

  // Claims are checked AFTER projections (below), against the complete set derived from journal, audit and rows.
  for (const claim of list(claims, 'claims')) check(claim && typeof claim.type === 'string', 'KERNEL_SHAPE', 'claim')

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
  verifyClaims({ byAccount, events, audit, claims, contracts, cards, holds: rowsOf('holds'), reconciliations: rowsOf('reconciliations'), balances })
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

  // Reversals: one per original, never of a reversal, mirrored by exactly the reversal claims.
  const reversals = new Map()
  for (const event of events.filter(e => e.kind === 'reversal')) {
    check(!reversals.has(event.originalId), 'KERNEL_SEMANTIC', 'second reversal of ' + event.originalId)
    check(byEvent.get(event.originalId).kind !== 'reversal', 'KERNEL_SEMANTIC', 'reversal of a reversal ' + event.id)
    reversals.set(event.originalId, event.id)
  }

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

  // Openings: at most one per account, on its opening date, mirrored by the opening claim.
  const openings = new Map()
  for (const event of events.filter(e => e.kind === 'opening')) {
    const target = event.postings.find(l => byAccount.get(l.accountId).class !== 'equity').accountId
    check(!openings.has(target) && byAccount.get(target).openingDate === event.date, 'KERNEL_SEMANTIC', 'opening ' + event.id)
    openings.set(target, event.id)
  }

  // Cards, holds and reconciliations.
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

// F2 — operational claims are what later commands consult (idempotency, double reversal, refund caps, openings,
// duplicate imports, card routing, reconciliation versions). The archive must carry EXACTLY the set the journal,
// the audit and the projections imply: a missing, extra, altered or unknown claim is rejected.
function verifyClaims({ byAccount, events, audit, claims, contracts, cards, holds, reconciliations, balances }) {
  const expected = new Map()
  const want = (type, key, value) => {
    const id = JSON.stringify([type, key])
    check(!expected.has(id), 'KERNEL_CLAIM', 'derived twice ' + id)
    expected.set(id, value)
  }
  for (const entry of audit) {
    want('command', entry.command.id, entry.sequence)
    const command = entry.command
    if (command.action === 'post' && command.source !== undefined) want('source', JSON.stringify([command.source.namespace, command.source.key]), true)
    if (command.action === 'money.record' && entry.result?.eventIds?.length) {
      const m = command.movement ?? {}
      if (m.type === 'settlement') want('card-event', command.id, { contractId: m.contractId, funding: contracts.get(m.contractId)?.funding })
      else if (m.cardId !== undefined && m.type !== 'refund') {
        const card = cards.get(m.cardId), contract = contracts.get(card?.contractId)
        check(card && contract, 'KERNEL_REFERENCE', 'card of ' + command.id)
        want('card-event', command.id, { contractId: contract.id, cardId: card.id, funding: contract.funding, holdId: m.holdId ?? null })
      }
    }
  }
  for (const accountId of balances.keys()) want('posted', accountId, true)
  const refunds = new Map()
  for (const event of events) {
    if (event.kind === 'opening') want('opening', openingTarget(event, byAccount), event.id)
    if (event.kind === 'reversal') want('reversal', event.originalId, event.id)
    if (event.kind === 'refund') refunds.set(event.originalId, refundTotals(refunds.get(event.originalId), event, byAccount))
  }
  for (const [originalId, totals] of refunds) want('refund-total', originalId, totals)
  for (const contract of contracts.values()) if (contract.liability) want('contract-liability', contract.liability, contract.id)
  const heads = new Map()
  for (const row of [...reconciliations].sort((a, b) => a.commandSequence - b.commandSequence)) {
    if (row.decision === 'reversed') { want('reconciliation-reversal', row.originalId, row.id); continue }
    if (row.decision === 'review') continue
    const key = JSON.stringify([row.observation.accountId, row.observation.date, row.observation.minor])
    if (!heads.has(key)) want('reconciliation-resolution', key, row.id)
    else check(row.previousResolutionId === heads.get(key), 'KERNEL_CLAIM', 'reconciliation version ' + row.id)
    heads.set(key, row.id)
  }
  for (const [key, id] of heads) if (expected.get(JSON.stringify(['reconciliation-resolution', key])) !== id) want('reconciliation-head', key, id)
  check(claims.length === expected.size, 'KERNEL_CLAIM', `count ${claims.length} instead of ${expected.size}`)
  for (const claim of claims) {
    const id = JSON.stringify([claim.type, claim.key])
    check(expected.has(id), 'KERNEL_CLAIM', 'unexpected ' + id)
    check(JSON.stringify(sorted(claim.value)) === JSON.stringify(sorted(expected.get(id))), 'KERNEL_CLAIM', 'value of ' + id)
  }
}
const sorted = value => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value
const openingTarget = (event, byAccount) => event.postings.find(line => byAccount.get(line.accountId).class !== 'equity').accountId
function refundTotals(previous = {}, event, byAccount) {
  const totals = { ...previous }
  for (const line of event.postings) if (byAccount.get(line.accountId).class === 'expense') totals[line.accountId] = (BigInt(totals[line.accountId] ?? '0') - BigInt(line.minor)).toString()
  return totals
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
