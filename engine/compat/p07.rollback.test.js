// Phase 07 M4 (D147–D148) and V1-02-R — barrier on every path, legacy export without loss, safety archive before the
// first use of a capability, atomic refusal by an earlier release. Synthetic books only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createEngine } from '../application/engine.js'
import { canonical } from '../application/canonical.js'
import { memoryStore } from '../persistence/memory.js'
import { PHASE06 } from '../phase06/index.js'
import { PHASE05 } from '../phase05/index.js'
import { PHASE03 } from '../phase03/index.js'
import { exportForRelease } from './legacy-export.js'
import { safeguard } from '../../app/src/security/safeguard.js'
import './rules-p06.js'

const dir = new URL('./corpus/p07/', import.meta.url)
const read = name => readFileSync(new URL(name, dir), 'utf8')
const { members } = JSON.parse(read('manifest.json'))
const clock = () => ({ today: '2026-12-27', timestamp: '2026-12-27T10:00:00.000Z' })
const store = () => memoryStore({ extraStores: PHASE06.stores })
const engineOn = (port, extension = PHASE06) => createEngine(port, { accountsEnabled: true, phase03: extension, clock })
const code = async action => { try { await action(); return 'OK' } catch (error) { return error.code ?? error.message } }
const refusing = (action, name = 'RULE_CHANGED') => ({ ...PHASE06, planner: async (meta, command, ...rest) => {
  if (command.action === action && command.id !== 'write') throw Object.assign(new Error(name), { code: name })
  return PHASE06.planner(meta, command, ...rest)
} })
async function stage(engine, raw, bookId = 'book') {
  const p = await engine.previewRestore(raw)
  return { p, s: await engine.stageRestore({ bookId, raw, expected: p.expected, confirmation: p.confirmation }) }
}
const restore = async (engine, raw, bookId = 'book') => { const { p, s } = await stage(engine, raw, bookId); await engine.activate(bookId, await engine.context(), s.checksum); return p }
const budget = context => ({ id: 'write', action: 'plan.budget', month: '2027-01', expectedVersion: 0, value: { total: '1000', lines: [], origin: 'manual' }, scope: { activeBookId: context.activeBookId, generation: context.generation } })
const write = async engine => { const context = await engine.context(); return code(() => engine.dispatch(budget(context), context)) }
const snapshot = async port => canonical(await port.transaction(['control', 'books', 'audit', 'journal'], 'readonly', async tx => [await tx.get('control', 'active'), await tx.list('books'), await tx.list('audit'), await tx.list('journal')]))

// ---------- V1-02-R ----------
test('P07-R1 · V1-02-R caso A: libro storico senza d77, la barriera non si toglie senza un replay riuscito', async () => {
  const port = store(), engine = engineOn(port, refusing('plan.budget'))
  const p = await restore(engine, read('cap-p04-planning.archive.json'))
  assert.equal(p.rules, 'historical')
  assert.equal(await code(async () => engine.clearVerification(await engine.context())), 'BOOK_VERIFICATION_REQUIRED')
  assert.equal(await write(engine), 'BOOK_UNVERIFIED')
  assert.deepEqual((await engine.context()).unverified, ['book'])
})
test('P07-R2 · V1-02-R caso B: preparazione ripresa con regole più strette, barriera nella stessa transazione', async () => {
  const port = store(), raw = read('cap-p04-planning.archive.json')
  await stage(engineOn(port), raw)
  assert.equal((await engineOn(port).context()).unverified, undefined)
  const later = engineOn(port, refusing('plan.budget'))
  const { s } = await stage(later, raw)
  assert.equal(s.resumed, true)
  assert.deepEqual((await later.context()).unverified, ['book'])
  await later.activate('book', await later.context(), s.checksum)
  assert.equal(await write(later), 'BOOK_UNVERIFIED')
})
test('P07-R3 · terzo percorso: copia preparata da un’altra build e attivata senza ripreparazione, barriera all’attivazione', async () => {
  const port = store()
  const { s } = await stage(engineOn(port), read('cap-p04-planning.archive.json'))
  const later = engineOn(port, refusing('plan.budget'))
  await later.activate('book', await later.context(), s.checksum)
  assert.equal(await write(later), 'BOOK_UNVERIFIED')
  // Positive control: the build whose rules accept the book replays it, and only then writes.
  const now = engineOn(port)
  assert.equal(await write(now), 'BOOK_UNVERIFIED')
  await now.verify()
  await now.clearVerification(await now.context())
  assert.equal(await write(now), 'OK')
})
test('P07-R4 · la prova vale solo per libro, generazione e revisione letti; ripresa normale senza blocchi', async () => {
  const port = store(), engine = engineOn(port)
  const { s } = await stage(engine, read('cap-p04-planning.archive.json'), 'a')
  const again = await stage(engine, read('cap-p04-planning.archive.json'), 'a')
  assert.equal(again.s.resumed, true)
  await engine.activate('a', await engine.context(), s.checksum)
  assert.equal((await engine.context()).unverified, undefined, 'same rules: no barrier')
  await engine.verify()
  const late = engineOn(port)
  const b = await stage(engineOn(port), read('demo-phase06.archive.json'), 'b')
  await late.activate('b', await late.context(), b.s.checksum)
  assert.deepEqual((await late.context()).unverified, ['b'])
  assert.equal(await code(async () => engine.clearVerification(await engine.context())), 'BOOK_VERIFICATION_REQUIRED', 'the proof concerned book a')
})

test('P07-R7 · libro storico senza capacità (dataset 2): nemmeno la guardia D83 lo rende scrivibile', async () => {
  // A later build whose ledger rule on expenses changed: a real copy of the tree with one line replaced.
  const copy = mkdtempSync(join(tmpdir(), 'p07-rule-'))
  cpSync(new URL('../', import.meta.url), join(copy, 'engine'), { recursive: true })
  const path = join(copy, 'engine/domain/ledger.js'), source = readFileSync(path, 'utf8')
  const changed = source.replace("requireThat(has('expense', true) && only('expense', true), 'INVALID_EXPENSE')", "requireThat(false, 'EXPENSE_RULE_CHANGED')")
  assert.notEqual(changed, source)
  writeFileSync(path, changed)
  const load = file => import(pathToFileURL(join(copy, 'engine', file)).href)
  const [later, { PHASE06: extension }, memory] = [await load('application/engine.js'), await load('phase06/index.js'), await load('persistence/memory.js')]
  await load('compat/rules-p06.js')
  const port = memory.memoryStore({ extraStores: extension.stores })
  const engine = later.createEngine(port, { accountsEnabled: true, phase03: extension, clock })
  const p = await restore(engine, readFileSync(new URL('./corpus/r245bf7e-dataset2-accounts.backup.json', import.meta.url), 'utf8'))
  assert.equal(p.rules, 'historical')
  assert.equal(await code(() => extension.guard(engine, port)), 'BOOK_VERIFICATION_REQUIRED')
  assert.deepEqual((await engine.context()).unverified, ['book'])
  assert.equal(await write(engine), 'BOOK_UNVERIFIED')
  assert.equal((await engine.prepareBackup()).kind, 'backup', 'still exportable')
})

// ---------- D22 / D148 ----------
test('P07-R5 · copia per una versione precedente: completa e riletta da quella versione, oppure rifiutata con le differenze', async () => {
  const seen = { r83571c1: { ok: 0, lossy: 0 }, r245bf7e: { ok: 0, lossy: 0 } }
  for (const { name } of members.filter(m => m.expected === 'ok')) {
    const port = store(), engine = engineOn(port)
    await restore(engine, read(name + '.archive.json'))
    const raw = await engine.exportArchive(), before = await snapshot(port)
    for (const release of Object.keys(seen)) {
      try {
        const file = await exportForRelease(raw, release)
        seen[release].ok++
        const back = engineOn(store())
        await restore(back, file)
        assert.deepEqual((await back.query()).totals, (await engine.query()).totals, name)
        assert.equal(await back.exportArchive(), raw, name + ' ' + release)
      } catch (error) {
        assert.equal(error.code, 'LEGACY_EXPORT_LOSSY', name + ' ' + release + ' ' + (error.stack ?? error))
        assert.ok(error.differences.length > 0 && error.differences.every(d => typeof d === 'string'))
        seen[release].lossy++
      }
    }
    assert.equal(await snapshot(port), before, 'nothing written')
  }
  assert.equal(seen.r83571c1.lossy, 0, 'every current book is representable for the Phase 06 release')
  assert.ok(seen.r245bf7e.ok >= 2 && seen.r245bf7e.lossy > 0, JSON.stringify(seen))
})
test('P07-R6 · v(n) → v(n−1): rifiuto atomico, il libro e il numero di operazioni non cambiano', async () => {
  const newer = { p06: 'cap-p06-scenario', p05: 'cap-p05-wealth' }
  for (const [name, extension] of [[newer.p06, PHASE05], [newer.p05, PHASE03]]) {
    const port = store()
    await restore(engineOn(port), read(name + '.archive.json'))
    const before = await snapshot(port)
    // The engine as the app of the earlier release uses it.
    const previous = safeguard(extension).protect(engineOn(port, extension), port, 'test')
    assert.equal(await write(previous), 'BOOK_FROM_NEWER_RELEASE', name)
    const context = await previous.context()
    assert.equal(await code(() => previous.dispatchPlan([budget(context)], context, 'x')), 'BOOK_FROM_NEWER_RELEASE', name)
    assert.match(await code(() => engineOn(memoryStore({ extraStores: extension.stores }), extension).previewRestore(read(name + '.archive.json'))), /_FROM_NEWER_RELEASE$/, name)
    assert.equal(await snapshot(port), before, name)
  }
})
