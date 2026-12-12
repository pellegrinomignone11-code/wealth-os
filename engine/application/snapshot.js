import { ACCOUNT_STORE_NAMES, ACCOUNT_VERSIONS } from '../accounts/schema.js'
import { extended, planAccounts } from '../accounts/commands.js'
import { requireThat } from '../domain/money.js'
import { identifier, position, record, replay } from '../domain/ledger.js'
import { clockIn } from '../domain/calendar.js'
import { VERSIONS } from '../versions.js'
import { canonical, copyJSON, MAX_BACKUP_BYTES, sha256 } from './canonical.js'
import { counters, MAX_COMMANDS, planCommand } from './journal.js'
import { PLAN_BACKUP_VERSION, verifyPlanMarkers } from './plan.js'

export async function compileSnapshot(snapshot) {
  record(snapshot, ['datasetVersion', 'metricsVersion', 'lineageId', 'timezone', 'archive', 'log'])
  requireThat([VERSIONS.dataset, ACCOUNT_VERSIONS.dataset].includes(snapshot.datasetVersion) && snapshot.metricsVersion === VERSIONS.metrics, 'INCOMPATIBLE_DATASET')
  identifier(snapshot.lineageId)
  requireThat(typeof snapshot.timezone === 'string' && snapshot.timezone.length > 0 && snapshot.timezone.length <= 64, 'INVALID_TIMEZONE')
  const bookClock = clockIn(snapshot.timezone)
  requireThat(Array.isArray(snapshot.log) && snapshot.log.length <= MAX_COMMANDS, 'JOURNAL_LIMIT')
  // An archive is retained as opaque JSON; its contents never become ledger events.
  requireThat(snapshot.archive === null || (snapshot.archive && typeof snapshot.archive === 'object' &&
    !Array.isArray(snapshot.archive)), 'INVALID_ARCHIVE')
  // D36 (F002-1): plan markers are valid only on an accounts book, around reconciliation commands.
  requireThat(!verifyPlanMarkers(snapshot.log) || snapshot.datasetVersion === ACCOUNT_VERSIONS.dataset, 'INVALID_PLAN_MARKER')
  const accounts = new Map()
  const byId = new Map()
  const claims = new Map()
  const balances = new Map()
  const audit = []
  const extras = new Map(ACCOUNT_STORE_NAMES.map(name => [name, new Map()]))
  const postingsByAccount = new Map()
  const accountsEnabled = snapshot.datasetVersion === ACCOUNT_VERSIONS.dataset
  let meta = counters()
  let managed = false
  const reader = {
    bookClock,
    getEvent: id => byId.get(id),
    getAccounts: ids => new Map(ids.filter(id => accounts.has(id)).map(id => [id, accounts.get(id)])),
    getBalances: ids => new Map(ids.map(id => [id, balances.get(id) ?? 0n])),
    getClaim: (type, key) => claims.get(canonical([type, key]))?.value,
    listEvents: () => [...byId.values()],
    getExtra: (store, id) => extras.get(store).get(id),
    listExtra: store => [...extras.get(store).values()],
    accountRows: id => [...(postingsByAccount.get(id) ?? [])].sort((a, b) => a.date.localeCompare(b.date) || a.sequence - b.sequence)
  }
  for (const entry of snapshot.log) {
    record(entry, ['command', 'clock', 'plan'])
    const { command, clock, plan } = entry
    const key = canonical(['command', identifier(command?.id)])
    requireThat(!claims.has(key), 'DUPLICATE_COMMAND')
    managed ||= extended(command)
    const change = await (accountsEnabled ? planAccounts : planCommand)(meta, command, clock, reader, managed)
    meta = change.next
    audit.push(plan ? { ...change.audit, plan } : change.audit)
    claims.set(key, { type: 'command', key: command.id, value: change.audit.sequence })
    if (change.account) accounts.set(change.account.id, change.account)
    for (const row of change.events) {
      byId.set(row.id, row)
      if (accountsEnabled) for (const { accountId, minor } of row.postings) {
        if (!postingsByAccount.has(accountId)) postingsByAccount.set(accountId, [])
        postingsByAccount.get(accountId).push({ date: row.date, sequence: row.sequence, minor })
      }
    }
    for (const { store, row } of change.changes ?? []) extras.get(store).set(row.id, row)
    for (const [id, value] of change.balances) balances.set(id, value)
    for (const row of change.claims) claims.set(canonical([row.type, row.key]), row)
  }
  const events = [...byId.values()]
  return {
    meta, accounts: [...accounts.values()], events, balances, claims: [...claims.values()], audit,
    extras: Object.fromEntries([...extras].map(([store, rows]) => [store, [...rows.values()]])),
    totals: position([...accounts.values()], replay([...events].sort((a, b) => a.date.localeCompare(b.date) || a.sequence - b.sequence)),
      new Set([...extras.get('cardContracts').values()].map(row => row.liability)))
  }
}

export function emptySnapshot(lineageId, timezone, datasetVersion = VERSIONS.dataset) {
  return { datasetVersion, metricsVersion: VERSIONS.metrics, lineageId, timezone, archive: null, log: [] }
}

export async function encodeBackup(snapshot, digest = sha256) {
  const payload = canonical(snapshot)
  const checksum = await digest(payload)
  const plans = snapshot.log.some(entry => entry.plan !== undefined)
  const backupVersion = plans ? PLAN_BACKUP_VERSION : snapshot.datasetVersion === ACCOUNT_VERSIONS.dataset ? ACCOUNT_VERSIONS.backup : VERSIONS.backup
  return canonical({ backupVersion, algorithm: 'SHA-256', checksum, payload: JSON.parse(payload) })
}

export async function decodeBackup(raw, digest = sha256) {
  requireThat(typeof raw === 'string' && raw.length <= MAX_BACKUP_BYTES &&
    new TextEncoder().encode(raw).length <= MAX_BACKUP_BYTES, 'BACKUP_SIZE')
  let envelope
  try { envelope = JSON.parse(raw) } catch { requireThat(false, 'INVALID_JSON') }
  record(envelope, ['backupVersion', 'algorithm', 'checksum', 'payload'])
  requireThat([VERSIONS.backup, ACCOUNT_VERSIONS.backup, PLAN_BACKUP_VERSION].includes(envelope.backupVersion) && envelope.algorithm === 'SHA-256', 'INCOMPATIBLE_BACKUP')
  requireThat(typeof envelope.checksum === 'string' && /^[a-f0-9]{64}$/.test(envelope.checksum) &&
    envelope.checksum === await digest(canonical(envelope.payload)), 'CHECKSUM_MISMATCH')
  requireThat(raw.trim() === canonical(envelope), 'NON_CANONICAL_BACKUP')
  const snapshot = copyJSON(envelope.payload)
  // Version 3 is an accounts book (dataset 2) with plan markers; versions 1 and 2 carry none (D36, F002-1).
  const plans = Array.isArray(snapshot?.log) && snapshot.log.some(entry => entry?.plan !== undefined)
  requireThat(envelope.backupVersion === PLAN_BACKUP_VERSION
    ? snapshot?.datasetVersion === ACCOUNT_VERSIONS.dataset && plans
    : snapshot?.datasetVersion === envelope.backupVersion && !plans, 'INCOMPATIBLE_BACKUP')
  if (snapshot.archive?.type === 'v4.2') {
    const { validateRestoredMigration } = await import('./migration.js')
    await validateRestoredMigration(snapshot, digest)
  }
  const compiled = await compileSnapshot(snapshot)
  return { snapshot, checksum: envelope.checksum, compiled }
}
