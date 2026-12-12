// Workstream A — backups that survive future planner changes.
// "Future planner" = a copy of the engine with ONE plausible rule tightened, built in a temporary folder.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createEngine } from '../application/engine.js'
import { decodeBackup } from '../application/snapshot.js'
import { canonical } from '../application/canonical.js'
import { memoryStore } from '../persistence/memory.js'
import { clock as accountsClock, movement } from '../accounts/fixtures.js'
import { decodeArchive, exportArchive, exportLegacyIfLossless, legacyProvenance, previewArchive, stageArchive } from './ledger-archive.js'
// An origin that never held V4.2 data: its reader answers, with nothing in it (Codex review of face6d3: never omitted).
const noLegacy = () => []
import { sha256 } from '../application/canonical.js'

const root = fileURLToPath(new URL('../..', import.meta.url))
const corpusDir = join(root, 'engine/compat/corpus')
const manifest = JSON.parse(readFileSync(join(corpusDir, 'manifest.json'), 'utf8'))
const read = file => readFileSync(join(corpusDir, file), 'utf8')

// Two realistic future edits: a stricter sensitive-data filter (9+ digits) and dividends without withholding lines.
const MUTATIONS = {
  sensitive: ['engine/accounts/domain.js', '\\d(?:[ -]*\\d){12,}', '\\d(?:[ -]*\\d){8,}'],
  dividend: ['engine/domain/ledger.js', "all((_, i) => cash(i, true) || matching(i, 'income', false) ||\n        matching(i, 'expense', true)), 'INVALID_DIVIDEND'",
    "all((_, i) => cash(i, true) || matching(i, 'income', false)), 'INVALID_DIVIDEND'"]
}
async function futureEngine(...names) {
  const dir = mkdtempSync(join(tmpdir(), 'wealth-future-'))
  for (const folder of ['engine', 'js']) cpSync(join(root, folder), join(dir, folder), { recursive: true })
  for (const name of names) {
    const [file, before, after] = MUTATIONS[name]
    const text = readFileSync(join(dir, file), 'utf8')
    assert.ok(text.includes(before), 'mutation target missing: ' + name)
    writeFileSync(join(dir, file), text.replace(before, after))
  }
  const load = path => import(pathToFileURL(join(dir, path)).href)
  return { ...await load('engine/application/engine.js'), ...await load('engine/application/snapshot.js') }
}
const frozen = () => import('./frozen/r245bf7e/engine/application/snapshot.js')

async function restoreLegacy(engineFactory, raw, bookId, port = memoryStore()) {
  const e = engineFactory(port, { accountsEnabled: true, clock: accountsClock })
  const p = await e.previewRestore(raw)
  const staged = await e.stageRestore({ raw, bookId, expected: p.expected, confirmation: p.confirmation })
  await e.activate(bookId, p.expected, staged.checksum)
  return { e, port }
}
// The archive path is preview → confirmation → stage, as the engine's restore (review 2 F5).
const confirm = async (raw, expected) => (await previewArchive(null, raw, expected)).confirmation
async function restoreArchive(engineFactory, raw, bookId, port = memoryStore()) {
  const e = engineFactory(port, { accountsEnabled: true, clock: accountsClock })
  const expected = await e.context()
  const staged = await stageArchive(port, { bookId, raw, expected, confirmation: await confirm(raw, expected), legacyReader: noLegacy })
  await e.activate(bookId, expected, staged.checksum)
  return { e, port }
}

test('A1 corpus: every released backup is immutable and decodes to its recorded totals', async () => {
  const files = readdirSync(corpusDir).filter(file => file.endsWith('.backup.json')).sort()
  assert.deepEqual(files, manifest.members.map(m => m.file).sort(), 'every corpus file is listed in the manifest')
  for (const member of manifest.members) {
    const raw = read(member.file)
    assert.equal(createHash('sha256').update(raw).digest('hex'), member.sha256, 'released file changed: ' + member.file)
    const { snapshot, compiled } = await decodeBackup(raw)
    assert.equal(snapshot.datasetVersion, member.datasetVersion)
    assert.equal(compiled.events.length, member.events)
    assert.deepEqual(Object.fromEntries(Object.entries(compiled.totals).map(([k, v]) => [k, v.toString()])), member.totals, member.file)
  }
})

test('A2 REPRODUCED: a stricter future rule rejects valid backups and blocks the export of an existing book', async () => {
  const future = await futureEngine('sensitive', 'dividend')
  const accounts = manifest.members.find(m => m.file.endsWith('dataset2-accounts.backup.json'))
  const core = manifest.members.find(m => m.file.endsWith('dataset1-core.backup.json'))
  await assert.rejects(future.decodeBackup(read(accounts.file)), { code: 'SENSITIVE_TEXT' })
  await assert.rejects(future.decodeBackup(read(core.file)), { code: 'INVALID_DIVIDEND' })
  // A book restored today, opened tomorrow by the future release: its export fails during replay.
  const { port } = await restoreLegacy(createEngine, read(accounts.file), 'today')
  const tomorrow = future.createEngine(port, { accountsEnabled: true, clock: accountsClock })
  assert.equal((await tomorrow.query()).totals.cash, accounts.totals.cash, 'the stored book itself is intact')
  await assert.rejects(tomorrow.exportBackup(), { code: 'SENSITIVE_TEXT' })
})

test('A3 frozen decoder: legacy backups still decode after the live planner changes', async () => {
  const { decodeBackup: decodeFrozen } = await frozen()
  for (const member of manifest.members) {
    const { compiled } = await decodeFrozen(read(member.file))
    assert.deepEqual(Object.fromEntries(Object.entries(compiled.totals).map(([k, v]) => [k, v.toString()])), member.totals, member.file)
  }
  const sums = JSON.parse(readFileSync(new URL('./frozen/r245bf7e/FROZEN.json', import.meta.url), 'utf8'))
  for (const [path, sha] of Object.entries(sums.files)) assert.equal(createHash('sha256')
    .update(readFileSync(new URL('./frozen/r245bf7e/' + path, import.meta.url))).digest('hex'), sha, 'frozen file edited: ' + path)
})

test('A4 archive: export without replay, restore under a changed planner, identical book, journal and audit', async () => {
  const future = await futureEngine('sensitive', 'dividend')
  for (const member of manifest.members) {
    const { port } = await restoreLegacy(createEngine, read(member.file), 'legacy')
    const raw = await exportArchive(port, { producer: 'test' })
    const decoded = await decodeArchive(raw)
    assert.deepEqual(decoded.totals, member.totals, member.file)
    const { e, port: second } = await restoreArchive(future.createEngine, raw, 'from-archive')
    assert.deepEqual((await e.query()).totals, member.totals, 'live totals after archive restore: ' + member.file)
    assert.equal(await exportArchive(second, { producer: 'test' }), raw, 'archive round trip is byte-stable: ' + member.file)
    const dump = async (p, id) => p.transaction(['journal', 'audit', 'claims', 'postings', 'balances'], 'readonly', async tx =>
      canonical(await Promise.all(['journal', 'audit', 'claims', 'postings', 'balances']
        .map(async store => (await tx.list(store, [id])).map(({ bookId, ...row }) => row)))))
    assert.equal(await dump(second, 'from-archive'), await dump(port, 'legacy'), 'stored rows identical: ' + member.file)
  }
})

test('A5 archive: a restored book keeps working with new commands under the future planner', async () => {
  const future = await futureEngine('sensitive')
  const accounts = manifest.members.find(m => m.file.endsWith('dataset2-accounts.backup.json'))
  const { port } = await restoreLegacy(createEngine, read(accounts.file), 'legacy')
  const { e } = await restoreArchive(future.createEngine, await exportArchive(port), 'next')
  const before = BigInt((await e.query()).totals.cash)
  await e.dispatch(movement('after-restore', 'expense', { accountId: 'bank', categoryId: 'expense', minor: '100' }), await e.context())
  assert.equal(BigInt((await e.query()).totals.cash), before - 100n)
  await assert.rejects(e.dispatch(movement('rejected', 'expense', { accountId: 'bank', categoryId: 'expense', minor: '100',
    reason: 'rif 123456789' }), await e.context()), { code: 'SENSITIVE_TEXT' }, 'the new rule applies to NEW commands only')
})

test('A6 archive integrity: tampering, truncation, broken references and imbalance are rejected', async () => {
  const accounts = manifest.members.find(m => m.file.endsWith('dataset2-accounts.backup.json'))
  const { port } = await restoreLegacy(createEngine, read(accounts.file), 'legacy')
  const raw = await exportArchive(port)
  const envelope = JSON.parse(raw)
  const reseal = async payload => canonical({ ...envelope, payload, checksum: await (await import('../application/canonical.js')).sha256(canonical(payload)) })
  const edit = async change => { const payload = structuredClone(envelope.payload); change(payload); return reseal(payload) }
  await assert.rejects(decodeArchive(raw.replace('"minor":"150"', '"minor":"151"')), { code: 'CHECKSUM_MISMATCH' })
  await assert.rejects(decodeArchive(raw.slice(0, raw.length - 10)), { code: 'INVALID_JSON' })
  await assert.rejects(decodeArchive(raw.replace(ARCHIVE_FORMAT_RE, 'x')), { code: 'INCOMPATIBLE_BACKUP' })
  await assert.rejects(decodeArchive(canonical({ ...envelope, formatVersion: 99 })), { code: 'BACKUP_FROM_NEWER_RELEASE' })
  await assert.rejects(decodeArchive(await edit(p => { p.events[3].postings[0].minor = String(BigInt(p.events[3].postings[0].minor) + 1n) })), { code: 'KERNEL_UNBALANCED' })
  await assert.rejects(decodeArchive(await edit(p => { p.events[3].postings[0].accountId = 'ghost' })), { code: 'KERNEL_REFERENCE' })
  await assert.rejects(decodeArchive(await edit(p => { p.events.splice(2, 1) })), { code: 'KERNEL_SEQUENCE' })
  await assert.rejects(decodeArchive(await edit(p => { p.extras.cardInstruments[0].contractId = 'ghost' })), { code: 'KERNEL_REFERENCE' })
  await assert.rejects(decodeArchive(await edit(p => { p.totals.cash = '1' })), { code: 'ARCHIVE_TOTALS_MISMATCH' })
  await assert.rejects(decodeArchive(await edit(p => { p.audit.pop() })), { code: 'KERNEL_META' })
  // A failed restore leaves the active book untouched.
  const e = createEngine(port, { accountsEnabled: true, clock: accountsClock })
  const before = await e.query()
  await assert.rejects(stageArchive(port, { bookId: 'bad', raw: await edit(p => { p.events[3].postings[0].accountId = 'ghost' }), expected: await e.context() }))
  assert.deepEqual(await e.query(), before)
  assert.equal((await e.catalog()).books.length, 1)
})
const ARCHIVE_FORMAT_RE = 'wealth-os.ledger-archive'

async function archiveOf(file) {
  const { port } = await restoreLegacy(createEngine, read(file), 'legacy')
  return { port, raw: await exportArchive(port) }
}
async function reseal(raw, change) {
  const envelope = JSON.parse(raw)
  const payload = structuredClone(envelope.payload)
  change(payload)
  return canonical({ ...envelope, payload, checksum: await sha256(canonical(payload)) })
}
const accountsFile = () => manifest.members.find(m => m.file.endsWith('dataset2-accounts.backup.json')).file

test('A7 D22: optional legacy export reproduces every released backup byte for byte', async () => {
  for (const member of manifest.members) {
    const { raw } = await archiveOf(member.file)
    assert.equal(await exportLegacyIfLossless(raw), read(member.file), member.file)
  }
})

test('A8 D22: a book the legacy release cannot rebuild exactly is refused, never converted partially', async () => {
  const { raw } = await archiveOf(accountsFile())
  const future = await reseal(raw, p => {
    const sequence = p.audit.length + 1
    p.audit.push({ sequence, command: { id: 'future-command', action: 'budget.allocate', amount: '100' },
      clock: p.audit.at(-1).clock, result: { id: 'future-command' } })
    p.claims.push({ type: 'command', key: 'future-command', value: sequence })
    p.claims.sort((a, b) => canonical([a.type, a.key]) < canonical([b.type, b.key]) ? -1 : 1)
    p.meta = { ...p.meta, entries: sequence }
  })
  await decodeArchive(future) // structurally valid for the kernel: unknown commands are allowed forward
  await assert.rejects(exportLegacyIfLossless(future), error => error.code === 'LEGACY_EXPORT_LOSSY' &&
    error.differences.some(d => d.includes('INVALID_COMMAND')))
})

test('A9 semantic coherence: structurally balanced but meaningless archives are rejected', async () => {
  const { raw } = await archiveOf(accountsFile())
  const cases = {
    'event listed by no command': p => { p.events.at(-1).commandId = p.audit[0].command.id },
    'double reversal claim': p => { p.claims.find(c => c.type === 'reversal').value = p.events[1].id },
    'refund above original': p => { const r = p.events.find(e => e.kind === 'refund'); r.postings.forEach(l => { l.minor = String(BigInt(l.minor) * 4n) }) },
    'hold remaining above amount': p => { p.extras.holds[0].remaining = '999999' },
    'open hold already captured': p => { const h = p.extras.holds.find(x => x.state === 'open'); h.remaining = '1' },
    'reconciliation pointing at an expense': p => { p.extras.reconciliations.find(r => r.eventId).eventId = 'coffee' },
    'creation time rewritten': p => { p.events[4].createdAt = '2030-01-01T00:00:00.000Z' },
    'unknown dataset': p => { p.datasetVersion = 7 }
  }
  for (const [name, change] of Object.entries(cases)) {
    await assert.rejects(decodeArchive(await reseal(raw, change)), error => /^(KERNEL_|ARCHIVE_|BACKUP_FROM_NEWER)/.test(error.code), name)
  }
})

test('A10 interrupted restore: a failure in the middle of staging leaves no candidate and the active book intact', async () => {
  const { raw } = await archiveOf(accountsFile())
  let writes = 0
  const port = memoryStore({ beforeOperation: ({ action }) => { if (action === 'add' && ++writes === 400) throw Object.assign(new Error('ABORTED'), { code: 'ABORTED' }) } })
  const e = createEngine(port, { accountsEnabled: true, clock: accountsClock })
  const expected = await e.context()
  const first = await stageArchive(port, { bookId: 'first', raw, expected, confirmation: await confirm(raw, expected) , legacyReader: noLegacy })
  await e.activate('first', expected, first.checksum)
  const before = { query: await e.query(), catalog: await e.catalog() }
  const second = await e.context()
  await assert.rejects(stageArchive(port, { bookId: 'second', raw, expected: second, confirmation: await confirm(raw, second) , legacyReader: noLegacy }), { code: 'ABORTED' })
  assert.deepEqual(await e.query(), before.query)
  assert.deepEqual(await e.catalog(), before.catalog)
  // The same file can then be staged again from a clean state.
  writes = -1e9
  const retry = await stageArchive(port, { bookId: 'second', raw, expected: second, confirmation: await confirm(raw, second) , legacyReader: noLegacy })
  assert.equal(retry.checksum, first.checksum)
})

test('A11 hostile archives: oversized collections are refused before staging', async () => {
  const { raw } = await archiveOf(accountsFile())
  const many = await reseal(raw, p => { p.extras.holds = Array.from({ length: 100_001 }, (_, i) => ({ ...p.extras.holds[0], id: 'h' + i })) })
  await assert.rejects(decodeArchive(many), { code: 'KERNEL_LIMIT' })
  await assert.rejects(decodeArchive('x'.repeat(192 * 1024 * 1024 + 1)), { code: 'BACKUP_SIZE' })
  const deep = JSON.parse(raw); let node = deep.payload.meta; for (let i = 0; i < 120; i++) node = node.nested = {}
  await assert.rejects(decodeArchive(JSON.stringify(deep)), { code: 'DOCUMENT_TOO_DEEP' })
})

// Codex independent review of e15fd65 (PR #2): one regression test per finding, reproduced as described.
const migrationFile = () => manifest.members.find(m => m.file === 'codex-phase01-migrazione.backup.json').file

test('F1 versions and recovery: unknown dataset and unresolvable timezone are refused before staging', async () => {
  const { raw } = await archiveOf(accountsFile())
  await assert.rejects(decodeArchive(await reseal(raw, p => { p.datasetVersion = 3 })), { code: 'BACKUP_FROM_NEWER_RELEASE' })
  await assert.rejects(decodeArchive(await reseal(raw, p => { p.timezone = 'Mars/Olympus_Mons' })), { code: 'INVALID_TIMEZONE' })
  await assert.rejects(decodeArchive(await reseal(raw, p => { p.lineageId = '../../etc' })), { code: 'INVALID_RECORD' })
})

test('F2 operational claims: missing, extra, altered or unknown claims are refused', async () => {
  const { raw } = await archiveOf(accountsFile())
  const drop = type => p => { p.claims = p.claims.filter(c => c.type !== type) }
  for (const type of ['refund-total', 'reversal', 'opening', 'posted', 'card-event', 'contract-liability',
    'reconciliation-resolution', 'reconciliation-head', 'reconciliation-reversal']) {
    await assert.rejects(decodeArchive(await reseal(raw, drop(type))), { code: 'KERNEL_CLAIM' }, 'missing ' + type)
  }
  await assert.rejects(decodeArchive(await reseal(raw, p => { p.claims.find(c => c.type === 'refund-total').value = { expense: '1' } })), { code: 'KERNEL_CLAIM' })
  await assert.rejects(decodeArchive(await reseal(raw, p => { p.claims.find(c => c.type === 'card-event' && c.value.holdId).value.holdId = null })), { code: 'KERNEL_CLAIM' })
  await assert.rejects(decodeArchive(await reseal(raw, p => { p.claims.push({ type: 'future-claim', key: 'x', value: true }) })), { code: 'KERNEL_CLAIM' })
  // The exploit Codex reproduced: without the cumulative refund claim the planner would accept a second full refund.
  const exploited = await reseal(raw, drop('refund-total'))
  await assert.rejects(stageArchive(memoryStore(), { bookId: 'x', raw: exploited, expected: { generation: 1, activeBookId: null, revision: 0 } }), { code: 'KERNEL_CLAIM' })
})

test('F3 closed periods: meta must match the closes and reopens recorded in the audit', async () => {
  const core = manifest.members.find(m => m.file.endsWith('dataset1-core.backup.json')).file
  const { raw } = await archiveOf(core)
  await assert.rejects(decodeArchive(await reseal(raw, p => { p.meta = { ...p.meta, closed: [] } })), { code: 'KERNEL_META' })
  await assert.rejects(decodeArchive(await reseal(raw, p => { p.meta = { ...p.meta, closed: ['2026-03', '2026-04'] } })), { code: 'KERNEL_META' })
  await assert.rejects(decodeArchive(await reseal(raw, p => { p.meta = { ...p.meta, lastDate: '2026-01-01' } })), { code: 'KERNEL_META' })
})

test('F4 V4.2 provenance: a divergent local V4.2 source blocks archive staging, as legacy staging does', async () => {
  const { raw } = await archiveOf(migrationFile())
  const source = JSON.parse(raw).payload.archive.source
  const fresh = () => ({ generation: 1, activeBookId: null, revision: 0 })
  const changed = source.findIndex(([, value]) => value !== null)
  const divergent = () => source.map(([key, value], i) => [key, i === changed ? value + ' ' : value])
  const confirmation = await confirm(raw, fresh())
  await assert.rejects(stageArchive(memoryStore(), { bookId: 'x', raw, expected: fresh(), confirmation, legacyReader: divergent }), { code: 'LEGACY_DIVERGED' })
  const port = memoryStore()
  await stageArchive(port, { bookId: 'x', raw, expected: fresh(), confirmation, legacyReader: () => source })
  const book = await port.transaction(['books'], 'readonly', tx => tx.get('books', 'x'))
  assert.equal(book.guardLegacy, true, 'the activated book keeps guarding the V4.2 source')
})

test('F5 compare-and-swap: a context object mutated during the digest cannot rebase the request', async () => {
  const { raw, port } = await archiveOf(accountsFile())
  const e = createEngine(port, { accountsEnabled: true, clock: accountsClock })
  const expected = { ...await e.context() }
  const confirmation = await confirm(raw, expected)
  const digest = async text => {
    await e.dispatch(movement('during-digest', 'expense', { accountId: 'bank', categoryId: 'expense', minor: '1' }), await e.context())
    Object.assign(expected, await e.context())
    return sha256(text)
  }
  await assert.rejects(stageArchive(port, { bookId: 'rebased', raw, expected, confirmation, digest , legacyReader: noLegacy }), { code: 'STALE_CONTEXT' })
})

test('F7 resources: routing sniffs a bounded prefix and never parses', async () => {
  const { raw } = await archiveOf(accountsFile())
  const { isArchive } = await import('./ledger-archive.js')
  assert.equal(isArchive(raw), true)
  assert.equal(isArchive(read(accountsFile())), false, 'a legacy backup is routed to the frozen decoder')
  assert.equal(isArchive('{"format":"wealth-os.ledger-archive"}'), false, 'non-canonical text is not routed as an archive')
  const huge = raw.slice(0, 200) + ' '.repeat(193 * 1024 * 1024)
  const start = performance.now()
  assert.equal(isArchive(huge), false)
  assert.ok(performance.now() - start < 50, 'size is checked before anything else')
})
