// Ledger Archive: PROTOTYPE of a planner-independent backup format (Mandate 001, Workstream A).
// NOT WIRED INTO THE ENGINE. The permanent backup format is unchanged until the Product Owner approves.
//
// Today's backup (backupVersion 1/2) holds the command log; restore and export replay it with the CURRENT
// planner, so a stricter business rule tomorrow can reject a valid backup of yesterday. An archive instead holds
// the book as stored (journal, audit, claims, projections). Restore checks it with the ledger kernel, which
// contains structural invariants only, and never re-runs business rules of the past.
import { requireThat } from '../domain/money.js'
import { canonical, copyJSON, MAX_BACKUP_BYTES, sha256 } from '../application/canonical.js'
import { STORE_NAMES as CORE_STORES } from '../persistence/schema.js'
import { ACCOUNT_STORE_NAMES } from '../accounts/schema.js'
import { verifyLedger } from './kernel.js'

export const ARCHIVE_FORMAT = 'wealth-os.ledger-archive'
export const ARCHIVE_VERSION = 1
// Datasets whose journal this prototype can stage. A newer dataset is refused before anything is written.
export const KNOWN_DATASETS = Object.freeze([1, 2])
// D66 (gate «Compatibilità»): archive format 1 keeps the audit rows, D36 plan markers included (ID08), but does not
// represent Phase 03 books (dataset 3: capabilities, records, new claims). It is never produced for them and never read
// with them: ARCHIVE_UNSUPPORTED_CAPABILITY, before anything is written. Format 2 (P03_VERSIONS.archive) is reserved for
// them and is not produced by this prototype (F003-1 open).
function representable(datasetVersion, audit) {
  requireThat(KNOWN_DATASETS.includes(datasetVersion), 'ARCHIVE_UNSUPPORTED_CAPABILITY')
  requireThat(Array.isArray(audit), 'INVALID_RECORD')
}
const PAYLOAD_FIELDS = ['datasetVersion', 'lineageId', 'timezone', 'producer', 'meta', 'accounts', 'events', 'audit',
  'claims', 'extras', 'archive', 'totals']
const strip = rows => rows.map(({ bookId, ...row }) => row)
const byId = rows => [...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const byClaim = rows => [...rows].sort((a, b) => {
  const x = canonical([a.type, a.key]), y = canonical([b.type, b.key])
  return x < y ? -1 : x > y ? 1 : 0
})

// Reads the active (or named) book straight from storage. No planner is involved.
// Review 2 residual: a Phase 01 database (IndexedDB version 1) has no account stores. Pass accounts: false for it;
// the archive then carries empty projections, exactly what a dataset 1 book holds.
export async function exportArchive(port, { bookId, producer = 'prototype', digest = sha256, accounts = true } = {}) {
  const projectionStores = accounts ? ACCOUNT_STORE_NAMES : []
  const payload = await port.transaction([...CORE_STORES, ...projectionStores], 'readonly', async tx => {
    const control = await tx.get('control', 'active')
    const id = bookId ?? control?.activeBookId
    requireThat(id && !control?.purge, 'NO_ACTIVE_BOOK')
    const book = await tx.get('books', id)
    requireThat(book && book.status !== 'candidate', 'BOOK_NOT_AVAILABLE')
    const extras = {}
    for (const store of ACCOUNT_STORE_NAMES) extras[store] = projectionStores.includes(store) ? byId(strip(await tx.list(store, [id]))) : []
    requireThat(accounts || (book.datasetVersion ?? 1) === 1, 'ARCHIVE_SCHEMA_MISMATCH')
    const audit = strip(await tx.list('audit', [id]))
    representable(book.datasetVersion ?? 1, audit)
    return {
      datasetVersion: book.datasetVersion ?? 1, lineageId: book.lineageId, timezone: book.timezone, producer,
      meta: book.meta, accounts: byId(strip(await tx.list('accounts', [id]))),
      events: strip(await tx.list('journal', [id])), audit,
      claims: byClaim(strip(await tx.list('claims', [id]))), extras,
      archive: (await tx.get('archives', [id, 'source']))?.value ?? null
    }
  })
  payload.totals = verifyLedger(payload).totals
  const body = canonical(payload)
  return canonical({ format: ARCHIVE_FORMAT, formatVersion: ARCHIVE_VERSION, algorithm: 'SHA-256',
    checksum: await digest(body), payload: JSON.parse(body) })
}

// Builds the same archive from a compiled snapshot (no storage). Used by benchmarks and, after approval, by migration tools.
export async function archiveFromCompiled(snapshot, compiled, { producer = 'prototype', digest = sha256 } = {}) {
  representable(snapshot.datasetVersion, compiled.audit)
  const payload = { datasetVersion: snapshot.datasetVersion, lineageId: snapshot.lineageId, timezone: snapshot.timezone, producer,
    meta: compiled.meta, accounts: byId(compiled.accounts), events: compiled.events, audit: compiled.audit,
    claims: byClaim(compiled.claims), extras: Object.fromEntries(ACCOUNT_STORE_NAMES.map(store => [store, byId(compiled.extras[store] ?? [])])),
    archive: snapshot.archive }
  payload.totals = verifyLedger(payload).totals
  const body = canonical(copyJSON(payload))
  return canonical({ format: ARCHIVE_FORMAT, formatVersion: ARCHIVE_VERSION, algorithm: 'SHA-256', checksum: await digest(body), payload: JSON.parse(body) })
}

// F7 — routing never parses: size first, then the canonical prefix (keys sort as algorithm, checksum, format).
const PREFIX = /^\{"algorithm":"SHA-256","checksum":"[0-9a-f]{64}","format":"wealth-os\.ledger-archive",/
export function isArchive(raw) {
  return typeof raw === 'string' && raw.length <= MAX_BACKUP_BYTES && PREFIX.test(raw.slice(0, 160))
}

// F1 — a zone the device cannot resolve would block every later view: refused before staging.
function validTimezone(zone) {
  if (typeof zone !== 'string' || zone.length > 64) return false
  try { return new Intl.DateTimeFormat('en-GB', { timeZone: zone }).resolvedOptions().timeZone.length > 0 } catch { return false }
}

// Integrity first (size, JSON, canonical form, checksum), then the kernel. Returns the rows to stage.
export async function decodeArchive(raw, digest = sha256) {
  requireThat(typeof raw === 'string' && new TextEncoder().encode(raw).length <= MAX_BACKUP_BYTES, 'BACKUP_SIZE')
  let envelope
  try { envelope = JSON.parse(raw) } catch { requireThat(false, 'INVALID_JSON') }
  requireThat(envelope && envelope.format === ARCHIVE_FORMAT && envelope.algorithm === 'SHA-256', 'INCOMPATIBLE_BACKUP')
  // Review 2 F6: version 0, negative or fractional versions were accepted. Only 1..ARCHIVE_VERSION exist.
  requireThat(Number.isSafeInteger(envelope.formatVersion) && envelope.formatVersion >= 1, 'INCOMPATIBLE_BACKUP')
  requireThat(envelope.formatVersion <= ARCHIVE_VERSION, 'BACKUP_FROM_NEWER_RELEASE')
  // One serialization only: in canonical form the payload is the tail of the envelope ("payload" sorts last).
  const text = raw.trim()
  const head = canonical({ ...envelope, payload: null })
  let canonicalForm = false
  try { canonicalForm = text.startsWith(head.slice(0, -5)) && text === head.slice(0, -5) + canonical(envelope.payload) + '}' } catch (error) {
    if (error.code) throw error
  }
  const body = text.slice(head.length - 5, -1)
  requireThat(canonicalForm, 'NON_CANONICAL_BACKUP')
  requireThat(typeof envelope.checksum === 'string' && envelope.checksum === await digest(body), 'CHECKSUM_MISMATCH')
  const payload = envelope.payload // fresh objects from JSON.parse: no further copy needed
  requireThat(Object.keys(payload).every(key => PAYLOAD_FIELDS.includes(key)) && PAYLOAD_FIELDS.every(key => key in payload), 'INVALID_RECORD')
  requireThat(KNOWN_DATASETS.includes(payload.datasetVersion), 'BACKUP_FROM_NEWER_RELEASE')
  representable(payload.datasetVersion, payload.audit)
  requireThat(validTimezone(payload.timezone), 'INVALID_TIMEZONE')
  requireThat(typeof payload.lineageId === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/.test(payload.lineageId), 'INVALID_RECORD')
  // Review 2 F6: a projection this release cannot store would be dropped silently at the next export.
  // The archive must name exactly the known projections; a dataset 1 book has none of their rows.
  const extras = payload.extras
  requireThat(extras && typeof extras === 'object' && !Array.isArray(extras) &&
    canonical(Object.keys(extras).sort()) === canonical([...ACCOUNT_STORE_NAMES].sort()), 'ARCHIVE_UNKNOWN_PROJECTION')
  requireThat(payload.datasetVersion !== 1 || ACCOUNT_STORE_NAMES.every(store => Array.isArray(extras[store]) && !extras[store].length),
    'ARCHIVE_UNKNOWN_PROJECTION')
  const { balances, rows, totals } = verifyLedger(payload)
  requireThat(canonical(totals) === canonical(payload.totals), 'ARCHIVE_TOTALS_MISMATCH')
  return { payload, checksum: envelope.checksum, balances, rows, totals }
}

// Preview bound to the active context, as the engine's previewRestore: the user confirms what is shown, and staging
// accepts only that confirmation (review 2 F5). The context is copied before the first await.
export async function previewArchive(port, raw, expected, { digest = sha256 } = {}) {
  const context = Object.freeze({ generation: expected?.generation, activeBookId: expected?.activeBookId, revision: expected?.revision })
  const { checksum, totals, payload } = await decodeArchive(raw, digest)
  return { checksum, expected: context, totals, counts: { accounts: payload.accounts.length, events: payload.events.length },
    confirmation: await digest(canonical([checksum, context])) }
}

// F4 (Codex review of face6d3) — provenance of a migrated archive is verified, never assumed. No bypass:
//   no reader               → LEGACY_SOURCE_REQUIRED (unknown provenance is not "no source");
//   reader fails            → the error propagates (an unreadable origin is not an empty one);
//   origin with V4.2 data   → it must equal the archived source (else LEGACY_DIVERGED) and the book keeps guarding it;
//   origin without V4.2 data → staged without guard: there is nothing on this origin the book could diverge from.
// There is no cross-origin override. Integration: the reader must be the engine's own (single staging entry point).
export function legacyProvenance(payload, legacyReader) {
  if (payload.archive?.type !== 'v4.2') return { provenance: 'native', guard: false }
  requireThat(typeof legacyReader === 'function', 'LEGACY_SOURCE_REQUIRED')
  const existing = legacyReader()
  requireThat(Array.isArray(existing), 'LEGACY_SOURCE_UNREADABLE')
  if (!existing.some(([, value]) => value !== null)) return { provenance: 'origin-without-source', guard: false }
  requireThat(canonical(existing) === canonical(payload.archive.source), 'LEGACY_DIVERGED')
  return { provenance: 'same-source', guard: true }
}

// Stages an archive as an inactive candidate book. It writes the same rows and the same book record as the
// engine's own staging, so that engine.activate() and every later dispatch work unchanged.
// In the integration this would be a single `stageCompiled` entry point of the engine, not a copy.
export async function stageArchive(port, { bookId, raw, expected, confirmation, digest = sha256, legacyReader = null }) {
  // F5 — the compare-and-swap guard is captured BEFORE any await: a caller object mutated during the digest
  // cannot rebase the request onto a newer revision.
  const guard = Object.freeze({ generation: expected?.generation, activeBookId: expected?.activeBookId, revision: expected?.revision })
  const { payload, checksum, balances, rows } = await decodeArchive(raw, digest)
  // Review 2 F5: the confirmation binds this file to the context the user saw in the preview.
  requireThat(typeof confirmation === 'string' && await digest(canonical([checksum, guard])) === confirmation, 'RESTORE_CONFIRMATION_MISMATCH')
  const stores = [...CORE_STORES, ...ACCOUNT_STORE_NAMES]
  return port.transaction(stores, 'readwrite', async tx => {
    // An origin that never stored a book has no control row yet: the engine reads its initial values.
    const control = await tx.get('control', 'active') ?? { activeBookId: null, revision: 0, generation: 1, purge: null }
    requireThat(guard.generation === control.generation && guard.activeBookId === control.activeBookId &&
      guard.revision === control.revision, 'STALE_CONTEXT')
    requireThat(!control.purge, 'PURGE_PENDING')
    requireThat(!await tx.get('retired', bookId) && !(await tx.get('retired', payload.lineageId))?.lineage, 'RETIRED_BOOK')
    requireThat(!await tx.get('books', bookId), 'BOOK_EXISTS')
    const guardLegacy = legacyProvenance(payload, legacyReader).guard
    await tx.add('books', { id: bookId, lineageId: payload.lineageId, timezone: payload.timezone, status: 'candidate',
      purpose: 'restore', checksum, datasetVersion: payload.datasetVersion, preparedGeneration: control.generation,
      preparedRevision: control.revision, meta: payload.meta, guardLegacy, diverged: false,
      migrationKey: payload.archive?.type === 'v4.2' ? payload.archive.migrationKey : null })
    const add = async (store, list) => { for (const row of list) await tx.add(store, { ...row, bookId }) }
    await add('accounts', payload.accounts)
    await add('journal', payload.events)
    await add('postings', rows)
    await add('balances', [...balances].map(([accountId, minor]) => ({ accountId, minor: minor.toString() })))
    await add('audit', payload.audit)
    await add('claims', payload.claims)
    for (const store of ACCOUNT_STORE_NAMES) await add(store, payload.extras[store] ?? [])
    if (payload.archive !== null) await tx.add('archives', { bookId, id: 'source', value: payload.archive })
    return { bookId, checksum, totals: payload.totals }
  })
}

// D22 — optional legacy export during the transition. The legacy file is the command log; it is produced only if the
// release that reads legacy files (the frozen decoder) rebuilds EXACTLY the archived book from it. Otherwise it refuses
// with LEGACY_EXPORT_LOSSY and names what would differ: never a silently incomplete conversion.
export async function exportLegacyIfLossless(raw, { decoder, digest = sha256 } = {}) {
  const { payload } = await decodeArchive(raw, digest)
  const legacy = decoder ?? await import('./frozen/r245bf7e/engine/application/snapshot.js')
  const snapshot = { datasetVersion: payload.datasetVersion, metricsVersion: 1, lineageId: payload.lineageId,
    timezone: payload.timezone, archive: payload.archive, log: payload.audit.map(({ command, clock }) => ({ command, clock })) }
  let compiled
  try { compiled = await legacy.compileSnapshot(copyJSON(snapshot)) } catch (error) {
    throw Object.assign(new Error('LEGACY_EXPORT_LOSSY'), { code: 'LEGACY_EXPORT_LOSSY', differences: ['replay: ' + (error.code ?? error.message)] })
  }
  const same = (a, b) => canonical(a) === canonical(b)
  const differences = Object.entries({
    meta: same(compiled.meta, payload.meta), events: same(compiled.events, payload.events), audit: same(compiled.audit, payload.audit),
    accounts: same(byId(compiled.accounts), payload.accounts), claims: same(byClaim(compiled.claims), payload.claims),
    extras: Object.keys(payload.extras).every(store => same(byId(compiled.extras[store] ?? []), payload.extras[store]))
  }).filter(([, equal]) => !equal).map(([part]) => part)
  if (differences.length) throw Object.assign(new Error('LEGACY_EXPORT_LOSSY'), { code: 'LEGACY_EXPORT_LOSSY', differences })
  return legacy.encodeBackup(snapshot, digest)
}
