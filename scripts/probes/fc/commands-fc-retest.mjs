// FC retest of Codex's commands-retest.mjs (Phase-03-Final-Independent-Structural evidence). The original sends Phase 03
// confirmations with no scope: under D87 the engine refuses them (CONFIRMATION_SCOPE_REQUIRED), which is the contract.
// This version sends what the app sends — the command with the scope (book, generation) of the read it was prepared on —
// and checks the three FAIL lines of the original, plus its PASS lines. Synthetic data only.
//   node scripts/probes/fc/commands-fc-retest.mjs <checkout>     → every line PASS on the candidate, FAIL lines on 0c44ada
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const load = p => import(pathToFileURL(process.argv[2] + '/engine/' + p))
const { createEngine } = await load('application/engine.js')
const { memoryStore } = await load('persistence/memory.js')
const { PHASE03 } = await load('phase03/index.js')
const { seed, command } = await load('accounts/fixtures.js')
const { readRadar } = await load('phase03/read.js')
const { calendar } = await load('phase03/radar.js')
const today = '2026-07-10', due = '2026-07-01'
const clock = () => ({ today, timestamp: today + 'T10:00:00.000Z' })
const bill = { label: 'Bolletta sintetica', kind: 'bill', minor: '10000', schedule: { anchor: due, frequency: 'monthly', interval: 1 }, state: 'active', until: null, endedOn: null, accountId: 'bank', cardId: null, categoryId: 'food', estimate: false }
const matches = (covered, version = 1) => ({ obligation: '10000', covered: String(covered), version })
const movement = (minor, accountId = 'bank') => ({ type: 'expense', date: today, minor: String(minor), accountId, categoryId: 'food', reason: 'Pagamento sintetico' })
const pay = (id, minor, confirmed, difference) => command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due, decision: 'confirm', movement: movement(minor), ...(confirmed ? { confirmed } : {}), ...(difference ? { difference } : {}) })
const csv = (id, minor, confirmed, difference) => command(id, 'import.batch', { contract: 'd77', batch: { target: { accountId: 'bank' }, profileId: null, label: 'Estratto sintetico', namespace: 'csv', counts: { rows: 1, duplicates: 0, errors: 0, skipped: 0 } }, rows: [{ ref: 0, op: 'create', source: { key: 'id:' + '7'.repeat(40) }, occurrence: { recurrenceId: 'bill', due, confirmed, ...(difference ? { difference } : {}) }, movement: movement(minor) }] })
const { readFileSync } = await import('node:fs')
// Engines before D87 (0c44ada) know no scope and refuse the field: there the commands go without it, as that app sent them.
const SCOPED = readFileSync(process.argv[2] + '/engine/application/engine.js', 'utf8').includes("'BOOK_CHANGED'")
const scopeOf = c => ({ activeBookId: c.activeBookId, generation: c.generation })
const withScope = (cmd, scope) => SCOPED ? { ...cmd, scope } : cmd
// As the app: the scope of the read the person saw, sent with the context of that moment.
const send = async (e, cmd, scope) => { const c = await e.context(); return e.dispatch(withScope(cmd, scope ?? scopeOf(c)), c) }
const fixture = async name => {
  const port = memoryStore({ extraStores: PHASE03.stores })
  const e = createEngine(port, { accountsEnabled: true, phase03: PHASE03, clock })
  await seed(e, name, '500000')
  await send(e, command('cat', 'account', { account: { id: 'food', class: 'expense', currency: 'EUR', label: 'Food', openingDate: '2000-01-01', monetary: false } }))
  await send(e, command('setup', 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: 0, value: bill }))
  return { port, e, name }
}
const claim = w => w.port.transaction(['claims'], 'readonly', async tx => (await tx.get('claims', [w.name, 'occurrence', 'bill:' + due]))?.value)
const rejectUnchanged = async (w, fn, code) => { const before = await w.e.exportBackup(); await assert.rejects(fn, { code }); assert.equal(await w.e.exportBackup(), before) }
const view = async (w, days = 20) => { const r = await readRadar(w.port, (await w.e.context()).activeBookId); return calendar([...r.recurrences, ...r.retired], today, days, r.decisions, r).find(i => i.due === due) }
let failed = 0
const scenario = async (label, fn) => { try { await fn(); console.log('PASS ' + label) } catch (error) { failed++; console.log('FAIL ' + label + ' — ' + (error.code ?? error.message)) } }

for (const [label, factory] of [['radar', pay], ['C3', csv]]) {
  await scenario('original 100/payment 100/refund 10/residual 10, completion and retry ' + label, async () => {
    const w = await fixture('refund-' + label)
    await send(w.e, pay('origin', 10000, matches(0)))
    await send(w.e, command('rf', 'money.record', { movement: { type: 'refund', date: today, minor: '1000', reason: 'Rimborso sintetico', originalId: 'origin', confirmed: { version: 0, residuals: [{ categoryId: 'food', minor: '10000' }], parts: [{ categoryId: 'food', minor: '1000' }] } } }))
    assert.equal((await view(w)).amount, 1000n)
    const scope = scopeOf(await w.e.context())
    const cmd = factory('residual', 1000, matches(9000))
    await send(w.e, cmd, scope)
    assert.equal((await claim(w)).minor, '10000')
    const once = await w.e.exportBackup()
    assert.equal((await send(w.e, cmd, scope)).retry, true)
    assert.equal(await w.e.exportBackup(), once)
    await w.e.verify()
  })
  await scenario('direct command: stale amount rejected at expired and current revisions ' + label, async () => {
    const s = await fixture('race-' + label)
    await send(s.e, pay('prior', 3000, matches(0), 'partial'))
    const old = await s.e.context()
    const stale = withScope(factory('confirmation', 7000, matches(3000), 'final'), scopeOf(old))
    await send(s.e, pay('other', 2000, matches(3000), 'partial'))
    await rejectUnchanged(s, () => s.e.dispatch(stale, old), 'STALE_CONTEXT')
    await rejectUnchanged(s, async () => s.e.dispatch(stale, await s.e.context()), 'OCCURRENCE_CONDITIONS_CHANGED')
    await send(s.e, factory('new-explicit-confirmation', 5000, matches(5000)))
    await s.e.verify()
  })
}
await scenario('FC-03 binding book identity: confirmation prepared on A, restore activates B → original context STALE_CONTEXT, re-read context BOOK_CHANGED, nothing in B; new confirmation on B', async () => {
  const m = await fixture('scope')
  const original = await m.e.context()
  const proposed = withScope(pay('cross-book', 10000, matches(0)), scopeOf(original)) // frozen when the sheet opened
  await rejectUnchanged(m, () => send(m.e, pay('no-economics', 10000)), 'OCCURRENCE_CONFIRMATION_REQUIRED')
  if (SCOPED) await rejectUnchanged(m, () => m.e.dispatch(pay('no-scope', 10000, matches(0)), original), 'CONFIRMATION_SCOPE_REQUIRED')
  const raw = await m.e.exportBackup()
  const p = await m.e.previewRestore(raw)
  const staged = await m.e.stageRestore({ raw, bookId: 'other-book', expected: p.expected, confirmation: p.confirmation })
  await m.e.activate(staged.bookId, p.expected, staged.checksum)
  const before = await m.e.exportBackup()
  await assert.rejects(m.e.dispatch(proposed, original), { code: 'STALE_CONTEXT' })
  await assert.rejects(async () => m.e.dispatch(proposed, await m.e.context()), { code: 'BOOK_CHANGED' })
  assert.equal(await m.e.exportBackup(), before, 'nothing written in B')
  assert.equal(await m.port.transaction(['claims'], 'readonly', tx => tx.get('claims', ['other-book', 'command', 'cross-book'])), undefined)
  await send(m.e, pay('cross-book-b', 10000, matches(0)))  // a new, explicit confirmation on B
  assert.equal((await m.port.transaction(['claims'], 'readonly', tx => tx.get('claims', ['other-book', 'occurrence', 'bill:' + due]))).value.state, 'confirmed')
})
await scenario('FC-02 changing funding account after settlement keeps the paid historical 100 EUR due paid', async () => {
  const edit = await fixture('instrument-edit')
  await send(edit.e, pay('complete-old-bank', 10000, matches(0)))
  await send(edit.e, command('edit-pay-method', 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: 1, value: { ...bill, accountId: 'saving' } }))
  // Codex's FAIL: the due reappeared with 100 € «da verificare». Paid, it is not among the open dues (or owes 0).
  const v = await view(edit)
  assert.ok(!v || (v.amount === 0n && v.status !== 'verify'), JSON.stringify(v && { amount: String(v.amount), status: v.status }))
  assert.equal((await claim(edit)).state, 'confirmed')
  await edit.e.verify()
})
await scenario('FC-01 actual retire command: the 100 EUR already matured stays open, reachable and payable', async () => {
  const retired = await fixture('retire-no-decision')
  assert.equal((await view(retired, 0)).amount, 10000n)
  await send(retired.e, command('retire', 'meta.retire', { kind: 'recurrence', key: 'bill', expectedVersion: 1 }))
  const v = await view(retired, 0)
  assert.equal(v?.amount, 10000n)
  await send(retired.e, pay('after-retire', 10000, matches(0, 2)))
  assert.equal((await claim(retired)).state, 'confirmed')
  await retired.e.verify()
})
console.log(failed ? `RESULT FAIL (${failed})` : 'RESULT PASS')
process.exitCode = failed ? 1 : 0
