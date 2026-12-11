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
const PAYLOAD_FIELDS = ['datasetVersion', 'lineageId', 'timezone', 'producer', 'meta', 'accounts', 'events', 'audit',
  'claims', 'extras', 'archive', 'totals']
const strip = rows => rows.map(({ bookId, ...row }) => row)
const byId = rows => [...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const byClaim = rows => [...rows].sort((a, b) => {
  const x = canonical([a.type, a.key]), y = canonical([b.type, b.key])
  return x < y ? -1 : x > y ? 1 : 0
})

// Reads the active (or named) book straight from storage. No planner is involved.
export async function exportArchive(port, { bookId, producer = 'prototype', digest = sha256 } = {}) {
  const payload = await port.transaction([...CORE_STORES, ...ACCOUNT_STORE_NAMES], 'readonly', async tx => {
    const control = await tx.get('control', 'active')
    const id = bookId ?? control?.activeBookId
    requireThat(id && !control?.purge, 'NO_ACTIVE_BOOK')
    const book = await tx.get('books', id)
    requireThat(book && book.status !== 'candidate', 'BOOK_NOT_AVAILABLE')
    const extras = {}
    for (const store of ACCOUNT_STORE_NAMES) extras[store] = byId(strip(await tx.list(store, [id])))
    return {
      datasetVersion: book.datasetVersion ?? 1, lineageId: book.lineageId, timezone: book.timezone, producer,
      meta: book.meta, accounts: byId(strip(await tx.list('accounts', [id]))),
      events: strip(await tx.list('journal', [id])), audit: strip(await tx.list('audit', [id])),
      claims: byClaim(strip(await tx.list('claims', [id]))), extras,
      archive: (await tx.get('archives', [id, 'source']))?.value ?? null
    }
  })
  payload.totals = verifyLedger(payload).totals
  const body = canonical(payload)
  return canonical({ format: ARCHIVE_FORMAT, formatVersion: ARCHIVE_VERSION, algorithm: 'SHA-256',
    checksum: await digest(body), payload: JSON.parse(body) })
}

export function isArchive(raw) {
  try { return JSON.parse(raw)?.format === ARCHIVE_FORMAT } catch { return false }
}

// Integrity first (size, JSON, canonical form, checksum), then the kernel. Returns the rows to stage.
export async function decodeArchive(raw, digest = sha256) {
  requireThat(typeof raw === 'string' && new TextEncoder().encode(raw).length <= MAX_BACKUP_BYTES, 'BACKUP_SIZE')
  let envelope
  try { envelope = JSON.parse(raw) } catch { requireThat(false, 'INVALID_JSON') }
  requireThat(envelope && envelope.format === ARCHIVE_FORMAT && envelope.algorithm === 'SHA-256', 'INCOMPATIBLE_BACKUP')
  requireThat(Number.isSafeInteger(envelope.formatVersion) && envelope.formatVersion <= ARCHIVE_VERSION, 'BACKUP_FROM_NEWER_RELEASE')
  requireThat(typeof envelope.checksum === 'string' && envelope.checksum === await digest(canonical(envelope.payload)), 'CHECKSUM_MISMATCH')
  requireThat(raw.trim() === canonical(envelope), 'NON_CANONICAL_BACKUP')
  const payload = copyJSON(envelope.payload)
  requireThat(Object.keys(payload).every(key => PAYLOAD_FIELDS.includes(key)) && PAYLOAD_FIELDS.every(key => key in payload), 'INVALID_RECORD')
  const { balances, rows, totals } = verifyLedger(payload)
  requireThat(canonical(totals) === canonical(payload.totals), 'ARCHIVE_TOTALS_MISMATCH')
  return { payload, checksum: envelope.checksum, balances, rows, totals }
}

// Stages an archive as an inactive candidate book. It writes the same rows and the same book record as the
// engine's own staging, so that engine.activate() and every later dispatch work unchanged.
// In the integration this would be a single `stageCompiled` entry point of the engine, not a copy.
export async function stageArchive(port, { bookId, raw, expected, digest = sha256 }) {
  const { payload, checksum, balances, rows } = await decodeArchive(raw, digest)
  const stores = [...CORE_STORES, ...ACCOUNT_STORE_NAMES]
  return port.transaction(stores, 'readwrite', async tx => {
    // An origin that never stored a book has no control row yet: the engine reads its initial values.
    const control = await tx.get('control', 'active') ?? { activeBookId: null, revision: 0, generation: 1, purge: null }
    requireThat(expected?.generation === control.generation && expected?.activeBookId === control.activeBookId &&
      expected?.revision === control.revision, 'STALE_CONTEXT')
    requireThat(!control.purge, 'PURGE_PENDING')
    requireThat(!await tx.get('retired', bookId) && !(await tx.get('retired', payload.lineageId))?.lineage, 'RETIRED_BOOK')
    requireThat(!await tx.get('books', bookId), 'BOOK_EXISTS')
    await tx.add('books', { id: bookId, lineageId: payload.lineageId, timezone: payload.timezone, status: 'candidate',
      purpose: 'restore', checksum, datasetVersion: payload.datasetVersion, preparedGeneration: control.generation,
      preparedRevision: control.revision, meta: payload.meta, guardLegacy: false, diverged: false,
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
