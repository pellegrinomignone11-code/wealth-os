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
import { civilDate, clockIn } from '../domain/calendar.js'
import { KINDS as RADAR_KINDS, occurrences } from './radar.js'
import { identifier, record } from '../domain/ledger.js'
import { integer, requireThat } from '../domain/money.js'
import { allocateRefund, effectiveParts, explicitRefund, residuals, text } from './allocation.js'
import { normalizeMerchant } from './metadata.js'
import { validDeclaration } from './coverage.js'
import { C4_KINDS, C4_RULE, conditionsOf, economicGross, installmentOutflow, paymentFact, paysWith, settlement } from './settlement.js'
import { dueInstruments, isLifecycleDue, minorAt, termsAt, versionsOf } from './dues.js'

export const P03_ACTIONS = new Set(['meta.put', 'meta.retire', 'money.correct', 'money.reclassify', 'plan.occurrence', 'import.batch', 'import.undo', 'book.protect'])
const POSTING_CLAIMS = new Set(['posted', 'refund-total', 'source', 'opening', 'reclassification'])
const entry = (accountId, amount) => ({ accountId, minor: amount.toString() })
const fail = code => requireThat(false, code)

const confirmedOperation = command => {
  const action = command?.action
  return (action === 'plan.occurrence' && command.contract === 'd77') || (action === 'import.batch' && command.contract === 'd77') ||
    action === 'import.undo' || action === 'money.reclassify' || action === 'money.reverse' || action === 'money.correct' ||
    (action === 'money.record' && command.movement?.type === 'refund' && command.movement?.confirmed !== undefined) ||
    ((action === 'meta.put' || action === 'meta.retire') && command.kind === 'recurrence')
}
export async function planPhase03(meta, command, clock, reader, live = false) {
  const action = command?.action
  // D83: a book found incompatible with the rules of this build is protected; from then on it takes no write at all
  // (direct, indirect or from another connection: the check runs in the write transaction of every command).
  requireThat((await reader.getExtra?.('records', 'protection:book'))?.state !== 'active', 'BOOK_PROTECTED')
  const movement = command?.movement
  // D87 (FC-03): an operation the person confirms on what a screen showed (the conditions of a due, an imported file, a
  // refund or reclassification preview, an economic edit of a plan) is written live only with the scope it was confirmed
  // on; the engine checks that scope against the active book and generation in this same transaction (engine.js).
  if (live && !reader.replaying && confirmedOperation(command)) requireThat(reader.scoped === true, 'CONFIRMATION_SCOPE_REQUIRED')
  // P03-T3: new ordinary movements, corrections, reclassification targets and imported rows never use an archived category.
  if (action === 'money.record' && movement && typeof movement === 'object' && movement.type !== 'refund')
    await activeCategories(reader, [movement.categoryId, ...(Array.isArray(movement.split) ? movement.split.map(p => p?.categoryId) : [])])
  if (action === 'money.correct' && command.movement && typeof command.movement === 'object')
    await activeCategories(reader, [command.movement.categoryId, ...(Array.isArray(command.movement.split) ? command.movement.split.map(p => p?.categoryId) : [])])
  if (action === 'money.reclassify' && Array.isArray(command.moves)) await activeCategories(reader, command.moves.map(m => m?.to))
  if (action === 'import.batch' && Array.isArray(command.rows))
    await activeCategories(reader, command.rows.map(r => r?.op === 'create' ? r.movement?.categoryId : null))
  if (P03_ACTIONS.has(action) || (action === 'money.record' && movement?.split !== undefined) ||
    (action === 'money.record' && movement?.type === 'refund' && (movement.allocation !== undefined || movement.confirmed !== undefined)) ||
    action === 'money.reverse') {
    validateClock(clock, reader.bookClock ?? clockIn(reader.timezone))
    const p03 = { ...reader, p03: true }
    if (action === 'meta.put' || action === 'meta.retire') return metadata(meta, command, clock, p03, live)
    if (action === 'book.protect') return protect(meta, command, clock, p03)
    if (action === 'money.correct') return correct(meta, command, clock, p03, live)
    if (action === 'money.reclassify') return reclassify(meta, command, clock, p03)
    if (action === 'plan.occurrence') return occurrence(meta, command, clock, p03, live)
    if (action === 'import.batch') return importBatch(meta, command, clock, p03, live)
    if (action === 'import.undo') return importUndo(meta, command, clock, p03)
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
const META_KINDS = ['movement', 'merchant', 'recurrence', 'rule', 'profile', 'dismissal', 'category', 'structure', 'coverage']
// Capability of each kind: C1 metadata; M3 Financial Radar plans; M4 import configuration (rules, profiles).
const KIND_CAPABILITY = { movement: 'c1-metadata', merchant: 'c1-metadata', recurrence: 'm3-radar', dismissal: 'm3-radar',
  rule: 'c3-import', profile: 'c3-import', category: 'm5-intelligence', structure: 'm5-intelligence', coverage: 'd76-coverage' }
// M5 / P03-T2: icons a category may use (the app's own glyphs; never a third-party mark).
export const CATEGORY_ICONS = ['restaurants', 'groceries', 'shopping', 'transport', 'fuel', 'subscriptions', 'health', 'leisure', 'salary',
  'refund', 'sale', 'bank', 'cash', 'coins', 'shield', 'scale', 'bed', 'percent', 'clock', 'repeat', 'calendar', 'bar', 'info']
// P03-T3: an archived category stays in the history, refunds and reversals, but takes no new ordinary movement.
async function activeCategories(reader, ids) {
  for (const id of ids) {
    if (id === undefined || id === null || typeof id !== 'string') continue
    const row = await reader.getExtra?.('records', 'category:' + id)
    requireThat(!(row?.state === 'active' && row.value.archived), 'CATEGORY_ARCHIVED')
  }
}
const TAG = /^[^\u0000-\u001f\u007f]{1,40}$/
async function metadata(meta, command, clock, reader, live = false) {
  const put = command.action === 'meta.put'
  record(command, ['id', 'action', 'kind', 'key', 'expectedVersion', ...(put ? ['value'] : []), ...(command.kind === 'recurrence' ? ['contract'] : [])])
  // Structural Hardening § 1: a live plan carries the lifecycle contract, so that each version is kept with the day it
  // was recorded (dues.js). Commands recorded before it replay as they were (no version rows). FC-01: a deletion may
  // carry it too, and then records the day the plan stopped maturing dues as a version (ended on that day).
  const lifecycle = command.kind === 'recurrence' && command.contract === 'lifecycle'
  requireThat(command.contract === undefined || lifecycle, 'META_INVALID')
  if (put && command.kind === 'recurrence') requireThat(lifecycle || !live || reader.replaying, 'RECURRENCE_CONTRACT_REQUIRED')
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
    if (['recurrence', 'rule', 'profile', 'dismissal', 'category', 'structure'].includes(command.kind)) await planValue(command.kind, value, reader, key)
    // D76: the person's coverage declaration (one record per book): since, optional until, excluded gaps.
    else if (command.kind === 'coverage') requireThat(key === 'book' && validDeclaration(value, clock.today) && civil(value.since) &&
      (value.until === null || civil(value.until)) && value.gaps.every(g => civil(g.from) && civil(g.to)), 'META_INVALID')
    else if (command.kind === 'movement') {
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
      record(value, ['name', 'aliases', 'categoryId'])
      if (value.categoryId !== undefined && value.categoryId !== null) await expenseOrIncome(reader, value.categoryId)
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
  const changes = [{ store: 'records', row }]
  if (lifecycle) {
    const versionRow = (version, value) => ({ id: `recurrence-version:${key}:${version}`, kind: 'recurrence-version', key: `${key}:${version}`, target: key,
      version: 1, state: 'active', value, commandId: id, updatedAt: clock.timestamp })
    // FC-01 (D86): the deletion of a plan is a version that ends it on that day; a plan deleted without one gets it when it
    // is reactivated, so the days it was deleted never mature dues afterwards (no retroactive generation).
    // A suspended plan stays suspended (it matured nothing); an active or later-ending one ends on that day.
    const stop = (value, on) => value.state === 'suspended' ? value : { ...value, state: 'ended', endedOn: value.state === 'ended' && value.endedOn < on ? value.endedOn : on }
    const ended = (version, on, value) => versionRow(version, { version, recordedOn: on, value: stop(value, on) })
    if (old?.state === 'retired' && !await reader.getExtra('records', `recurrence-version:${key}:${old.version}`))
      changes.push({ store: 'records', row: ended(old.version, old.updatedAt.slice(0, 10), old.value) })
    if (!put) {
      if (!await reader.getExtra('records', `recurrence-version:${key}:${old.version}`))
        changes.push({ store: 'records', row: versionRow(old.version, { version: old.version, recordedOn: null, value: old.value, legacy: true, changedOn: old.updatedAt.slice(0, 10) }) })
      changes.push({ store: 'records', row: ended(row.version, clock.today, old.value) })
      return finish(meta, command, clock, null, { changes, result: { recordId: rid, version: row.version }, capabilities: [KIND_CAPABILITY[command.kind]] })
    }
    // A plan of an earlier build gets its last known version, in force from its anchor; its pause or end started at
    // the latest on its last change (changedOn), the only date the record keeps.
    if (old?.state === 'active' && !await reader.getExtra('records', `recurrence-version:${key}:${old.version}`))
      changes.push({ store: 'records', row: versionRow(old.version, { version: old.version, recordedOn: null, value: old.value, legacy: true, changedOn: old.updatedAt.slice(0, 10) }) })
    changes.push({ store: 'records', row: versionRow(row.version, { version: row.version, recordedOn: clock.today, value: command.value }) })
  }
  return finish(meta, command, clock, null, { changes, result: { recordId: rid, version: row.version },
    capabilities: [KIND_CAPABILITY[command.kind]] })
}
// ---- D83 · protection of a book incompatible with the rules of this build ----
// Recorded once, after the replay of the active book failed under these rules (engine/phase03/guard.js). Traceable (a
// command of the log), never deleting or changing anything; from then on every write is refused (BOOK_PROTECTED). The
// way out is explicit: a new book, the protected one kept as it is.
async function protect(meta, command, clock, reader) {
  record(command, ['id', 'action', 'rule', 'reason'])
  const id = identifier(command.id)
  requireThat(command.rule === 'D83', 'PROTECTION_INVALID')
  const reason = safeText(command.reason, true)
  const row = { id: 'protection:book', kind: 'protection', key: 'book', target: 'book', version: 1, state: 'active',
    value: { rule: 'D83', reason, since: clock.today }, commandId: id, updatedAt: clock.timestamp }
  return finish(meta, command, clock, null, { changes: [{ store: 'records', row }], result: { protected: true }, capabilities: ['d83-protection'] })
}
async function expenseOrIncome(reader, id) {
  const account = (await reader.getAccounts([identifier(id)])).get(id)
  requireThat(['expense', 'income'].includes(account?.class), 'META_INVALID')
  return account
}
const DATE = /^\d{4}-\d{2}-\d{2}$/
// M3 / M4 configuration records: typed values, references checked (accounts, cards, categories).
async function planValue(kind, value, reader, key) {
  if (kind === 'category') {
    // P03-T2: name, icon, parent (two levels, same class) and order of a ledger category; archived (T3). The ledger
    // account, its id and every posting stay as they are: this record only describes it.
    record(value, ['label', 'icon', 'parentId', 'order', 'archived'])
    safeText(value.label, true)
    requireThat(value.label.length <= 40 && CATEGORY_ICONS.includes(value.icon) && Number.isSafeInteger(value.order) && value.order >= 0 &&
      value.order <= 9999 && typeof value.archived === 'boolean', 'META_INVALID')
    const own = (await reader.getAccounts([key])).get(key)
    requireThat(['expense', 'income'].includes(own?.class), 'META_TARGET_NOT_FOUND')
    const records = (await reader.listExtra('records')).filter(r => r.kind === 'category' && r.state === 'active')
    if (value.parentId !== null) {
      const parentId = identifier(value.parentId)
      requireThat(parentId !== key, 'CATEGORY_HIERARCHY_INVALID')
      const parent = (await reader.getAccounts([parentId])).get(parentId)
      requireThat(parent?.class === own.class, 'CATEGORY_HIERARCHY_INVALID')
      const parentRecord = records.find(r => r.key === parentId)
      requireThat(!parentRecord || parentRecord.value.parentId === null, 'CATEGORY_HIERARCHY_INVALID')
      requireThat(!records.some(r => r.value.parentId === key && r.key !== key), 'CATEGORY_HIERARCHY_INVALID')
    }
    // A parent with active subcategories is archived only after them (no visible child under a hidden parent).
    if (value.archived) requireThat(!records.some(r => r.value.parentId === key && !r.value.archived), 'CATEGORY_HAS_ACTIVE_CHILDREN')
    return
  }
  if (kind === 'structure') {
    // M5 § 2.7: two independent analytic dimensions, per category or per movement. Never an accounting category.
    record(value, ['scope', 'nature', 'need'])
    requireThat(['category', 'movement'].includes(value.scope) && ['fixed', 'variable', null].includes(value.nature) &&
      ['essential', 'discretionary', null].includes(value.need), 'META_INVALID')
    if (value.scope === 'category') requireThat((await reader.getAccounts([key])).get(key)?.class === 'expense', 'META_TARGET_NOT_FOUND')
    else {
      const event = await reader.getEvent(key)
      requireThat(event && ['expense', 'cardPurchase', 'fee'].includes(event.kind), 'META_TARGET_NOT_FOUND')
    }
    return
  }
  if (['recurrence', 'rule'].includes(kind) && value && typeof value === 'object') await activeCategories(reader, [value.categoryId])
  if (kind === 'recurrence') {
    record(value, ['label', 'kind', 'minor', 'estimate', 'schedule', 'accountId', 'cardId', 'categoryId', 'until', 'state', 'endedOn'])
    safeText(value.label, true)
    requireThat(RADAR_KINDS.includes(value.kind) && typeof value.estimate === 'boolean' && ['active', 'suspended', 'ended'].includes(value.state), 'META_INVALID')
    minor(value.minor, { positive: true })
    record(value.schedule, ['anchor', 'frequency', 'interval'])
    requireThat(DATE.test(value.schedule.anchor) && civil(value.schedule.anchor) && ['weekly', 'monthly', 'quarterly', 'semiannual', 'annual', 'custom-days', 'custom-months'].includes(value.schedule.frequency) &&
      Number.isSafeInteger(value.schedule.interval) && value.schedule.interval >= 1 && value.schedule.interval <= 366, 'META_INVALID')
    requireThat((value.until === null || (DATE.test(value.until) && civil(value.until) && value.until >= value.schedule.anchor)) &&
      (value.endedOn === null || (DATE.test(value.endedOn) && civil(value.endedOn))) && (value.state === 'ended') === (value.endedOn !== null), 'META_INVALID')
    requireThat((value.accountId === null) !== (value.cardId === null) || (value.accountId === null && value.cardId === null), 'META_INVALID')
    if (value.accountId !== null) requireThat((await reader.getAccounts([identifier(value.accountId)])).get(value.accountId)?.monetary, 'META_INVALID')
    if (value.cardId !== null) requireThat(await reader.getExtra('cardInstruments', value.cardId), 'META_INVALID')
    if (value.categoryId !== null) await expenseOrIncome(reader, value.categoryId)
  } else if (kind === 'rule') {
    record(value, ['pattern', 'direction', 'categoryId'])
    requireThat(typeof value.pattern === 'string' && value.pattern.length >= 2 && value.pattern.length <= 80 && value.pattern === normalizeMerchant(value.pattern) &&
      ['in', 'out'].includes(value.direction), 'META_INVALID')
    await expenseOrIncome(reader, value.categoryId)
  } else if (kind === 'profile') {
    record(value, ['name', 'separator', 'decimal', 'dateFormat', 'hasHeader', 'mapping', 'header'])
    safeText(value.name, true)
    requireThat([';', ',', '\t', '|'].includes(value.separator) && ['comma', 'dot'].includes(value.decimal) && typeof value.hasHeader === 'boolean' &&
      typeof value.dateFormat === 'string' && value.dateFormat.length <= 12 && Array.isArray(value.header) && value.header.length <= 60, 'META_INVALID')
    record(value.mapping, ['date', 'amount', 'debit', 'credit', 'description', 'merchant', 'externalId'])
    for (const v of Object.values(value.mapping)) requireThat(Number.isSafeInteger(v) && v >= 0 && v < 60, 'META_INVALID')
    for (const h of value.header) safeText(h)
  } else {
    record(value, ['label'])
    safeText(value.label)
  }
}
const civil = date => { try { civilDate(date); return true } catch { return false } }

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

// ---- M3 · occurrence decisions (Smart Confirmation) ----
// One planned occurrence (recurrence + due date) gets at most one outcome: confirmed (a new movement, through the same
// rules as money.record), linked (an existing or imported movement), skipped; or postponed (decided again later).
// Claim `occurrence` (recurrenceId:due) makes a second registration impossible; `occurrence-event` binds a movement to one
// occurrence only. Idempotent by command id like every command; atomic with its movement.
const occurrenceKey = (recurrenceId, due) => recurrenceId + ':' + due
// D77 — economic association integrity. Every confirmation or association of a due with a movement is validated by
// the engine on the movement actually recorded, never on values sent by the interface:
//   · direction and type: an expense due takes an expense or card purchase; an income due an income (never a transfer,
//     settlement, refund, reversal, opening, adjustment or reclassification);
//   · account or card: the due's account must be moved by the movement, the due's card must be the card of the purchase;
//   · amount: derived from the movement's economic postings, net of refunds already recorded; it may differ from the
//     due's amount (an estimated bill) only with an explicit choice: difference «final» (the real amount of this due)
//     or «partial» (a partial payment: the due stays open for the rest, never silently covered);
//   · identity and state of the due, uniqueness of the movement (one due per movement), context (CAS of the dispatch).
// A due whose payment is later reversed is open again (the next decision is accepted); refunds lower the covered
// amount when the app reads the association (associationState). Commands recorded before D77 are replayed with their
// original semantics (books of earlier QA builds stay readable); the app reports their incoherent associations.
const DIRECTION_KINDS = { out: new Set(['expense', 'cardPurchase']), in: new Set(['income']) }
export const INCOME_DUE_KINDS = new Set(['income', 'salary', 'pension'])
export async function paidAmount(reader, event, direction) {
  const classOf = await classes(reader, event.postings.map(line => line.accountId))
  // C4: an installment pays a bound due with its cash outflow (only a C4 decision ever links one, see decideOccurrence).
  const gross = event.kind === 'debtPayment' && direction === 'out' ? installmentOutflow(event.postings, classOf) : economicGross(event.postings, classOf, direction)
  const refunded = Object.values(await reader.getClaim('refund-total', event.id) ?? {}).reduce((t, v) => t + integer(v), 0n)
  return { gross, net: gross - refunded }
}
// The fact of a payment as the ledger shows it in this transaction: the same paymentFact the read model uses.
async function factOf(reader, eventId, value, eventFor = null, instruments = [value]) {
  const event = (eventFor ? await eventFor(eventId) : null) ?? await reader.getEvent(eventId)
  if (!event) return undefined
  const classOf = await classes(reader, event.postings.map(line => line.accountId))
  const refunded = Object.values(await reader.getClaim('refund-total', eventId) ?? {}).reduce((t, v) => t + integer(v), 0n)
  return paymentFact({ event, reversed: await reader.getClaim('reversal', eventId), refunded,
    cardId: (await reader.getClaim('card-event', eventId))?.cardId ?? null, classOf }, value, instruments)
}
// The versions of a plan (dues.js): the version rows written with the lifecycle contract, by targeted reads.
async function versionsFor(reader, key, rec) {
  const rows = []
  for (let v = 1; v <= rec.version; v++) { const row = await reader.getExtra('records', `recurrence-version:${key}:${v}`); if (row) rows.push(row) }
  return versionsOf({ id: key, version: rec.version, ...rec.value }, rows)
}
// Structural Hardening § 2–3. In strict mode (contract d77) a decision is computed with settlement.js on the facts of
// this transaction, the same rule the read model applies:
//   · a decided due takes a new payment while something is still owed on it (a partial, a reversal, a refund, an
//     association that no longer pays): the residue is regularized, never silently covered;
//   · «settle» closes a due at what its payments cover now — the person's explicit choice after a refund, or to
//     regularize a record that no longer matches its payments (D77: never a silent rewrite);
//   · the obligation of a due is that of its first decision (or the version of the plan in force on its date);
//   · `confirmed` (D68): the obligation, the coverage and the plan version the person saw. Anything else (a concurrent
//     reversal, refund, payment or edit of the plan) refuses the write: a new confirmation is required. Required live;
//     decisions recorded before it replay as they were.
// The date of a due paid in several parts is its latest economic date (D79), whatever the order of registration.
// c4 (Phase 05 planner only, core mandate C4): the due is bound to a financing; its installment (debtPayment) pays it with
// its cash outflow and the decision records rule C4_RULE. Every other caller keeps the D77 rule unchanged.
export async function decideOccurrence(input, reader, eventFor, claims, today, strict = false, bound = false, c4 = false) {
  record(input, strict ? ['recurrenceId', 'due', 'decision', 'eventId', 'date', 'minor', 'difference', 'confirmed'] : ['recurrenceId', 'due', 'decision', 'eventId', 'date', 'minor'])
  const key0 = identifier(input.recurrenceId)
  const rec = await reader.getExtra('records', 'recurrence:' + key0)
  requireThat(rec && (rec.state === 'active' || strict), 'PLAN_NOT_FOUND')
  const value = rec.value
  const key = occurrenceKey(input.recurrenceId, input.due)
  const previous = claims.get('occurrence|' + key) ?? await reader.getClaim('occurrence', key)
  requireThat(DATE.test(input.due), 'OCCURRENCE_INVALID')
  if (!strict) {
    requireThat(occurrences(value.schedule, input.due, input.due, { until: value.until }).length === 1 &&
      (value.state !== 'ended' || input.due <= value.endedOn), 'OCCURRENCE_INVALID')
    requireThat(!previous || ['postponed', 'reopened'].includes(previous.state), 'OCCURRENCE_ALREADY_DECIDED')
    return legacyDecision(input, reader, eventFor, claims, today, key)
  }
  const versions = await versionsFor(reader, key0, rec)
  // A due already decided is a due of this plan for good; otherwise it must be on the plan's lifecycle (bound decisions,
  // recorded under this contract) or, for decisions recorded before it, on the current schedule (their original rule).
  const onSchedule = occurrences(value.schedule, input.due, input.due, { until: value.until }).length === 1 && (value.state !== 'ended' || input.due <= value.endedOn)
  // The rule follows what the command records (its `confirmed` conditions), never whether it runs live or in replay.
  requireThat(input.confirmed !== undefined || !bound, 'OCCURRENCE_CONFIRMATION_REQUIRED')
  const lifecycleRule = input.confirmed !== undefined
  // FC-01 (D86): a deleted plan keeps its dues matured up to the day it was deleted (bound decisions); nothing after it.
  const retiredOn = rec.state === 'active' ? null : rec.updatedAt.slice(0, 10)
  requireThat(Boolean(previous) || (lifecycleRule ? isLifecycleDue(versions, input.due, today, retiredOn) : onSchedule), 'OCCURRENCE_INVALID')
  requireThat(rec.state === 'active' || ['partial', 'confirmed', 'linked'].includes(previous?.state) ||
    (lifecycleRule && input.due <= retiredOn && (!previous || ['postponed', 'reopened'].includes(previous.state))), 'PLAN_NOT_FOUND')
  const base = minorAt(versions, input.due)
  // D86 (FC-02): the due keeps the terms of the version in force on its date, its instrument included (dueInstruments:
  // the due's own, the one of the day for an advance). Decisions recorded before the lifecycle rule replay as planned then.
  const terms = lifecycleRule ? termsAt({ id: key0, ...value }, versions, input.due) : value
  const instruments = lifecycleRule ? date => dueInstruments(versions, input.due, date) : [value]
  const direction = INCOME_DUE_KINDS.has(terms.kind) ? 'in' : 'out'
  let state = null
  if (previous && ['partial', 'confirmed', 'linked'].includes(previous.state)) {
    const facts = new Map()
    for (const p of previous.payments ?? [{ eventId: previous.eventId }]) facts.set(p.eventId, await factOf(reader, p.eventId, terms, null, instruments))
    state = settlement(terms, previous, facts, base)
  }
  const obligation = state ? state.obligation : base
  const covered = state ? state.covered : 0n
  if (lifecycleRule) {
    record(input.confirmed, ['obligation', 'covered', 'version'])
    requireThat(canonical(input.confirmed) === canonical(conditionsOf({ obligation, covered, version: rec.version })), 'OCCURRENCE_CONDITIONS_CHANGED')
  }
  const owed = Boolean(state && state.residue > 0n)
  // C4: a due once paid under the bound rule keeps it for every later decision (its payments stay what they were).
  const rule = c4 || previous?.rule === C4_RULE ? { rule: C4_RULE } : {}
  const open = !previous || ['postponed', 'reopened'].includes(previous.state) || previous.state === 'partial' || owed
  let claim
  if (input.decision === 'settle') {
    requireThat(state && state.covered > 0n && (owed || !state.ok), 'OCCURRENCE_NOTHING_TO_SETTLE')
    const payments = state.worths.filter(w => w.worth > 0n).map(w => ({ eventId: w.eventId, minor: w.worth.toString(), date: w.date }))
    claim = { state: 'confirmed', eventId: payments.at(-1).eventId, minor: covered.toString(), expected: obligation.toString(), difference: 'final',
      payments, paidOn: state.paidOn, contract: 'd77', settled: true, ...rule }
  } else {
    requireThat(open, 'OCCURRENCE_ALREADY_DECIDED')
    if (input.decision === 'skip') { requireThat(covered === 0n, 'OCCURRENCE_PARTIAL'); claim = { state: 'skipped' } }
    else if (input.decision === 'postpone') {
      requireThat(DATE.test(input.date) && civil(input.date) && input.date >= today, 'OCCURRENCE_INVALID')
      requireThat(covered === 0n, 'OCCURRENCE_PARTIAL')
      claim = { state: 'postponed', date: input.date }
    } else {
      requireThat(['confirm', 'link'].includes(input.decision), 'OCCURRENCE_INVALID')
      const eventId = identifier(input.eventId)
      const event = eventFor ? await eventFor(eventId) : await reader.getEvent(eventId)
      requireThat(event && !['reversal', 'refund', 'opening', 'reclassification'].includes(event.kind) && !await reader.getClaim('reversal', eventId), 'OCCURRENCE_INVALID')
      requireThat(!claims.has('occurrence-event|' + eventId) && !await reader.getClaim('occurrence-event', eventId), 'OCCURRENCE_ALREADY_DECIDED')
      requireThat(c4 ? direction === 'out' && C4_KINDS.includes(event.kind) : DIRECTION_KINDS[direction].has(event.kind), 'OCCURRENCE_LINK_DIRECTION')
      // The instrument (D86): the due's own — never the plan's current one when it changed after the due — or, for an
      // advance, the one in force on the payment's date. The same set the read model accepts.
      const cardOf = (await reader.getClaim('card-event', eventId))?.cardId ?? null
      const allowed = typeof instruments === 'function' ? instruments(event.date) : instruments
      requireThat(allowed.some(i => paysWith(i, event, cardOf, direction)), 'OCCURRENCE_LINK_ACCOUNT')
      const { net } = await paidAmount(reader, event, direction)
      requireThat(net > 0n, 'OCCURRENCE_LINK_DIRECTION')
      // Each earlier payment counts for what it is worth now (settlement.js): a reversed one counts nothing and leaves
      // the list, a refunded one its net. Never the amounts stored when the earlier decisions were taken.
      const before = (state?.worths ?? []).filter(w => w.worth > 0n).map(w => ({ eventId: w.eventId, minor: w.worth.toString(), date: w.date }))
      const paid = before.reduce((t, p) => t + integer(p.minor), 0n) + net
      const difference = input.difference ?? null
      requireThat([null, 'final', 'partial'].includes(difference), 'OCCURRENCE_INVALID')
      if (paid !== obligation) requireThat(difference !== null, 'OCCURRENCE_AMOUNT_DIFFERS')
      if (difference === 'partial') requireThat(paid < obligation, 'OCCURRENCE_INVALID')
      claims.set('occurrence-event|' + eventId, key)
      const list = [...before, { eventId, minor: net.toString(), date: event.date }]
      const paidOn = list.reduce((d, p) => p.date > d ? p.date : d, list[0].date)
      claim = { state: difference === 'partial' ? 'partial' : input.decision === 'confirm' ? 'confirmed' : 'linked', eventId, minor: paid.toString(),
        expected: obligation.toString(), difference: paid === obligation ? 'none' : difference, payments: list, paidOn, contract: 'd77', ...rule }
    }
  }
  claims.set('occurrence|' + key, claim)
}
// Decisions recorded before D77 replay exactly as they were planned then (books of earlier QA builds).
async function legacyDecision(input, reader, eventFor, claims, today, key) {
  let claim
  if (input.decision === 'skip') claim = { state: 'skipped' }
  else if (input.decision === 'postpone') {
    requireThat(DATE.test(input.date) && civil(input.date) && input.date >= today, 'OCCURRENCE_INVALID')
    claim = { state: 'postponed', date: input.date }
  } else {
    requireThat(['confirm', 'link'].includes(input.decision), 'OCCURRENCE_INVALID')
    const eventId = identifier(input.eventId)
    const event = eventFor ? await eventFor(eventId) : await reader.getEvent(eventId)
    requireThat(event && !['reversal', 'refund', 'opening', 'reclassification'].includes(event.kind) && !await reader.getClaim('reversal', eventId), 'OCCURRENCE_INVALID')
    requireThat(!claims.has('occurrence-event|' + eventId) && !await reader.getClaim('occurrence-event', eventId), 'OCCURRENCE_ALREADY_DECIDED')
    claims.set('occurrence-event|' + eventId, key)
    claim = { state: input.decision === 'confirm' ? 'confirmed' : 'linked', eventId, minor: minor(input.minor, { positive: true }).toString() }
  }
  claims.set('occurrence|' + key, claim)
}
// The reader as seen after a planned aggregate (its claims, e.g. the card claim of a new card purchase).
function overlayFor(reader, aggregate) {
  const added = new Map((aggregate.claims ?? []).map(c => [c.type + '|' + c.key, c.value]))
  return { ...reader, getClaim: async (type, key) => added.has(type + '|' + key) ? added.get(type + '|' + key) : reader.getClaim(type, key) }
}
const claimRows = map => [...map].map(([k, value]) => { const i = k.indexOf('|'); return { type: k.slice(0, i), key: k.slice(i + 1), value } })
async function occurrence(meta, command, clock, reader, live) {
  // D77: a live decision carries contract «d77» and is validated semantically; one recorded before D77 replays as it was.
  const strict = command?.contract === 'd77'
  requireThat(strict || !live || reader.replaying, 'OCCURRENCE_CONTRACT_REQUIRED')
  // D68 (Structural Hardening § 3): a live decision carries the conditions the person confirmed.
  const bound = strict && live && !reader.replaying
  record(command, strict ? ['id', 'action', 'recurrenceId', 'due', 'decision', 'movement', 'eventId', 'date', 'minor', 'difference', 'contract', 'confirmed']
    : ['id', 'action', 'recurrenceId', 'due', 'decision', 'movement', 'eventId', 'date', 'minor'])
  const id = identifier(command.id)
  const claims = new Map()
  let aggregate = null
  const { id: _, action: __, movement, contract: ___, ...input } = command
  if (command.decision === 'confirm') {
    requireThat(movement && movement.type !== 'refund' && movement.type !== 'transfer' && movement.type !== 'settlement', 'OCCURRENCE_INVALID')
    // F-2 (PO, 16/12/2026): a due can be registered early only for a payment that really happened. The movement's date
    // is the actual payment date, never later than today; a future payment stays a forecast.
    requireThat(typeof movement.date === 'string' && movement.date <= clock.today, 'OCCURRENCE_FUTURE_PAYMENT')
    aggregate = await planPhase03(meta, { id, action: 'money.record', movement }, clock, { ...reader, p03: undefined }, live)
    const created = aggregate.events.find(e => e.id === id)
    await decideOccurrence({ ...input, eventId: id, minor: movement.minor }, strict ? overlayFor(reader, aggregate) : reader, async eventId => aggregate.events.find(e => e.id === eventId), claims, clock.today, strict, bound)
    void created
  } else {
    requireThat(movement === undefined, 'OCCURRENCE_INVALID')
    await decideOccurrence(input, reader, null, claims, clock.today, strict, bound)
  }
  return finish(meta, command, clock, aggregate, { claims: claimRows(claims), changes: aggregate?.changes ?? [],
    capabilities: ['m3-radar', ...(strict ? ['d77-association'] : []), ...(aggregate?.capabilities ?? [])] })
}

// ---- M4 · C3 atomic import ----
// ONE command, ONE transaction, ONE audit entry for the whole confirmed file: every row is planned by the same rules
// as a single command (money.record / occurrence decision / link) on an overlay of the rows before it, so the
// batch is all or nothing. Identity: the command id (= batch id); a resend returns the stored receipt. A row's
// source key (claim import-source) makes a second import of the same line a certain or possible duplicate.
export const IMPORT_LIMIT = 1000
function overlayReader(reader) {
  const events = new Map(), balances = new Map(), claims = new Map(), extras = new Map()
  return { events, balances, claims, extras, reader: { ...reader,
    getEvent: async id => events.get(id) ?? reader.getEvent(id),
    getBalances: async ids => { const base = await reader.getBalances(ids); for (const id of ids) if (balances.has(id)) base.set(id, balances.get(id)); return base },
    getClaim: async (type, key) => claims.has(type + '|' + key) ? claims.get(type + '|' + key) : reader.getClaim(type, key),
    listEvents: async () => [...await reader.listEvents(), ...events.values()],
    getExtra: async (store, id) => extras.get(store + '|' + id) ?? reader.getExtra(store, id),
    listExtra: async store => { const base = await reader.listExtra(store); const over = [...extras].filter(([k]) => k.startsWith(store + '|')).map(([, v]) => v)
      return [...base.filter(row => !extras.has(store + '|' + row.id)), ...over.filter(row => !base.some(b => b.id === row.id))] }
  } }
}
function absorb(overlay, change) {
  for (const e of change.events) overlay.events.set(e.id, e)
  for (const [k, v] of change.balances) overlay.balances.set(k, v)
  for (const c of change.claims) overlay.claims.set(c.type + '|' + c.key, c.value)
  for (const { store, row } of change.changes ?? []) overlay.extras.set(store + '|' + row.id, row)
}
async function importBatch(meta, command, clock, base, live) {
  // D77: a live import carries contract «d77»: links and dues are validated on the recorded movements.
  const strict = command?.contract === 'd77'
  requireThat(strict || !live || base.replaying, 'IMPORT_CONTRACT_REQUIRED')
  record(command, strict ? ['id', 'action', 'batch', 'rows', 'contract'] : ['id', 'action', 'batch', 'rows'])
  const id = identifier(command.id)
  requireThat(id.length <= 60, 'INVALID_ID')
  const batch = command.batch
  record(batch, ['target', 'profileId', 'label', 'namespace', 'counts'])
  record(batch.target, ['accountId', 'cardId'])
  const target = batch.target.accountId ?? batch.target.cardId
  requireThat(target && (batch.target.accountId === undefined) !== (batch.target.cardId === undefined), 'IMPORT_INVALID')
  if (batch.target.accountId) requireThat((await base.getAccounts([identifier(target)])).get(target)?.monetary, 'IMPORT_INVALID')
  else requireThat(await base.getExtra('cardInstruments', identifier(target)), 'IMPORT_INVALID')
  safeText(batch.label, true)
  const namespace = identifier(batch.namespace)
  record(batch.counts, ['rows', 'duplicates', 'errors', 'skipped'])
  for (const v of Object.values(batch.counts)) requireThat(Number.isSafeInteger(v) && v >= 0, 'IMPORT_INVALID')
  requireThat(Array.isArray(command.rows) && command.rows.length >= 1, 'IMPORT_INVALID')
  requireThat(command.rows.length <= IMPORT_LIMIT, 'IMPORT_TOO_LARGE')
  const overlay = overlayReader(base)
  const reader = overlay.reader
  let m = meta
  const created = [], linked = [], sources = [], replaced = [], refs = new Set(), capabilities = new Set(['c3-import'])
  for (const row of command.rows) {
    record(row, strict ? ['ref', 'op', 'movement', 'eventId', 'source', 'occurrence', 'replaces', 'expect'] : ['ref', 'op', 'movement', 'eventId', 'source', 'occurrence', 'replaces'])
    requireThat(Number.isSafeInteger(row.ref) && row.ref >= 0 && !refs.has(row.ref), 'IMPORT_INVALID')
    refs.add(row.ref)
    record(row.source, ['key'])
    requireThat(typeof row.source.key === 'string' && /^(id|row):[a-f0-9]{8,64}$/.test(row.source.key), 'IMPORT_INVALID')
    const sourceKey = namespace + ':' + target + ':' + row.source.key
    requireThat((await reader.getClaim('import-source', sourceKey))?.state !== 'active', 'IMPORT_DUPLICATE_SOURCE')
    let eventId
    if (row.op === 'create') {
      eventId = identifier(id + '.' + row.ref)
      // Own transfer whose other side is already recorded as an ordinary movement (e.g. imported as income on the
      // other account): the transfer REPLACES it — the mirror is reversed (traceable correction) in the same batch —
      // so neither account nor income/expenses count the money twice. Undo re-posts the mirror unchanged.
      if (row.replaces !== undefined) {
        requireThat(row.movement?.type === 'transfer', 'IMPORT_INVALID')
        const mirrorId = identifier(row.replaces)
        const mirror = await reader.getEvent(mirrorId)
        const amount = minor(row.movement.minor, { positive: true })
        const other = row.movement.accountId === target ? row.movement.to : row.movement.accountId
        requireThat(mirror && ['income', 'expense'].includes(mirror.kind) && !await reader.getClaim('reversal', mirrorId) &&
          !await reader.getClaim('card-event', mirrorId) && Object.keys(await reader.getClaim('refund-total', mirrorId) ?? {}).length === 0 &&
          (await reader.getClaim('import-link', mirrorId))?.state !== 'active' && !replaced.includes(mirrorId) &&
          mirror.postings.some(line => line.accountId === other && integer(line.minor) === (row.movement.accountId === target ? amount : -amount)) &&
          (!meta.closed.at(-1) || mirror.date.slice(0, 7) > meta.closed.at(-1)) &&
          !(await reader.listExtra('reconciliations')).some(r => r.eventId === mirrorId), 'IMPORT_TRANSFER_MIRROR_INVALID')
        const fix = await planCommand(m, { id: identifier(eventId + '.r'), action: 'correct', originalId: mirrorId, reversalId: identifier(eventId + '.r'),
          date: clock.today, replacement: null, reason: 'Sostituito da giroconto importato' }, clock, reader)
        absorb(overlay, fix)
        m = { ...fix.next, entries: meta.entries }
        replaced.push(mirrorId)
      }
      const change = await planPhase03(m, { id: eventId, action: 'money.record', movement: row.movement }, clock, { ...reader, p03: undefined }, live)
      for (const c of change.capabilities ?? []) capabilities.add(c)
      // Card purchases and payments follow the card target; account movements the account target (no stray rows).
      const touches = change.events[0].postings.some(line => line.accountId === target) ||
        (batch.target.cardId && (row.movement.cardId === batch.target.cardId))
      requireThat(touches, 'IMPORT_TARGET_MISMATCH')
      absorb(overlay, change)
      m = { ...change.next, entries: meta.entries }
      created.push(eventId)
    } else {
      requireThat(row.op === 'link' && row.movement === undefined, 'IMPORT_INVALID')
      eventId = identifier(row.eventId)
      const event = await reader.getEvent(eventId)
      requireThat(event && !await reader.getClaim('reversal', eventId) && (await reader.getClaim('import-link', eventId))?.state !== 'active', 'IMPORT_LINK_INVALID')
      if (strict) {
        // The statement line and the recorded movement must be the same money: the same signed amount on the target
        // account (or card) and dates at most 7 days apart. Never trusted from the interface alone.
        record(row.expect, ['minor', 'date'])
        const signed = integer(row.expect.minor)
        requireThat(DATE.test(row.expect.date) && Math.abs(Date.parse(row.expect.date) - Date.parse(event.date)) <= 7 * 86400000, 'IMPORT_LINK_MISMATCH')
        const onTarget = batch.target.cardId ? ((await reader.getClaim('card-event', eventId))?.cardId === batch.target.cardId ? -(await paidAmount(reader, event, 'out')).gross : null)
          : event.postings.filter(line => line.accountId === target).reduce((t, line) => t + integer(line.minor), 0n)
        requireThat(onTarget !== null && onTarget === signed, 'IMPORT_LINK_MISMATCH')
      }
      overlay.claims.set('import-link|' + eventId, { state: 'active', batch: id, ref: row.ref })
      linked.push(eventId)
    }
    if (row.occurrence !== undefined) {
      record(row.occurrence, strict ? ['recurrenceId', 'due', 'difference', 'confirmed'] : ['recurrenceId', 'due'])
      const amount = (await reader.getEvent(eventId)).postings.reduce((sum, line) => integer(line.minor) > 0n ? sum + integer(line.minor) : sum, 0n)
      const decisions = new Map()
      for (const [k, v] of overlay.claims) if (k.startsWith('occurrence')) decisions.set(k, v)
      await decideOccurrence({ ...row.occurrence, decision: row.op === 'create' ? 'confirm' : 'link', eventId, minor: amount.toString() }, reader, null, decisions, clock.today, strict, strict && live && !base.replaying)
      if (strict) capabilities.add('d77-association')
      for (const [k, v] of decisions) overlay.claims.set(k, v)
      capabilities.add('m3-radar')
    }
    overlay.claims.set('import-source|' + sourceKey, { state: 'active', batch: id, ref: row.ref, eventId })
    sources.push(sourceKey)
  }
  const events = [...overlay.events.values()].map(e => ({ ...e, commandId: id }))
  const record_ = { id: 'import:' + id, kind: 'import', key: id, target, version: 1, state: 'active', commandId: id, updatedAt: clock.timestamp,
    value: { date: clock.today, target: batch.target, profileId: batch.profileId, label: batch.label, namespace, created, linked, sources, ...(replaced.length ? { replaced } : {}),
      counts: { ...batch.counts, created: created.length, linked: linked.length } } }
  const next = { ...m, entries: meta.entries + 1 }
  requireThat(next.entries <= MAX_COMMANDS, 'JOURNAL_LIMIT')
  return { next, events, account: null, balances: overlay.balances, claims: claimRows(overlay.claims),
    changes: [...overlay.extras].map(([k, row]) => ({ store: k.slice(0, k.indexOf('|')), row })).concat([{ store: 'records', row: record_ }]),
    capabilities: CAPABILITIES_ORDER.filter(c => capabilities.has(c)),
    audit: { sequence: next.entries, command, clock, result: { id, created: created.length, linked: linked.length, eventIds: created, throughSequence: next.events } } }
}
const CAPABILITIES_ORDER = ['c1-metadata', 'c2-split', 'd65-refund-reversal', 'd71-period-adjustment', 'd72-reclassification', 'm3-radar', 'c3-import', 'm5-intelligence', 'd76-coverage', 'd77-association', 'd83-protection']

// Controlled undo of an import: every created movement reversed today (append-only, traceable), every association
// and source released, confirmed occurrences reopened — all in one command, or nothing (refunds, reconciliations,
// later reversals or a closed period block it with the reason).
async function importUndo(meta, command, clock, base) {
  record(command, ['id', 'action', 'batchId', 'reason'])
  const id = identifier(command.id)
  const reason = safeText(command.reason, true)
  const row = await base.getExtra('records', 'import:' + identifier(command.batchId))
  requireThat(row?.state === 'active', 'IMPORT_NOT_FOUND')
  const last = meta.closed.at(-1)
  const overlay = overlayReader(base)
  const reader = overlay.reader
  let m = meta
  for (const [i, eventId] of [...row.value.created].reverse().entries()) {
    const event = await reader.getEvent(eventId)
    requireThat(!last || event.date.slice(0, 7) > last, 'IMPORT_UNDO_BLOCKED')
    const reconciled = (await reader.listExtra('reconciliations')).some(r => r.eventId === eventId)
    requireThat(!reconciled, 'IMPORT_UNDO_BLOCKED')
    const change = await planCommand(m, { id: identifier(id + '.' + i), action: 'correct', originalId: eventId, reversalId: identifier(id + '.' + i),
      date: clock.today, replacement: null, reason }, clock, reader)
    absorb(overlay, change)
    m = { ...change.next, entries: meta.entries }
  }
  // Movements replaced by an imported transfer come back exactly as they were (a new event with the same date,
  // description and postings; the earlier reversal stays in the history).
  for (const [i, mirrorId] of (row.value.replaced ?? []).entries()) {
    const mirror = await reader.getEvent(mirrorId)
    requireThat(mirror && (!last || mirror.date.slice(0, 7) > last), 'IMPORT_UNDO_BLOCKED')
    const restoreId = identifier(id + '.m' + i)
    const change = await planCommand(m, { id: restoreId, action: 'post', event: { id: restoreId, kind: mirror.kind, date: mirror.date,
      ...(mirror.reason ? { reason: mirror.reason } : {}), postings: mirror.postings.map(line => ({ accountId: line.accountId, minor: line.minor })) } }, clock, reader)
    absorb(overlay, change)
    m = { ...change.next, entries: meta.entries }
  }
  for (const eventId of row.value.linked) overlay.claims.set('import-link|' + eventId, { state: 'released', batch: row.key })
  for (const eventId of [...row.value.created, ...row.value.linked]) {
    const occ = await reader.getClaim('occurrence-event', eventId)
    if (occ) { overlay.claims.set('occurrence|' + occ, { state: 'reopened' }); overlay.claims.set('occurrence-event|' + eventId, null) }
  }
  for (const key of row.value.sources) overlay.claims.set('import-source|' + key, { ...await reader.getClaim('import-source', key), state: 'undone' })
  const events = [...overlay.events.values()].map(e => ({ ...e, commandId: id }))
  const next = { ...m, entries: meta.entries + 1 }
  return { next, events, account: null, balances: overlay.balances, claims: claimRows(overlay.claims),
    changes: [{ store: 'records', row: { ...row, version: row.version + 1, state: 'undone', commandId: id, updatedAt: clock.timestamp } }],
    capabilities: ['c3-import'], audit: { sequence: next.entries, command, clock, result: { id, reversed: row.value.created.length } } }
}
