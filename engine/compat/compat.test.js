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
import { decodeArchive, exportArchive, stageArchive } from './ledger-archive.js'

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
async function restoreArchive(engineFactory, raw, bookId, port = memoryStore()) {
  const e = engineFactory(port, { accountsEnabled: true, clock: accountsClock })
  const expected = await e.context()
  const staged = await stageArchive(port, { bookId, raw, expected })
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
