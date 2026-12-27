// Phase 07 · P07-CC-01-V1 — V1-01 (a backup is what a restore accepts) and V1-02 (recovery does not depend on the current
// planner). Synthetic books only. The «future» builds are copies of this tree with one rule changed.
import assert from 'node:assert/strict'
import { test } from 'node:test'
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
import { verifyLedger } from './kernel.js'
import { registerRuleset, rulesetFor } from './rulesets.js'
import './rules-p06.js'

const root = fileURLToPath(new URL('../..', import.meta.url))
const dir = join(root, 'engine/compat/corpus/p07')
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
const read = file => readFileSync(join(dir, file), 'utf8')
const TODAY = { today: '2026-12-24', timestamp: '2026-12-24T10:00:00.000Z' }
const LIVE = { createEngine, memoryStore, PHASE06 }
const open = (build = LIVE, port = build.memoryStore({ extraStores: build.PHASE06.stores }), extension = build.PHASE06) =>
  ({ port, engine: build.createEngine(port, { accountsEnabled: true, clock: () => TODAY, phase03: extension }) })
const code = async action => { try { await action(); return 'OK' } catch (error) { return error.code ?? error.message } }
const ALL = [...STORE_NAMES, ...ACCOUNT_STORE_NAMES, ...PHASE06.storeNames]
const dump = ({ port }) => port.transaction(ALL, 'readonly', async tx => {
  const out = {}
  for (const store of ALL) out[store] = store === 'control' ? await tx.get('control', 'active') : await tx.list(store)
  return canonical(out)
})
const bookRows = async ({ port }, id) => port.transaction(ALL, 'readonly', async tx => {
  const out = {}
  for (const store of ALL.filter(s => !['control', 'books', 'retired'].includes(s))) out[store] = (await tx.list(store, [id])).map(({ bookId, ...row }) => row)
  return canonical(out)
})
async function stage({ engine }, raw, bookId) {
  const p = await engine.previewRestore(raw)
  const s = await engine.stageRestore({ bookId, raw, expected: p.expected, confirmation: p.confirmation })
  return { p, activate: () => engine.activate(bookId, p.expected, s.checksum) }
}
const restore = async (t, raw, bookId = 'book') => { const s = await stage(t, raw, bookId); await s.activate(); return s.p }
// The rows of an archive written straight to storage: how a device holds a book this build would refuse to restore.
async function plant({ port }, raw, id = 'planted') {
  const p = JSON.parse(raw).payload
  const { balances, rows } = verifyLedger(p, { registry: PHASE06.capabilities, archive2: true })
  await port.transaction(ALL, 'readwrite', async tx => {
    const put = async (store, list) => { for (const row of list) await tx.put(store, { ...row, bookId: id }) }
    await tx.put('books', { id, lineageId: p.lineageId, timezone: p.timezone, status: 'active', purpose: 'restore', checksum: '0'.repeat(64),
      datasetVersion: p.datasetVersion, capabilities: p.capabilities, preparedGeneration: 1, preparedRevision: 0, meta: p.meta, guardLegacy: false, diverged: false, migrationKey: null })
    await put('accounts', p.accounts); await put('journal', p.events); await put('postings', rows); await put('audit', p.audit); await put('claims', p.claims)
    await put('balances', [...balances].map(([accountId, minor]) => ({ accountId, minor: minor.toString() })))
    for (const [store, list] of Object.entries(p.extras)) await put(store, list)
    await tx.put('control', { id: 'active', activeBookId: id, revision: 1, generation: 2, purge: null, lastPurge: null, datasetVersion: p.datasetVersion })
  })
}
async function resign(raw, change) {
  const envelope = JSON.parse(raw)
  change(envelope.payload)
  const body = canonical(envelope.payload)
  return canonical({ ...envelope, checksum: await sha256(body), payload: JSON.parse(body) })
}
// Codex's V1-01 injection: only `minor` of one persisted occurrence claim.
const divergeClaim = async ({ port }, bookId) => port.transaction(['claims'], 'readwrite', async tx => {
  const row = (await tx.list('claims', [bookId])).find(c => c.type === 'occurrence')
  await tx.put('claims', { ...row, value: { ...row.value, minor: '1' } })
})
async function variant(file, before, after) {
  const tmp = mkdtempSync(join(tmpdir(), 'wealth-v1-'))
  for (const folder of ['engine', 'js']) cpSync(join(root, folder), join(tmp, folder), { recursive: true })
  const text = readFileSync(join(tmp, file), 'utf8')
  assert.equal(text.split(before).length, 2, 'mutation target present once')
  writeFileSync(join(tmp, file), text.replace(before, after))
  const load = path => import(pathToFileURL(join(tmp, path)).href)
  await load('engine/compat/rules-p06.js')
  return { ...(await load('engine/application/engine.js')), ...(await load('engine/phase06/index.js')), ...(await load('engine/persistence/memory.js')) }
}
const stricterDividend = await variant('engine/domain/ledger.js', "matching(i, 'income', false) ||\n        matching(i, 'expense', true)), 'INVALID_DIVIDEND'",
  "matching(i, 'income', false)), 'INVALID_DIVIDEND'")

test('V1-01-1 valid books: every corpus book yields kind «backup», the same bytes, and those bytes restore', async () => {
  for (const member of manifest.members.filter(m => m.expected === 'ok')) {
    const raw = read(member.name + '.archive.json')
    const t = open()
    await restore(t, raw)
    const before = await dump(t)
    const copy = await t.engine.prepareBackup()
    assert.deepEqual([copy.kind, copy.reason, copy.rules, copy.raw === raw], ['backup', null, 'current', true], member.name)
    const { control } = await t.engine.catalog()
    assert.deepEqual(copy.context, { bookId: 'book', activeBookId: 'book', generation: control.generation, revision: control.revision })
    assert.equal(await dump(t), before, 'the active book is not touched')
    assert.equal(await code(() => open().engine.previewRestore(copy.raw)), 'OK')
  }
})

test('V1-01-2 diverging occurrence claim (Codex probe): no ordinary backup; a declared diagnostic copy that no restore accepts', async () => {
  const t = open()
  await restore(t, read('demo-phase06.archive.json'))
  await divergeClaim(t, 'book')
  const before = await dump(t)
  await assert.rejects(t.engine.exportArchive(), { code: 'BACKUP_NOT_RECOVERABLE', reason: 'ARCHIVE_PARITY_MISMATCH' })
  const copy = await t.engine.prepareBackup()
  assert.deepEqual([copy.kind, copy.reason, copy.rules], ['diagnostic', 'ARCHIVE_PARITY_MISMATCH', null])
  assert.equal(JSON.parse(copy.raw).payload.claims.find(c => c.type === 'occurrence' && c.value.minor === '1') !== undefined, true, 'kept as stored, never repaired')
  assert.equal(await dump(t), before, 'source untouched')
  const target = open()
  await restore(target, read('cap-p04-planning.archive.json'), 'host')
  const host = await dump(target)
  assert.equal(await code(() => target.engine.previewRestore(copy.raw)), 'ARCHIVE_PARITY_MISMATCH')
  assert.equal(await code(async () => target.engine.stageRestore({ bookId: 'x', raw: copy.raw, expected: await target.engine.context(), confirmation: '0'.repeat(64) })), 'ARCHIVE_PARITY_MISMATCH')
  assert.equal(await dump(target), host, 'nothing staged')
})

test('V1-01-3 books refused by the rules (D83 contract, reserve rule, parity): diagnostic copy only; the export opens no write', async () => {
  for (const member of manifest.members.filter(m => m.expected !== 'ok')) {
    const t = open()
    await plant(t, read(member.name + '.archive.json'))
    const before = await dump(t)
    const copy = await t.engine.prepareBackup()
    assert.deepEqual([copy.kind, copy.reason], ['diagnostic', member.expected], member.name)
    assert.equal(await code(() => t.engine.exportArchive()), 'BACKUP_NOT_RECOVERABLE')
    assert.equal(await dump(t), before)
    // D83: the guard protects the book as before; the diagnostic copy stays possible, a write does not.
    assert.equal((await PHASE06.guard(t.engine, t.port)).state, 'protected', member.name)
    assert.equal((await t.engine.prepareBackup()).kind, 'diagnostic')
    const context = await t.engine.context()
    const write = { id: 'w', action: 'plan.budget', month: '2026-12', expectedVersion: 0, value: { total: '1000', lines: [], origin: 'manual' },
      scope: { activeBookId: context.activeBookId, generation: context.generation } }
    assert.equal(await code(() => t.engine.dispatch(write, context)), 'BOOK_PROTECTED')
  }
})

test('V1-01-4 identity: a write or a change of book while the copy is being checked → STALE_CONTEXT, never a copy of another revision', async () => {
  const t = open()
  await restore(t, read('cap-p04-planning.archive.json'))
  let during = null
  const racing = createEngine(t.port, { accountsEnabled: true, clock: () => TODAY, phase03: PHASE06,
    digest: async text => { if (during) { const run = during; during = null; await run() } return sha256(text) } })
  during = async () => {
    const c = await t.engine.context()
    await t.engine.dispatch({ id: 'meanwhile', action: 'plan.budget', month: '2026-11', expectedVersion: 0, value: { total: '1000', lines: [], origin: 'manual' },
      scope: { activeBookId: c.activeBookId, generation: c.generation } }, c)
  }
  assert.equal(await code(() => racing.prepareBackup()), 'STALE_CONTEXT')
  during = () => restore(t, read('cap-p06-scenario.archive.json'), 'other')
  assert.equal(await code(() => racing.prepareBackup()), 'STALE_CONTEXT')
  assert.equal((await racing.prepareBackup()).context.bookId, 'other')
})

test('V1-02-1 a stricter rule: every valid corpus book is recovered on an empty target, archive and envelope, with equal stores', async () => {
  let historical = 0
  for (const member of manifest.members.filter(m => m.expected === 'ok')) {
    const raw = read(member.name + '.archive.json')
    const source = open()
    await restore(source, raw)
    for (const file of [raw, read(member.name + '.envelope.json')]) {
      const t = open(stricterDividend)
      const p = await restore(t, file)
      if (p.rules === 'historical') { historical++; assert.equal(p.refusal, 'INVALID_DIVIDEND') }
      assert.equal(await bookRows(t, 'book'), await bookRows(source, 'book'), member.name)
      assert.deepEqual((await t.engine.query()).totals, (await source.engine.query()).totals)
      assert.deepEqual((await t.engine.accountsView()).cash, (await source.engine.accountsView()).cash)
      const again = await t.engine.prepareBackup()
      assert.deepEqual([again.kind, again.raw === raw], ['backup', true], member.name + ' round trip')
    }
  }
  assert.ok(historical >= 2, 'the changed rule concerns at least one book, both formats')
})

test('V1-02-2 recovery is not a licence to write: barrier from staging on, then D83 protection; the previous book is kept', async () => {
  const t = open(stricterDividend)
  await restore(t, read('cap-p04-planning.archive.json'), 'first')
  const { p, activate } = await stage(t, read('demo-phase06.archive.json'), 'old')
  assert.equal(p.rules, 'historical')
  assert.deepEqual((await t.engine.context()).unverified, ['old'], 'marked in the staging transaction')
  // The book still active is not concerned.
  const c1 = await t.engine.context()
  assert.equal(c1.activeBookId, 'first')
  await activate()
  // A new engine on the same storage (reopening): the mark is durable.
  const reopened = open(stricterDividend, t.port)
  const context = await reopened.engine.context()
  const write = { id: 'w', action: 'plan.budget', month: '2027-01', expectedVersion: 0, value: { total: '1000', lines: [], origin: 'manual' },
    scope: { activeBookId: 'old', generation: context.generation } }
  assert.equal(await code(() => reopened.engine.dispatch(write, context)), 'BOOK_UNVERIFIED')
  assert.equal(await code(() => reopened.engine.clearVerification(context)), 'BOOK_VERIFICATION_REQUIRED')
  assert.equal(await code(() => reopened.engine.verify()), 'INVALID_DIVIDEND', 'verify() stays the replay of the current rules')
  assert.equal((await stricterDividend.PHASE06.guard(reopened.engine, reopened.port)).state, 'protected')
  const after = await reopened.engine.context()
  assert.equal(await code(() => reopened.engine.dispatch({ ...write, scope: { ...write.scope, generation: after.generation } }, after)), 'BOOK_PROTECTED')
  const copy = await reopened.engine.prepareBackup()
  assert.deepEqual([copy.kind, copy.rules], ['backup', 'historical'], 'the protected book still has a recoverable backup')
  assert.deepEqual((await reopened.engine.catalog()).books.map(b => [b.id, b.status]).sort(), [['first', 'retained'], ['old', 'active']])
  // The build that knows the rules restores that copy too.
  assert.equal(await code(() => open().engine.previewRestore(copy.raw)), 'OK')
})

test('V1-02-3 discarding the prepared copy removes its mark and nothing else', async () => {
  const t = open(stricterDividend)
  await restore(t, read('cap-p04-planning.archive.json'), 'first')
  await stage(t, read('demo-phase06.archive.json'), 'old')
  const context = await t.engine.context()
  const candidate = (await t.engine.catalog()).books.find(b => b.id === 'old')
  await t.engine.discardCandidate('old', context, candidate.checksum)
  assert.equal(Object.hasOwn(await t.engine.context(), 'unverified'), false)
  assert.equal((await t.engine.context()).activeBookId, 'first')
})

test('V1-02-4 D83: an intentional economic incompatibility (contract) is never recovered by the history, even if the frozen rules accept the book', async () => {
  // A build that corrects a rule of contract d77: every completion written under it is refused, with its contract.
  const corrected = await variant('engine/phase03/commands.js', 'export async function planPhase03(meta, command, clock, reader, live = false) {',
    "export async function planPhase03(meta, command, clock, reader, live = false) {\n  requireThat(command.contract === undefined, 'D77_CORRECTED')")
  const member = manifest.members.find(m => m.expected === 'ok' && JSON.parse(read(m.name + '.archive.json')).payload.audit.some(a => a.command.contract !== undefined))
  assert.ok(member, 'the corpus has a valid book with a contract')
  assert.equal(await code(() => open().engine.previewRestore(read(member.name + '.archive.json'))), 'OK')
  const t = open(corrected)
  for (const file of ['.archive.json', '.envelope.json']) assert.equal(await code(() => t.engine.previewRestore(read(member.name + file))), 'BOOK_CONTRACT_INCOMPATIBLE', file)
  assert.equal((await t.engine.catalog()).books.length, 0)
  await plant(t, read(member.name + '.archive.json'))
  assert.deepEqual(await t.engine.prepareBackup().then(c => [c.kind, c.reason]), ['diagnostic', 'BOOK_CONTRACT_INCOMPATIBLE'])
})

test('V1-02-5 the frozen rules never widen: refused books stay refused under a changed planner, tampering included', async () => {
  const t = open(stricterDividend)
  for (const member of manifest.members.filter(m => m.expected !== 'ok'))
    assert.equal(await code(() => t.engine.previewRestore(read(member.name + '.archive.json'))), member.expected, member.name)
  // A planner that became more PERMISSIVE (reserve rule removed) does not make a book valid that its own rules refuse.
  const lax = await variant('engine/phase04/commands.js', ...laxReserve())
  assert.equal(await code(() => open(lax).engine.previewRestore(read('refused-reserve_use_exceeds_expense.archive.json'))), 'RESERVE_USE_EXCEEDS_EXPENSE')
  // Every claim value of the demo book altered one at a time, digest recomputed.
  const raw = read('demo-phase06.archive.json')
  const { claims } = JSON.parse(raw).payload
  const types = new Map()
  claims.forEach((c, i) => { if (!types.has(c.type)) types.set(c.type, i) })
  for (const [type, i] of types) {
    const file = await resign(raw, p => { const v = p.claims[i].value
      p.claims[i].value = typeof v === 'number' ? v + 1 : typeof v === 'boolean' ? !v : typeof v === 'string' ? v + 'x' : { ...v, altered: '1' } })
    assert.notEqual(await code(() => t.engine.previewRestore(file)), 'OK', type)
  }
  for (const [name, file, expected] of [['truncated archive', raw.slice(0, -9), 'INVALID_JSON'],
    ['truncated envelope', read('demo-phase06.envelope.json').slice(0, -9), 'INVALID_JSON'],
    ['envelope digest', read('demo-phase06.envelope.json').replace(/"checksum":"[0-9a-f]{4}/, '"checksum":"0000'), 'CHECKSUM_MISMATCH']])
    assert.equal(await code(() => t.engine.previewRestore(file)), expected, name)
  assert.equal((await t.engine.catalog()).books.length, 0, 'nothing staged')
})
function laxReserve() {
  const text = readFileSync(join(root, 'engine/phase04/commands.js'), 'utf8')
  const line = text.split('\n').find(l => l.includes("'RESERVE_USE_EXCEEDS_EXPENSE'"))
  assert.ok(line, 'reserve rule present')
  return [line, line.replace("'RESERVE_USE_EXCEEDS_EXPENSE'", "'RESERVE_USE_EXCEEDS_EXPENSE'").replace(/requireThat\(/, 'requireThat(true || ')]
}

test('V1-02-6 selection: dataset and capabilities only, unique, no cascade; a build never reads what it does not support', async () => {
  assert.equal(rulesetFor(1, []).id, 'r83571c1')
  assert.equal(rulesetFor(3, ['p06-scenario']).id, 'r83571c1')
  assert.throws(() => rulesetFor(3, ['z9-future']), { code: 'RULESET_UNAVAILABLE' })
  assert.throws(() => rulesetFor(4, []), { code: 'RULESET_UNAVAILABLE' })
  assert.throws(() => registerRuleset({ ...rulesetFor(1, []), id: 'other' }), { code: 'RULESET_AMBIGUOUS' })
  // `producer` is a statement of the file: it changes nothing.
  const raw = await resign(read('demo-phase06.archive.json'), p => { p.producer = 'r-anything' })
  assert.equal((await open().engine.previewRestore(raw)).rules, 'current')
  // Declared capabilities are checked against the log by the frozen replay as well.
  const forged = await resign(read('cap-c1-metadata.archive.json'), p => { p.capabilities = [...p.capabilities, 'p06-scenario'] })
  assert.equal(await code(() => open().engine.previewRestore(forged)), 'INVALID_CAPABILITY')
  // A Phase 05 build in front of a Phase 06 book, both formats.
  const old = open(LIVE, undefined, PHASE05)
  assert.equal(await code(() => old.engine.previewRestore(read('cap-p06-scenario.archive.json'))), 'BACKUP_FROM_NEWER_RELEASE')
  assert.equal(await code(() => old.engine.previewRestore(read('cap-p06-scenario.envelope.json'))), 'BACKUP_FROM_NEWER_RELEASE')
  assert.equal((await old.engine.catalog()).books.length, 0)
})

test('V1-02-7 envelopes 1–3 and archive 1 (books of the earlier releases) under a planner that refuses their expenses', async () => {
  const { exportArchive } = await import('./ledger-archive.js')
  const { clock, command, date, seed } = await import('../accounts/fixtures.js')
  const strict = await variant('engine/domain/ledger.js', "requireThat(has('expense', true) && only('expense', true), 'INVALID_EXPENSE')", "requireThat(false, 'EXPENSE_RULE_CHANGED')")
  const base = join(root, 'engine/compat/corpus')
  const files = JSON.parse(readFileSync(join(base, 'manifest.json'), 'utf8')).members.map(({ file }) => [file, readFileSync(join(base, file), 'utf8')])
  // Envelope 3 (D36 plans, dataset 2) is not in the historical corpus: written here through the real engine.
  const e = createEngine(memoryStore({ extraStores: PHASE06.stores }), { accountsEnabled: true, clock, phase03: PHASE06 })
  await seed(e)
  const steps = ['a1', 'a2'].map(id => command(id, 'money.record', { movement: { type: 'expense', date, minor: '100', accountId: 'bank', categoryId: 'expense' } }))
  const plan = await e.previewPlan(steps, await e.context())
  await e.dispatchPlan(plan.commands, plan.expected, plan.token)
  files.push(['envelope-3', await e.exportBackup()])
  const seen = {}
  for (const [file, raw] of files) {
    const version = JSON.parse(raw).backupVersion
    const live = open(), future = open(strict)
    await restore(live, raw)
    const p = await restore(future, raw)
    seen[version] = [...new Set([...(seen[version] ?? []), p.rules])]
    assert.equal(await bookRows(future, 'book'), await bookRows(live, 'book'), file)
    const t = open(strict)
    const p1 = await restore(t, await exportArchive(live.port, { accounts: true }))
    assert.equal(p1.rules, p.rules, file + ' archive 1')
    assert.equal(await bookRows(t, 'book'), await bookRows(live, 'book'), file + ' archive 1')
  }
  for (const version of [1, 2, 3]) assert.ok(seen[version]?.includes('historical'), 'envelope ' + version + ' recovered by the frozen decoder')
})

test('V1-02-8 the frozen rules are those of this release: a changed rule needs a new ruleset (and, if ambiguous, a PO decision)', () => {
  const base = join(root, 'engine/compat/frozen/r83571c1')
  const { files } = JSON.parse(readFileSync(join(base, 'FROZEN.json'), 'utf8'))
  const changed = Object.keys(files).filter(path => !readFileSync(join(root, path)).equals(readFileSync(join(base, path))))
  assert.deepEqual(changed, [], 'rules changed since r83571c1: freeze them (scripts/freeze-planner.mjs) and register a ruleset')
})
