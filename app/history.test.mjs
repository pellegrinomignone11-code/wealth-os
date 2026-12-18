// Phase 03 · M1 Smart Transaction History — model and operations on the integrated modules (Node, memoryStore).
// Acceptance (Master Specification § 3): no duplicated movement, totals consistent with the ledger, combinable search
// and filters, verifiable history, no silent deletion, CSV of selected or filtered movements with dangerous formulas
// neutralised. Refunds: total, partial and multiple, never over the refundable residue; a refund is not income.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { memoryStore } from '../engine/persistence/memory.js'
import { activeFilterCount, applyFilters, buildHistory, csvText, EMPTY_FILTERS, euroToMinor, filterProblems, groupByDay, monthSummary, toCsv } from './src/history/model.js'

globalThis.__QA_BUILD__ = true
globalThis.__PHASE03__ = true // as in the Phase 03 build: the engine with the Phase 03 extension (D64, D66)
const data = await import('./src/app/data.js')
const { ENGINE_EXTENSION } = await import('./src/app/database.js')
const { readHistory, refundMovement, reverseMovement } = await import('./src/history/source.js')
await data.boot(() => {}, { open: async () => memoryStore({ extraStores: ENGINE_EXTENSION.stores }) })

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
  // D87: the scope is the one of the read the person saw (as the UI does).
  await refundMovement(original, { minor: 1000n, reason: 'Reso parziale' }, 'p03-refund-1', h.scope)
  // D68: the snapshot confirmed before the first refund no longer holds: refused, nothing written, same command id reusable.
  await assert.rejects(refundMovement(original, { minor: 500n, reason: 'Secondo reso' }, 'p03-refund-2', h.scope), { code: 'CONDITIONS_CHANGED' })
  assert.equal((await readHistory()).byId.get(original.id).refunded, 1000n)
  h = await readHistory()
  await refundMovement(h.byId.get(original.id), { minor: 500n, reason: 'Secondo reso' }, 'p03-refund-2', h.scope)
  h = await readHistory()
  let row = h.byId.get(original.id)
  assert.equal(row.status, 'partial'); assert.equal(row.refunded, 1500n); assert.equal(row.refundable, original.spent - 1500n)
  assert.deepEqual(row.refunds.sort(), ['p03-refund-1', 'p03-refund-2'])
  assert.equal(monthSummary(h.movements, data.now().date.slice(0, 7), h.ledger).income, incomeBefore, 'a refund is not income')
  // Over the residue: refused by the engine, nothing written.
  await assert.rejects(refundMovement(row, { minor: row.refundable + 1n, reason: 'Troppo' }, 'p03-refund-x', h.scope), { code: 'REFUND_EXCEEDS_ORIGINAL' })
  await refundMovement(row, { minor: row.refundable, reason: 'Saldo del reso' }, 'p03-refund-3', h.scope)
  row = (await readHistory()).byId.get(original.id)
  assert.equal(row.status, 'refunded'); assert.equal(row.refundable, 0n); assert.equal(row.canReverse, false, 'a refunded movement is not reversed')
})

test('M1: annullamento tracciato, nessuna cancellazione della storia', async () => {
  let h = await readHistory()
  const original = h.movements.find(m => m.kind === 'expense' && m.canReverse)
  const before = h.movements.length
  await reverseMovement(original, 'Registrata per errore', 'p03-reverse-1', h.scope)
  h = await readHistory()
  assert.equal(h.movements.length, before + 1, 'the original stays; the reversal is added')
  const row = h.byId.get(original.id), reversal = h.byId.get('p03-reverse-1')
  assert.equal(row.status, 'reversed'); assert.equal(row.reversedBy, 'p03-reverse-1'); assert.equal(row.refundable, 0n)
  assert.equal(reversal.originalId, original.id); assert.equal(reversal.effect, -original.effect)
  await assert.rejects(reverseMovement(row, 'Di nuovo', 'p03-reverse-2', h.scope), { code: 'ALREADY_REVERSED' })
  // D87: without the scope of a read, nothing is sent.
  await assert.rejects(reverseMovement(row, 'Di nuovo', 'p03-reverse-3'), { code: 'SCOPE_REQUIRED' })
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

// D71 replaces the temporary M1 guard (gate: removed only once the D71 invariants are verified, here and in
// engine/phase03). A closure landing between the check and the dispatch changes the meaning of «Annulla» (ordinary
// reversal → historical adjustment): the CAS refuses the dispatch, the retry's check sees it, nothing is written, and a
// new confirmation records it as a historical adjustment, today, outside the month's ordinary figures.
test('D71: chiusura durante la conferma — nuova conferma, poi rettifica storica esclusa dai consumi del mese', async () => {
  const { detailView, reverseView } = await import('./src/history/view.js')
  const engine = data.store.engine
  const h = await readHistory()
  const currentMonth = h.today.slice(0, 7)
  const priorMonth = data.shiftDate(currentMonth + '-01', -1).slice(0, 7)
  const pending = h.movements.find(m => m.kind === 'expense' && m.canReverse && m.date.startsWith(priorMonth))
  const older = h.movements.find(m => m.kind === 'expense' && m.canReverse && m.date.slice(0, 7) < priorMonth)
  const open = h.movements.find(m => m.kind === 'expense' && m.canReverse && m.date.startsWith(currentMonth))
  assert.ok(pending && older && open, 'fixture: current, cutoff and earlier months')
  const dispatch = engine.dispatch.bind(engine)
  let attempts = 0
  let closedRevision
  engine.dispatch = async (command, expected, token) => {
    if (command.id === 'p03-pending-close') {
      attempts++
      if (attempts === 1) {
        await dispatch({ id: 'p03-close-for-reverse', action: 'close', month: priorMonth, anomalies: [], reason: '' }, expected)
        closedRevision = (await engine.context()).revision
      }
    }
    return dispatch(command, expected, token)
  }
  try {
    await assert.rejects(reverseMovement(pending, 'Errore sintetico', 'p03-pending-close', h.scope), { code: 'CONDITIONS_CHANGED' })
  } finally { engine.dispatch = dispatch }
  assert.equal(attempts, 1, 'CAS rejects the dispatch; the fresh check stops the retry')
  assert.equal((await engine.context()).revision, closedRevision, 'only the concurrent close was written')
  const closed = await readHistory()
  const before = monthSummary(closed.movements, currentMonth, closed.ledger)
  for (const movement of [pending, older]) {
    const row = closed.byId.get(movement.id)
    assert.equal(row.closedPeriod, true)
    assert.doesNotMatch(detailView(row, closed), /data-action="history-reverse"[^>]*disabled/)
    assert.match(reverseView(row, { reason: 'x' }), /rettifica storica/)
    await reverseMovement(row, 'Errore sintetico', 'p03-closed-' + movement.id, closed.scope)
  }
  const after = await readHistory()
  const summary = monthSummary(after.movements, currentMonth, after.ledger)
  assert.equal(summary.expenses, before.expenses, 'historical adjustments are not ordinary consumption of the month')
  assert.equal(summary.historical.count, 2)
  assert.equal(summary.historical.expenses, -(-pending.effect - older.effect) * 1n, 'reported apart, with their effect')
  assert.deepEqual(summary.historical.periods, [...new Set([older.date.slice(0, 7), priorMonth])].sort())
  assert.equal(after.byId.get('p03-closed-' + pending.id).historical.period, priorMonth)
  // Home's month figures follow the same projection (ordinary consumption only).
  const home = await data.homeData()
  assert.equal(BigInt(home.month.expenses), summary.expenses)
  // A refund of a closed-period purchase is a new fact of its own month; an open-period reversal stays ordinary.
  const cash = open.money.find(a => a.minor < 0n)?.id
  const target = after.movements.find(m => m.kind === 'expense' && m.canRefund && m.closedPeriod && m.categories.length === 1)
  await refundMovement(target, { minor: 1n, reason: 'Reso sintetico', accountId: target.money.find(a => a.minor < 0n)?.id }, 'p03-refund-closed', after.scope)
  await reverseMovement(after.byId.get(open.id), 'Errore sintetico', 'p03-reverse-open', after.scope)
  const final = await readHistory()
  assert.equal(final.byId.get('p03-refund-closed').historical, null)
  assert.equal(final.byId.get('p03-reverse-open').historical, null)
  void cash
  await data.store.engine.verify()
})

// Gate M1 — the independent probe Probe-M1-Retry.mjs (Codex), made a permanent regression: a refund whose outcome is
// lost is resent with the same id, payload, scope and confirmed preview. It must return the existing receipt, with no
// second write and the revision unchanged; the same id with another payload, or in another book/generation, is refused.
test('Gate M1: ricevuta idempotente dopo esito perso; collisione di payload e altro contesto rifiutati', async () => {
  const h = await readHistory()
  const original = h.movements.find(m => m.kind === 'cardPurchase' && m.refundable >= 2n)
  const args = [original, { minor: 1n, reason: 'Probe sintetico' }, 'probe-ack-retry', h.scope]
  const first = await refundMovement(...args)
  assert.equal(first.retry, false)
  const before = await data.store.engine.context()
  const second = await refundMovement(...args)
  assert.equal(second.retry, true, 'the existing receipt')
  assert.deepEqual({ ...second, retry: false, revision: before.revision }, { ...first, revision: before.revision })
  const after = await data.store.engine.context()
  assert.equal(after.revision, before.revision, 'no second write')
  assert.equal((await readHistory()).byId.get(original.id).refunds.filter(id => id === args[2]).length, 1)
  // Same id, different payload: refused, nothing written. An id is never taken as proof without its payload.
  await assert.rejects(refundMovement(original, { minor: 2n, reason: 'Probe sintetico' }, 'probe-ack-retry', h.scope), { code: 'COMMAND_PAYLOAD_MISMATCH' })
  assert.equal((await data.store.engine.context()).revision, before.revision)
  // The receipt is read only for the same book and generation (a restored copy has the same command ids).
  const command = (await data.store.port.transaction(['audit'], 'readonly', tx => tx.list('audit', [h.scope.activeBookId])))
    .find(a => a.command.id === 'probe-ack-retry').command
  await assert.rejects(data.store.engine.receipt(command, { ...h.scope, generation: h.scope.generation + 1 }), { code: 'STALE_CONTEXT' })
  await assert.rejects(refundMovement(...args.slice(0, 3), { ...h.scope, generation: h.scope.generation + 1 }), { code: 'BOOK_CHANGED' })
})

test('Gate M1: filtri sugli importi — trasferimenti con commissione, limiti non validi, intervalli invertiti', () => {
  const ledger = [{ id: 'bank', class: 'asset', monetary: true }, { id: 'save', class: 'asset', monetary: true }, { id: 'fees', class: 'expense' },
    { id: 'food', class: 'expense' }]
  const { movements } = buildHistory({ ledger, events: [
    { id: 't', kind: 'transfer', date: '2026-01-02', sequence: 1, postings: [{ accountId: 'bank', minor: '-10150' }, { accountId: 'save', minor: '10000' }, { accountId: 'fees', minor: '150' }] },
    { id: 'e', kind: 'expense', date: '2026-01-03', sequence: 2, postings: [{ accountId: 'bank', minor: '-4000' }, { accountId: 'food', minor: '4000' }] },
    { id: 'r', kind: 'reversal', originalId: 't', date: '2026-01-04', sequence: 3, postings: [{ accountId: 'bank', minor: '10150' }, { accountId: 'save', minor: '-10000' }, { accountId: 'fees', minor: '-150' }] }] })
  const ids = f => applyFilters(movements, { ...EMPTY_FILTERS, ...f }, {}).map(m => m.id).sort()
  assert.deepEqual(ids({ min: '100' }), ['r', 't'], '100 € transferred, with 1,50 € fee, is found from 100 €; its reversal too')
  assert.deepEqual(ids({ max: '50' }), ['e'], 'the fee alone is not the amount of a transfer')
  assert.deepEqual(ids({ min: '40', max: '40' }), ['e'])
  for (const f of [{ min: 'abc' }, { max: '1.2.3' }, { min: '10,999' }, { min: '-5' }, { min: '50', max: '10' }, { from: '2026-02-01', to: '2026-01-01' }]) {
    assert.ok(filterProblems({ ...EMPTY_FILTERS, ...f }).length > 0, JSON.stringify(f))
    assert.deepEqual(ids(f), [], 'an invalid filter never matches silently: ' + JSON.stringify(f))
  }
  assert.deepEqual(filterProblems({ ...EMPTY_FILTERS, min: '10', max: '10' }), [])
})

test('Gate M1: CSV — prefissi formula anche dopo spazi e caratteri di controllo; importi numerici; BOM e righe multiple', async () => {
  for (const [input, want] of [[' =1+1', "' =1+1"], ['  +1', "'  +1"], ['\u0000=cmd', "'\u0000=cmd"], [' @x', "' @x"],
    ['　-1', "'　-1"], ['＝1+1', "'＝1+1"], ['﻿=1', "'﻿=1"], ['\t1', "'\t1"], ['\r=1', `"'\r=1"`],
    ['a\n=1', '"a\n=1"'], ['Bar = 1', 'Bar = 1'], ['Caffè', 'Caffè']])
    assert.equal(csvText(input), want, JSON.stringify(input))
  const h = await readHistory()
  const rows = h.movements.slice(0, 3).map((m, i) => ({ ...m, reason: [' =HYPERLINK("x")', '\u0007+1; "q"', 'riga\nnuova'][i] }))
  const csv = toCsv(rows, h.names)
  assert.ok(csv.startsWith('﻿'), 'BOM')
  const body = csv.slice(1)
  assert.ok(body.includes(`"' =HYPERLINK(""x"")"`), 'quoted, neutralised')
  assert.ok(body.includes(`"'\u0007+1; ""q"""`), 'control, delimiter and quotes')
  assert.ok(body.includes('"riga\nnuova"'), 'multi-line cell quoted')
  for (const line of body.trim().split('\r\n').slice(1)) assert.match(line.match(/;(-?\d+,\d{2});/)?.[1] ?? '', /^-?\d+,\d{2}$/, 'amounts stay numeric')
})

// D72 through the Movimenti modules: Riclassifica on a closed-period expense, as the sheet sends it; the closed
// statement keeps its figures, the updated analysis moves the categories, Home and the month totals do not change.
test('D72: Riclassifica da Movimenti — rendiconto chiuso invariato, analisi aggiornata, totali neutri, conferma vincolata', async () => {
  const { editView, detailView } = await import('./src/history/view.js')
  const { availableOf, reclassifyMovement } = await import('./src/history/source.js')
  const h = await readHistory()
  const target = h.movements.find(m => m.canReclassify && m.categories.length === 1 && -m.effect >= 300n)
  assert.ok(target, 'fixture: a closed-period expense')
  const month = target.date.slice(0, 7)
  const before = monthSummary(h.movements, month, h.ledger)
  const available = availableOf(target, h.byId).filter(a => a.minor > 0n)
  const other = data.choices().expenseCategories.find(id => id !== available[0].categoryId)
  assert.match(editView(target, { op: 'reclassify', available, categories: [other], reason: '', text: '', from: null, to: null, valid: false }, h), /Riclassifica/)
  await reclassifyMovement(target, [{ from: available[0].categoryId, to: other, minor: 200n }], 'Categoria corretta', 'p03-reclass-1', h.scope, available)
  const after = await readHistory()
  const row = after.byId.get(target.id)
  assert.deepEqual(row.effective.map(p => [p.id, p.minor]), [[available[0].categoryId, available[0].minor + (BigInt(-target.effect) - available[0].minor) - 200n], [other, 200n]].map(([id, m]) => [id, m]))
  const historical = monthSummary(after.movements, month, after.ledger)
  const updated = monthSummary(after.movements, month, after.ledger, 'updated')
  assert.equal(historical.expenses, before.expenses, 'the closed statement is unchanged')
  assert.equal(updated.expenses, before.expenses, 'totals neutral in the updated analysis too')
  assert.equal(updated.byCategory.get(other) - (historical.byCategory.get(other) ?? 0n), 200n, 'the updated analysis moves the category')
  const today = monthSummary(after.movements, after.today.slice(0, 7), after.ledger)
  assert.equal(today.historical.count >= 1, true, 'recorded today, reported apart')
  assert.match(detailView(row, after), /Ripartizione aggiornata/)
  // A stale confirmation (the version moved): refused, nothing written.
  const revision = (await data.store.engine.context()).revision
  await assert.rejects(reclassifyMovement(target, [{ from: available[0].categoryId, to: other, minor: 100n }], 'Di nuovo', 'p03-reclass-2', h.scope, available),
    { code: 'CONDITIONS_CHANGED' })
  assert.equal((await data.store.engine.context()).revision, revision)
  await data.store.engine.verify()
})
