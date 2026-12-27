// Phase 07 M2 (D144, E2) — the IndexedDB adapter asks for strict durability on every write transaction, reports what
// the browser says it did (never assumes it), resolves a write only after `complete`, and keeps D51 (no unhandled
// rejection when a transaction aborts with requests pending). Node has no IndexedDB: a minimal scripted factory stands
// in for the browser. Native Chromium: engine/compat/qa/archive-native.test.mjs. Physical interruption: NOT RUN (M7).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openPhase03IndexedDB } from '../persistence/indexed-db.js'
import { PHASE06 } from '../phase06/index.js'

// A scripted IndexedDB: requests succeed asynchronously; a transaction completes (or aborts) when told to.
function scripted({ exposeDurability = true, failWith = null } = {}) {
  const calls = []
  const later = fn => setTimeout(fn, 0)
  const request = value => { const r = {}; later(() => { r.result = value; r.onsuccess?.() }); return r }
  const db = {
    objectStoreNames: { contains: () => true },
    close() {},
    transaction(stores, mode, options) {
      const tx = { mode, error: null }
      if (exposeDurability) tx.durability = options?.durability ?? 'default'
      const entry = { stores, mode, options, completedBeforeResolve: null, tx }
      calls.push(entry)
      let pending = 0
      const settle = () => later(() => {
        if (pending > 0) return
        entry.completed = true
        tx.oncomplete?.()
      })
      tx.objectStore = () => ({
        get: () => { pending++; const r = {}; later(() => { pending--; if (failWith) { r.error = failWith; r.onerror?.() } else { r.result = undefined; r.onsuccess?.() } settle() }); return r },
        getAll: () => request([]), put: () => request(undefined), add: () => request(undefined), delete: () => request(undefined),
        index: () => tx.objectStore()
      })
      tx.abort = () => { if (!entry.completed) { entry.aborted = true; later(() => tx.onabort?.()) } }
      settle()
      return tx
    }
  }
  const factory = { open() { const r = {}; later(() => { r.result = db; r.onsuccess?.() }); return r } }
  return { factory, range: { bound: () => ({}) }, calls }
}
const open = fake => openPhase03IndexedDB({ factory: fake.factory, range: fake.range, name: 'durability-test', storage: null }, PHASE06)

test('M2-01 every readwrite transaction requests strict durability; readonly ones are left to the browser', async () => {
  const fake = scripted()
  const port = await open(fake)
  await port.transaction(['control'], 'readwrite', tx => tx.get('control', 'active'))
  await port.transaction(['control'], 'readonly', tx => tx.get('control', 'active'))
  await port.transaction(['journal', 'claims'], 'readwrite', tx => tx.put('journal', {}))
  assert.deepEqual(fake.calls.map(c => [c.mode, c.options?.durability ?? null]), [['readwrite', 'strict'], ['readonly', null], ['readwrite', 'strict']])
  assert.deepEqual((await port.diagnostics()).durability, { requested: 'strict', observed: 'strict' })
})

test('M2-02 a browser that does not expose IDBTransaction.durability is reported as unobservable, never as strict', async () => {
  const fake = scripted({ exposeDurability: false })
  const port = await open(fake)
  assert.deepEqual((await port.diagnostics()).durability, { requested: 'strict', observed: null }, 'no write yet: nothing observed')
  await port.transaction(['control'], 'readwrite', tx => tx.get('control', 'active'))
  assert.deepEqual((await port.diagnostics()).durability, { requested: 'strict', observed: 'unobservable' })
})

test('M2-03 a write resolves only after the transaction completes (the UI confirms after complete)', async () => {
  const fake = scripted()
  const port = await open(fake)
  await port.transaction(['journal'], 'readwrite', tx => tx.get('journal', 1))
  assert.equal(fake.calls[0].completed, true, 'complete fired before the promise resolved')
})

test('M2-04 D51 kept: an aborted write rejects once with the cause, no unhandled rejection, no completion', async () => {
  const unhandled = []
  const onUnhandled = reason => unhandled.push(reason)
  process.on('unhandledRejection', onUnhandled)
  try {
    const fake = scripted({ failWith: { name: 'QuotaExceededError' } })
    const port = await open(fake)
    await assert.rejects(port.transaction(['journal'], 'readwrite', tx => Promise.all([tx.get('journal', 1), tx.get('journal', 2)])), { code: 'QUOTA' })
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(fake.calls[0].options.durability, 'strict')
    assert.equal(fake.calls[0].aborted, true)
    assert.deepEqual(unhandled, [])
  } finally { process.off('unhandledRejection', onUnhandled) }
})
