import { ACCOUNT_STORE_NAMES, ACCOUNT_VERSIONS } from '../accounts/schema.js'
import { extended, planAccounts } from '../accounts/commands.js'
import { requireThat } from '../domain/money.js'
import { identifier, position, record, replay } from '../domain/ledger.js'
import { clockIn } from '../domain/calendar.js'
import { VERSIONS } from '../versions.js'
import { canonical, copyJSON, MAX_BACKUP_BYTES, sha256 } from './canonical.js'
import { counters, MAX_COMMANDS, planCommand } from './journal.js'
import { PLAN_BACKUP_VERSION, verifyPlanMarkers } from './plan.js'

// `phase03` (engine/phase03/index.js) is passed only by Phase 03 builds: without it, dataset 3 stays INCOMPATIBLE_DATASET.
export async function compileSnapshot(snapshot, phase03 = null) {
  const p03 = phase03 !== null && snapshot?.datasetVersion === phase03.versions.dataset
  record(snapshot, ['datasetVersion', 'metricsVersion', 'lineageId', 'timezone', 'archive', 'log', ...(p03 ? ['capabilities'] : [])])
  requireThat(([VERSIONS.dataset, ACCOUNT_VERSIONS.dataset].includes(snapshot.datasetVersion) || p03) && snapshot.metricsVersion === VERSIONS.metrics, 'INCOMPATIBLE_DATASET')
  const declared = p03 ? phase03.canonicalCapabilities(snapshot.capabilities) : null
  identifier(snapshot.lineageId)
  requireThat(typeof snapshot.timezone === 'string' && snapshot.timezone.length > 0 && snapshot.timezone.length <= 64, 'INVALID_TIMEZONE')
  const bookClock = clockIn(snapshot.timezone)
  requireThat(Array.isArray(snapshot.log) && snapshot.log.length <= MAX_COMMANDS, 'JOURNAL_LIMIT')
  // An archive is retained as opaque JSON; its contents never become ledger events.
  requireThat(snapshot.archive === null || (snapshot.archive && typeof snapshot.archive === 'object' &&
    !Array.isArray(snapshot.archive)), 'INVALID_ARCHIVE')
  // D36 (F002-1): plan markers are valid only on an accounts book, around reconciliation commands.
  const plans = verifyPlanMarkers(snapshot.log)
  requireThat(!plans || snapshot.datasetVersion === ACCOUNT_VERSIONS.dataset || p03, 'INVALID_PLAN_MARKER')
  const accounts = new Map()
  const byId = new Map()
  const claims = new Map()
  const balances = new Map()
  const audit = []
  const extras = new Map([...ACCOUNT_STORE_NAMES, ...(phase03?.storeNames ?? [])].map(name => [name, new Map()]))
  let deduced = plans ? ['d36-plans'] : []
  const postingsByAccount = new Map()
  const accountsEnabled = snapshot.datasetVersion === ACCOUNT_VERSIONS.dataset || p03
  const planner = p03 ? phase03.planner : accountsEnabled ? planAccounts : planCommand
  let meta = counters()
  let managed = false
  const reader = {
    replaying: true,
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
    let change
    try { change = await planner(meta, command, clock, reader, managed) } catch (error) {
      // D83 (Phase 03 QA only): a command written under an earlier, corrected rule of an economic contract (`contract`,
      // e.g. D77 before the Final Differential fix) is refused by the current rule. The book is recognised as
      // incompatible as a whole: nothing is replayed in part, restored or rewritten, and the cause is kept.
      if (p03 && error?.code && command?.contract !== undefined) {
        throw Object.assign(new Error('BOOK_CONTRACT_INCOMPATIBLE'), { code: 'BOOK_CONTRACT_INCOMPATIBLE',
          detail: { commandId: command.id, action: command.action, contract: command.contract, cause: error.code } })
      }
      throw error
    }
    if (change.capabilities?.length) deduced = phase03.union(deduced, change.capabilities)
    meta = change.next
    audit.push(plan ? { ...change.audit, plan } : change.audit)
    claims.set(key, { type: 'command', key: command.id, value: change.audit.sequence })
    if (change.account) accounts.set(change.account.id, change.account)
    for (const account of change.accounts ?? []) accounts.set(account.id, account) // C5: the positions of one split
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
  // D66: what a dataset 3 book declares is exactly what its log needs, and it needs at least one Phase 03 capability
  // (otherwise the minimal legacy format applies). A dataset 2 book never needs one.
  if (p03) requireThat(declared.join() === deduced.join() && declared.some(name => phase03.p03Capabilities.includes(name)), 'INVALID_CAPABILITY')
  else requireThat(!deduced.some(name => phase03?.p03Capabilities.includes(name)), 'INVALID_CAPABILITY')
  return {
    capabilities: deduced,
    meta, accounts: [...accounts.values()], events, balances, claims: [...claims.values()], audit,
    extras: Object.fromEntries([...extras].map(([store, rows]) => [store, [...rows.values()]])),
    totals: position([...accounts.values()], replay([...events].sort((a, b) => a.date.localeCompare(b.date) || a.sequence - b.sequence)),
      new Set([...extras.get('cardContracts').values()].map(row => row.liability)))
  }
}

export function emptySnapshot(lineageId, timezone, datasetVersion = VERSIONS.dataset) {
  return { datasetVersion, metricsVersion: VERSIONS.metrics, lineageId, timezone, archive: null, log: [] }
}

export async function encodeBackup(snapshot, digest = sha256, phase03 = null) {
  const payload = canonical(snapshot)
  const checksum = await digest(payload)
  const plans = snapshot.log.some(entry => entry.plan !== undefined)
  const p03 = phase03 !== null && snapshot.datasetVersion === phase03.versions.dataset
  requireThat(p03 || [VERSIONS.dataset, ACCOUNT_VERSIONS.dataset].includes(snapshot.datasetVersion), 'INCOMPATIBLE_DATASET')
  const backupVersion = p03 ? phase03.versions.backup : plans ? PLAN_BACKUP_VERSION : snapshot.datasetVersion === ACCOUNT_VERSIONS.dataset ? ACCOUNT_VERSIONS.backup : VERSIONS.backup
  return canonical({ backupVersion, algorithm: 'SHA-256', checksum, payload: JSON.parse(payload) })
}

export async function decodeBackup(raw, digest = sha256, phase03 = null) {
  requireThat(typeof raw === 'string' && raw.length <= MAX_BACKUP_BYTES &&
    new TextEncoder().encode(raw).length <= MAX_BACKUP_BYTES, 'BACKUP_SIZE')
  let envelope
  try { envelope = JSON.parse(raw) } catch { requireThat(false, 'INVALID_JSON') }
  record(envelope, ['backupVersion', 'algorithm', 'checksum', 'payload'])
  const p03 = phase03 !== null && envelope.backupVersion === phase03.versions.backup
  requireThat(([VERSIONS.backup, ACCOUNT_VERSIONS.backup, PLAN_BACKUP_VERSION].includes(envelope.backupVersion) || p03) && envelope.algorithm === 'SHA-256', 'INCOMPATIBLE_BACKUP')
  requireThat(typeof envelope.checksum === 'string' && /^[a-f0-9]{64}$/.test(envelope.checksum) &&
    envelope.checksum === await digest(canonical(envelope.payload)), 'CHECKSUM_MISMATCH')
  requireThat(raw.trim() === canonical(envelope), 'NON_CANONICAL_BACKUP')
  const snapshot = copyJSON(envelope.payload)
  // Version 3 is an accounts book (dataset 2) with plan markers; versions 1 and 2 carry none (D36, F002-1).
  const plans = Array.isArray(snapshot?.log) && snapshot.log.some(entry => entry?.plan !== undefined)
  // Version 4 is a dataset 3 book (Phase 03 capabilities, plans allowed); versions 1–3 keep their exact meaning.
  requireThat(p03 ? snapshot?.datasetVersion === phase03.versions.dataset : envelope.backupVersion === PLAN_BACKUP_VERSION
    ? snapshot?.datasetVersion === ACCOUNT_VERSIONS.dataset && plans
    : snapshot?.datasetVersion === envelope.backupVersion && !plans, 'INCOMPATIBLE_BACKUP')
  if (snapshot.archive?.type === 'v4.2') {
    const { validateRestoredMigration } = await import('./migration.js')
    await validateRestoredMigration(snapshot, digest)
  }
  const compiled = await compileSnapshot(snapshot, phase03)
  return { snapshot, checksum: envelope.checksum, compiled }
}
