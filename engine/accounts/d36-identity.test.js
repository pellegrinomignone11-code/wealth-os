// D36 — durable plan identity (Codex certification 002, finding F002-1). A plan is a successful retry ONLY if it was
// committed as one unit, with identical steps in identical order. Synthetic data only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { decodeBackup, encodeBackup } from '../application/snapshot.js'
import { memoryStore } from '../persistence/memory.js'
import { exportArchive, exportLegacyIfLossless, previewArchive, stageArchive } from '../compat/ledger-archive.js'
import { clock, command, date, seed, send } from './fixtures.js'

const fresh = async (port = memoryStore()) => {
  const engine = createEngine(port, { accountsEnabled: true, clock })
  await seed(engine) // bank 100,00 €
  return engine
}
const expense = (id, minor = '100') => command(id, 'money.record', { movement: { type: 'expense', date, minor, accountId: 'bank', categoryId: 'expense' } })
async function commit(engine, steps) {
  const preview = await engine.previewPlan(steps, await engine.context())
  return engine.dispatchPlan(preview.commands, preview.expected, preview.token)
}
// A retry is attempted through both entry points; both must give the same verdict and write nothing.
async function retry(engine, steps) {
  const before = await engine.exportBackup()
  const outcomes = []
  for (const call of [async () => engine.previewPlan(steps, await engine.context()),
    async () => engine.dispatchPlan(steps, await engine.context(), 'any')]) {
    try { const r = await call(); outcomes.push(r.retry ? 'RETRY' : 'NEW') } catch (error) { outcomes.push(error.code) }
  }
  assert.equal(await engine.exportBackup(), before, 'a retry never writes')
  assert.equal(outcomes[0], outcomes[1], 'preview and dispatch agree')
  return outcomes[0]
}
const A = [expense('a1'), expense('a2', '200')]
const B = [expense('b1', '300'), expense('b2', '400')]

test('ID01 identical retry of a committed plan is proven; a reordering, a subset or a superset is not', async () => {
  const e = await fresh()
  await commit(e, [...A, expense('a3', '50')])
  const three = [...A, expense('a3', '50')]
  assert.equal(await retry(e, three), 'RETRY')
  assert.equal(await retry(e, [three[1], three[0], three[2]]), 'PLAN_IDENTITY_UNPROVEN', 'reordered')
  assert.equal(await retry(e, [three[0], three[1]]), 'PLAN_IDENTITY_UNPROVEN', 'leading subset')
  assert.equal(await retry(e, [three[1], three[2]]), 'PLAN_IDENTITY_UNPROVEN', 'trailing subset')
  assert.equal(await retry(e, [three[1]]), 'PLAN_IDENTITY_UNPROVEN', 'single inner step')
  assert.equal(await retry(e, [...three, expense('a4')]), 'PLAN_PARTIALLY_APPLIED', 'superset with a new step')
})

test('ID02 two different committed plans, combined or interleaved, are not a plan', async () => {
  const e = await fresh()
  await commit(e, A)
  await commit(e, B)
  assert.equal(await retry(e, A), 'RETRY')
  assert.equal(await retry(e, B), 'RETRY')
  assert.equal(await retry(e, [...A, ...B]), 'PLAN_IDENTITY_UNPROVEN', 'union of two consecutive plans')
  assert.equal(await retry(e, [A[1], B[0]]), 'PLAN_IDENTITY_UNPROVEN', 'adjacent steps across the boundary')
})

test('ID03 commands recorded one by one (dispatch, or books before the identity) never prove a plan, even consecutive', async () => {
  const e = await fresh()
  for (const step of A) await send(e, step)
  assert.equal(await retry(e, A), 'PLAN_IDENTITY_UNPROVEN')
  assert.equal(await retry(e, [A[0]]), 'PLAN_IDENTITY_UNPROVEN', 'even a plan of one step')
  // Mixed: a committed plan of one step followed by an individual command.
  const m = await fresh()
  await commit(m, [A[0]])
  await send(m, A[1])
  assert.equal(await retry(m, [A[0]]), 'RETRY')
  assert.equal(await retry(m, A), 'PLAN_IDENTITY_UNPROVEN')
})

test('ID04 a modified payload under a committed id is a mismatch, before any identity check', async () => {
  const e = await fresh()
  await commit(e, A)
  assert.equal(await retry(e, [A[0], expense('a2', '201')]), 'COMMAND_PAYLOAD_MISMATCH')
  assert.equal(await retry(e, [expense('a1', '99'), A[1]]), 'COMMAND_PAYLOAD_MISMATCH')
})

test('ID05 the identity is written in the plan transaction: rolled back with it, written once, and races are serialised', async () => {
  let failAt = 0
  let writes = 0
  const port = memoryStore({ beforeOperation: ({ action }) => {
    if (['put', 'add'].includes(action) && failAt && ++writes === failAt) throw Object.assign(new Error('INJECTED'), { code: 'INJECTED' })
  } })
  const e = await fresh(port)
  const preview = await e.previewPlan(A, await e.context())
  const before = await e.exportBackup()
  for (let n = 1; ; n++) {
    failAt = n; writes = 0
    try { await e.dispatchPlan(preview.commands, preview.expected, preview.token); break } catch (error) {
      assert.equal(error.code, 'INJECTED')
      failAt = 0
      assert.equal(await e.exportBackup(), before, 'write ' + n + ': no command and no identity left')
    }
  }
  failAt = 0
  const log = (await decodeBackup(await e.exportBackup())).snapshot.log
  assert.deepEqual(log.filter(entry => entry.plan).map(entry => [entry.command.id, entry.plan.size]), [['a1', 2]])
  // Two engines on the same store confirm the same plan at the same time: one commits, the other proves the retry.
  const shared = memoryStore()
  const one = await fresh(shared)
  const two = createEngine(shared, { accountsEnabled: true, clock })
  const p = await one.previewPlan(B, await one.context())
  const results = await Promise.all([one, two].map(engine => engine.dispatchPlan(p.commands, p.expected, p.token).then(r => r.retry ? 'RETRY' : 'OK')))
  assert.deepEqual(results.sort(), ['OK', 'RETRY'])
})

test('ID06 backup and restore carry the identity (backup version 3); without plans the backup stays version 2', async () => {
  const plain = await fresh()
  await send(plain, A[0])
  assert.match(await plain.exportBackup(), /^\{"algorithm":"SHA-256","backupVersion":2,/)
  const e = await fresh()
  await commit(e, A)
  await send(e, B[0])
  const raw = await e.exportBackup()
  assert.match(raw, /"backupVersion":3,/)
  const device = createEngine(memoryStore(), { accountsEnabled: true, clock })
  const p = await device.previewRestore(raw)
  const staged = await device.stageRestore({ raw, bookId: 'copy', expected: p.expected, confirmation: p.confirmation })
  await device.activate('copy', p.expected, staged.checksum)
  assert.equal(await retry(device, A), 'RETRY', 'proven after restore')
  assert.equal(await retry(device, [A[1], B[0]]), 'PLAN_IDENTITY_UNPROVEN')
  assert.equal(await device.exportBackup(), raw, 'export → restore → export is stable')
})

test('ID07 forged or inconsistent identities are refused at restore, never trusted', async () => {
  const e = await fresh()
  await commit(e, A)
  await send(e, command('opening-like', 'account', { account: { id: 'extra', class: 'expense', label: 'extra', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  const { snapshot } = await decodeBackup(await e.exportBackup())
  const forge = async edit => { const s = structuredClone(snapshot); edit(s.log); return encodeBackup(s) }
  const at = (log, id) => log.find(entry => entry.command.id === id)
  const refused = async (edit, code) => assert.rejects(async () => (await fresh()).previewRestore(await forge(edit)), { code }, code)
  await refused(log => { at(log, 'a1').plan = { size: 3 } }, 'INVALID_PLAN_MARKER')                 // covers a non-reconciliation command
  await refused(log => { at(log, 'a1').plan = { size: 0 } }, 'INVALID_PLAN_MARKER')
  await refused(log => { at(log, 'a1').plan = { size: 2, extra: true } }, 'INVALID_PLAN_MARKER')
  await refused(log => { at(log, 'a2').plan = { size: 1 } }, 'INVALID_PLAN_MARKER')                 // nested
  await refused(log => { log.at(-1).plan = { size: 2 } }, 'INVALID_PLAN_MARKER')                    // beyond the log
  // A version 2 envelope with markers, or a version 3 envelope without markers, is not a valid backup.
  const v2 = (await forge(() => {})).replace('"backupVersion":3', '"backupVersion":2')
  await assert.rejects((await fresh()).previewRestore(v2), { code: 'INCOMPATIBLE_BACKUP' })
  const noPlans = (await forge(log => { delete at(log, 'a1').plan })).replace('"backupVersion":2', '"backupVersion":3')
  await assert.rejects((await fresh()).previewRestore(noPlans), { code: 'INCOMPATIBLE_BACKUP' })
  // A marker moved to a single step of the plan proves only that step.
  const moved = await forge(log => { at(log, 'a1').plan = { size: 1 } })
  const device = createEngine(memoryStore(), { accountsEnabled: true, clock })
  const p = await device.previewRestore(moved)
  const staged = await device.stageRestore({ raw: moved, bookId: 'moved', expected: p.expected, confirmation: p.confirmation })
  await device.activate('moved', p.expected, staged.checksum)
  assert.equal(await retry(device, A), 'PLAN_IDENTITY_UNPROVEN')
})

test('ID08 historical compatibility: frozen release refuses version 3 explicitly; Ledger Archive keeps and checks the identity', async () => {
  const e = await fresh()
  await commit(e, A)
  const raw = await e.exportBackup()
  const frozen = await import('../compat/frozen/r245bf7e/engine/application/snapshot.js')
  await assert.rejects(frozen.decodeBackup(raw), { code: 'INCOMPATIBLE_BACKUP' }, 'an older release refuses instead of dropping identities')
  // Ledger Archive: the audit rows travel as stored; the kernel validates markers; the legacy export is refused.
  const port = memoryStore()
  const source = await fresh(port)
  await commit(source, A)
  const packed = await exportArchive(port)
  const target = memoryStore()
  const device = createEngine(target, { accountsEnabled: true, clock })
  const expected = await device.context()
  const { confirmation } = await previewArchive(null, packed, expected)
  const staged = await stageArchive(target, { bookId: 'archived', raw: packed, expected, confirmation, legacyReader: null })
  await device.activate('archived', expected, staged.checksum)
  assert.equal(await retry(device, A), 'RETRY', 'identity preserved through the archive')
  const forged = packed.replace('"plan":{"size":2}', '"plan":{"size":9}')
  assert.notEqual(forged, packed)
  await assert.rejects(previewArchive(null, forged, expected))
  await assert.rejects(exportLegacyIfLossless(packed), { code: 'LEGACY_EXPORT_LOSSY' })
})
