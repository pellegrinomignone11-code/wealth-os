import { validateState } from '../../js/validate/validate.js'
import { KEY_V1, MANAGED_KEYS } from '../../js/persist/keys.js'
import { SESSION_KEY } from '../../js/persist/session.js'
import { MONEY_FIELDS } from '../../js/schema/fields.js'
import { civilDate } from '../domain/calendar.js'
import { identifier, note, record } from '../domain/ledger.js'
import { bounded, integer, requireThat } from '../domain/money.js'
import { canonical, copyJSON, sha256 } from './canonical.js'
import { validateClock } from './journal.js'
import { compileSnapshot, emptySnapshot } from './snapshot.js'

const SOURCES = Object.freeze([SESSION_KEY, ...MANAGED_KEYS])
const BUCKETS = Object.freeze({
  cash: ['asset', true], invest: ['asset', false], house: ['asset', false],
  mortgage: ['liability', false], loan: ['liability', false]
})
const FUNDS = ['emergency', 'carFund']
const OPENING_EQUITY = 'opening-equity'

export function legacyReader(storage) {
  return () => SOURCES.map(key => [key, storage.getItem(key)])
}

function parse(raw, name) {
  try { return JSON.parse(raw) }
  catch { throw Object.assign(new Error('Invalid V4.2 source: ' + name), { code: 'LEGACY_CORRUPT' }) }
}

export async function inspectV42(input, digest = sha256) {
  const source = copyJSON(input)
  requireThat(Array.isArray(source) && source.length === SOURCES.length && source.every((entry, index) =>
    Array.isArray(entry) && entry.length === 2 && entry[0] === SOURCES[index] &&
    (entry[1] === null || typeof entry[1] === 'string')), 'INVALID_LEGACY_SOURCE')
  const sources = new Map(source)
  const rawEnvelope = sources.get(SESSION_KEY)
  let origin = KEY_V1
  let stateRaw = sources.get(KEY_V1)
  let knownLegacyFingerprint
  let copies = 0
  if (rawEnvelope !== null) {
    origin = SESSION_KEY
    const envelope = parse(rawEnvelope, SESSION_KEY)
    requireThat(envelope?.version === 1 && typeof envelope.revision === 'string' &&
      (envelope.state === null || typeof envelope.state === 'string') &&
      Array.isArray(envelope.safety) && envelope.safety.every(row => typeof row?.raw === 'string') &&
      (envelope.reset === null || (typeof envelope.reset?.raw === 'string' && typeof envelope.reset?.revision === 'string')),
    'LEGACY_CORRUPT')
    requireThat(envelope.state !== null, 'LEGACY_TOMBSTONE')
    stateRaw = envelope.state
    knownLegacyFingerprint = envelope.legacyDigest
    copies = envelope.safety.length + Number(envelope.reset !== null)
  }
  requireThat(stateRaw !== null, 'LEGACY_NO_V42_SNAPSHOT')
  const state = parse(stateRaw, origin)
  let validation
  try { validation = validateState(state) }
  catch { requireThat(false, 'LEGACY_CORRUPT') }
  requireThat(validation.ok, 'LEGACY_CORRUPT', validation.errors.join(', '))
  // Check all stored monetary parameters and actual historical amounts before conversion.
  for (const field of MONEY_FIELDS) bounded(BigInt(state[field]))
  for (const row of state.transactions) bounded(BigInt(row.amountCents))
  for (const row of state.history) bounded(BigInt(row.netCents))
  for (const row of state.customGoals) { bounded(BigInt(row.targetCents)); bounded(BigInt(row.valueCents)) }
  for (const limit of Object.values(state.categoryLimits)) bounded(BigInt(limit))
  for (const row of state.signature.reports) {
    for (const field of ['netCents', 'cashCents', 'incCents', 'outCents']) bounded(BigInt(row[field]))
  }
  requireThat(BigInt(state.emergency) + BigInt(state.carFund) <= BigInt(state.cash), 'LEGACY_FUNDS_UNCOVERED')
  const warnings = []
  const historicalKeys = source.slice(1).filter(([, raw]) => raw !== null).map(([key]) => key)
  if (rawEnvelope !== null && historicalKeys.length) {
    if (!knownLegacyFingerprint) warnings.push('legacy-copies-unverified')
    else if (knownLegacyFingerprint !== await digest(canonical(source.slice(1).map(([, raw]) => raw)))) warnings.push('legacy-diverged')
  }
  if (state.meta.migrationWarnings?.length) warnings.push('source-reports-migration-warnings')
  if (state.invest > 0) warnings.push('valuation-provisional')
  return {
    source, state, origin, fingerprint: await digest(canonical(source)), warnings, counts: {
      movements: state.transactions.length, history: state.history.length, goals: state.customGoals.length,
      journal: state.signature.journal.length, reports: state.signature.reports.length,
      embeddedRecovery: copies, historicalKeys: historicalKeys.length
    }
  }
}

function expectedTotals(state) {
  const { cash, invest, house, mortgage, loan, lease } = state
  const assets = bounded(BigInt(cash) + BigInt(invest) + BigInt(house))
  const liabilities = bounded(BigInt(mortgage) + BigInt(loan))
  return { cash: String(cash), invest: String(invest), house: String(house), mortgage: String(mortgage), loan: String(loan),
    leaseExcluded: String(lease), assets: String(assets), liabilities: String(liabilities), netWorth: String(bounded(assets - liabilities)) }
}

async function prepare(source, plan, digest) {
  const inspection = await inspectV42(source, digest)
  record(plan, ['bookId', 'timezone', 'openingDate', 'clock', 'accounts', 'coverage', 'acknowledgeWarnings'])
  identifier(plan.bookId)
  validateClock(plan.clock)
  civilDate(plan.openingDate)
  requireThat(plan.openingDate <= plan.clock.today, 'FUTURE_OPENING')
  requireThat(Array.isArray(plan.acknowledgeWarnings) && canonical([...new Set(plan.acknowledgeWarnings)].sort()) ===
    canonical([...inspection.warnings].sort()), 'LEGACY_WARNINGS_REQUIRE_ACK')
  requireThat(Array.isArray(plan.accounts) && plan.accounts.length <= 100 && Array.isArray(plan.coverage) &&
    plan.coverage.length <= 200, 'INVALID_MAPPING')
  const totals = new Map(Object.keys(BUCKETS).map(key => [key, 0n]))
  const ids = new Set([OPENING_EQUITY])
  const cashCapacity = new Map()
  for (const row of plan.accounts) {
    record(row, ['id', 'label', 'bucket', 'minor', 'provisional'])
    identifier(row.id)
    note(row.label, true)
    requireThat(!ids.has(row.id) && Object.hasOwn(BUCKETS, row.bucket) &&
      typeof row.provisional === 'boolean' && (row.bucket !== 'invest' || row.provisional), 'INVALID_MAPPING')
    const amount = integer(row.minor)
    requireThat(amount >= 0n, 'INVALID_MAPPING')
    totals.set(row.bucket, bounded(totals.get(row.bucket) + amount))
    if (row.bucket === 'cash') cashCapacity.set(row.id, amount)
    ids.add(row.id)
  }
  for (const [bucket, amount] of totals) requireThat(amount === BigInt(inspection.state[bucket]), 'PARITY_MISMATCH', bucket)
  const funds = new Map(FUNDS.map(key => [key, 0n]))
  const coverKeys = new Set()
  for (const row of plan.coverage) {
    record(row, ['fund', 'accountId', 'minor'])
    const key = canonical([row.fund, row.accountId])
    requireThat(funds.has(row.fund) && cashCapacity.has(row.accountId) && !coverKeys.has(key), 'INVALID_COVERAGE')
    const amount = integer(row.minor)
    const capacity = cashCapacity.get(row.accountId)
    requireThat(amount > 0n && amount <= capacity, 'LEGACY_FUNDS_UNCOVERED')
    cashCapacity.set(row.accountId, capacity - amount)
    funds.set(row.fund, bounded(funds.get(row.fund) + amount))
    coverKeys.add(key)
  }
  for (const [fund, amount] of funds) requireThat(amount === BigInt(inspection.state[fund]), 'COVERAGE_PARITY', fund)

  const snapshot = emptySnapshot(plan.bookId, plan.timezone)
  const before = expectedTotals(inspection.state)
  snapshot.archive = { type: 'v4.2', source: inspection.source, migrationKey: inspection.fingerprint, plan,
    before, counts: inspection.counts, warnings: inspection.warnings, transitionMonth: plan.openingDate.slice(0, 7) }
  const add = command => snapshot.log.push({ command, clock: plan.clock })
  add({ id: 'migrate-equity', action: 'account', account: { id: OPENING_EQUITY, label: 'Patrimonio iniziale',
    class: 'equity', monetary: false, currency: 'EUR', openingDate: plan.openingDate } })
  for (const [index, row] of plan.accounts.entries()) {
    const [accountClass, monetary] = BUCKETS[row.bucket]
    add({ id: 'migrate-account-' + index, action: 'account', account: { id: row.id, label: row.label,
      class: accountClass, monetary, currency: 'EUR', openingDate: plan.openingDate } })
    if (row.minor !== '0') {
      const amount = integer(row.minor) * (accountClass === 'liability' ? -1n : 1n)
      add({ id: 'migrate-post-' + index, action: 'post', event: { id: 'opening-' + index, kind: 'opening',
        date: plan.openingDate, reason: 'Fotografia V4.2 riconciliata',
        postings: [{ accountId: row.id, minor: String(amount) }, { accountId: OPENING_EQUITY, minor: String(-amount) }] } })
    }
  }
  const compiled = await compileSnapshot(snapshot)
  const booked = new Map(Object.keys(BUCKETS).map(bucket => [bucket, 0n]))
  for (const row of plan.accounts) {
    const sign = BUCKETS[row.bucket][0] === 'liability' ? -1n : 1n
    const contribution = (compiled.balances.get(row.id) ?? 0n) * sign
    booked.set(row.bucket, bounded(booked.get(row.bucket) + contribution))
  }
  const after = { ...Object.fromEntries([...booked].map(([key, amount]) => [key, String(amount)])),
    leaseExcluded: String(inspection.state.lease),
    ...Object.fromEntries(['assets', 'liabilities', 'netWorth'].map(field => [field, String(compiled.totals[field])])) }
  for (const [field, value] of Object.entries(before)) requireThat(after[field] === value, 'PARITY_MISMATCH', field)
  return { snapshot, compiled, preview: { before, after,
    counts: { ...inspection.counts, openingEvents: compiled.events.length, legacyPosted: 0 },
    warnings: inspection.warnings, transitionMonth: snapshot.archive.transitionMonth } }
}

export async function previewMigration(source, plan, digest = sha256) {
  const { snapshot, preview } = await prepare(copyJSON(source), copyJSON(plan), digest)
  return { snapshot, preview, checksum: await digest(canonical(snapshot)) }
}

export async function validateMigrationSnapshot(snapshot, digest = sha256) {
  requireThat(snapshot.archive?.type === 'v4.2', 'INVALID_MIGRATION_SNAPSHOT')
  const regenerated = await prepare(snapshot.archive.source, snapshot.archive.plan, digest)
  requireThat(canonical(regenerated.snapshot) === canonical(snapshot), 'INVALID_MIGRATION_SNAPSHOT')
  return regenerated.compiled
}

export async function validateRestoredMigration(snapshot, digest = sha256) {
  const opening = await prepare(snapshot.archive.source, snapshot.archive.plan, digest)
  const prefix = { ...snapshot, datasetVersion: opening.snapshot.datasetVersion, log: snapshot.log.slice(0, opening.snapshot.log.length) }
  requireThat(canonical(prefix) === canonical(opening.snapshot), 'INVALID_MIGRATION_SNAPSHOT')
}

export function transitionSummary(archive, events) {
  requireThat(archive?.type === 'v4.2', 'NO_LEGACY_ARCHIVE')
  const raw = new Map(archive.source)
  const state = raw.get(SESSION_KEY) !== null ? JSON.parse(JSON.parse(raw.get(SESSION_KEY)).state) : JSON.parse(raw.get(KEY_V1))
  const month = archive.transitionMonth
  return {
    month,
    legacy: { source: 'V4.2 — non contabilizzato', movements: state.transactions.filter(row => row.date.startsWith(month + '-')) },
    ledger: { source: 'V5 — contabilizzato', events: events.filter(event => event.date.startsWith(month + '-')) }
  }
}
