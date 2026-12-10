import assert from 'node:assert/strict'
import test from 'node:test'
import { openSession, SESSION_KEY } from '../js/persist/session.js'
import { createMemoryStorage } from '../js/persist/storage.js'
import { KEY_LEGACY, KEY_V1 } from '../js/persist/keys.js'
import { createDefaultState } from '../js/schema/fields.js'

function harness(storage = createMemoryStorage()) {
  let tail = Promise.resolve()
  const locks = {
    request(_name, run) {
      const result = tail.then(run)
      tail = result.catch(() => {})
      return result
    }
  }
  return { storage, open: () => openSession(() => storage, locks) }
}

const operations = {
  save: session => session.save({ ...session.state, invest: 2200 }),
  import: session => session.replace({ ...session.state, cash: 64900 }, '{"synthetic":true}'),
  reset: session => session.resetState(),
  undo: session => session.undo(),
  purge: session => session.purge()
}

for (const earlier of Object.keys(operations)) {
  for (const later of Object.keys(operations)) {
    test(earlier + ' → reload con ' + later + ' pendente: la busta del vincitore resta invariata', async () => {
      const { storage, open } = harness()
      const a = open()
      await a.save({ ...a.state, cash: 11100 })
      if (earlier === 'undo' || (later === 'undo' && earlier !== 'reset')) await a.resetState()
      const b = open()
      let winner
      a.subscribe(() => {
        winner = storage.getItem(SESSION_KEY)
        assert.equal(b.reload().ok, true)
      })
      const results = await Promise.all([operations[earlier](a), operations[later](b)])
      assert.equal(results[0].ok, true)
      assert.equal(results[1].reason, 'stale')
      assert.equal(storage.getItem(SESSION_KEY), winner)
    })
  }
}

test('payload accodato non cambia se il chiamante modifica il suo oggetto', async () => {
  const { open } = harness()
  const session = open()
  const payload = { ...session.state, cash: 11100 }
  const save = session.save(payload)
  payload.cash = 99999
  assert.equal((await save).ok, true)
  assert.equal(open().state.cash, 11100)
})

test('chiavi V4.1 divergenti conservate dopo reload e salvataggio, poi residui dopo purge', async () => {
  const { storage, open } = harness()
  const original = JSON.stringify({ ...createDefaultState(), cash: 40000 })
  const diverged = JSON.stringify({ ...createDefaultState(), cash: 64000 })
  storage.setItem(KEY_V1, original)
  const session = open()
  assert.equal((await session.save({ ...session.state, cash: 52000 })).ok, true)
  assert.equal((await session.inspectLegacy()).status, 'clear')
  storage.setItem(KEY_V1, diverged)
  const reopened = open()
  assert.equal(reopened.state.cash, 52000)
  assert.equal((await reopened.inspectLegacy()).status, 'diverged')
  assert.equal((await reopened.inspectLegacy()).records[0].raw, diverged)
  await reopened.save({ ...reopened.state, invest: 100 })
  assert.equal(storage.getItem(KEY_V1), diverged)
  await reopened.purge()
  storage.setItem(KEY_V1, original)
  assert.equal(open().state.cash, 0)
  assert.equal((await open().inspectLegacy()).status, 'residue')
  assert.equal(storage.getItem(KEY_V1), original)
})

test('interruzione del purge: residui visibili alla riapertura e pulizia senza cancellare nuovi dati', async () => {
  const backing = createMemoryStorage()
  backing.setItem(KEY_LEGACY, JSON.stringify({ cash: 12, transactions: [], history: [] }))
  let interrupted = true
  const { storage, open } = harness({ ...backing, removeItem(key) {
    if (interrupted && key === KEY_LEGACY) throw new Error('interruzione')
    backing.removeItem(key)
  } })
  const session = open()
  assert.equal((await session.purge()).reason, 'purge')
  const reopened = open()
  assert.equal(reopened.state.cash, 0)
  assert.equal(JSON.parse(storage.getItem(SESSION_KEY)).state, null)
  const inspection = await reopened.inspectLegacy()
  assert.equal(inspection.status, 'residue')
  assert.equal(inspection.records.length, 1)
  await reopened.save({ ...reopened.state, cash: 1750 })
  const current = storage.getItem(SESSION_KEY)
  interrupted = false
  assert.equal((await reopened.cleanLegacy(inspection.deletion)).reason, 'stale')
  const { deletion } = await reopened.inspectLegacy()
  assert.equal((await reopened.cleanLegacy(deletion)).ok, true)
  assert.equal((await open().inspectLegacy()).status, 'clear')
  assert.equal(storage.getItem(KEY_LEGACY), null)
  assert.equal(storage.getItem(SESSION_KEY), current)
  assert.equal(open().state.cash, 1750)
})

test('una modifica V4.1 durante il primo commit invalida la migrazione in coda', async () => {
  const { storage, open } = harness()
  const original = JSON.stringify({ ...createDefaultState(), cash: 40000 })
  const later = JSON.stringify({ ...createDefaultState(), cash: 64000 })
  storage.setItem(KEY_V1, original)
  const session = open()
  const pending = session.save({ ...session.state, invest: 400 })
  storage.setItem(KEY_V1, later)
  session.reload()
  assert.equal((await pending).reason, 'stale')
  assert.equal(storage.getItem(SESSION_KEY), null)
  assert.equal(storage.getItem(KEY_V1), later)
  assert.equal(open().state.cash, 64000)
})

test('nuove copie V4.1 invalidano una conferma di pulizia o purge già aperta', async () => {
  const { storage, open } = harness()
  const session = open()
  await session.save({ ...session.state, cash: 22200 })
  const purge = session.deletionContext()
  storage.setItem(KEY_V1, JSON.stringify({ ...createDefaultState(), cash: 64000 }))
  assert.equal((await session.purge(purge)).reason, 'legacy-changed')
  assert.equal(open().state.cash, 22200)
  session.check()
  assert.equal((await session.purge()).ok, true)
  storage.setItem(KEY_V1, JSON.stringify({ ...createDefaultState(), cash: 11100 }))
  const reopened = open()
  const inspection = await reopened.inspectLegacy()
  const cleanup = reopened.cleanLegacy(inspection.deletion)
  storage.setItem(KEY_V1, JSON.stringify({ ...createDefaultState(), cash: 64900 }))
  assert.equal((await cleanup).reason, 'legacy-changed')
  assert.equal(JSON.parse(storage.getItem(KEY_V1)).cash, 64900)
  assert.equal(open().state.cash, 0)
})

test('un’anteprima di ripristino resta legata alla revisione mostrata', async () => {
  const { storage, open } = harness()
  const a = open()
  await a.save({ ...a.state, cash: 500 })
  const b = open()
  const token = b.revisionToken
  const proposed = { ...b.state, cash: 900 }
  await a.save({ ...a.state, cash: 200 })
  b.reload()
  const winner = storage.getItem(SESSION_KEY)
  assert.equal((await b.replace(proposed, undefined, token)).reason, 'stale')
  assert.equal(storage.getItem(SESSION_KEY), winner)
})

test('quota e assenza di Web Locks preservano byte e modalità dichiarata', async () => {
  const storage = createMemoryStorage(2800)
  const { open } = harness(storage)
  const session = open()
  await session.save({ ...session.state, cash: 12400 })
  const token = storage.getItem(SESSION_KEY)
  assert.equal((await session.replace({ ...session.state, cash: 22200 }, ' '.repeat(2800))).reason, 'quota')
  const readonly = openSession(() => storage)
  assert.equal(readonly.mode, 'readonly')
  assert.equal(readonly.state.cash, 12400)
  for (const name of Object.keys(operations)) assert.equal((await operations[name](readonly)).reason, 'readonly')
  assert.equal((await readonly.cleanLegacy()).reason, 'readonly')
  assert.equal(storage.getItem(SESSION_KEY), token)
})

test('il testimone di purge resta valido dopo scritture nuove e riletture di una scheda sospesa', async () => {
  const { storage, open } = harness()
  const original = open()
  await original.save({ ...original.state, cash: 11100 })
  const suspended = open()
  await original.purge()
  const epoch = JSON.parse(storage.getItem(SESSION_KEY)).epoch
  await original.save({ ...original.state, cash: 3500 })
  assert.equal(suspended.check(), 'purged')
  assert.equal(suspended.state.cash, 0)
  assert.equal((await suspended.save({ ...suspended.state, cash: 11100 })).reason, 'stale')
  suspended.reload()
  assert.equal(suspended.state.cash, 3500)
  assert.equal(JSON.parse(storage.getItem(SESSION_KEY)).epoch, epoch)
})
