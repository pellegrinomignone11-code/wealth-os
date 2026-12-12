// Codex second independent review of PR #2 (commit 5414ab6). Numbering is the reviewer's (R2-F1 … R2-F6).
// Each test reproduces the scenario described in the review on the current commit.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createEngine } from '../application/engine.js'
import { canonical, sha256 } from '../application/canonical.js'
import { memoryStore } from '../persistence/memory.js'
import { ACCOUNT_STORE_NAMES } from '../accounts/schema.js'
import { clock as accountsClock, movement } from '../accounts/fixtures.js'
import { decodeArchive, exportArchive, previewArchive, stageArchive } from './ledger-archive.js'
import { legacyProvenance } from './ledger-archive.js'

const corpus = new URL('./corpus/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('manifest.json', corpus), 'utf8'))
const read = suffix => readFileSync(new URL(manifest.members.find(m => m.file.endsWith(suffix)).file, corpus), 'utf8')

async function restoreLegacy(raw, port = memoryStore()) {
  const e = createEngine(port, { accountsEnabled: true, clock: accountsClock })
  const p = await e.previewRestore(raw)
  const staged = await e.stageRestore({ raw, bookId: 'legacy', expected: p.expected, confirmation: p.confirmation })
  await e.activate('legacy', p.expected, staged.checksum)
  return { e, port }
}
async function archiveOf(suffix) {
  const { e, port } = await restoreLegacy(read(suffix))
  return { e, port, raw: await exportArchive(port) }
}
async function reseal(raw, change) {
  const envelope = JSON.parse(raw)
  const payload = structuredClone(envelope.payload)
  change(payload)
  return canonical({ ...envelope, payload, checksum: await sha256(canonical(payload)) })
}
async function restoreArchive(raw, port = memoryStore()) {
  const e = createEngine(port, { accountsEnabled: true, clock: accountsClock })
  const expected = await e.context()
  const { confirmation } = await previewArchive(port, raw, expected)
  const staged = await stageArchive(port, { bookId: 'restored', raw, expected, confirmation })
  await e.activate('restored', expected, staged.checksum)
  return { e, port }
}

test('R2-F1: every timezone the decoder accepts keeps the activated book readable; the others are refused', async () => {
  const { raw } = await archiveOf('dataset2-accounts.backup.json')
  for (const zone of ['Europe/Rome', 'UTC', 'utc', 'europe/rome', 'EST5EDT', 'Mars/Olympus_Mons', 'Etc/Unknown', 'Z', '', 'x'.repeat(65)]) {
    const candidate = await reseal(raw, p => { p.timezone = zone })
    const accepted = await decodeArchive(candidate).then(() => true, error => {
      assert.equal(error.code, 'INVALID_TIMEZONE', zone)
      return false
    })
    if (!accepted) continue
    const { e } = await restoreArchive(candidate)
    await e.accountsView()
    await e.query()
  }
})

test('R2-F2: a missing card-event claim on a capture, or any single missing claim, is refused', async () => {
  const { raw } = await archiveOf('dataset2-accounts.backup.json')
  const { claims } = JSON.parse(raw).payload
  const capture = claims.find(c => c.type === 'card-event' && c.value.holdId)
  assert.ok(capture, 'the corpus contains a hold capture')
  await assert.rejects(decodeArchive(await reseal(raw, p => {
    p.claims = p.claims.filter(c => !(c.type === capture.type && c.key === capture.key))
  })), { code: 'KERNEL_CLAIM' })
  // Completeness of every claim that governs future writes: drop them one at a time.
  for (const claim of claims) {
    await assert.rejects(decodeArchive(await reseal(raw, p => {
      p.claims = p.claims.filter(c => !(c.type === claim.type && c.key === claim.key))
    })), { code: 'KERNEL_CLAIM' }, `missing ${claim.type} ${claim.key}`)
  }
})

test('R2-F3: omitting any single month still closed by the audit is refused', async () => {
  const { raw } = await archiveOf('dataset1-core.backup.json')
  const { closed } = JSON.parse(raw).payload.meta
  assert.ok(closed.length >= 1, 'the corpus contains a closed month')
  for (const month of closed) {
    await assert.rejects(decodeArchive(await reseal(raw, p => { p.meta = { ...p.meta, closed: p.meta.closed.filter(m => m !== month) } })),
      { code: 'KERNEL_META' }, month)
  }
})

test('R2-F4: with a divergent V4.2 source the archive path refuses exactly like the legacy path', async () => {
  const migrated = 'codex-phase01-migrazione.backup.json'
  const { raw } = await archiveOf(migrated)
  const source = JSON.parse(raw).payload.archive.source
  const changed = source.findIndex(([, value]) => value !== null)
  const divergent = () => source.map(([key, value], i) => [key, i === changed ? value + ' ' : value])
  const legacy = createEngine(memoryStore(), { accountsEnabled: true, clock: accountsClock, legacyReader: divergent })
  const p = await legacy.previewRestore(read(migrated))
  await assert.rejects(legacy.stageRestore({ raw: read(migrated), bookId: 'l', expected: p.expected, confirmation: p.confirmation }), { code: 'LEGACY_DIVERGED' })
  const port = memoryStore()
  const expected = await createEngine(port, { accountsEnabled: true, clock: accountsClock }).context()
  const { confirmation } = await previewArchive(port, raw, expected)
  await assert.rejects(stageArchive(port, { bookId: 'a', raw, expected, confirmation, legacyReader: divergent }), { code: 'LEGACY_DIVERGED' })
})

test('R3-F4 (Codex review of face6d3): a migrated archive is never staged without verifying its source; no bypass', async () => {
  const migrated = 'codex-phase01-migrazione.backup.json'
  const { raw } = await archiveOf(migrated)
  const source = JSON.parse(raw).payload.archive.source
  const changed = source.findIndex(([, value]) => value !== null)
  const divergent = () => source.map(([key, value], i) => [key, i === changed ? value + ' ' : value])
  const port = memoryStore()
  const engine = createEngine(port, { accountsEnabled: true, clock: accountsClock, legacyReader: divergent })
  const expected = await engine.context()
  const { confirmation } = await previewArchive(port, raw, expected)
  // Omitting the reader was the bypass: it disarmed the guard and activation then reported compatible=true.
  for (const legacyReader of [undefined, null, 'yes']) {
    await assert.rejects(stageArchive(port, { bookId: 'a', raw, expected, confirmation, legacyReader }), { code: 'LEGACY_SOURCE_REQUIRED' })
  }
  await assert.rejects(stageArchive(port, { bookId: 'a', raw, expected, confirmation, legacyReader: () => { throw Object.assign(new Error('READ'), { code: 'READ' }) } }), { code: 'READ' })
  await assert.rejects(stageArchive(port, { bookId: 'a', raw, expected, confirmation, legacyReader: divergent }), { code: 'LEGACY_DIVERGED' })
  assert.equal((await engine.catalog()).books.length, 0, 'no candidate was written')
  // Same source: guarded (the engine keeps checking it with its own reader after activation); no V4.2 data: nothing to guard.
  assert.deepEqual(legacyProvenance(JSON.parse(raw).payload, () => source), { provenance: 'same-source', guard: true })
  assert.deepEqual(legacyProvenance(JSON.parse(raw).payload, () => []), { provenance: 'origin-without-source', guard: false })
})

test('R2-F5: the confirmation binds the archive to the previewed context; a rebased or missing one is refused', async () => {
  const { e, port, raw } = await archiveOf('dataset2-accounts.backup.json')
  const seen = await e.context()
  const { confirmation } = await previewArchive(port, raw, seen)
  await e.dispatch(movement('concurrent', 'expense', { accountId: 'bank', categoryId: 'expense', minor: '1' }), seen)
  const now = await e.context()
  await assert.rejects(stageArchive(port, { bookId: 'rebased', raw, expected: now, confirmation }), { code: 'RESTORE_CONFIRMATION_MISMATCH' })
  await assert.rejects(stageArchive(port, { bookId: 'stale', raw, expected: seen, confirmation }), { code: 'STALE_CONTEXT' })
  await assert.rejects(stageArchive(port, { bookId: 'none', raw, expected: now }), { code: 'RESTORE_CONFIRMATION_MISMATCH' })
  const other = await previewArchive(port, await reseal(raw, p => { p.producer = 'other' }), now)
  await assert.rejects(stageArchive(port, { bookId: 'other', raw, expected: now, confirmation: other.confirmation }), { code: 'RESTORE_CONFIRMATION_MISMATCH' })
  assert.equal((await e.catalog()).books.length, 1, 'no candidate was written')
})

test('R2-F6: unknown format versions and unrepresentable projections are refused before anything is written', async () => {
  const { raw } = await archiveOf('dataset2-accounts.backup.json')
  const envelope = JSON.parse(raw)
  assert.ok(raw.includes('"formatVersion":1,'))
  for (const formatVersion of ['0', '-1', '1.5', '"1"', 'null']) {
    await assert.rejects(decodeArchive(raw.replace('"formatVersion":1,', `"formatVersion":${formatVersion},`)),
      { code: 'INCOMPATIBLE_BACKUP' }, formatVersion)
  }
  const unknown = await reseal(raw, p => { p.extras.futureProjection = [{ id: 'row-1' }] })
  await assert.rejects(decodeArchive(unknown), { code: 'ARCHIVE_UNKNOWN_PROJECTION' })
  const port = memoryStore()
  await assert.rejects(stageArchive(port, { bookId: 'x', raw: unknown, expected: { generation: 1, activeBookId: null, revision: 0 }, confirmation: 'x' }),
    { code: 'ARCHIVE_UNKNOWN_PROJECTION' })
  await assert.rejects(decodeArchive(await reseal(raw, p => { delete p.extras.holds })), { code: 'ARCHIVE_UNKNOWN_PROJECTION' })
  const core = await archiveOf('dataset1-core.backup.json')
  await assert.rejects(decodeArchive(await reseal(core.raw, p => { p.extras.holds = [structuredClone(envelope.payload.extras.holds[0])] })),
    { code: 'ARCHIVE_UNKNOWN_PROJECTION' })
})

test('R2 residual: a Phase 01 database without account stores exports with accounts: false', async () => {
  const core = await archiveOf('dataset1-core.backup.json')
  // A version 1 IndexedDB has no account stores: opening a transaction on them fails like the native adapter.
  const phase01 = {
    transaction(stores, mode, run) {
      if (stores.some(store => ACCOUNT_STORE_NAMES.includes(store))) throw Object.assign(new Error('STORAGE_ERROR'), { code: 'STORAGE_ERROR' })
      return core.port.transaction(stores, mode, run)
    }
  }
  await assert.rejects(exportArchive(phase01), { code: 'STORAGE_ERROR' })
  assert.equal(await exportArchive(phase01, { accounts: false }), core.raw, 'same archive, without touching account stores')
  const accounts = await archiveOf('dataset2-accounts.backup.json')
  await assert.rejects(exportArchive(accounts.port, { accounts: false }), { code: 'ARCHIVE_SCHEMA_MISMATCH' })
})
