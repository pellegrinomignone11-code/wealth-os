// Phase 07 M1 — Ledger Archive format 2 (D142–D143, ADR-001). Closes F003-1: a book with Phase 03–06 capabilities has a
// backup that is produced WITHOUT the planner and restored only if BOTH proofs pass:
//   1. the ledger kernel (structural and per-capability invariants, no planner; kernel.js);
//   2. economic parity: the audit log, replayed by the FROZEN rules of the book's dataset and capabilities (rulesets.js),
//      must rebuild every stored part of the archive identically, claim values included.
// Proof 2 makes the archive never weaker than the certified envelope path (precision 1 of the PO): a book those rules
// refuse (F05, D99, any planner rule) is refused here too, and so is one under a corrected contract (D83), before
// anything is written. A later operating rule does not change the verdict (V1-02): it only withholds the right to write.
// Encoding needs proof 1 only; whether the bytes are a backup is decided by reading them back (engine prepareBackup, V1-01).
//
// The archive holds the book as stored (journal, audit, claims, every projection store, capabilities); postings and
// balances are derived from the journal at restore. Formats: 1 (datasets 1–2, prototype ledger-archive.js) and 2.
import { requireThat } from '../domain/money.js'
import { canonical, MAX_BACKUP_BYTES, sha256 } from '../application/canonical.js'
import { VERSIONS } from '../versions.js'
import { ACCOUNT_STORE_NAMES } from '../accounts/schema.js'
import { verifyLedger } from './kernel.js'
import { judge } from './rulesets.js'

export const ARCHIVE_FORMAT = 'wealth-os.ledger-archive'
export const ARCHIVE2_VERSION = 2
const FIELDS = ['datasetVersion', 'lineageId', 'timezone', 'producer', 'capabilities', 'meta', 'accounts', 'events', 'audit',
  'claims', 'extras', 'archive', 'totals']
const FIELDS_V1 = FIELDS.filter(field => field !== 'capabilities')
const LINEAGE = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/
// Routing never parses: size, then the canonical prefix (keys sort as algorithm, checksum, format).
const PREFIX = /^\{"algorithm":"SHA-256","checksum":"[0-9a-f]{64}","format":"wealth-os\.ledger-archive",/

const order = (a, b) => a < b ? -1 : a > b ? 1 : 0
const byId = rows => [...rows].sort((a, b) => order(a.id, b.id))
const byClaim = rows => [...rows].sort((a, b) => order(canonical([a.type, a.key]), canonical([b.type, b.key])))
const strip = rows => rows.map(({ bookId, ...row }) => row)
const viewTotals = totals => Object.fromEntries(Object.entries(totals).map(([name, value]) => [name, value.toString()]))
const fail = (code, extra = {}) => { throw Object.assign(new Error(code), { code, ...extra }) }

export function isArchive(raw) {
  return typeof raw === 'string' && raw.length <= MAX_BACKUP_BYTES && PREFIX.test(raw.slice(0, 160))
}

function validTimezone(zone) {
  if (typeof zone !== 'string' || zone.length === 0 || zone.length > 64) return false
  try { return new Intl.DateTimeFormat('en-GB', { timeZone: zone }).resolvedOptions().timeZone.length > 0 } catch { return false }
}

// Projection stores of format 2, fixed by the format (not by the build that wrote it): the account stores and `records`
// (Phase 03+). A book without them carries empty lists. A new store will need a new format version.
export const ARCHIVE2_STORES = Object.freeze([...ACCOUNT_STORE_NAMES, 'records'].sort())
const projectionStores = () => ARCHIVE2_STORES
const registryOf = phase03 => phase03?.capabilities ?? ['d36-plans']

// ---- export (planner-free) ----
// `data` is what the engine read in ONE read transaction (readSnapshot): book, audit, journal, accounts, claims, extras.
export async function encodeArchive2(data, { phase03 = null, digest = sha256, producer = 'wealth-os' } = {}) {
  const { book, audit, events, accounts, claims, extras = {} } = data
  const datasetVersion = book.datasetVersion ?? VERSIONS.dataset
  const p03 = phase03 !== null && datasetVersion === phase03.versions.dataset
  const plans = audit.some(entry => entry.plan !== undefined)
  const payload = {
    datasetVersion, lineageId: book.lineageId, timezone: book.timezone, producer,
    capabilities: p03 ? [...book.capabilities] : plans ? ['d36-plans'] : [],
    meta: book.meta, accounts: byId(strip(accounts)), events: strip(events), audit: strip(audit), claims: byClaim(strip(claims)),
    extras: Object.fromEntries(projectionStores(phase03).map(store => [store, byId(strip(extras[store] ?? []))])),
    archive: data.snapshot?.archive ?? null
  }
  const derived = kernel(payload, phase03)
  payload.totals = derived.totals
  // The stored balances and postings are not archived (they are derived), but a book whose stored projections differ
  // from its journal is refused, exactly like the certified export (REPLAY_MISMATCH): never a silent repair.
  if (data.balances && data.postings) {
    const stored = canonical(strip(data.balances).map(row => [row.accountId, row.minor]).sort((a, b) => order(a[0], b[0])))
    const rebuilt = canonical([...derived.balances].map(([accountId, minor]) => [accountId, minor.toString()]).sort((a, b) => order(a[0], b[0])))
    const key = row => canonical([row.accountId, row.date, row.sequence, row.line])
    const rows = list => canonical(list.map(row => ({ accountId: row.accountId, minor: row.minor, date: row.date, sequence: row.sequence, line: row.line })).sort((a, b) => order(key(a), key(b))))
    const parts = [...(stored !== rebuilt ? ['balances'] : []), ...(rows(strip(data.postings)) !== rows(derived.rows) ? ['postings'] : [])]
    if (parts.length) fail('ARCHIVE_PROJECTION_MISMATCH', { parts })
  }
  const body = canonical(payload)
  return canonical({ format: ARCHIVE_FORMAT, formatVersion: ARCHIVE2_VERSION, algorithm: 'SHA-256', checksum: await digest(body),
    payload: JSON.parse(body) })
}

function kernel(payload, phase03) {
  const p03 = payload.datasetVersion === 3
  return verifyLedger({ ...payload, datasetVersion: payload.datasetVersion, capabilities: p03 ? payload.capabilities : null },
    { registry: registryOf(phase03), archive2: true })
}

// ---- restore ----
// Integrity (size, JSON, canonical form, checksum), fields, capabilities known to this build, kernel, then replay parity.
// Returns what the engine's staging takes (see restore.js): { snapshot, checksum, compiled, rules, … }. Nothing is written here.
export async function decodeArchive2(raw, digest = sha256, phase03 = null) {
  requireThat(typeof raw === 'string' && raw.length <= MAX_BACKUP_BYTES && new TextEncoder().encode(raw).length <= MAX_BACKUP_BYTES, 'BACKUP_SIZE')
  let envelope
  try { envelope = JSON.parse(raw) } catch { requireThat(false, 'INVALID_JSON') }
  requireThat(envelope && typeof envelope === 'object' && !Array.isArray(envelope) && envelope.format === ARCHIVE_FORMAT &&
    envelope.algorithm === 'SHA-256' && canonical(Object.keys(envelope).sort()) === canonical(['algorithm', 'checksum', 'format', 'formatVersion', 'payload']), 'INCOMPATIBLE_BACKUP')
  requireThat(Number.isSafeInteger(envelope.formatVersion) && envelope.formatVersion >= 1, 'INCOMPATIBLE_BACKUP')
  requireThat(envelope.formatVersion <= ARCHIVE2_VERSION, 'BACKUP_FROM_NEWER_RELEASE')
  // One serialization of the payload: in canonical form it is the tail of the envelope ("payload" sorts last).
  const body = canonical(envelope.payload)
  const head = canonical({ ...envelope, payload: null })
  requireThat(raw.trim() === head.slice(0, -5) + body + '}', 'NON_CANONICAL_BACKUP')
  requireThat(typeof envelope.checksum === 'string' && /^[a-f0-9]{64}$/.test(envelope.checksum) &&
    envelope.checksum === await digest(body), 'CHECKSUM_MISMATCH')
  const payload = envelope.payload
  const v1 = envelope.formatVersion === 1
  requireThat(payload && typeof payload === 'object' && !Array.isArray(payload) &&
    canonical(Object.keys(payload).sort()) === canonical([...(v1 ? FIELDS_V1 : FIELDS)].sort()), 'INVALID_RECORD')
  if (v1) payload.capabilities = payload.audit?.some?.(entry => entry?.plan !== undefined) ? ['d36-plans'] : []
  // A dataset or capability this build does not know: the file comes from a newer release (fail-fast, nothing written).
  const known = [1, 2, ...(phase03 && !v1 ? [phase03.versions.dataset] : [])]
  requireThat(Number.isSafeInteger(payload.datasetVersion), 'INVALID_RECORD')
  requireThat(known.includes(payload.datasetVersion), 'BACKUP_FROM_NEWER_RELEASE')
  requireThat(Array.isArray(payload.capabilities) && payload.capabilities.every(name => typeof name === 'string'), 'INVALID_CAPABILITY')
  for (const name of payload.capabilities) requireThat(registryOf(phase03).includes(name), 'BACKUP_FROM_NEWER_RELEASE')
  if (payload.datasetVersion === 3) phase03.canonicalCapabilities(payload.capabilities)
  else requireThat(payload.capabilities.every(name => name === 'd36-plans') && payload.capabilities.length <= 1, 'INVALID_CAPABILITY')
  requireThat(validTimezone(payload.timezone), 'INVALID_TIMEZONE')
  requireThat(typeof payload.lineageId === 'string' && LINEAGE.test(payload.lineageId), 'INVALID_RECORD')
  requireThat(typeof payload.producer === 'string' && payload.producer.length <= 64, 'INVALID_RECORD')
  requireThat(payload.archive === null || (payload.archive && typeof payload.archive === 'object' && !Array.isArray(payload.archive)), 'INVALID_ARCHIVE')
  for (const field of ['accounts', 'events', 'audit', 'claims']) requireThat(Array.isArray(payload[field]), 'INVALID_RECORD')
  // Exactly the projection stores of this build: one it cannot store would be dropped silently at the next export.
  const extras = payload.extras
  const stores = v1 ? [...ACCOUNT_STORE_NAMES].sort() : projectionStores(phase03)
  requireThat(extras && typeof extras === 'object' && !Array.isArray(extras) && canonical(Object.keys(extras).sort()) === canonical(stores) &&
    stores.every(store => Array.isArray(extras[store])), 'ARCHIVE_UNKNOWN_PROJECTION')
  requireThat(payload.datasetVersion !== 1 || stores.every(store => extras[store].length === 0), 'ARCHIVE_UNKNOWN_PROJECTION')
  requireThat(payload.datasetVersion === 3 || (extras.records ?? []).length === 0, 'ARCHIVE_UNKNOWN_PROJECTION')
  // A build without the `records` store (no Phase 03 extension) can hold no record.
  requireThat((phase03?.storeNames ?? []).includes('records') || (extras.records ?? []).length === 0, 'BACKUP_FROM_NEWER_RELEASE')

  // Proof 1 — kernel (planner-free).
  const { totals } = kernel(payload, phase03)
  requireThat(canonical(totals) === canonical(payload.totals), 'ARCHIVE_TOTALS_MISMATCH')

  // Proof 2 — parity with the frozen rules; then the current planner, which decides only `rules` (and D83).
  const snapshot = { datasetVersion: payload.datasetVersion, metricsVersion: VERSIONS.metrics, lineageId: payload.lineageId,
    timezone: payload.timezone, archive: payload.archive,
    log: payload.audit.map(({ command, clock, plan }) => ({ command, clock, ...(plan !== undefined ? { plan } : {}) })),
    ...(payload.datasetVersion === 3 ? { capabilities: payload.capabilities } : {}) }
  const verdict = await judge(snapshot, digest, phase03)
  // The archive a replay rebuilds, serialized once and compared with the file's own payload.
  const rebuild = compiled => ({ meta: compiled.meta, events: compiled.events, audit: compiled.audit, accounts: byId(compiled.accounts),
    claims: byClaim(compiled.claims), extras: Object.fromEntries(stores.map(store => [store, byId(compiled.extras[store] ?? [])])),
    capabilities: compiled.capabilities, totals: viewTotals(compiled.totals) })
  const identical = compiled => {
    const expected = { ...payload, ...rebuild(compiled) }
    if (v1) delete expected.capabilities
    return canonical(expected) === body
  }
  const compiled = verdict.historical ?? verdict.current
  if (!identical(compiled)) {
    // The parts that differ are named only when the comparison fails.
    const rebuilt = rebuild(compiled)
    const differs = Object.keys(rebuilt).filter(part => part === 'extras'
      ? stores.some(store => canonical(extras[store]) !== canonical(rebuilt.extras[store])) : canonical(payload[part]) !== canonical(rebuilt[part]))
    fail('ARCHIVE_PARITY_MISMATCH', { parts: differs.length ? differs : ['payload'] })
  }
  const current = verdict.historical === null || (verdict.current !== null && identical(verdict.current))
  return { snapshot, checksum: envelope.checksum, compiled, format: envelope.formatVersion, rules: current ? 'current' : 'historical',
    ruleset: verdict.ruleset, refusal: current ? null : verdict.refusal ?? 'REPLAY_MISMATCH' }
}
