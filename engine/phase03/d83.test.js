// Phase 03 · D83 Pre-Production Contract Correction — permanent regressions (QA books with synthetic data only).
// Fixture: a synthetic book written and exported by the engine of 85927fd, whose D77 rule counted a reversed partial
// payment at its gross amount (Final Differential, finding 2). Generated once with scripts/probes/d83-probe.mjs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { compileSnapshot, decodeBackup } from '../application/snapshot.js'
import { memoryStore } from '../persistence/memory.js'
import { seed } from '../accounts/fixtures.js'
import { PHASE03 } from './index.js'

const raw = readFileSync(new URL('./fixtures/d83-gross-rule-85927fd.json', import.meta.url), 'utf8')
const day = today => () => ({ today, timestamp: today + 'T10:00:00.000Z' })
const host = async () => {
  const port = memoryStore({ extraStores: PHASE03.stores })
  const e = createEngine(port, { accountsEnabled: true, clock: day('2026-07-11'), phase03: PHASE03 })
  await seed(e, 'host', '100000')
  return { e, port }
}
const incompatible = { code: 'BOOK_CONTRACT_INCOMPATIBLE' }

test('D83 · un libro QA scritto con la regola D77 precedente è riconosciuto come incompatibile, con la causa', async () => {
  const envelope = JSON.parse(raw)
  await assert.rejects(compileSnapshot(envelope.payload, PHASE03), error => {
    assert.equal(error.code, 'BOOK_CONTRACT_INCOMPATIBLE')
    assert.deepEqual(error.detail, { commandId: 'p4', action: 'plan.occurrence', contract: 'd77', cause: 'OCCURRENCE_AMOUNT_DIFFERS' })
    return true
  }, 'the replay of the stored log (what verify and exportBackup do) stops with an explicit code')
  await assert.rejects(decodeBackup(raw, undefined, PHASE03), incompatible)
})

test('D83 · ripristino rifiutato per intero: nessuna copia preparata, libro attivo invariato', async () => {
  const { e } = await host()
  const before = await e.exportBackup(), context = await e.context()
  await assert.rejects(e.previewRestore(raw), incompatible)
  await assert.rejects(e.stageRestore({ raw, bookId: 'forced', expected: context, confirmation: '0'.repeat(64) }), incompatible)
  assert.equal(await e.exportBackup(), before)
  assert.deepEqual(await e.context(), context)
  assert.deepEqual((await e.catalog()).books.map(b => [b.id, b.status]), [['host', 'active']], 'no partial or candidate book')
  await e.verify()
})

test('D83 · la regola corretta resta l’unica: nessuna semantica precedente in replay', async () => {
  // The same log with the refused command removed is a valid book: incompatibility comes from that command alone.
  const payload = JSON.parse(raw).payload
  const without = { ...payload, log: payload.log.filter(entry => entry.command.id !== 'p4') }
  const compiled = await compileSnapshot(without, PHASE03)
  const claim = compiled.claims.find(c => c.type === 'occurrence' && c.key === 'netflix:2026-07-31').value
  assert.deepEqual([claim.state, claim.minor], ['partial', '800'], 'reversed p1 is in the log; the due stays open, as the current rule reads it')
})
