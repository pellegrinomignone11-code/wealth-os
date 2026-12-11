import test from 'node:test'
import assert from 'node:assert/strict'
import { createEngine } from '../application/engine.js'
import { compileSnapshot, decodeBackup, emptySnapshot, encodeBackup } from '../application/snapshot.js'
import { memoryStore } from '../persistence/memory.js'
import { account, CLOCK, fixed, expense, freshEngine, line, post, send } from './fixtures.js'

const code = value => ({ code: value })

test('ADV01: commissione con gambe sullo stesso conto non è un trasferimento', async () => {
  const engine = await freshEngine(memoryStore())
  const before = await engine.query()
  await assert.rejects(send(engine, post('self-fee', 'transfer',
    [line('cash', 200), line('cash', -202), line('expense', 2)])), code('INVALID_TRANSFER'))
  assert.deepEqual(await engine.query(), before)
})

test('ADV02: una sostituzione non può lasciare doppia spesa prima dello storno', async () => {
  const engine = await freshEngine(memoryStore())
  await send(engine, expense('original', 800))
  const correction = { id: 'bad-timing', action: 'correct', originalId: 'original', reversalId: 'reverse',
    replacement: expense('replacement', 600).event, date: '2026-03-02', reason: 'Correggi cifra' }
  await assert.rejects(send(engine, correction), code('REPLACEMENT_REVERSAL_DATE'))
  await send(engine, { ...correction, id: 'valid-timing', date: '2026-03-01' })
  assert.equal((await engine.query({ through: '2026-03-01' })).totals.expenses, '600')
  assert.deepEqual((await engine.query()).totals, (await engine.verify()).totals)
})

test('ADV03: checksum valido non sana la data civile incoerente con timestamp e fuso', async () => {
  const snapshot = emptySnapshot('adversarial', 'Europe/Rome')
  snapshot.log.push({ command: account('from-future', 'asset', true, '2026-12-01'), clock: {
    today: '2026-12-01', timestamp: CLOCK.timestamp
  } })
  await assert.rejects(decodeBackup(await encodeBackup(snapshot)), code('CLOCK_DATE_MISMATCH'))
})

test('ADV04: replay retrodatato non può superare il limite intermedio prima di un rientro', async () => {
  const engine = await freshEngine(memoryStore())
  await send(engine, post('reduce-cash', 'adjustment', [line('cash', -10_000), line('equity', 10_000)],
    { date: '2026-04-01', reason: 'Dati sintetici' }))
  const before = await engine.query()
  await assert.rejects(send(engine, post('historic-overflow', 'adjustment',
    [line('cash', '999999999999999'), line('equity', '-999999999999999')], { date: '2026-03-02', reason: 'Dati sintetici' })), code('AMOUNT_LIMIT'))
  assert.deepEqual(await engine.query(), before)
})

test('ADV05: rimborso multilínea, tetto cumulativo e storno rimangono coerenti al restore', async () => {
  const engine = await freshEngine(memoryStore())
  await send(engine, expense('purchase', 500))
  await send(engine, post('refund-1', 'refund', [line('cash', 300), line('expense', -100), line('expense', -200)],
    { originalId: 'purchase' }))
  const correction = { id: 'reverse-purchase', action: 'correct', originalId: 'purchase', reversalId: 'reversal',
    replacement: null, date: '2026-03-01', reason: 'Motivo sintetico' }
  await assert.rejects(send(engine, correction), code('ORIGINAL_HAS_REFUNDS'))
  const old = await engine.context()
  const raw = await engine.exportBackup()
  const preview = await engine.previewRestore(raw)
  const staged = await engine.stageRestore({ raw, bookId: 'restore', expected: preview.expected, confirmation: preview.confirmation })
  await engine.activate(staged.bookId, preview.expected, preview.checksum)
  await assert.rejects(engine.dispatch(expense('purchase', 500), old), code('STALE_CONTEXT'))
  assert.equal((await send(engine, expense('purchase', 500))).retry, true)
  await assert.rejects(send(engine, post('refund-2', 'refund', [line('cash', 201), line('expense', -201)],
    { originalId: 'purchase' })), code('REFUND_EXCEEDS_ORIGINAL'))
  assert.equal((await engine.verify()).totals.expenses, '200')
})

test('ADV06: riapertura di mesi chiusi invalida i dipendenti; storno singolo in periodo aperto', async () => {
  const engine = await freshEngine(memoryStore())
  await send(engine, expense('closed-event'))
  for (const month of ['2026-03', '2026-04']) await send(engine, {
    id: 'close-' + month, action: 'close', month, anomalies: [], reason: ''
  })
  const command = { id: 'reverse-first', action: 'correct', originalId: 'closed-event', reversalId: 'reverse',
    replacement: null, date: '2026-05-01', reason: 'Correzione sintetica' }
  await send(engine, command)
  await assert.rejects(send(engine, { ...command, id: 'reverse-again', reversalId: 'reverse-two' }), code('ALREADY_REVERSED'))
  assert.equal((await engine.query({ through: '2026-04-30' })).totals.expenses, '250')
  assert.deepEqual((await send(engine, { id: 'reopen-all', action: 'reopen', month: '2026-03', reason: 'Verifica' })).invalidated,
    ['2026-03', '2026-04'])
})

test('ADV07: fault prima del commit di attivazione, poi purge e impossibilità di riattivare un libro storico', async () => {
  let inject = false
  const port = memoryStore({ beforeOperation: ({ name, action }) => {
    if (inject && name === 'control' && action === 'put') throw new Error('Fault sintetico')
  } })
  const engine = await freshEngine(port)
  const expected = await engine.context()
  const staged = await engine.stageEmpty('future-book', 'Europe/Rome', expected)
  inject = true
  await assert.rejects(engine.activate(staged.bookId, expected, staged.checksum), /Fault sintetico/)
  inject = false
  assert.deepEqual(await engine.context(), expected)
  await engine.activate(staged.bookId, expected, staged.checksum)
  const historical = await engine.exportBackup('sample')
  const purging = await engine.beginPurge(await engine.context(), 'PURGE', 'qa-purge')
  const reopened = createEngine(port, { clock: fixed })
  while (!(await reopened.continuePurge('qa-purge', purging.generation)).complete) { /* resume */ }
  const preview = await reopened.previewRestore(historical)
  await assert.rejects(reopened.stageRestore({ bookId: 'copy', raw: historical, expected: preview.expected,
    confirmation: preview.confirmation }), code('RETIRED_BOOK'))
})

test('ADV08: backup ricalcolato con riferimento contabile inesistente', async () => {
  const snapshot = emptySnapshot('invalid-foreign-key', 'Europe/Rome')
  snapshot.log.push({ command: account('equity', 'equity'), clock: CLOCK })
  snapshot.log.push({ command: post('invalid', 'opening', [line('missing', 5), line('equity', -5)]), clock: CLOCK })
  await assert.rejects(compileSnapshot(snapshot), code('ACCOUNT_NOT_AVAILABLE'))
  await assert.rejects(decodeBackup(await encodeBackup(snapshot)), code('ACCOUNT_NOT_AVAILABLE'))
})

test('ADV10: una seconda richiesta non sostituisce un purge in corso', async () => {
  const engine = await freshEngine(memoryStore())
  const first = await engine.beginPurge(await engine.context(), 'PURGE', 'first-purge')
  await assert.rejects(engine.beginPurge(first, 'PURGE', 'second-purge'), code('PURGE_PENDING'))
  assert.deepEqual(await engine.context(), first)
  while (!(await engine.continuePurge('first-purge', first.generation)).complete) { /* resume original job */ }
  assert.equal((await engine.catalog()).books.length, 0)
})
