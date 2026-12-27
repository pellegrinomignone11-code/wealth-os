// Phase 07 M1 — Ledger Archive 2 and F003-1 (D142–D143, gate G1). Synthetic books only.
// A2-* tests: corpus parity with the certified path, export without the planner, refusals before any write, D83/D87,
// capability registry coverage, previous build (frozen r83571c1) refusing the new format.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createEngine } from '../application/engine.js'
import { canonical, sha256 } from '../application/canonical.js'
import { memoryStore } from '../persistence/memory.js'
import { STORE_NAMES } from '../persistence/schema.js'
import { ACCOUNT_STORE_NAMES } from '../accounts/schema.js'
import { PHASE06 } from '../phase06/index.js'
import { PHASE05 } from '../phase05/index.js'
import { decodeArchive2, isArchive } from './archive2.js'
import { CAPABILITY_RULES, OWNED_CLAIMS, RECORD_OWNERS } from './kernel.js'
import { exportArchive as exportArchive1 } from './ledger-archive.js'
import './rules-p06.js'

const root = fileURLToPath(new URL('../..', import.meta.url))
const dir = join(root, 'engine/compat/corpus/p07')
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
const read = file => readFileSync(join(dir, file), 'utf8')
const hash = text => createHash('sha256').update(text).digest('hex')
const TODAY = { today: '2026-12-24', timestamp: '2026-12-24T10:00:00.000Z' }
const fresh = (extension = PHASE06) => {
  const port = memoryStore({ extraStores: extension.stores })
  return { port, engine: createEngine(port, { accountsEnabled: true, clock: () => TODAY, phase03: extension }) }
}
const code = async action => { try { await action(); return 'OK' } catch (error) { return error.code ?? error.message } }
const ALL = [...STORE_NAMES, ...ACCOUNT_STORE_NAMES, ...PHASE06.storeNames]
// Every stored row of the active book, book id removed (the same book restored under another id must compare equal).
async function rowsOf({ port, engine }) {
  const { activeBookId } = await engine.context()
  return port.transaction(ALL, 'readonly', async tx => {
    const out = {}
    for (const store of ALL.filter(s => !['control', 'books', 'retired'].includes(s))) {
      out[store] = (await tx.list(store, [activeBookId])).map(({ bookId, ...row }) => row)
    }
    const { id, checksum, purpose, preparedGeneration, preparedRevision, status, ...book } = await tx.get('books', activeBookId)
    out.book = book
    return out
  })
}
async function restore(target, raw, bookId = 'restored') {
  const preview = await target.engine.previewRestore(raw)
  const staged = await target.engine.stageRestore({ bookId, raw, expected: preview.expected, confirmation: preview.confirmation })
  await target.engine.activate(bookId, preview.expected, staged.checksum)
  return preview
}
// Re-signs a tampered archive so that only the kernel and the parity proof can refuse it (not the checksum).
async function resign(raw, change) {
  const envelope = JSON.parse(raw)
  change(envelope.payload)
  const body = canonical(envelope.payload)
  return canonical({ ...envelope, checksum: await sha256(body), payload: JSON.parse(body) })
}

test('A2-00 corpus immutable: every member has its recorded SHA-256; every registered capability is covered', () => {
  for (const member of manifest.members) {
    assert.equal(hash(read(member.name + '.archive.json')), member.archive, member.name)
    if (member.envelope) assert.equal(hash(read(member.name + '.envelope.json')), member.envelope, member.name)
  }
  const covered = new Set(manifest.members.filter(m => m.expected === 'ok').flatMap(m => m.capabilities))
  assert.deepEqual(PHASE06.capabilities.filter(name => !covered.has(name)), [])
})

test('A2-01 economic parity: each corpus book restored from Ledger Archive 2 equals the same book restored from its envelope (certified path)', async () => {
  for (const member of manifest.members.filter(m => m.expected === 'ok')) {
    const raw = read(member.name + '.archive.json'), envelope = read(member.name + '.envelope.json')
    assert.ok(isArchive(raw) && !isArchive(envelope), member.name)
    const a = fresh(), b = fresh()
    const pa = await restore(a, raw), pb = await restore(b, envelope)
    assert.deepEqual(pa.totals, pb.totals, member.name + ' totals')
    assert.deepEqual(pa.counts, pb.counts, member.name + ' counts')
    assert.deepEqual(await rowsOf(a), await rowsOf(b), member.name + ' every store')
    assert.deepEqual((await a.engine.query()).totals, (await b.engine.query()).totals, member.name + ' query')
    assert.deepEqual(await a.engine.verify(), await b.engine.verify(), member.name + ' verify')
    // Round trip: the restored book exports the same archive and the same envelope, byte for byte.
    assert.equal(await a.engine.exportArchive(), raw, member.name + ' archive round trip')
    assert.equal(await a.engine.exportBackup(), envelope, member.name + ' envelope round trip')
  }
})

test('A2-02 refusals of the certified path stay refusals: D83 contract, parity, reserve rule — before any write', async () => {
  for (const member of manifest.members.filter(m => m.expected !== 'ok')) {
    const raw = read(member.name + '.archive.json')
    const t = fresh()
    await restore(t, read('cap-p04-planning.archive.json'), 'host')
    const before = { rows: await rowsOf(t), context: await t.engine.context(), catalog: await t.engine.catalog() }
    assert.equal(await code(() => t.engine.previewRestore(raw)), member.expected, member.name + ' preview')
    assert.equal(await code(() => t.engine.stageRestore({ bookId: 'forced', raw, expected: before.context, confirmation: '0'.repeat(64) })), member.expected, member.name + ' stage')
    assert.deepEqual({ rows: await rowsOf(t), context: await t.engine.context(), catalog: await t.engine.catalog() }, before, member.name + ' nothing written')
  }
})

test('A2-03 D83: a book written under an earlier D77 rule exports (no planner) but is never restored', async () => {
  const raw = read('refused-book_contract_incompatible.archive.json')
  await assert.rejects(decodeArchive2(raw, sha256, PHASE06), error => error.code === 'BOOK_CONTRACT_INCOMPATIBLE' && error.detail?.contract !== undefined)
})

test('A2-04 D87: a command confirmed on the book before the restore is refused after it (BOOK_CHANGED), nothing written', async () => {
  const t = fresh()
  await restore(t, read('cap-p04-planning.archive.json'), 'first')
  const old = await t.engine.context()
  await restore(t, read('cap-p06-scenario.archive.json'), 'second')
  const before = await t.engine.exportArchive()
  const scoped = { id: 'late', action: 'plan.budget', month: '2026-12', expectedVersion: 0, value: { total: '1000', lines: [], origin: 'manual' },
    scope: { activeBookId: old.activeBookId, generation: old.generation } }
  const now = await t.engine.context()
  assert.equal(await code(() => t.engine.dispatch(scoped, now)), 'BOOK_CHANGED')
  assert.equal(await t.engine.exportArchive(), before)
})

// A future build with one plausible rule tightened (as compat.test.js A2): dividends without withholding lines.
async function futureEngine() {
  const tmp = mkdtempSync(join(tmpdir(), 'wealth-p07-future-'))
  for (const folder of ['engine', 'js']) cpSync(join(root, folder), join(tmp, folder), { recursive: true })
  const file = join(tmp, 'engine/domain/ledger.js')
  const before = "all((_, i) => cash(i, true) || matching(i, 'income', false) ||\n        matching(i, 'expense', true)), 'INVALID_DIVIDEND'"
  const text = readFileSync(file, 'utf8')
  assert.ok(text.includes(before), 'mutation target present')
  writeFileSync(file, text.replace(before, "all((_, i) => cash(i, true) || matching(i, 'income', false)), 'INVALID_DIVIDEND'"))
  const load = path => import(pathToFileURL(join(tmp, path)).href)
  await load('engine/compat/rules-p06.js')
  return { ...(await load('engine/application/engine.js')), ...(await load('engine/phase06/index.js')), ...(await load('engine/persistence/memory.js')) }
}

// V1-02 changed the last part: it asserted INVALID_DIVIDEND, i.e. that a valid book could not be recovered after a rule
// change (the defect). The guarantee it protected, no write under rules that refuse the book, is asserted in v1-closure.test.js.
test('A2-05 F003-1 / ADR-001 A2: under a future planner the existing book still exports to Archive 2 and is recovered under its own rules', async () => {
  const future = await futureEngine()
  const raw = read('demo-phase06.archive.json')
  // The book as stored by this build, opened by the future build (same storage).
  const t = fresh()
  await restore(t, raw, 'demo')
  const later = future.createEngine(t.port, { accountsEnabled: true, clock: () => TODAY, phase03: future.PHASE06 })
  assert.equal(await code(() => later.exportBackup()), 'INVALID_DIVIDEND', 'the certified replay depends on the planner')
  assert.equal(await later.exportArchive(), raw, 'the archive does not: same bytes')
  // An empty device with the future build: recovered, identical, and declared as valid under its historical rules only.
  const other = future.memoryStore({ extraStores: future.PHASE06.stores })
  const engine = future.createEngine(other, { accountsEnabled: true, clock: () => TODAY, phase03: future.PHASE06 })
  const preview = await restore({ engine }, raw)
  assert.deepEqual([preview.rules, preview.refusal], ['historical', 'INVALID_DIVIDEND'])
  assert.deepEqual(await rowsOf({ port: other, engine }), await rowsOf(t))
})

test('A2-06 integrity: truncation, checksum, non-canonical form, unknown field, unknown projection, newer format or capability', async () => {
  const raw = read('cap-c2-split.archive.json')
  const cases = {
    truncated: raw.slice(0, -10),
    checksum: raw.replace(/"checksum":"[0-9a-f]{4}/, '"checksum":"0000'),
    nonCanonical: raw.replace('"payload":{', '"payload": {'),
    newerFormat: await (async () => { const e = JSON.parse(raw); e.formatVersion = 3; return canonical(e) })(),
    unknownField: await resign(raw, p => { p.extra = 1 }),
    unknownProjection: await resign(raw, p => { p.extras.future = [] }),
    unknownCapability: await resign(raw, p => { p.capabilities = [...p.capabilities, 'z9-future'] }),
    noCapability: await resign(raw, p => { p.capabilities = [] }),
    timezone: await resign(raw, p => { p.timezone = 'Mars/Olympus' })
  }
  const expected = { truncated: 'INVALID_JSON', checksum: 'CHECKSUM_MISMATCH', nonCanonical: 'NON_CANONICAL_BACKUP', newerFormat: 'BACKUP_FROM_NEWER_RELEASE',
    unknownField: 'INVALID_RECORD', unknownProjection: 'ARCHIVE_UNKNOWN_PROJECTION', unknownCapability: 'BACKUP_FROM_NEWER_RELEASE',
    noCapability: 'KERNEL_CAPABILITY', timezone: 'INVALID_TIMEZONE' }
  const t = fresh()
  for (const [name, file] of Object.entries(cases)) {
    assert.equal(await code(() => t.engine.previewRestore(file)), expected[name], name)
  }
  assert.equal((await t.engine.catalog()).books.length, 0, 'nothing staged')
})

test('A2-07 tampering, each claim and record removed or altered one by one: always refused (kernel or parity), never staged', async () => {
  const raw = read('cap-d72-reclassification.archive.json')
  const payload = JSON.parse(raw).payload
  const variants = []
  payload.claims.forEach((claim, i) => {
    variants.push(['remove claim ' + claim.type + ' ' + claim.key, p => p.claims.splice(i, 1)])
    variants.push(['alter claim ' + claim.type + ' ' + claim.key, p => { p.claims[i].value = typeof claim.value === 'number' ? claim.value + 1 : { altered: true } }])
  })
  payload.events.forEach((event, i) => variants.push(['alter event ' + event.id, p => { p.events[i].date = '2026-01-01' }]))
  payload.audit.forEach((entry, i) => variants.push(['alter command ' + entry.command.id, p => { p.audit[i].clock.timestamp = '2020-01-01T00:00:00.000Z' }]))
  for (const [store, rows] of Object.entries(payload.extras)) rows.forEach((row, i) => {
    variants.push(['remove ' + store + ' ' + row.id, p => p.extras[store].splice(i, 1)])
    variants.push(['alter ' + store + ' ' + row.id, p => { p.extras[store][i].version = (row.version ?? 0) + 7 }])
  })
  variants.push(['meta', p => { p.meta.events++ }], ['totals', p => { p.totals.cash = '1' }], ['capability order', p => { p.capabilities.reverse() }])
  assert.ok(variants.length > 20)
  for (const [name, change] of variants) {
    const file = await resign(raw, change)
    const outcome = await code(() => decodeArchive2(file, sha256, PHASE06))
    assert.notEqual(outcome, 'OK', name)
  }
})

test('A2-08 previous build (frozen r83571c1, envelope 4 only) refuses Archive 2 explicitly; it still reads the envelope of this build', async () => {
  const frozen = await import('./frozen/r83571c1/engine/application/snapshot.js')
  const { PHASE06: OLD } = await import('./frozen/r83571c1/engine/phase06/index.js')
  const raw = read('demo-phase06.archive.json')
  assert.equal(await code(() => frozen.decodeBackup(raw, sha256, OLD)), 'INVALID_RECORD', 'refused before any staging (decodeBackup is the first step of previewRestore and stageRestore)')
  const { compiled } = await frozen.decodeBackup(read('demo-phase06.envelope.json'), sha256, OLD)
  assert.equal(compiled.events.length, manifest.members.find(m => m.name === 'demo-phase06').events)
  // The frozen copy is byte for byte the baseline.
  const pinned = JSON.parse(readFileSync(join(root, 'engine/compat/frozen/r83571c1/FROZEN.json'), 'utf8'))
  for (const [path, digest] of Object.entries(pinned.files)) {
    assert.equal(hash(readFileSync(join(root, 'engine/compat/frozen/r83571c1', path))), digest, path)
  }
})

test('A2-09 a build without a newer capability refuses a book that uses it (Phase 05 build, p06-scenario)', async () => {
  const t = fresh(PHASE05)
  assert.equal(await code(() => t.engine.previewRestore(read('cap-p06-scenario.archive.json'))), 'BACKUP_FROM_NEWER_RELEASE')
  assert.equal((await t.engine.catalog()).books.length, 0)
})

test('A2-10 D143: every registered capability has kernel invariants; every owner named by the kernel is registered', async () => {
  assert.deepEqual(PHASE06.capabilities.filter(name => !Object.hasOwn(CAPABILITY_RULES, name)), [])
  const owners = [...Object.values(RECORD_OWNERS).flat(), ...Object.values(OWNED_CLAIMS).flatMap(rule => rule.owners)]
  assert.deepEqual([...new Set(owners)].filter(name => !PHASE06.capabilities.includes(name)), [])
  // A capability the build registers but the kernel has no invariants for is refused (fail-safe for future phases).
  const raw = read('cap-p06-scenario.archive.json')
  const unknown = { ...PHASE06, capabilities: [...PHASE06.capabilities, 'p07-unknown'], canonicalCapabilities: list => list }
  const file = await resign(raw, p => { p.capabilities = [...p.capabilities, 'p07-unknown'] })
  assert.equal(await code(() => decodeArchive2(file, sha256, unknown)), 'KERNEL_CAPABILITY_UNKNOWN')
})

test('A2-11 datasets 1 and 2, and the archive format 1 of the prototype, restore with parity', async () => {
  for (const name of ['dataset-1', 'dataset-2']) {
    const t = fresh()
    await restore(t, read(name + '.archive.json'))
    assert.equal(await t.engine.exportArchive(), read(name + '.archive.json'), name)
  }
  // Format 1 (prototype ledger-archive.js) of a dataset 2 book: accepted, same book as its envelope.
  const t = fresh()
  await restore(t, read('dataset-2.envelope.json'), 'source')
  const v1 = await exportArchive1(t.port, { accounts: true })
  const a = fresh(), b = fresh()
  await restore(a, v1)
  await restore(b, read('dataset-2.envelope.json'))
  assert.deepEqual(await rowsOf(a), await rowsOf(b))
})

test('A2-12 export is refused when stored projections differ from the journal (never a silent repair)', async () => {
  const t = fresh()
  await restore(t, read('cap-p05-wealth.archive.json'), 'book')
  const { activeBookId } = await t.engine.context()
  await t.port.transaction(['balances'], 'readwrite', async tx => {
    const [row] = await tx.list('balances', [activeBookId])
    await tx.put('balances', { ...row, minor: (BigInt(row.minor) + 1n).toString() })
  })
  assert.equal(await code(() => t.engine.exportArchive()), 'ARCHIVE_PROJECTION_MISMATCH')
  assert.equal(await code(() => t.engine.exportBackup()), 'REPLAY_MISMATCH', 'same verdict as the certified export')
})
