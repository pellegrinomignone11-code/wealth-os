// Phase 07 M5 — the figures are the same before and after each optimization. The engine's own replay is the reference.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createEngine } from '../engine/application/engine.js'
import { clockIn } from '../engine/domain/calendar.js'
import { memoryStore } from '../engine/persistence/memory.js'
import { STORES } from '../engine/persistence/schema.js'
import { ACCOUNT_STORES } from '../engine/accounts/schema.js'
import { PHASE06 } from '../engine/phase06/index.js'
import '../engine/compat/rules-p06.js'
import { monthMetrics } from '../engine/experimental/reconciliation2.js'
import { before, ledgerWindow } from './src/app/window.js'
import { syntheticBook } from '../scripts/bench/p07-book.mjs'

const corpus = name => readFileSync(new URL('../engine/compat/corpus/p07/' + name + '.archive.json', import.meta.url), 'utf8')
const shift = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)
// Counts the rows of the journal a read brings back.
function device() {
  const port = memoryStore({ extraStores: PHASE06.stores }), read = { rows: 0, lists: 0 }
  const counted = { ...port, transaction: (stores, mode, operation) => port.transaction(stores, mode, tx => operation({ ...tx, list: async (...args) => {
    const rows = await tx.list(...args); if (args[0] === 'journal') { read.rows += rows.length; read.lists++ } return rows } })) }
  return { port: counted, read, engine: createEngine(counted, { accountsEnabled: true, phase03: PHASE06, clock: zone => clockIn(zone)(new Date('2026-06-15T12:00:00Z')) }) }
}
async function restored(raw) {
  const d = device(), p = await d.engine.previewRestore(raw)
  const s = await d.engine.stageRestore({ raw, bookId: 'book', expected: p.expected, confirmation: p.confirmation })
  await d.engine.activate('book', p.expected, s.checksum)
  return d
}
async function compare({ engine, port }, first, last, step = 1) {
  const window = await ledgerWindow(port, first)
  for (let day = first; day <= last; day = shift(day, step)) assert.deepEqual((await window.query({ through: day })).totals, (await engine.query({ through: day })).totals, day)
}

test('P07-EQ1 · EB-02: patrimonio e totali di ogni giorno uguali al replay completo del motore', async () => {
  const d = await restored(corpus('demo-phase06'))
  await compare(d, '2026-01-20', '2026-06-20') // every day of the book, the days before it and after its last movement
  await compare(d, '2024-01-01', '2026-06-15', 41) // above the limit of days: one read of the index
})
test('P07-EQ2 · EB-02: dopo spese, entrate, annullamenti, retrodatate e carta in credito, le figure restano uguali', async () => {
  const d = await restored(corpus('demo-phase06'))
  const send = async command => { const context = await d.engine.context(); return d.engine.dispatch({ ...command, scope: { activeBookId: context.activeBookId, generation: context.generation } }, context) }
  let seed = 7; const random = n => (seed = seed * 48271 % 2147483647) % n
  const written = []
  for (let i = 0; i < 40; i++) {
    const last = written.at(-1)
    if (i % 5 === 4 && last) { await send({ id: 'back' + i, action: 'money.reverse', originalId: last.id, date: last.date, reason: 'prova' }); written.pop(); continue }
    const income = random(3) === 0, date = shift('2026-06-15', -random(60)), id = 'eq' + i
    await send({ id, action: 'money.record', movement: { type: income ? 'income' : 'expense', date, minor: String(1 + random(90000)), reason: 'Prova ' + i, categoryId: income ? 'salary' : 'groceries',
      ...(!income && random(2) ? { cardId: 'credit-card' } : { accountId: 'bank' }) } })
    written.push({ id, date })
  }
  await compare(d, '2026-04-01', '2026-06-16')
})
test('P07-EQ3 · EB-02: le cifre e la qualità di ogni mese sono quelle del motore', async () => {
  const d = await restored(corpus('demo-phase06'))
  for (const month of ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'])
    assert.deepEqual(await monthMetrics({ ...d, engine: { ...d.engine, query: (await ledgerWindow(d.port, before(month))).query } }, month), await monthMetrics(d, month), month)
})
test('P07-EQ4 · EB-02: su un libro grande la finestra legge solo i giorni richiesti', async () => {
  const { raw, events } = await syntheticBook(3000), d = await restored(raw)
  d.read.rows = 0
  const window = await ledgerWindow(d.port, '2026-05-15')
  assert.ok(d.read.rows > 0 && d.read.rows < 120, `${d.read.rows} righe su ${events}`)
  assert.deepEqual((await window.query({ through: '2026-05-31' })).totals, (await d.engine.query({ through: '2026-05-31' })).totals)
  await assert.rejects(window.query({ through: '2026-05-14' }), { code: 'OUTSIDE_WINDOW' })
})
test('P07-EQ5 · EB-04: lo staging dall’anteprima scrive le stesse righe dello staging che decodifica di nuovo', async () => {
  const names = Object.keys({ ...STORES, ...ACCOUNT_STORES, ...PHASE06.stores })
  const all = port => port.transaction(names, 'readonly', async tx => Object.fromEntries(await Promise.all(names.map(async name => [name, await tx.list(name)]))))
  const raw = corpus('demo-phase06'), kept = device(), again = device()
  const p = await kept.engine.previewRestore(raw), args = { raw, bookId: 'book', expected: p.expected, confirmation: p.confirmation }
  const a = await kept.engine.stageRestore(args)
  const b = await again.engine.stageRestore(args) // this engine has seen no preview: it verifies the bytes itself
  assert.deepEqual(a, b)
  assert.deepEqual(await all(kept.port), await all(again.port))
})
test('P07-EQ6 · EB-04: byte diversi da quelli dell’anteprima sono verificati da capo e rifiutati; nessuna scrittura', async () => {
  const raw = corpus('demo-phase06'), d = device(), p = await d.engine.previewRestore(raw)
  const altered = raw.replace('"minor":"500000"', '"minor":"500001"')
  assert.notEqual(altered, raw)
  await assert.rejects(d.engine.stageRestore({ raw: altered, bookId: 'book', expected: p.expected, confirmation: p.confirmation }), { code: 'CHECKSUM_MISMATCH' })
  await assert.rejects(d.engine.stageRestore({ raw, bookId: 'book', expected: p.expected, confirmation: '0'.repeat(64) }), { code: 'RESTORE_CONFIRMATION_MISMATCH' })
  assert.equal((await d.engine.catalog()).books.length, 0)
  // A copy refused in the preview leaves nothing behind that a staging could use.
  await d.engine.previewRestore(raw); await assert.rejects(d.engine.previewRestore(altered), { code: 'CHECKSUM_MISMATCH' })
  await assert.rejects(d.engine.stageRestore({ raw: altered, bookId: 'book', expected: p.expected, confirmation: p.confirmation }), { code: 'CHECKSUM_MISMATCH' })
})
