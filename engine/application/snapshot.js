import { requireThat } from '../domain/money.js'
import { identifier, record } from '../domain/ledger.js'
import { clockIn } from '../domain/calendar.js'
import { VERSIONS } from '../versions.js'
import { canonical, copyJSON, MAX_BACKUP_BYTES, sha256 } from './canonical.js'
import { counters, MAX_COMMANDS, overview, planCommand } from './journal.js'

export async function compileSnapshot(snapshot) {
  record(snapshot, ['datasetVersion', 'metricsVersion', 'lineageId', 'timezone', 'archive', 'log'])
  requireThat(snapshot.datasetVersion === VERSIONS.dataset && snapshot.metricsVersion === VERSIONS.metrics, 'INCOMPATIBLE_DATASET')
  identifier(snapshot.lineageId)
  requireThat(typeof snapshot.timezone === 'string' && snapshot.timezone.length > 0 && snapshot.timezone.length <= 64, 'INVALID_TIMEZONE')
  const bookClock = clockIn(snapshot.timezone)
  requireThat(Array.isArray(snapshot.log) && snapshot.log.length <= MAX_COMMANDS, 'JOURNAL_LIMIT')
  // An archive is retained as opaque JSON; its contents never become ledger events.
  requireThat(snapshot.archive === null || (snapshot.archive && typeof snapshot.archive === 'object' &&
    !Array.isArray(snapshot.archive)), 'INVALID_ARCHIVE')
  const accounts = new Map()
  const byId = new Map()
  const claims = new Map()
  const balances = new Map()
  const audit = []
  let meta = counters()
  const reader = {
    bookClock,
    getEvent: id => byId.get(id),
    getAccounts: ids => new Map(ids.filter(id => accounts.has(id)).map(id => [id, accounts.get(id)])),
    getBalances: ids => new Map(ids.map(id => [id, balances.get(id) ?? 0n])),
    getClaim: (type, key) => claims.get(canonical([type, key]))?.value,
    listEvents: () => [...byId.values()]
  }
  for (const entry of snapshot.log) {
    record(entry, ['command', 'clock'])
    const { command, clock } = entry
    const key = canonical(['command', identifier(command?.id)])
    requireThat(!claims.has(key), 'DUPLICATE_COMMAND')
    const change = await planCommand(meta, command, clock, reader)
    meta = change.next
    audit.push(change.audit)
    claims.set(key, { type: 'command', key: command.id, value: change.audit.sequence })
    if (change.account) accounts.set(change.account.id, change.account)
    for (const row of change.events) byId.set(row.id, row)
    for (const [id, value] of change.balances) balances.set(id, value)
    for (const row of change.claims) claims.set(canonical([row.type, row.key]), row)
  }
  const events = [...byId.values()]
  return {
    meta, accounts: [...accounts.values()], events, balances, claims: [...claims.values()], audit,
    totals: overview([...accounts.values()], events)
  }
}

export function emptySnapshot(lineageId, timezone) {
  return { datasetVersion: VERSIONS.dataset, metricsVersion: VERSIONS.metrics, lineageId, timezone, archive: null, log: [] }
}

export async function encodeBackup(snapshot, digest = sha256) {
  const payload = canonical(snapshot)
  const checksum = await digest(payload)
  return canonical({ backupVersion: VERSIONS.backup, algorithm: 'SHA-256', checksum, payload: JSON.parse(payload) })
}

export async function decodeBackup(raw, digest = sha256) {
  requireThat(typeof raw === 'string' && raw.length <= MAX_BACKUP_BYTES &&
    new TextEncoder().encode(raw).length <= MAX_BACKUP_BYTES, 'BACKUP_SIZE')
  let envelope
  try { envelope = JSON.parse(raw) } catch { requireThat(false, 'INVALID_JSON') }
  record(envelope, ['backupVersion', 'algorithm', 'checksum', 'payload'])
  requireThat(envelope.backupVersion === VERSIONS.backup && envelope.algorithm === 'SHA-256', 'INCOMPATIBLE_BACKUP')
  requireThat(typeof envelope.checksum === 'string' && /^[a-f0-9]{64}$/.test(envelope.checksum) &&
    envelope.checksum === await digest(canonical(envelope.payload)), 'CHECKSUM_MISMATCH')
  requireThat(raw.trim() === canonical(envelope), 'NON_CANONICAL_BACKUP')
  const snapshot = copyJSON(envelope.payload)
  if (snapshot.archive?.type === 'v4.2') {
    const { validateRestoredMigration } = await import('./migration.js')
    await validateRestoredMigration(snapshot, digest)
  }
  const compiled = await compileSnapshot(snapshot)
  return { snapshot, checksum: envelope.checksum, compiled }
}
