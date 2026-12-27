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
// Phase 07 M1 (D142–D143): a dataset 3 book (Ledger Archive 2) is passed with its declared `capabilities` and the
// `registry` of the reading build; datasets 1 and 2 keep exactly the checks of archive format 1.
export function verifyLedger({ meta, accounts, events, audit, claims, extras, datasetVersion = null, capabilities = null }, { registry = null, archive2 = false } = {}) {
  const p03 = datasetVersion === 3
  if (p03) verifyCapabilities(capabilities, registry, audit)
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

  // Dataset 3: refunds, their reversals (D65) and reclassifications (D72) as one sequential state (phase03Claims).
  const effects = p03 ? categoryEffects(events, byAccount, byEvent, audit) : null
  if (p03) verifyRecords(rowsOf('records'), audit, capabilities)
  verifySemantics({ meta, byAccount, byEvent, events, audit, claims, contracts, cards, holds: rowsOf('holds'),
    reconciliations: rowsOf('reconciliations'), balances, effects, p03 })
  verifyClaims({ byAccount, events, audit, claims, contracts, cards, holds: rowsOf('holds'), reconciliations: rowsOf('reconciliations'), balances,
    effects, capabilities: p03 ? capabilities : null, byEvent, archive2 })
  return { balances, rows, totals: totals(accounts, balances, new Set([...contracts.values()].map(c => c.liability).filter(Boolean))) }
}

// Semantic coherence (D19): identities, audit trail, and the claims that later commands rely on.
// These rules describe what the journal MEANS, not how a command was validated, so they are stable across planners.
function verifySemantics({ byAccount, byEvent, events, audit, claims, contracts, cards, holds, reconciliations, balances, effects, p03 = false }) {
  // Audit ↔ journal identity: every event belongs to exactly one command and is listed in that command's result.
  const byCommand = new Map()
  for (const event of events) byCommand.set(event.commandId, [...(byCommand.get(event.commandId) ?? []), event])
  let lastSequence = 0
  for (const entry of audit) {
    const own = byCommand.get(entry.command.id) ?? []
    const listed = entry.result?.eventIds ?? []
    // Dataset 3: aggregate commands (import, import undo, radar decisions) write many events and name only a count, or
    // name the movements they create but not the reversals of the rows they replace: what they name must be theirs.
    if (p03) { const ownIds = new Set(own.map(e => e.id)); check(listed.every(id => ownIds.has(id)), 'KERNEL_AUDIT', 'events of command ' + entry.command.id) }
    else check(canonicalList(own.map(e => e.id)) === canonicalList(listed), 'KERNEL_AUDIT', 'events of command ' + entry.command.id)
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
  // (Dataset 3: checked by categoryEffects, which also knows D65 and D72.)
  const refunded = new Map()
  for (const event of effects ? [] : events.filter(e => e.kind === 'refund')) {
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
function verifyClaims({ byAccount, events, audit, claims, contracts, cards, holds, reconciliations, balances, effects = null, capabilities = null, byEvent, archive2 = false }) {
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
    if (event.kind === 'refund' && !effects) refunds.set(event.originalId, refundTotals(refunds.get(event.originalId), event, byAccount))
  }
  for (const [originalId, totals] of effects?.refunds ?? refunds) want('refund-total', originalId, totals)
  if (effects) for (const [originalId, value] of effects.reclassifications) want('reclassification', originalId, value)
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
  // Dataset 3: claims whose value only the planner of their capability can derive. The kernel requires the owning
  // capability, a known shape and existing references; the exact value is proven at restore by replay parity (D142).
  // A card-event records the card, contract and funding account AT the time of the movement: later projections can differ
  // (a contract's funding account changes), so with archive 2 the kernel checks its key and references, and replay parity
  // proves its value. Dataset 3 aggregates (import, radar payments) write card events for their own sub-movements.
  const commandIds = new Set(audit.map(entry => entry.command.id))
  const cardEventOk = (claim, where) => {
    const v = claim.value
    check(v && typeof v === 'object' && contracts.has(v.contractId) && byAccount.get(v.funding)?.monetary &&
      (v.cardId === undefined || cards.has(v.cardId)) && (v.holdId === undefined || v.holdId === null || holds.some(h => h.id === v.holdId)) &&
      (byEvent.has(claim.key) || commandIds.has(claim.key)), 'KERNEL_CLAIM', where + ' ' + claim.key)
  }
  const derivedCardEvent = claim => claim.type === 'card-event' && expected.has(JSON.stringify([claim.type, claim.key]))
  const isOwned = claim => capabilities !== null && (Object.hasOwn(OWNED_CLAIMS, claim.type) || (claim.type === 'card-event' && !derivedCardEvent(claim)))
  const owned = claims.filter(isOwned)
  const seen = new Set()
  for (const claim of owned) {
    const id = JSON.stringify([claim.type, claim.key])
    check(!seen.has(id), 'KERNEL_CLAIM', 'duplicate ' + id)
    seen.add(id)
    check(typeof claim.key === 'string' && claim.key.length > 0 && claim.value !== undefined && claim.value !== null, 'KERNEL_CLAIM', 'shape of ' + id)
    if (claim.type === 'card-event') { cardEventOk(claim, 'aggregate card event'); continue }
    check(OWNED_CLAIMS[claim.type].owners.some(name => capabilities.includes(name)), 'KERNEL_CAPABILITY', 'claim ' + id + ' without its capability')
    OWNED_CLAIMS[claim.type].check?.(claim, { byEvent, audit })
  }
  if (claims.length !== expected.size + owned.length) {
    const present = new Set(claims.map(claim => JSON.stringify([claim.type, claim.key])))
    const extra = claims.filter(claim => !isOwned(claim)).map(claim => JSON.stringify([claim.type, claim.key])).filter(id => !expected.has(id))
    const missing = [...expected.keys()].filter(id => !present.has(id))
    fail('KERNEL_CLAIM', `count ${claims.length} instead of ${expected.size + owned.length}; unexpected ${extra.slice(0, 3).join(' ')}; missing ${missing.slice(0, 3).join(' ')}`)
  }
  for (const claim of claims) {
    if (isOwned(claim)) continue
    const id = JSON.stringify([claim.type, claim.key])
    check(expected.has(id), 'KERNEL_CLAIM', 'unexpected ' + id)
    if (archive2 && claim.type === 'card-event') { cardEventOk(claim, 'card event'); continue }
    check(JSON.stringify(sorted(claim.value)) === JSON.stringify(sorted(expected.get(id))), 'KERNEL_CLAIM', 'value of ' + id)
  }
}

// ---- Phase 07 M1 · dataset 3 (Ledger Archive 2) ----
const eventRef = where => (claim, { byEvent }) => check(byEvent.has(claim.key), 'KERNEL_REFERENCE', where + ' ' + claim.key)
// Capability rules (D143). The kernel ships the rules of the capabilities every Phase 03+ build knows (D36, Phase 03);
// later phases register theirs (engine/compat/rules-p04.js, -p05.js, -p06.js) from the composition root of the build
// that has them, so that a build never carries the code of a phase it does not include (D64, D89, D120). A capability
// with no registered rule is refused (KERNEL_CAPABILITY_UNKNOWN): fail-safe.
// OWNED_CLAIMS: claim types whose value is planner state; `owners`: the capabilities that write them.
export const OWNED_CLAIMS = {
  occurrence: { owners: ['m3-radar', 'c3-import'] },
  'occurrence-event': { owners: ['m3-radar', 'c3-import'], check: eventRef('occurrence-event') },
  'import-source': { owners: ['c3-import'] },
  'import-link': { owners: ['c3-import', 'm3-radar'], check: eventRef('import-link') },
  'historical-adjustment': { owners: ['d71-period-adjustment', 'd72-reclassification', 'c2-split', 'd65-refund-reversal'], check: eventRef('historical-adjustment') },
  replacement: { owners: ['c1-metadata', 'c2-split'], check: eventRef('replacement') }
}
// RECORD_OWNERS: records (store `records`) by `kind` → the capabilities that write them. A record nobody declared cannot be in the book.
export const RECORD_OWNERS = {
  movement: ['c1-metadata'], merchant: ['c1-metadata'], correction: ['c1-metadata', 'c2-split'],
  recurrence: ['m3-radar'], 'recurrence-version': ['m3-radar'], dismissal: ['m3-radar'],
  rule: ['c3-import'], profile: ['c3-import'], import: ['c3-import'],
  category: ['m5-intelligence'], structure: ['m5-intelligence'], coverage: ['d76-coverage'], protection: ['d83-protection']
}
const RECORD_PATTERNS = []
const recordOwners = kind => RECORD_OWNERS[kind] ?? RECORD_PATTERNS.find(([pattern]) => pattern.test(kind))?.[1] ?? null
export const CAPABILITY_RULES = {
  'd36-plans': 'plan markers: size 1–16, reconciliation commands only, never nested (audit check)',
  'c1-metadata': 'movement, merchant and correction records owned; replacement claims point at journal events',
  'c2-split': 'split corrections: replacement claims and reclassification parts never below the refunded amount',
  'd65-refund-reversal': 'refund-total = refunds − reversed refunds, per category, never negative (categoryEffects)',
  'd71-period-adjustment': 'historical-adjustment claims point at journal events',
  'd72-reclassification': 'effective parts = original + reclassifications − reversed ones, never below refunds (categoryEffects)',
  'm3-radar': 'recurrence records owned; occurrence-event and import-link claims point at journal events',
  'c3-import': 'import, rule and profile records owned; import-link claims point at journal events',
  'm5-intelligence': 'category and structure records owned',
  'd76-coverage': 'coverage records owned',
  'd77-association': 'associations are radar records (m3-radar) and are replayed by the D83 guard',
  'd83-protection': 'protection record owned, one per book (protection:book)'
}
// Append-only registration: a rule, an owner or a record kind once registered keeps its meaning (same text again is a no-op).
export function registerCapabilityRules({ rules = {}, records = {}, recordPatterns = [], claims = {} }) {
  for (const [name, text] of Object.entries(rules)) {
    requireThat(!Object.hasOwn(CAPABILITY_RULES, name) || CAPABILITY_RULES[name] === text, 'KERNEL_RULE_CONFLICT')
    CAPABILITY_RULES[name] = text
  }
  for (const [kind, owners] of Object.entries(records)) RECORD_OWNERS[kind] = [...new Set([...(RECORD_OWNERS[kind] ?? []), ...owners])]
  for (const [source, owners] of recordPatterns) if (!RECORD_PATTERNS.some(([p]) => p.source === source)) RECORD_PATTERNS.push([new RegExp(source), owners])
  for (const [type, { owners, check: rule }] of Object.entries(claims)) {
    const current = OWNED_CLAIMS[type]
    OWNED_CLAIMS[type] = { owners: [...new Set([...(current?.owners ?? []), ...owners])], ...(current?.check || rule ? { check: current?.check ?? rule } : {}) }
  }
}
export const recordPatterns = () => RECORD_PATTERNS.map(([pattern, owners]) => [pattern.source, owners])
export const eventReference = eventRef

function verifyCapabilities(capabilities, registry, audit) {
  check(Array.isArray(registry) && Array.isArray(capabilities) && capabilities.length > 0, 'KERNEL_CAPABILITY', 'dataset 3 without capabilities')
  for (const name of capabilities) {
    check(typeof name === 'string', 'KERNEL_CAPABILITY', 'name')
    check(registry.includes(name), 'BACKUP_FROM_NEWER_RELEASE', name)
    check(Object.hasOwn(CAPABILITY_RULES, name), 'KERNEL_CAPABILITY_UNKNOWN', name)
  }
  const ordered = registry.filter(name => capabilities.includes(name))
  check(ordered.length === capabilities.length && ordered.every((name, i) => capabilities[i] === name), 'KERNEL_CAPABILITY', 'order or duplicates')
  check(capabilities.some(name => name !== 'd36-plans'), 'KERNEL_CAPABILITY', 'dataset 3 needs a Phase 03 capability')
  check(capabilities.includes('d36-plans') === audit.some(entry => entry.plan !== undefined), 'KERNEL_CAPABILITY', 'd36-plans and plan markers')
}

// Records: id = kind:key, written by a command of the book at that command's time, owned by a declared capability.
function verifyRecords(records, audit, capabilities) {
  const commands = new Map(audit.map(entry => [entry.command.id, entry]))
  const ids = new Set()
  for (const row of records) {
    check(row && typeof row.id === 'string' && typeof row.kind === 'string' && typeof row.key === 'string', 'KERNEL_RECORD', 'shape')
    check(row.id === row.kind + ':' + row.key && row.id.length <= 300, 'KERNEL_RECORD', 'id ' + row.id)
    check(!ids.has(row.id), 'KERNEL_DUPLICATE', 'record ' + row.id)
    ids.add(row.id)
    const owners = recordOwners(row.kind)
    check(owners !== null, 'KERNEL_RECORD', 'unknown kind ' + row.kind)
    check(owners.some(name => capabilities.includes(name)), 'KERNEL_CAPABILITY', 'record ' + row.id + ' without its capability')
    check(Number.isSafeInteger(row.version) && row.version >= 1, 'KERNEL_RECORD', 'version ' + row.id)
    const writer = commands.get(row.commandId)
    check(writer, 'KERNEL_REFERENCE', 'record command ' + row.id)
    check(row.updatedAt === undefined || row.updatedAt === writer.clock.timestamp, 'KERNEL_RECORD', 'time ' + row.id)
  }
  check(!ids.has('protection:book') || capabilities.includes('d83-protection'), 'KERNEL_CAPABILITY', 'protection')
}

// Sequential category state of dataset 3, as phase03Claims and the refund rule keep it at every prefix:
//   refund R of O: refunded(O, c) += −R(c) ≤ capacity(O, c); capacity = effective part if O was reclassified, else O's lines;
//   reclassification E of O: effective(O) += E (version + 1), every part ≥ refunded;
//   reversal (command correct) of a reclassification: effective −= E (version + 1); of a refund: refunded −= R, ≥ 0.
function categoryEffects(events, byAccount, byEvent, audit) {
  const actionOf = new Map(audit.map(entry => [entry.command.id, entry.command.action]))
  const refunds = new Map(), reclassifications = new Map(), reversedAt = new Map()
  for (const e of events) if (e.kind === 'reversal') reversedAt.set(e.originalId, e.sequence)
  const expenseLines = lines => lines.filter(line => byAccount.get(line.accountId)?.class === 'expense')
  const initial = original => {
    const parts = []
    for (const line of original.postings) if (byAccount.get(line.accountId)?.class === 'expense' && integer(line.minor) > 0n) {
      const found = parts.find(part => part.categoryId === line.accountId)
      if (found) found.minor = (integer(found.minor) + integer(line.minor)).toString()
      else parts.push({ categoryId: line.accountId, minor: line.minor })
    }
    return { version: 0, effective: parts }
  }
  const originalOk = (original, at, what) => check(original && ['expense', 'cardPurchase'].includes(original.kind) &&
    !((reversedAt.get(original.id) ?? Infinity) < at), 'KERNEL_SEMANTIC', what)
  const apply = (original, lines, sign, at) => {
    originalOk(original, at, 'reclassification of ' + original?.id)
    const state = reclassifications.get(original.id) ?? initial(original)
    const parts = state.effective.map(part => ({ ...part }))
    for (const line of lines) {
      const delta = sign * integer(line.minor)
      const part = parts.find(item => item.categoryId === line.accountId)
      if (part) part.minor = (integer(part.minor) + delta).toString()
      else parts.push({ categoryId: line.accountId, minor: delta.toString() })
    }
    const refunded = refunds.get(original.id) ?? {}
    for (const part of parts) check(integer(part.minor) >= integer(refunded[part.categoryId] ?? '0'), 'KERNEL_SEMANTIC', 'reclassification below refunds ' + original.id)
    reclassifications.set(original.id, { version: state.version + 1, effective: parts.filter(part => integer(part.minor) !== 0n) })
  }
  for (const event of events) {
    if (event.kind === 'refund') {
      const original = byEvent.get(event.originalId)
      originalOk(original, event.sequence, 'refund ' + event.id)
      check(original.date <= event.date, 'KERNEL_SEMANTIC', 'refund before original ' + event.id)
      const totals = { ...(refunds.get(original.id) ?? {}) }
      const effective = reclassifications.get(original.id)?.effective
      for (const line of expenseLines(event.postings)) {
        const capacity = effective ? integer(effective.find(part => part.categoryId === line.accountId)?.minor ?? '0')
          : original.postings.reduce((sum, item) => item.accountId === line.accountId ? sum + integer(item.minor) : sum, 0n)
        const total = integer(totals[line.accountId] ?? '0') - integer(line.minor)
        check(total <= capacity, 'KERNEL_SEMANTIC', 'refund above original ' + event.id)
        totals[line.accountId] = total.toString()
      }
      refunds.set(original.id, totals)
    } else if (event.kind === 'reclassification') {
      apply(byEvent.get(event.originalId), event.postings, 1n, event.sequence)
    } else if (event.kind === 'reversal') {
      const reversed = byEvent.get(event.originalId)
      if (reversed.kind === 'reclassification') apply(byEvent.get(reversed.originalId), reversed.postings, -1n, event.sequence)
      else if (reversed.kind === 'refund') {
        const totals = { ...(refunds.get(reversed.originalId) ?? {}) }
        for (const line of expenseLines(reversed.postings)) {
          const next = integer(totals[line.accountId] ?? '0') + integer(line.minor)
          check(next >= 0n, 'KERNEL_SEMANTIC', 'refund reversal ' + event.id)
          if (next === 0n) delete totals[line.accountId]
          else totals[line.accountId] = next.toString()
        }
        refunds.set(reversed.originalId, totals)
      }
    }
  }
  return { refunds, reclassifications }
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
