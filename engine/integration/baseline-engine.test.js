// BASELINE scope (Codex review of 45933f5): the engine with its legacy backup and memoryStore only. It does NOT exercise
// the candidate modules (Ledger Archive #9, liquidity #10, reconciliation workflows #11, Signature #6): see candidate.test.js.
// Mandate 003 — integration of backup/restore with card operations and reconciliations, synthetic data only.
// A restored book must reproduce every derived figure, keep the idempotency claims and refuse what the original
// would refuse: no double counting, no silent loss, no conflict turned into success.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { decodeBackup, encodeBackup } from '../application/snapshot.js'
import { memoryStore } from '../persistence/memory.js'
import { reconciliationToken } from '../accounts/commands.js'
import { clock, command, credit, date, movement, seed, send } from '../accounts/fixtures.js'

const expense = (id, fields = {}) => movement(id, 'expense', { accountId: 'bank', categoryId: 'expense', minor: '1000', ...fields })
// One shared instant: hold-c expires during the book's construction; every device reads at the same instant.
let instant
const engineOn = port => createEngine(port, { accountsEnabled: true, clock: () => ({ ...clock(), timestamp: instant }) })

async function reconcile(engine, id, decision, fields = {}) {
  const preview = await engine.previewReconciliation({ accountId: 'bank', date, minor: '5000', source: 'Estratto sintetico',
    kind: 'statement-eod', ...fields })
  const cmd = command(id, 'reconcile.record', { observation: preview.observation, evidence: preview.evidence,
    decision, effectiveDate: date, equityId: 'equity', reason: 'Saldo da estratto sintetico' })
  return engine.dispatch(cmd, preview.expected, reconciliationToken(preview.expected, cmd))
}

// Bank 100,00 €, a credit card with holds (partial capture, release, expiry, confirmed excess), a reversed
// purchase, a card settlement and reconciliations (matched, adjusted then reversed, review).
async function richBook(port = memoryStore()) {
  instant = '2026-06-02T10:00:00.000Z'
  const engine = engineOn(port)
  await seed(engine)
  await credit(engine)
  await send(engine, command('hold-a', 'hold.create', { cardId: 'credit-card', minor: '7000', expiresAt: '2026-06-09T10:00:00.000Z' }))
  await send(engine, expense('capture-a', { cardId: 'credit-card', holdId: 'hold-a', minor: '5000' }))
  await send(engine, command('hold-b', 'hold.create', { cardId: 'credit-card', minor: '2000', expiresAt: '2026-06-09T10:00:00.000Z' }))
  await send(engine, command('release-b', 'hold.release', { holdId: 'hold-b' }))
  await send(engine, command('hold-c', 'hold.create', { cardId: 'credit-card', minor: '400', expiresAt: '2026-06-02T10:30:00.000Z' }))
  instant = '2026-06-02T11:00:00.000Z'
  await send(engine, expense('late-c', { cardId: 'credit-card', holdId: 'hold-c', minor: '450', confirmExcess: true,
    reason: 'Addebito arrivato dopo la scadenza' }))
  await send(engine, command('hold-d', 'hold.create', { cardId: 'credit-card', minor: '1500', expiresAt: '2026-06-09T10:00:00.000Z' }))
  await send(engine, expense('wrong-purchase', { cardId: 'credit-card', minor: '800' }))
  await send(engine, command('reverse-wrong', 'money.reverse', { originalId: 'wrong-purchase', date, reason: 'Addebito annullato' }))
  await send(engine, movement('settle', 'settlement', { contractId: 'credit', minor: '3000', date: '2026-06-02' }))
  await send(engine, expense('groceries', { minor: '1200' }))
  // Bank on the statement date (1 June): 10000 − 1200 = 8800; the settlement is dated 2 June.
  await reconcile(engine, 'rec-matched', 'matched', { minor: '8800' })
  await reconcile(engine, 'rec-adjusted', 'adjusted', { minor: '8500' })
  await send(engine, command('rec-undo', 'reconcile.reverse', { reconciliationId: 'rec-adjusted', date, reason: 'Evidenza aggiornata' }))
  await reconcile(engine, 'rec-review', 'review', { minor: '8700' })
  return { engine, port }
}

// Everything a user or a metric can read, without book identity (a restore gets a new book id).
async function observable(engine) {
  // control (generation, revision, active book) legitimately changes with a restore: it is the CAS context.
  const { control, ...view } = await engine.accountsView()
  const strip = rows => rows.map(({ bookId, ...row }) => row)
  return {
    totals: (await engine.query()).totals,
    asOf: (await engine.query({ through: date })).totals,
    verified: (await engine.verify()).totals,
    view: Object.fromEntries(Object.entries(view).map(([key, value]) => [key, Array.isArray(value) ? strip(value) : value])),
    history: {
      bank: strip(await engine.accountHistory('bank')),
      debt: strip(await engine.accountHistory('credit-debt'))
    }
  }
}

async function restoreInto(engine, raw, bookId) {
  const preview = await engine.previewRestore(raw)
  const staged = await engine.stageRestore({ raw, bookId, expected: preview.expected, confirmation: preview.confirmation })
  await engine.activate(staged.bookId, preview.expected, staged.checksum)
  return preview
}

test('BASELINE INT01: restore on another device reproduces totals, holds, contracts, reconciliations and histories', async () => {
  const { engine } = await richBook()
  const before = await observable(engine)
  // Sanity on the source book, so the comparison is not between two empty views.
  assert.equal(before.view.holds.length, 4)
  assert.ok(before.view.reconciliations.length >= 4)
  assert.equal(before.totals.expenses, '6650') // 5000 + 450 + 1200; the reversed 8 € purchase counts zero
  const raw = await engine.exportBackup()
  const device = engineOn(memoryStore())
  const preview = await restoreInto(device, raw, 'restored')
  assert.deepEqual(preview.totals, before.totals, 'the preview announces exactly what the restore will show')
  assert.deepEqual(await observable(device), before)
})

test('BASELINE INT02: export → restore → export is stable (no silent loss or change across generations)', async () => {
  const { engine } = await richBook()
  const first = await decodeBackup(await engine.exportBackup())
  const device = engineOn(memoryStore())
  await restoreInto(device, await engine.exportBackup(), 'gen-1')
  const second = await decodeBackup(await device.exportBackup())
  assert.deepEqual(second.snapshot.log, first.snapshot.log, 'every command, with its clock, survives')
  assert.deepEqual(second.compiled.totals, first.compiled.totals)
})

test('BASELINE INT03: after restore, retries return the durable result and changed payloads are refused', async () => {
  const { engine } = await richBook()
  const device = engineOn(memoryStore())
  await restoreInto(device, await engine.exportBackup(), 'restored')
  const totals = (await device.query()).totals
  const capture = expense('capture-a', { cardId: 'credit-card', holdId: 'hold-a', minor: '5000' })
  assert.equal((await send(device, capture)).retry, true, 'same command id and payload: no second capture')
  await assert.rejects(send(device, { ...capture, movement: { ...capture.movement, minor: '5001' } }), { code: 'COMMAND_PAYLOAD_MISMATCH' })
  assert.equal((await send(device, command('settle', 'money.record', { movement: { type: 'settlement', contractId: 'credit', minor: '3000', date: '2026-06-02' } }))).retry, true)
  assert.deepEqual((await device.query()).totals, totals, 'no retry moved money')
})

test('BASELINE INT04: after restore, dependent operations are still refused (no double reversal, a released hold needs an explicit confirmation)', async () => {
  const { engine } = await richBook()
  const device = engineOn(memoryStore())
  await restoreInto(device, await engine.exportBackup(), 'restored')
  const totals = (await device.query()).totals
  await assert.rejects(send(device, command('rec-undo-again', 'reconcile.reverse', { reconciliationId: 'rec-adjusted', date, reason: 'Ancora' })),
    { code: 'ALREADY_REVERSED' })
  await assert.rejects(send(device, command('reverse-wrong-again', 'money.reverse', { originalId: 'wrong-purchase', date, reason: 'Ancora' })), { code: 'ALREADY_REVERSED' })
  await assert.rejects(send(device, expense('capture-released', { cardId: 'credit-card', holdId: 'hold-b', minor: '100' })), { code: 'HOLD_CONFIRMATION_REQUIRED' })
  assert.deepEqual((await device.query()).totals, totals)
})

test('BASELINE INT05: restore over a populated book shows what it discards, stays CAS-protected and loses nothing on refusal', async () => {
  const { engine } = await richBook()
  const raw = await engine.exportBackup()
  const before = await observable(engine)
  await send(engine, expense('after-backup', { minor: '100' }))
  const preview = await engine.previewRestore(raw)
  assert.equal(preview.changes.expenses, '-100', 'the preview shows what the restore discards from the active book')
  await send(engine, expense('concurrent', { minor: '50' })) // another tab writes after the preview
  await assert.rejects(engine.stageRestore({ raw, bookId: 'late', expected: preview.expected, confirmation: preview.confirmation }).then(staged =>
    engine.activate(staged.bookId, preview.expected, staged.checksum)), { code: 'STALE_CONTEXT' })
  assert.equal((await engine.query()).totals.expenses, String(BigInt(before.totals.expenses) + 150n), 'nothing lost, nothing restored')
  await restoreInto(engine, raw, 'restored')
  assert.deepEqual(await observable(engine), before)
})

test('BASELINE INT06: a tampered backup is refused or exposed before anything is staged', async () => {
  const { engine } = await richBook()
  const raw = await engine.exportBackup()
  const { snapshot } = await decodeBackup(raw)
  const forge = async (id, minor) => {
    const tampered = structuredClone(snapshot)
    tampered.log.find(item => item.command.id === id).command.movement.minor = minor
    return encodeBackup(tampered) // re-encoded, so the backup checksum alone cannot detect it
  }
  const device = engineOn(memoryStore())
  const original = await device.previewRestore(raw)
  // A bank flow under a recorded reconciliation: the replay no longer matches the statement and is refused.
  await assert.rejects(device.previewRestore(await forge('groceries', '1100')), { code: 'RECONCILIATION_CHANGED' })
  // A card flow: the replay is consistent, so the preview must expose different figures under a new checksum,
  // and the confirmation given for the genuine backup cannot stage the forged one.
  const forged = await forge('capture-a', '4900')
  const changed = await device.previewRestore(forged)
  assert.notEqual(changed.checksum, original.checksum)
  assert.notDeepEqual(changed.totals, original.totals)
  await assert.rejects(device.stageRestore({ raw: forged, bookId: 'forged', expected: original.expected, confirmation: original.confirmation }),
    { code: 'RESTORE_CONFIRMATION_MISMATCH' })
  // A byte-level edit without re-encoding breaks the backup checksum.
  const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw)
  assert.ok(text.includes('"4900"') === false && text.includes('"5000"'))
  await assert.rejects(device.previewRestore(text.replace('"5000"', '"4900"')))
  assert.equal((await device.context()).activeBookId, null, 'nothing was activated on the device')
})
