// Phase 03 · M1 Smart Transaction History — model and operations on the integrated modules (Node, memoryStore).
// Acceptance (Master Specification § 3): no duplicated movement, totals consistent with the ledger, combinable search
// and filters, verifiable history, no silent deletion, CSV of selected or filtered movements with dangerous formulas
// neutralised. Refunds: total, partial and multiple, never over the refundable residue; a refund is not income.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { memoryStore } from '../engine/persistence/memory.js'
import { activeFilterCount, applyFilters, csvText, EMPTY_FILTERS, euroToMinor, groupByDay, monthSummary, toCsv } from './src/history/model.js'

globalThis.__QA_BUILD__ = true
const data = await import('./src/app/data.js')
const { readHistory, refundMovement, reverseMovement } = await import('./src/history/source.js')
await data.boot(() => {}, { open: async () => memoryStore() })

test('M1: un movimento per evento, totali del mese uguali al ledger', async () => {
  const h = await readHistory()
  assert.equal(new Set(h.movements.map(m => m.id)).size, h.movements.length, 'no duplicate')
  assert.ok(h.movements.length > 100)
  assert.ok(!h.movements.some(m => m.kind === 'opening'))
  // Order: newest day first, newest record first within a day.
  for (let i = 1; i < h.movements.length; i++) assert.ok(h.movements[i - 1].date >= h.movements[i].date)
  // The month as Home computes it (monthMetrics) and as the ledger postings say it.
  const home = await data.homeData()
  const month = data.now().date.slice(0, 7)
  const summary = monthSummary(h.movements, month, h.ledger)
  assert.equal(summary.income, BigInt(home.figures.income.value))
  assert.equal(summary.expenses, BigInt(home.figures.expenses.value))
  const classOf = new Map(h.ledger.map(a => [a.id, a.class]))
  const bookId = (await data.store.engine.context()).activeBookId
  const events = await data.store.port.transaction(['journal'], 'readonly', async tx => tx.list('journal', [bookId]))
  for (const m of new Set(h.movements.map(x => x.date.slice(0, 7)))) {
    let income = 0n, expenses = 0n
    for (const e of events.filter(e => e.date.startsWith(m))) for (const p of e.postings) {
      if (classOf.get(p.accountId) === 'income') income -= BigInt(p.minor)
      if (classOf.get(p.accountId) === 'expense') expenses += BigInt(p.minor)
    }
    const s = monthSummary(h.movements, m, h.ledger)
    assert.deepEqual([s.income, s.expenses], [income, expenses], m)
  }
  // Transfers move money but are not consumption.
  const transfer = h.movements.find(m => m.kind === 'transfer')
  assert.equal(transfer.effect, 0n); assert.ok(transfer.moved > 0n)
})

test('M1: ricerca e filtri combinabili, uguali a un filtro di riferimento', async () => {
  const h = await readHistory()
  const all = h.movements
  const f = { ...EMPTY_FILTERS, types: ['expense'], min: '20', max: '80,50', from: all.at(-1).date }
  const got = applyFilters(all, f, h.names)
  const want = all.filter(m => m.type === 'expense' && -m.effect >= 2000n && -m.effect <= 8050n && m.date >= f.from)
  assert.deepEqual(got.map(m => m.id), want.map(m => m.id))
  assert.equal(activeFilterCount(f), 4)
  // Search: every word must match (description, category, account or card, amount), accents and case ignored.
  const esselunga = applyFilters(all, { ...EMPTY_FILTERS, query: 'esselunga' }, h.names)
  assert.ok(esselunga.length > 0 && esselunga.every(m => /esselunga/i.test(m.reason)))
  const card = h.names.cardIds[0]
  const byCard = applyFilters(all, { ...EMPTY_FILTERS, cards: [card], query: 'alimentari' }, h.names)
  assert.ok(byCard.every(m => m.cardId === card && m.categories.some(c => h.names.category(c.id) === 'Alimentari')))
  assert.equal(euroToMinor('12,5'), 1250n); assert.equal(euroToMinor('x'), null)
  const days = groupByDay(all)
  assert.equal(days.reduce((n, d) => n + d.items.length, 0), all.length)
})

test('M1: rimborsi totali, parziali e multipli entro il residuo; il rimborso non è reddito', async () => {
  let h = await readHistory()
  const original = h.movements.find(m => m.kind === 'cardPurchase' && m.spent >= 3000n && m.canRefund)
  const incomeBefore = monthSummary(h.movements, data.now().date.slice(0, 7), h.ledger).income
  await refundMovement(original, { minor: 1000n, reason: 'Reso parziale' }, 'p03-refund-1')
  // D68: the snapshot confirmed before the first refund no longer holds: refused, nothing written, same command id reusable.
  await assert.rejects(refundMovement(original, { minor: 500n, reason: 'Secondo reso' }, 'p03-refund-2'), { code: 'CONDITIONS_CHANGED' })
  assert.equal((await readHistory()).byId.get(original.id).refunded, 1000n)
  await refundMovement((await readHistory()).byId.get(original.id), { minor: 500n, reason: 'Secondo reso' }, 'p03-refund-2')
  h = await readHistory()
  let row = h.byId.get(original.id)
  assert.equal(row.status, 'partial'); assert.equal(row.refunded, 1500n); assert.equal(row.refundable, original.spent - 1500n)
  assert.deepEqual(row.refunds.sort(), ['p03-refund-1', 'p03-refund-2'])
  assert.equal(monthSummary(h.movements, data.now().date.slice(0, 7), h.ledger).income, incomeBefore, 'a refund is not income')
  // Over the residue: refused by the engine, nothing written.
  await assert.rejects(refundMovement(row, { minor: row.refundable + 1n, reason: 'Troppo' }, 'p03-refund-x'), { code: 'REFUND_EXCEEDS_ORIGINAL' })
  await refundMovement(row, { minor: row.refundable, reason: 'Saldo del reso' }, 'p03-refund-3')
  row = (await readHistory()).byId.get(original.id)
  assert.equal(row.status, 'refunded'); assert.equal(row.refundable, 0n); assert.equal(row.canReverse, false, 'a refunded movement is not reversed')
})

test('M1: annullamento tracciato, nessuna cancellazione della storia', async () => {
  let h = await readHistory()
  const original = h.movements.find(m => m.kind === 'expense' && m.canReverse)
  const before = h.movements.length
  await reverseMovement(original, 'Registrata per errore', 'p03-reverse-1')
  h = await readHistory()
  assert.equal(h.movements.length, before + 1, 'the original stays; the reversal is added')
  const row = h.byId.get(original.id), reversal = h.byId.get('p03-reverse-1')
  assert.equal(row.status, 'reversed'); assert.equal(row.reversedBy, 'p03-reverse-1'); assert.equal(row.refundable, 0n)
  assert.equal(reversal.originalId, original.id); assert.equal(reversal.effect, -original.effect)
  await assert.rejects(reverseMovement(row, 'Di nuovo', 'p03-reverse-2'), { code: 'ALREADY_REVERSED' })
})

test('M1: CSV dei movimenti con formule neutralizzate', async () => {
  for (const [input, want] of [['=SUM(A1)', "'=SUM(A1)"], ['+39 02', "'+39 02"], ['-x', "'-x"], ['@cmd', "'@cmd"], ['Bar; Caffè', '"Bar; Caffè"'], ['Detto "sì"', '"Detto ""sì"""']])
    assert.equal(csvText(input), want)
  const h = await readHistory()
  const csv = toCsv(h.movements.slice(0, 5), h.names)
  const lines = csv.replace('﻿', '').trim().split('\r\n')
  assert.equal(lines.length, 6)
  assert.match(lines[0], /^Data;Tipo;Descrizione;Categoria;Conto;Carta;Effetto economico;Importo spostato;Stato;Id$/)
  for (const line of lines.slice(1)) assert.match(line.split(';')[6], /^-?\d+,\d{2}$/, 'amounts stay numeric')
})
