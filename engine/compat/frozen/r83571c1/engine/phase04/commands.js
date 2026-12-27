// Phase 04 planner: the Phase 03 planner plus the planning commands (P04-PLANNING.md § 2, PHASE04-DECISIONS.md D89–D94).
// Every Phase 04 command writes only rows of the records store: no event, posting, balance or claim of the ledger. A
// budget, a reserve, a reserve move or use, a card cycle are plans: saldi, patrimonio, entrate and consumi never change.
// Every other command is planned by planPhase03 exactly as before (same events, claims and audit).
import { canonical } from '../application/canonical.js'
import { MAX_COMMANDS, validateClock } from '../application/journal.js'
import { minor as minorText, safeText } from '../accounts/domain.js'
import { clockIn } from '../domain/calendar.js'
import { identifier, record } from '../domain/ledger.js'
import { integer, requireThat } from '../domain/money.js'
import { planPhase03 } from '../phase03/commands.js'
import { economicGross } from '../phase03/settlement.js'
import { liquidityOfReader } from './liquidity.js'
import { reserveLedger, totalAccumulated } from './reserves.js'
import { addMonths, validDate, validMonth } from './dates.js'

export const P04_ACTIONS = /* @__PURE__ */ new Set(['plan.budget', 'plan.reserve', 'plan.reserveMove', 'plan.reserveUse', 'plan.cardCycle'])
export const RESERVE_KINDS = ['emergency', 'reserve', 'goal']
const LIMIT_LINES = 60
const positive = value => { minorText(value, { positive: true }); return integer(value) }

export async function planPhase04(meta, command, clock, reader, live = false) {
  if (!P04_ACTIONS.has(command?.action)) return planPhase03(meta, command, clock, reader, live)
  requireThat((await reader.getExtra?.('records', 'protection:book'))?.state !== 'active', 'BOOK_PROTECTED') // D83
  // D87: every planning write is a confirmation of what a screen showed; live, it carries the scope it was read on.
  if (live && !reader.replaying) requireThat(reader.scoped === true, 'CONFIRMATION_SCOPE_REQUIRED')
  validateClock(clock, reader.bookClock ?? clockIn(reader.timezone))
  if (command.action === 'plan.budget') return budget(meta, command, clock, reader)
  if (command.action === 'plan.reserve') return reserve(meta, command, clock, reader)
  if (command.action === 'plan.reserveMove') return reserveMove(meta, command, clock, reader)
  if (command.action === 'plan.reserveUse') return reserveUse(meta, command, clock, reader)
  return cardCycle(meta, command, clock, reader)
}

function finish(meta, command, clock, changes, result, capability) {
  const next = { ...meta, entries: meta.entries + 1 }
  requireThat(next.entries <= MAX_COMMANDS, 'JOURNAL_LIMIT')
  return { next, events: [], account: null, balances: new Map(), claims: [], changes, capabilities: [capability],
    audit: { sequence: next.entries, command, clock, result: { id: command.id, ...result } } }
}
const row = (command, clock, kind, key, target, version, state, value) => ({ store: 'records', row: { id: `${kind}:${key}`, kind, key, target, version, state,
  value, commandId: identifier(command.id), updatedAt: clock.timestamp } })
const conflict = (old, expected) => requireThat(Number.isSafeInteger(expected) && expected >= 0 && (old?.version ?? 0) === expected, 'PLAN_VERSION_CONFLICT')

// ---- M1 · budget of a month: one record per month with every line (one command, never a partial plan) ----
async function budget(meta, command, clock, reader) {
  record(command, ['id', 'action', 'month', 'expectedVersion', 'value'])
  requireThat(validMonth(command.month), 'BUDGET_INVALID')
  requireThat(!meta.closed.includes(command.month), 'BUDGET_PERIOD_CLOSED') // a closed period keeps its plan (D72)
  requireThat(command.month <= addMonths(clock.today.slice(0, 7), 12), 'BUDGET_INVALID')
  const old = await reader.getExtra('records', 'budget:' + command.month)
  conflict(old, command.expectedVersion)
  const value = command.value
  record(value, ['total', 'lines', 'origin'])
  requireThat(['manual', 'copied', 'suggested'].includes(value.origin) && Array.isArray(value.lines) && value.lines.length <= LIMIT_LINES, 'BUDGET_INVALID')
  if (value.total !== null) positive(value.total)
  requireThat(value.total !== null || value.lines.length > 0, 'BUDGET_INVALID')
  const seen = new Set()
  for (const line of value.lines) {
    record(line, ['target', 'minor'])
    const target = identifier(line.target)
    requireThat(!seen.has(target), 'BUDGET_INVALID')
    seen.add(target)
    positive(line.minor)
  }
  const accounts = await reader.getAccounts([...seen])
  for (const id of seen) requireThat(accounts.get(id)?.class === 'expense', 'BUDGET_TARGET_NOT_FOUND')
  requireThat(canonical(value).length <= 4096, 'META_TOO_LARGE')
  const version = (old?.version ?? 0) + 1
  return finish(meta, command, clock, [row(command, clock, 'budget', command.month, command.month, version, 'active', value)],
    { recordId: 'budget:' + command.month, version }, 'p04-planning')
}

// ---- M2 · reserves: definition, moves, uses ----
// The economic facts of linked expenses, as the ledger shows them now (reversal claim, refunds): reserves.js useEffect.
async function factsOf(reader, eventIds) {
  const out = new Map()
  for (const id of new Set(eventIds)) {
    const event = await reader.getEvent(id)
    if (!event) continue
    const rows = await reader.getAccounts([...new Set(event.postings.map(p => p.accountId))])
    const refunded = Object.values(await reader.getClaim('refund-total', id) ?? {}).reduce((t, v) => t + integer(v), 0n)
    out.set(id, { reversed: Boolean(await reader.getClaim('reversal', id)), net: economicGross(event.postings, a => rows.get(a)?.class, 'out') - refunded, replaced: false })
  }
  return out
}
async function ledgerOf(reader) {
  const rows = (await reader.listExtra('records')).filter(r => ['reserve', 'reserve-move', 'reserve-use'].includes(r.kind))
  return reserveLedger(rows, await factsOf(reader, rows.filter(r => r.kind === 'reserve-use' && r.state === 'active').map(r => r.value.eventId)))
}
async function defineValue(value, reader, key, clock) {
  record(value, ['kind', 'label', 'target', 'months', 'date', 'recurrenceId', 'usable'])
  requireThat(RESERVE_KINDS.includes(value.kind) && typeof value.usable === 'boolean', 'RESERVE_INVALID')
  safeText(value.label, true)
  requireThat(value.label.length <= 40, 'RESERVE_INVALID')
  if (value.kind === 'emergency') {
    requireThat(Number.isSafeInteger(value.months) && value.months >= 1 && value.months <= 120 && value.target === null && value.date === null &&
      value.recurrenceId === null && value.usable === true, 'RESERVE_INVALID')
    const other = (await reader.listExtra('records')).find(r => r.kind === 'reserve' && r.state === 'active' && r.value.kind === 'emergency' && r.key !== key)
    requireThat(!other, 'RESERVE_EMERGENCY_EXISTS')
  } else {
    requireThat(value.months === null, 'RESERVE_INVALID')
    if (value.kind === 'goal') positive(value.target)
    else if (value.target !== null) positive(value.target)
    requireThat(value.date === null || (validDate(value.date) && value.kind === 'goal'), 'RESERVE_INVALID')
    if (value.recurrenceId !== null) {
      const plan = await reader.getExtra('records', 'recurrence:' + identifier(value.recurrenceId))
      requireThat(plan?.state === 'active' && value.kind === 'reserve', 'RESERVE_DUE_NOT_FOUND')
    }
  }
}
async function reserve(meta, command, clock, reader) {
  record(command, ['id', 'action', 'key', 'op', 'expectedVersion', ...(command.op === 'put' ? ['value'] : ['settle'])])
  const key = identifier(command.key)
  requireThat(key.length <= 60 && ['put', 'close'].includes(command.op), 'RESERVE_INVALID')
  const old = await reader.getExtra('records', 'reserve:' + key)
  conflict(old, command.expectedVersion)
  const version = (old?.version ?? 0) + 1
  if (command.op === 'put') {
    requireThat(!old || old.state === 'active', 'RESERVE_CLOSED')
    await defineValue(command.value, reader, key, clock)
    if (old) requireThat(old.value.kind === command.value.kind, 'RESERVE_INVALID') // a reserve keeps its kind
    return finish(meta, command, clock, [row(command, clock, 'reserve', key, key, version, 'active', command.value)], { recordId: 'reserve:' + key, version }, 'p04-planning')
  }
  // Closing: with nothing accumulated, or releasing / transferring the balance in the same command (D92). History stays.
  requireThat(old?.state === 'active', 'RESERVE_NOT_FOUND')
  const ledger = await ledgerOf(reader)
  const A = ledger.get(key)?.accumulated ?? 0n
  const changes = [row(command, clock, 'reserve', key, key, version, 'retired', old.value)]
  if (A > 0n) {
    const settle = command.settle
    requireThat(settle && typeof settle === 'object', 'RESERVE_NOT_EMPTY')
    record(settle, settle.op === 'transfer' ? ['op', 'to'] : ['op'])
    requireThat(['release', 'transfer'].includes(settle.op), 'RESERVE_INVALID')
    if (settle.op === 'transfer') {
      const to = identifier(settle.to)
      requireThat(to !== key && (await reader.getExtra('records', 'reserve:' + to))?.state === 'active', 'RESERVE_NOT_FOUND')
    }
    changes.push(row(command, clock, 'reserve-move', command.id, key, 1, 'active',
      { op: settle.op, reserveId: key, to: settle.op === 'transfer' ? settle.to : null, minor: A.toString(), date: clock.today }))
  } else requireThat(command.settle === null || command.settle === undefined, 'RESERVE_INVALID')
  return finish(meta, command, clock, changes, { recordId: 'reserve:' + key, version, settled: A.toString() }, 'p04-planning')
}
async function reserveMove(meta, command, clock, reader) {
  record(command, ['id', 'action', 'op', 'reserveId', 'minor', ...(command.op === 'transfer' ? ['to'] : [])])
  requireThat(['allocate', 'release', 'transfer'].includes(command.op), 'RESERVE_INVALID')
  const id = identifier(command.reserveId)
  requireThat((await reader.getExtra('records', 'reserve:' + id))?.state === 'active', 'RESERVE_NOT_FOUND')
  const amount = positive(command.minor)
  const ledger = await ledgerOf(reader)
  const A = ledger.get(id)?.accumulated ?? 0n
  if (command.op === 'allocate') {
    // Capacity (D-04): every reserve together never exceeds the eligible liquidity of this moment. A refusal writes nothing.
    const L = await liquidityOfReader(reader, clock.timestamp)
    requireThat(L !== null, 'RESERVE_LIQUIDITY_UNKNOWN')
    requireThat(totalAccumulated(ledger) + amount <= L, 'RESERVE_CAPACITY')
  } else requireThat(amount <= A, 'RESERVE_INSUFFICIENT')
  if (command.op === 'transfer') {
    const to = identifier(command.to)
    requireThat(to !== id && (await reader.getExtra('records', 'reserve:' + to))?.state === 'active', 'RESERVE_NOT_FOUND')
  }
  const value = { op: command.op, reserveId: id, to: command.op === 'transfer' ? command.to : null, minor: amount.toString(), date: clock.today }
  return finish(meta, command, clock, [row(command, clock, 'reserve-move', identifier(command.id), id, 1, 'active', value)], { reserveId: id, minor: value.minor }, 'p04-planning')
}
async function reserveUse(meta, command, clock, reader) {
  record(command, ['id', 'action', 'op', 'eventId', 'reserveId', ...(command.op === 'link' ? ['minor'] : [])])
  requireThat(['link', 'unlink'].includes(command.op), 'RESERVE_INVALID')
  const eventId = identifier(command.eventId), id = identifier(command.reserveId)
  const key = `${eventId}:${id}`
  const old = await reader.getExtra('records', 'reserve-use:' + key)
  if (command.op === 'unlink') {
    requireThat(old?.state === 'active', 'RESERVE_USE_NOT_FOUND')
    return finish(meta, command, clock, [row(command, clock, 'reserve-use', key, id, old.version + 1, 'retired', old.value)], { reserveId: id, eventId }, 'p04-planning')
  }
  requireThat(old?.state !== 'active', 'RESERVE_USE_EXISTS')
  requireThat((await reader.getExtra('records', 'reserve:' + id))?.state === 'active', 'RESERVE_NOT_FOUND')
  const event = await reader.getEvent(eventId)
  requireThat(event && ['expense', 'cardPurchase'].includes(event.kind), 'RESERVE_USE_INVALID')
  const fact = (await factsOf(reader, [eventId])).get(eventId)
  requireThat(!fact.reversed, 'RESERVE_USE_REVERSED')
  const amount = positive(command.minor)
  // D99 · P04-I01: every reserve together covers at most the current net of the expense. The sum is of the linked
  // amounts of the other active uses of this expense, read in this write transaction (a concurrent link from another
  // connection or tab is serialized by it and refused by the context check, never added on top).
  const all = await reader.listExtra('records')
  const linked = all.filter(r => r.kind === 'reserve-use' && r.state === 'active' && r.value.eventId === eventId && r.value.reserveId !== id)
    .reduce((t, r) => t + integer(r.value.minor), 0n)
  requireThat(linked + amount <= fact.net, 'RESERVE_USE_EXCEEDS_EXPENSE')
  const A = (await ledgerOf(reader)).get(id)?.accumulated ?? 0n
  requireThat(amount <= A, 'RESERVE_INSUFFICIENT')
  const value = { eventId, reserveId: id, minor: amount.toString(), date: clock.today }
  return finish(meta, command, clock, [row(command, clock, 'reserve-use', key, id, (old?.version ?? 0) + 1, 'active', value)], { reserveId: id, eventId }, 'p04-planning')
}

// ---- F-6 · the cycle of a credit card: closing and debit day, versioned (cards.js) ----
async function cardCycle(meta, command, clock, reader) {
  record(command, ['id', 'action', 'contractId', 'expectedVersion', 'value'])
  const contractId = identifier(command.contractId)
  const contract = await reader.getExtra('cardContracts', contractId)
  requireThat(contract?.type === 'credit', 'CARD_CYCLE_INVALID')
  const old = await reader.getExtra('records', 'card-cycle:' + contractId)
  conflict(old, command.expectedVersion)
  const value = command.value
  record(value, ['closingDay', 'debitDay'])
  for (const d of [value.closingDay, value.debitDay]) requireThat(Number.isSafeInteger(d) && d >= 1 && d <= 28, 'CARD_CYCLE_INVALID')
  const version = (old?.version ?? 0) + 1
  const stored = { ...value, since: clock.today }
  return finish(meta, command, clock, [row(command, clock, 'card-cycle', contractId, contractId, version, 'active', stored),
    row(command, clock, 'card-cycle-version', `${contractId}:${version}`, contractId, 1, 'active', stored)], { contractId, version }, 'p04-card-cycle')
}
