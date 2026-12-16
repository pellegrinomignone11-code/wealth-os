// Phase 03 planner: the accounts planner plus the commands of C1, C2, D65, D71 and D72 (P03-C1-METADATA.md,
// P03-C2-SPLIT-REFUND.md, P03-D72-RECLASSIFICATION.md, gate «Mandato unico»).
// Legacy commands are planned exactly as planAccounts plans them, with the same reader: same events, claims and audit.
// A Phase 03 rule acts only through a new command, a new field or the explicit D71 acknowledgement, and the change then
// names the capability it needs (D66: declared = deduced). The nucleus re-checks every financial invariant on its own
// (journal.js, phase03Claims): capacity, net refunds, effective parts.
import { canonical } from '../application/canonical.js'
import { MAX_COMMANDS, planCommand, validateClock } from '../application/journal.js'
import { planAccounts } from '../accounts/commands.js'
import { minor, safeText } from '../accounts/domain.js'
import { clockIn } from '../domain/calendar.js'
import { identifier, record } from '../domain/ledger.js'
import { integer, requireThat } from '../domain/money.js'
import { allocateRefund, effectiveParts, explicitRefund, residuals, text } from './allocation.js'
import { normalizeMerchant } from './metadata.js'

export const P03_ACTIONS = new Set(['meta.put', 'meta.retire', 'money.correct', 'money.reclassify'])
const POSTING_CLAIMS = new Set(['posted', 'refund-total', 'source', 'opening', 'reclassification'])
const entry = (accountId, amount) => ({ accountId, minor: amount.toString() })
const fail = code => requireThat(false, code)

export async function planPhase03(meta, command, clock, reader, live = false) {
  const action = command?.action
  const movement = command?.movement
  if (P03_ACTIONS.has(action) || (action === 'money.record' && movement?.split !== undefined) ||
    (action === 'money.record' && movement?.type === 'refund' && (movement.allocation !== undefined || movement.confirmed !== undefined)) ||
    action === 'money.reverse') {
    validateClock(clock, reader.bookClock ?? clockIn(reader.timezone))
    const p03 = { ...reader, p03: true }
    if (action === 'meta.put' || action === 'meta.retire') return metadata(meta, command, clock, p03)
    if (action === 'money.correct') return correct(meta, command, clock, p03, live)
    if (action === 'money.reclassify') return reclassify(meta, command, clock, p03)
    if (action === 'money.reverse') {
      const typed = await reverse(meta, command, clock, p03, reader, live)
      if (typed) return typed
    } else if (movement.type === 'refund') return refund(meta, command, clock, p03, live)
    else return split(meta, command, clock, p03, live)
  }
  return { ...await planAccounts(meta, command, clock, reader, live), capabilities: [] }
}

function finish(meta, command, clock, aggregate, { claims = [], changes = [], result = {}, capabilities }) {
  const next = aggregate?.next ?? { ...meta, entries: meta.entries + 1 }
  requireThat(next.entries <= MAX_COMMANDS, 'JOURNAL_LIMIT')
  return { next, events: aggregate?.events ?? [], account: null, balances: aggregate?.balances ?? new Map(),
    claims: [...(aggregate?.claims ?? []), ...claims], changes, capabilities,
    audit: { sequence: next.entries, command, clock, result: { ...aggregate?.audit.result, id: command.id, ...result } } }
}
const ownClaims = change => change.claims.filter(claim => !POSTING_CLAIMS.has(claim.type))
const classes = async (reader, ids) => {
  const rows = await reader.getAccounts([...new Set(ids)])
  return id => rows.get(id)?.class
}
const original = async (reader, id, kinds, code) => {
  const event = await reader.getEvent(identifier(id))
  requireThat(event && kinds.includes(event.kind), code)
  return event
}
// The financial state of an expense event that every Phase 03 confirmation binds to (D68): effective parts, net refunds.
async function stateOf(reader, event) {
  const classOf = await classes(reader, event.postings.map(line => line.accountId))
  const reclass = await reader.getClaim('reclassification', event.id) ?? null
  const parts = effectiveParts(event, classOf, reclass)
  const refunded = await reader.getClaim('refund-total', event.id) ?? {}
  return { version: reclass?.version ?? 0, parts, refunded, list: residuals(parts, refunded), classOf,
    base: effectiveParts(event, classOf) }
}

// ---- C1 · metadata (records store, typed, versioned) ----
const META_KINDS = ['movement', 'merchant']
const TAG = /^[^\u0000-\u001f\u007f]{1,40}$/
async function metadata(meta, command, clock, reader) {
  const put = command.action === 'meta.put'
  record(command, ['id', 'action', 'kind', 'key', 'expectedVersion', ...(put ? ['value'] : [])])
  const id = identifier(command.id)
  requireThat(META_KINDS.includes(command.kind), 'META_KIND_INVALID')
  const key = identifier(command.key)
  requireThat(key.length <= 80, 'INVALID_ID')
  const rid = `${command.kind}:${key}`
  const old = await reader.getExtra('records', rid)
  requireThat(Number.isSafeInteger(command.expectedVersion) && command.expectedVersion >= 0 &&
    (old?.version ?? 0) === command.expectedVersion, 'META_VERSION_CONFLICT')
  let row
  if (put) {
    const value = command.value
    requireThat(canonical(value).length <= 4096, 'META_TOO_LARGE')
    if (command.kind === 'movement') {
      record(value, ['note', 'tags', 'merchantId'])
      const target = await reader.getEvent(key)
      requireThat(target && !['opening', 'reversal'].includes(target.kind), 'META_TARGET_NOT_FOUND')
      safeText(value.note)
      requireThat(Array.isArray(value.tags) && value.tags.length <= 20, 'META_INVALID')
      const tags = new Set()
      for (const tag of value.tags) {
        requireThat(typeof tag === 'string' && TAG.test(tag) && tag.trim() === tag && tag.length > 0, 'META_INVALID')
        safeText(tag, true)
        requireThat(!tags.has(tag.toLocaleLowerCase('it')), 'META_INVALID')
        tags.add(tag.toLocaleLowerCase('it'))
      }
      if (value.merchantId !== null) {
        const merchant = await reader.getExtra('records', `merchant:${identifier(value.merchantId)}`)
        requireThat(merchant?.state === 'active', 'META_TARGET_NOT_FOUND')
      }
    } else {
      record(value, ['name', 'aliases'])
      safeText(value.name, true)
      requireThat(value.name.length <= 80 && Array.isArray(value.aliases) && value.aliases.length <= 20, 'META_INVALID')
      const seen = new Set()
      for (const alias of value.aliases) {
        record(alias, ['pattern', 'match', 'origin'])
        requireThat(typeof alias.pattern === 'string' && alias.pattern === normalizeMerchant(alias.pattern) &&
          alias.pattern.length >= 1 && alias.pattern.length <= 80 && ['exact', 'prefix'].includes(alias.match) &&
          ['user', 'learned'].includes(alias.origin), 'META_INVALID')
        const k = alias.match + ':' + alias.pattern
        requireThat(!seen.has(k), 'META_INVALID')
        seen.add(k)
      }
      // An alias of another active merchant with the same pattern and match needs a disambiguation by the person.
      for (const other of await reader.listExtra('records')) {
        if (other.kind !== 'merchant' || other.state !== 'active' || other.id === rid) continue
        requireThat(!other.value.aliases.some(alias => seen.has(alias.match + ':' + alias.pattern)), 'META_ALIAS_COLLISION')
      }
    }
    row = { id: rid, kind: command.kind, key, target: key, version: command.expectedVersion + 1, state: 'active',
      value, commandId: id, updatedAt: clock.timestamp }
  } else {
    requireThat(old?.state === 'active', 'META_NOT_FOUND')
    row = { ...old, version: old.version + 1, state: 'retired', commandId: id, updatedAt: clock.timestamp }
  }
  return finish(meta, command, clock, null, { changes: [{ store: 'records', row }], result: { recordId: rid, version: row.version },
    capabilities: ['c1-metadata'] })
}

// ---- C2 · split expense ----
function splitParts(parts, total) {
  requireThat(Array.isArray(parts) && parts.length >= 2 && parts.length <= 10, 'SPLIT_INVALID')
  const seen = new Set()
  let sum = 0n
  const list = parts.map(part => {
    requireThat(part && typeof part === 'object' && !Array.isArray(part) && Object.keys(part).every(k => ['categoryId', 'minor'].includes(k)), 'SPLIT_INVALID')
    const categoryId = identifier(part.categoryId)
    requireThat(!seen.has(categoryId), 'SPLIT_INVALID')
    seen.add(categoryId)
    const value = minor(part.minor, { positive: true })
    sum += value
    return { categoryId, minor: value }
  })
  requireThat(sum === total, 'SPLIT_INVALID')
  return list
}
async function split(meta, command, clock, reader, live) {
  const m = command.movement
  record(m, ['type', 'date', 'minor', 'reason', 'accountId', 'categoryId', 'cardId', 'holdId', 'confirmExcess', 'split'])
  requireThat(m.categoryId === undefined, 'SPLIT_INVALID')
  requireThat(['expense', 'fee'].includes(m.type) && (m.type === 'expense' || (m.holdId === undefined && m.confirmExcess === undefined)), 'SPLIT_INVALID')
  const parts = splitParts(m.split, minor(m.minor, { positive: true }))
  const classOf = await classes(reader, parts.map(part => part.categoryId))
  requireThat(parts.every(part => classOf(part.categoryId) === 'expense'), 'SPLIT_INVALID')
  const { split: _, categoryId: __, ...single } = m
  // Every check of a recorded expense (account, card, hold, excess) is the accounts planner's, on the same movement.
  const dry = await planAccounts(meta, { ...command, movement: { ...single, categoryId: parts[0].categoryId } }, clock, reader, live)
  const shape = dry.events[0]
  const event = { id: shape.id, kind: shape.kind, date: shape.date, reason: shape.reason,
    postings: [shape.postings[0], ...parts.map(part => entry(part.categoryId, part.minor))] }
  const aggregate = await planCommand(meta, { id: command.id, action: 'post', event }, clock, reader)
  return finish(meta, command, clock, aggregate, { claims: ownClaims(dry), changes: dry.changes, capabilities: ['c2-split'] })
}

// ---- C2 · refund, proportional (default) or explicit, bound to the confirmed preview (D68) ----
async function refund(meta, command, clock, reader, live) {
  const m = command.movement
  record(m, ['type', 'date', 'minor', 'reason', 'accountId', 'originalId', 'allocation', 'confirmed'])
  const event = await original(reader, m.originalId, ['expense', 'cardPurchase'], 'INVALID_REFUND_ORIGINAL')
  requireThat(!await reader.getClaim('reversal', event.id), 'INVALID_REFUND_ORIGINAL')
  const amount = minor(m.minor, { positive: true })
  const state = await stateOf(reader, event)
  const allocation = m.allocation ?? { mode: 'proportional' }
  record(allocation, ['mode', 'parts'])
  let parts
  if (allocation.mode === 'proportional') {
    requireThat(allocation.parts === undefined, 'REFUND_ALLOCATION_INVALID')
    parts = allocateRefund(amount, state.list)
  } else {
    requireThat(allocation.mode === 'explicit', 'REFUND_ALLOCATION_INVALID')
    requireThat(amount <= state.list.reduce((sum, part) => sum + part.minor, 0n), 'REFUND_EXCEEDS_RESIDUAL')
    parts = explicitRefund(amount, state.list, allocation.parts)
  }
  parts = parts.filter(part => part.minor > 0n)
  // The person confirmed these residuals and these parts on this version of the effective parts: anything else
  // (a concurrent refund, reversal or reclassification) stops the write; a new confirmation is required.
  record(m.confirmed, ['version', 'residuals', 'parts'])
  requireThat(canonical(m.confirmed) === canonical({ version: state.version, residuals: text(state.list), parts: text(parts) }),
    'REFUND_RESIDUALS_CHANGED')
  // Destination: the accounts planner's rules, checked on a one-category refund of the same original and destination.
  // Without an explicit account, a card purchase goes back to the card, any other expense to the account that paid it.
  const paidFrom = await reader.getClaim('card-event', event.id) ? undefined
    : event.postings.find(line => integer(line.minor) < 0n)?.accountId
  const accountId = m.accountId ?? paidFrom
  const dry = await planAccounts(meta, { id: command.id, action: 'money.record', movement: {
    type: 'refund', date: m.date, minor: parts[0].minor.toString(), reason: m.reason, originalId: event.id,
    categoryId: parts[0].categoryId, ...(accountId === undefined ? {} : { accountId }) } }, clock, reader, live)
  const destination = dry.events[0].postings[0].accountId
  const posted = { id: command.id, kind: 'refund', date: m.date, reason: dry.events[0].reason, originalId: event.id,
    postings: [entry(destination, amount), ...parts.map(part => entry(part.categoryId, -part.minor))] }
  const aggregate = await planCommand(meta, { id: command.id, action: 'post', event: posted }, clock, reader)
  return finish(meta, command, clock, aggregate, { result: { parts: text(parts) }, capabilities: ['c2-split'] })
}

// ---- D65 / D71 / D72 · typed reversals and historical adjustments ----
// Returns null for a legacy reversal (planned by planAccounts, unchanged).
async function reverse(meta, command, clock, reader, plain, live) {
  record(command, ['id', 'action', 'originalId', 'date', 'reason', 'adjustment'])
  const target = await reader.getEvent(identifier(command.originalId))
  const last = meta.closed.at(-1)
  const typed = ['refund', 'reclassification'].includes(target?.kind)
  const reference = target?.kind === 'reclassification' ? (await reader.getEvent(target.originalId)).date.slice(0, 7) : target?.date.slice(0, 7)
  const closed = Boolean(target && last && reference <= last)
  if (command.adjustment !== undefined) {
    record(command.adjustment, ['period'])
    requireThat(closed && command.adjustment.period === reference && target.kind !== 'reclassification', 'INVALID_ADJUSTMENT')
  } else if (!typed) {
    // D71: a reversal of a closed period is an explicit historical adjustment. Entries recorded before Phase 03 replay
    // as they were (legacy semantics); a live one must be acknowledged.
    if (closed && live && !reader.replaying) fail('ADJUSTMENT_CONFIRMATION_REQUIRED')
    return null
  } else if (closed && target.kind === 'refund') fail('ADJUSTMENT_CONFIRMATION_REQUIRED')
  const id = identifier(command.id)
  const link = await reader.getClaim('card-event', target?.id ?? command.originalId)
  requireThat(!link?.holdId, 'CORRECTION_REQUIRES_DOMAIN_WORKFLOW')
  requireThat(!(await reader.listExtra('reconciliations')).some(row => row.eventId === command.originalId), 'CORRECTION_REQUIRES_DOMAIN_WORKFLOW')
  if (target?.kind === 'refund') {
    // D65: the refund's money goes back where it came from; a closed card cannot take back a debt (contract § 6.2).
    for (const line of target.postings) {
      const contractId = await reader.getClaim('contract-liability', line.accountId)
      if (contractId) requireThat((await reader.getExtra('cardContracts', contractId))?.state !== 'closed', 'CARD_NOT_AVAILABLE')
    }
  }
  let aggregate
  try {
    aggregate = await planCommand(meta, { id, action: 'correct', originalId: command.originalId, reversalId: id,
      date: command.date, replacement: null, reason: safeText(command.reason, true) }, clock, reader)
  } catch (error) {
    if (error.code === 'PERIOD_CLOSED' && (closed || target?.kind === 'reclassification')) fail('ADJUSTMENT_PERIOD_CLOSED')
    throw error
  }
  for (const line of aggregate.events[0].postings) {
    const row = await reader.getExtra('accountProfiles', line.accountId)
    requireThat(!row || row.state === 'active', 'ACCOUNT_NOT_AVAILABLE')
  }
  const capabilities = []
  const claims = []
  if (target.kind === 'refund') capabilities.push('d65-refund-reversal')
  if (target.kind === 'reclassification') {
    capabilities.push('d72-reclassification')
    claims.push({ type: 'historical-adjustment', key: id, value: { period: reference, originalId: target.originalId } })
  } else if (command.adjustment !== undefined) {
    capabilities.push('d71-period-adjustment')
    claims.push({ type: 'historical-adjustment', key: id, value: { period: reference, originalId: target.id } })
  }
  return finish(meta, command, clock, aggregate, { claims, capabilities })
}

// ---- D72 · historical reclassification ----
async function reclassify(meta, command, clock, reader) {
  record(command, ['id', 'action', 'originalId', 'moves', 'reason', 'confirmed'])
  const id = identifier(command.id)
  const event = await original(reader, command.originalId, ['expense', 'cardPurchase'], 'RECLASSIFICATION_INVALID')
  requireThat(!await reader.getClaim('reversal', event.id), 'RECLASSIFICATION_INVALID')
  const last = meta.closed.at(-1)
  const period = event.date.slice(0, 7)
  requireThat(last && period <= last, 'RECLASSIFICATION_PERIOD_OPEN')
  const reason = safeText(command.reason, true)
  requireThat(Array.isArray(command.moves) && command.moves.length >= 1 && command.moves.length <= 10, 'RECLASSIFICATION_INVALID')
  const state = await stateOf(reader, event)
  const available = state.parts.map(part => ({ categoryId: part.categoryId,
    minor: part.minor - integer(state.refunded[part.categoryId] ?? '0') }))
  record(command.confirmed, ['version', 'available'])
  requireThat(command.confirmed.version === state.version, 'RECLASSIFICATION_VERSION_CONFLICT')
  requireThat(canonical(command.confirmed.available) === canonical(text(available)), 'RECLASSIFICATION_CONDITIONS_CHANGED')
  const deltas = new Map()
  const destinations = []
  for (const move of command.moves) {
    record(move, ['from', 'to', 'minor'])
    const from = identifier(move.from)
    const to = identifier(move.to)
    const value = minor(move.minor, { positive: true })
    requireThat(from !== to && available.some(part => part.categoryId === from), 'RECLASSIFICATION_INVALID')
    deltas.set(from, (deltas.get(from) ?? 0n) - value)
    deltas.set(to, (deltas.get(to) ?? 0n) + value)
    destinations.push(to)
  }
  const classOf = await classes(reader, destinations)
  requireThat(destinations.every(categoryId => classOf(categoryId) === 'expense'), 'RECLASSIFICATION_INVALID')
  for (const [categoryId, delta] of deltas) {
    const part = available.find(item => item.categoryId === categoryId)
    requireThat(delta >= 0n || (part && -delta <= part.minor), 'RECLASSIFICATION_EXCEEDS_AVAILABLE')
  }
  const postings = [...deltas].filter(([, delta]) => delta !== 0n).map(([categoryId, delta]) => entry(categoryId, delta))
  requireThat(postings.length >= 2, 'RECLASSIFICATION_INVALID')
  const posted = { id, kind: 'reclassification', date: clock.today, reason, originalId: event.id, postings }
  let aggregate
  try {
    aggregate = await planCommand(meta, { id, action: 'post', event: posted }, clock, reader)
  } catch (error) {
    if (error.code === 'PERIOD_CLOSED') fail('ADJUSTMENT_PERIOD_CLOSED')
    throw error
  }
  return finish(meta, command, clock, aggregate, {
    claims: [{ type: 'historical-adjustment', key: id, value: { period, originalId: event.id } }],
    capabilities: ['d72-reclassification'] })
}

// ---- C2 · D70 · typed substitution (money.correct) ----
async function correct(meta, command, clock, reader, live) {
  record(command, ['id', 'action', 'originalId', 'movement', 'reason'])
  const id = identifier(command.id)
  const event = await original(reader, command.originalId, ['expense', 'cardPurchase'], 'SPLIT_CORRECTION_INVALID')
  const reason = safeText(command.reason, true)
  // D70: a closed original is never substituted (the nucleus refuses it too); D26 paths: D71/D72 or a reopening.
  const last = meta.closed.at(-1)
  requireThat(!last || event.date.slice(0, 7) > last, 'CLOSED_ORIGINAL')
  const state = await stateOf(reader, event)
  requireThat(canonical(text(state.parts)) === canonical(text(state.base)), 'ORIGINAL_HAS_RECLASSIFICATIONS')
  const link = await reader.getClaim('card-event', event.id)
  requireThat(!link?.holdId, 'CORRECTION_REQUIRES_DOMAIN_WORKFLOW')
  requireThat(!(await reader.listExtra('reconciliations')).some(row => row.eventId === event.id), 'CORRECTION_REQUIRES_DOMAIN_WORKFLOW')
  const m = command.movement
  requireThat(m && typeof m === 'object' && ['expense', 'fee'].includes(m.type) && m.holdId === undefined, 'SPLIT_CORRECTION_INVALID')
  const total = state.base.reduce((sum, part) => sum + part.minor, 0n)
  requireThat(m.date === event.date && minor(m.minor, { positive: true }) === total, 'SPLIT_CORRECTION_INVALID')
  const replacementId = identifier(id + '.n')
  // The replacement is planned by the same rules as a new movement (split or not), then posted as the nucleus'
  // atomic correction: reversal on the original date + replacement, refused on a closed original (CLOSED_ORIGINAL).
  const dry = await planPhase03(meta, { id: replacementId, action: 'money.record', movement: m }, clock, { ...reader, p03: undefined }, live)
  const shape = dry.events[0]
  const source = shape.postings[0].accountId
  const replacementLink = dry.claims.find(claim => claim.type === 'card-event')?.value ?? null
  if (link) requireThat(replacementLink?.contractId === link.contractId, 'SPLIT_CORRECTION_INVALID')
  else requireThat(!replacementLink && event.postings.some(line => line.accountId === source && integer(line.minor) < 0n), 'SPLIT_CORRECTION_INVALID')
  const replacement = { id: replacementId, kind: shape.kind, date: shape.date, reason: shape.reason, postings: shape.postings }
  const aggregate = await planCommand(meta, { id, action: 'correct', originalId: event.id, reversalId: id,
    replacement, date: event.date, reason }, clock, reader)
  for (const line of aggregate.events[0].postings) {
    const row = await reader.getExtra('accountProfiles', line.accountId)
    requireThat(!row || row.state === 'active', 'ACCOUNT_NOT_AVAILABLE')
  }
  const record_ = { id: `correction:${event.id}`, kind: 'correction', key: event.id, target: event.id, version: 1, state: 'active',
    value: { originalId: event.id, reversalId: id, replacementId, reason }, commandId: id, updatedAt: clock.timestamp }
  requireThat(!await reader.getExtra('records', record_.id), 'SPLIT_CORRECTION_INVALID')
  return finish(meta, command, clock, aggregate, {
    claims: [...ownClaims(dry), { type: 'replacement', key: event.id, value: replacementId }],
    changes: [...dry.changes, { store: 'records', row: record_ }],
    result: { replacementId }, capabilities: ['c1-metadata', 'c2-split'] })
}
