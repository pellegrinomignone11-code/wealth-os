import assert from 'node:assert/strict'
import test from 'node:test'
import { openSession, SESSION_KEY } from '../js/persist/session.js'
import { createMemoryStorage } from '../js/persist/storage.js'
import { previewBackup, parseBackup } from '../js/persist/backup.js'
import { KEY_LEGACY, KEY_RECOVERY, KEY_V1 } from '../js/persist/keys.js'
import { createDefaultState } from '../js/schema/fields.js'
import { validateState } from '../js/validate/validate.js'
import { isIsoDate, isYearMonth, periodCutoff } from '../js/dates/local.js'
import { netWorthCents } from '../js/finance/networth.js'
import { monthActual } from '../js/finance/budget.js'
import { projectGrowth } from '../js/finance/compound.js'
import { propertyFlows } from '../js/finance/property.js'
import { amortize } from '../js/finance/amortization.js'

function storageWithLocks(storage = createMemoryStorage()) {
  let tail = Promise.resolve()
  const locks = {
    request(name, operation) {
      const result = tail.then(operation)
      tail = result.catch(() => {})
      return result
    }
  }
  return { storage, open: () => openSession(() => storage, locks) }
}

test('scritture concorrenti e purge rifiutano revisioni obsolete', async () => {
  const { storage, open } = storageWithLocks()
  const a = open()
  const b = open()
  const results = await Promise.all([
    a.save({ ...a.state, cash: 100 }),
    b.save({ ...b.state, invest: 200 })
  ])
  assert.deepEqual(results.map(result => result.reason ?? 'ok'), ['ok', 'stale'])
  assert.equal(open().state.cash, 100)
  assert.equal(open().state.invest, 0)
  b.reload()
  const old = { ...b.state }
  assert.equal((await a.purge()).ok, true)
  assert.equal(b.check(), 'purged')
  assert.equal(b.state.cash, 0)
  assert.equal((await b.save(old)).reason, 'stale')
  storage.setItem(KEY_V1, JSON.stringify(old))
  assert.equal(open().state.cash, 0)
  assert.equal(JSON.parse(storage.getItem(SESSION_KEY)).state, null)
})

test('import rifiuta JSON estranei e versioni sconosciute; le copie sono ripristinabili', async () => {
  for (const raw of ['{}', '{"cash":10}', '{"foo": 1}', '{"cash": 10, "foo": true}', '{"schemaVersion": 99}', '{"schemaVersion":null,"cash":10}']) {
    assert.throws(() => parseBackup(raw))
  }
  const { open } = storageWithLocks()
  const session = open()
  await session.save({ ...session.state, cash: 100 })
  const raw = JSON.stringify({ cash: 5, transactions: [], history: [] })
  const preview = previewBackup(raw, session.state)
  assert.deepEqual(preview.changes.find(([name]) => name === 'cash'), ['cash', 100, 500])
  assert.equal((await session.replace(preview.state, raw)).ok, true)
  assert.equal(session.state.cash, 500)
  const source = session.copies.find(copy => JSON.parse(copy.raw).cash === 100)
  assert.equal((await session.replace(parseBackup(source.raw).state, source.raw)).ok, true)
  assert.equal(session.state.cash, 100)
  assert.ok(session.copies.some(copy => JSON.parse(copy.raw).cash === 500))
})

test('reset consecutivi e undo dopo modifiche conservano entrambe le versioni', async () => {
  const { open } = storageWithLocks()
  const session = open()
  await session.save({ ...session.state, cash: 1200 })
  assert.equal((await session.resetState()).ok, true)
  assert.equal((await session.resetState()).reason, 'reset')
  assert.equal((await session.undo()).ok, true)
  assert.equal(session.state.cash, 1200)
  await session.resetState()
  await session.save({ ...session.state, cash: 570 })
  assert.equal((await session.undo()).reason, 'undo')
  const raw = session.reset.raw
  assert.equal((await session.replace(parseBackup(raw).state, raw)).ok, true)
  assert.equal(session.reset, null)
  assert.equal(session.state.cash, 1200)
  assert.ok(session.copies.some(copy => JSON.parse(copy.raw).cash === 570))
})

test('storage volatile, leggibile senza lock e quota durante una sostituzione', async () => {
  const volatile = openSession(() => { throw new Error('disabled') })
  assert.equal((await volatile.save({ ...volatile.state, cash: 50 })).ok, true)
  assert.equal(volatile.mode, 'memory')
  const storage = createMemoryStorage()
  storage.setItem(KEY_V1, JSON.stringify({ ...createDefaultState(), cash: 70 }))
  const readOnly = openSession(() => storage)
  assert.equal(readOnly.state.cash, 70)
  assert.equal((await readOnly.save({ ...readOnly.state, cash: 0 })).reason, 'readonly')
  const locked = storageWithLocks({ ...storage, setItem() { throw new DOMException('full', 'QuotaExceededError') } }).open()
  assert.equal(locked.mode, 'readonly')
  assert.equal(locked.state.cash, 70)
  const quota = storageWithLocks(createMemoryStorage(2800)).open()
  assert.equal((await quota.save({ ...quota.state, cash: 50 })).ok, true)
  assert.equal((await quota.replace({ ...quota.state, cash: 20 }, ' '.repeat(2800))).reason, 'quota')
  assert.equal(quota.state.cash, 50)
})

test('V4.1 valide e copie storiche restano disponibili; anomalie richiedono correzione esplicita', async () => {
  const { storage, open } = storageWithLocks()
  const original = JSON.stringify({ ...createDefaultState(), cash: 70, categoryLimits: { 'Legacy': 100 } })
  storage.setItem(KEY_V1, original)
  storage.setItem(KEY_RECOVERY, JSON.stringify({ raw: original }))
  const session = open()
  assert.equal(session.state.categoryLimits.Legacy, 100)
  assert.equal(session.copies[0].raw, original)
  await session.save({ ...session.state, cash: 80 })
  assert.equal(storage.getItem(KEY_V1), original)
  assert.equal(open().state.cash, 80)
  const old = storageWithLocks()
  const bad = JSON.stringify({ cash: -1 })
  old.storage.setItem(KEY_LEGACY, bad)
  assert.equal(old.open().status, 'corrupt')
  assert.equal(old.open().corruptRaw, bad)
  assert.match(old.open().detail, /cash/)
})

test('contratto date: bisestili gregoriani, mese obbligatorio e clamp di fine mese', () => {
  for (const date of ['2026-02-31', '1900-02-29', '2025-02-29', '2026-13-01', '0000-01-01']) assert.equal(isIsoDate(date), false)
  assert.equal(isIsoDate('2000-02-29'), true)
  assert.equal(isIsoDate('2024-02-29'), true)
  assert.equal(isYearMonth(''), false)
  assert.equal(periodCutoff('2026-03-31', '1M'), '2026-02-28')
  assert.equal(periodCutoff('2024-03-31', '1M'), '2024-02-29')
  const state = createDefaultState()
  const tx = { id: 'uno', date: '2024-02-29', type: 'Spesa', cat: 'Legacy', amountCents: 2, note: '' }
  state.transactions = [tx, { ...tx, date: '2024-02-31' }]
  state.signature.reports = [{ month: '', netCents: 0, cashCents: 0, incCents: 0, outCents: 0, note: '' }]
  const checked = validateState(state)
  assert.deepEqual(checked.errors, ['transactions[1].id univoco', 'transactions[1].data di calendario', 'signature.reports[0]'])
  assert.throws(() => parseBackup(JSON.stringify(state)), /id univoco/)
  assert.equal(validateState({ ...createDefaultState(), tax: 10001 }).ok, false)
})

test('overflow esplicito, somme esatte e metà lontano da zero', () => {
  const max = Number.MAX_SAFE_INTEGER
  const state = { ...createDefaultState(), cash: max, invest: 2, mortgage: max }
  assert.equal(netWorthCents(state), 2)
  assert.equal(validateState(state).ok, false)
  assert.equal(propertyFlows({ ...createDefaultState(), propertyCost: 6 }).monthlyNetCents, -1)
  assert.equal(projectGrowth({ initialCents: max, monthlyCents: 1, years: 1, annualPercentHundredths: 100 }).reason, 'overflow')
  assert.equal(projectGrowth({ initialCents: max, monthlyCents: 0, years: 1, annualPercentHundredths: 0 }).finalCents, max)
  assert.equal(amortize({ balanceCents: max, rateHundredths: 12000, paymentCents: max }).reason, 'overflow')
  assert.throws(() => monthActual([max, 2].map(amountCents => ({ date: '2026-12-01', type: 'Spesa', amountCents })), '2026-12'))
})
