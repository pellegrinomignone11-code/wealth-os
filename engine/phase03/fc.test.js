// Phase 03 · Final Corrective FC-01…FC-03 — permanent regressions of the findings of the Final Independent Structural
// Certification (Codex) and of their variants. Synthetic data only.
//   FC-01 (D86) a deleted plan keeps its dues matured and never decided; nothing matures after the deletion;
//   FC-02 (D86) a due keeps the terms of the version in force on its date: an edit of the plan never reopens a due paid;
//   FC-03 (D87) a confirmed operation is bound to the book and generation it was confirmed on, checked in the write
//               transaction; a re-read context never moves it to another book.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { command, instrument, openAccount, seed } from '../accounts/fixtures.js'
import { PHASE03 } from './index.js'
import { conditionsFor, readRadar } from './read.js'
import { calendar } from './radar.js'
import { allocateRefund, text } from './allocation.js'

const DUE = '2026-07-01'
function harness(start = '2026-07-10') {
  const time = { today: start }
  const port = memoryStore({ extraStores: PHASE03.stores })
  const e = createEngine(port, { accountsEnabled: true, clock: () => ({ today: time.today, timestamp: time.today + 'T10:00:00.000Z' }), phase03: PHASE03 })
  return { time, port, e }
}
const scopeOf = c => ({ activeBookId: c.activeBookId, generation: c.generation })
// As the app sends: the context of now and the scope it was confirmed on (by default the same).
const send = async (h, cmd, scope = null) => { const c = await h.e.context(); return h.e.dispatch({ ...cmd, scope: scope ?? scopeOf(c) }, c) }
const bill = (fields = {}) => ({ label: 'Bolletta sintetica', kind: 'bill', minor: '10000', estimate: false, schedule: { anchor: DUE, frequency: 'monthly', interval: 1 },
  accountId: 'bank', cardId: null, categoryId: 'food', until: null, state: 'active', endedOn: null, ...fields })
async function book(fields = {}, start) {
  const h = harness(start)
  await seed(h.e, 'fc', '9000000')
  await send(h, command('cat', 'account', { account: { id: 'food', class: 'expense', label: 'Food', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await send(h, openAccount('bank2', 'current', '9000000'))
  await send(h, command('contract-gc', 'card.contract', { contract: { id: 'gc', type: 'credit', label: 'gc', funding: 'bank', liability: { id: 'gc-debt', openingDate: '2026-06-01' },
    limitMinor: '9000000' }, openingMinor: '0', equityId: 'equity' }))
  await send(h, command('instrument-gc', 'card.add', { instrument: instrument('gc-card', 'gc') }))
  await send(h, command('setup', 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: 0, value: bill(fields) }))
  return h
}
const bookId = async h => (await h.e.context()).activeBookId
const record = async h => { const id = await bookId(h); return h.port.transaction(['records'], 'readonly', tx => tx.get('records', [id, 'recurrence:bill'])) }
const conditions = async (h, due = DUE) => conditionsFor(h.port, await bookId(h), 'bill', due)
const using = i => i.startsWith('gc') ? { cardId: i } : { accountId: i }
async function pay(h, id, minor, { due = DUE, date = h.time.today, via = 'bank', difference } = {}) {
  return send(h, command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due, decision: 'confirm', confirmed: await conditions(h, due),
    ...(difference ? { difference } : {}), movement: { type: 'expense', date, minor: String(minor), ...using(via), categoryId: 'food', reason: 'Pagamento sintetico' } }))
}
async function edit(h, id, fields) {
  const old = await record(h)
  return send(h, command(id, 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: old.version, value: { ...old.value, ...fields } }))
}
const retire = async (h, id, contract = {}) => send(h, command(id, 'meta.retire', { kind: 'recurrence', key: 'bill', expectedVersion: (await record(h)).version, ...contract }))
async function radar(h, days = 20) {
  const p = await readRadar(h.port, await bookId(h))
  return calendar([...p.recurrences, ...p.retired], h.time.today, days, p.decisions, { versions: p.versions, changedOn: p.changedOn })
}
const owed = async (h, days = 0) => (await radar(h, days)).filter(i => i.phase === 'matured' && i.amount > 0n).map(i => [i.due, i.status, i.amount])
const unchanged = async (h, attempt, code) => {
  const before = await h.e.exportBackup()
  await assert.rejects(attempt(), { code })
  assert.equal(await h.e.exportBackup(), before)
}
const verified = async h => { await h.e.verify(); return true }

// ---------- FC-03 · D87 ----------
test('FC03-1 · D87 conferma preparata in A, ripristino attiva B con condizioni identiche: rifiutata in B, nulla scritto (motore)', async () => {
  const h = await book()
  const prepared = await h.e.context()
  const cmd = command('cross-book', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: DUE, decision: 'confirm', confirmed: await conditions(h),
    movement: { type: 'expense', date: h.time.today, minor: '10000', accountId: 'bank', categoryId: 'food', reason: 'x' } })
  const raw = await h.e.exportBackup()
  const p = await h.e.previewRestore(raw)
  const staged = await h.e.stageRestore({ raw, bookId: 'other-book', expected: p.expected, confirmation: p.confirmation })
  await h.e.activate(staged.bookId, p.expected, staged.checksum)
  assert.deepEqual(await conditions(h), cmd.confirmed, 'B shows the same economic conditions')
  // The prepared context is stale; the context re-read now does not authorize it either: the scope is A's.
  await unchanged(h, () => h.e.dispatch({ ...cmd, scope: scopeOf(prepared) }, prepared), 'STALE_CONTEXT')
  await unchanged(h, async () => h.e.dispatch({ ...cmd, scope: scopeOf(prepared) }, await h.e.context()), 'BOOK_CHANGED')
  // Codex retest: the same economic seal without any scope never books it in whichever book is active.
  await unchanged(h, async () => h.e.dispatch(cmd, await h.e.context()), 'CONFIRMATION_SCOPE_REQUIRED')
  await unchanged(h, async () => h.e.receipt({ ...cmd, scope: scopeOf(prepared) }, scopeOf(prepared)), 'STALE_CONTEXT')
  // A new explicit confirmation on B records it there, once; the same command again is its receipt.
  const first = await send(h, cmd)
  const again = await send(h, cmd)
  assert.deepEqual([again.retry, again.eventIds], [true, first.eventIds])
  assert.ok(await verified(h))
})

test('FC03-2 · D87 A→B→A: il libro A ripristinato è un’altra attivazione; stessa identità logica, generazione diversa → rifiutata', async () => {
  const h = await book()
  const a = await h.e.context()
  const rawA = await h.e.exportBackup()
  for (const target of ['b-book', 'a-again']) {
    const p = await h.e.previewRestore(rawA)
    const staged = await h.e.stageRestore({ raw: rawA, bookId: target, expected: p.expected, confirmation: p.confirmation })
    await h.e.activate(staged.bookId, p.expected, staged.checksum)
  }
  const back = await h.e.context()
  assert.notEqual(back.generation, a.generation)
  const cmd = { ...command('aba', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: DUE, decision: 'confirm', confirmed: await conditions(h),
    movement: { type: 'expense', date: h.time.today, minor: '10000', accountId: 'bank', categoryId: 'food', reason: 'x' } }) }
  await unchanged(h, () => h.e.dispatch({ ...cmd, scope: scopeOf(a) }, back), 'BOOK_CHANGED')
  // Same book id, another generation (an activation of the same logical book): the generation alone refuses it.
  await unchanged(h, () => h.e.dispatch({ ...cmd, scope: { activeBookId: back.activeBookId, generation: back.generation - 1 } }, back), 'BOOK_CHANGED')
  await unchanged(h, () => h.e.dispatch({ ...cmd, scope: { activeBookId: back.activeBookId } }, back), 'INVALID_SCOPE')
})

test('FC03-3 · D87 ogni percorso confermato richiede lo scope: Radar, C3, annullamento import, rimborso, riclassificazione, piani', async () => {
  const h = await book()
  const c = await h.e.context()
  const batch = { target: { accountId: 'bank' }, profileId: null, label: 'Estratto', namespace: 'csv', counts: { rows: 1, duplicates: 0, errors: 0, skipped: 0 } }
  const cases = [
    command('r1', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: DUE, decision: 'skip', confirmed: await conditions(h) }),
    command('r2', 'import.batch', { contract: 'd77', batch, rows: [{ ref: 0, op: 'create', source: { key: 'row:0123456789abcdef' },
      movement: { type: 'expense', date: h.time.today, minor: '500', accountId: 'bank', categoryId: 'food', reason: 'Riga' } }] }),
    command('r3', 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: 1, value: bill({ minor: '12000' }) }),
    command('r4', 'meta.retire', { kind: 'recurrence', key: 'bill', expectedVersion: 1 }),
    command('r5', 'import.undo', { batchId: 'none', reason: 'x' }),
    command('r6', 'money.reclassify', { originalId: 'none', reason: 'x', moves: [], confirmed: { version: 0, available: [] } })
  ]
  for (const cmd of cases) await unchanged(h, () => h.e.dispatch(cmd, c), 'CONFIRMATION_SCOPE_REQUIRED')
  await send(h, command('spent', 'money.record', { movement: { type: 'expense', date: h.time.today, minor: '3000', accountId: 'bank', categoryId: 'food', reason: 'Spesa' } }))
  const list = [{ categoryId: 'food', minor: 3000n }]
  await unchanged(h, async () => h.e.dispatch(command('rf', 'money.record', { movement: { type: 'refund', date: h.time.today, minor: '1000', reason: 'R', originalId: 'spent',
    confirmed: { version: 0, residuals: text(list), parts: text(allocateRefund(1000n, list)) } } }), await h.e.context()), 'CONFIRMATION_SCOPE_REQUIRED')
})

// ---------- FC-02 · D86 ----------
test('FC02-1 · D86 pagato 100 € dal conto A, il piano passa al conto B: la scadenza resta pagata (Codex)', async () => {
  const h = await book()
  await pay(h, 'paid', 10000)
  await edit(h, 'to-bank2', { accountId: 'bank2' })
  assert.deepEqual(await owed(h), [])
  const d = (await readRadar(h.port, await bookId(h))).decisions.bill[DUE]
  assert.deepEqual([d.integrity.ok, d.integrity.covered, d.integrity.residue], [true, 10000n, 0n])
  assert.ok(await verified(h))
})
test('FC02-2 · D86 varianti: conto→carta, carta→conto, carta→carta, importo, categoria, periodicità, più modifiche successive', async () => {
  for (const [label, start, edits] of [
    ['conto→carta', {}, [{ accountId: null, cardId: 'gc-card' }]],
    ['carta→conto', { accountId: null, cardId: 'gc-card' }, [{ accountId: 'bank', cardId: null }]],
    ['importo e categoria', {}, [{ minor: '15000' }, { categoryId: 'expense' }]],
    ['periodicità e data', {}, [{ schedule: { anchor: '2026-07-05', frequency: 'weekly', interval: 1 } }]],
    ['più modifiche', {}, [{ accountId: 'bank2' }, { accountId: null, cardId: 'gc-card' }, { accountId: 'bank', cardId: null, minor: '9000' }]]
  ]) {
    const h = await book(start)
    await pay(h, 'paid', 10000, { via: start.cardId ?? 'bank' })
    for (const [i, f] of edits.entries()) await edit(h, 'e' + i, f)
    assert.ok(!(await owed(h)).some(([due]) => due === DUE), label + ': the paid due stays paid')
    assert.ok(await verified(h), label)
  }
})
test('FC02-3 · D86 parziale, poi cambio di conto: il resto si paga dal conto della scadenza, non da quello nuovo del piano; rimborso dopo la modifica', async () => {
  const h = await book()
  await pay(h, 'p1', 4000, { difference: 'partial' })
  await edit(h, 'to-bank2', { accountId: 'bank2' })
  assert.deepEqual(await owed(h), [[DUE, 'partial', 6000n]], 'the partial keeps its 40 € (paid from the account of then)')
  // Final Targeted Fix (Codex on bb21a6c): the plan's account now is not the due's — refused, nothing written.
  await unchanged(h, async () => pay(h, 'p3-new', 3000, { via: 'bank2' }), 'OCCURRENCE_LINK_ACCOUNT')
  await pay(h, 'p2', 3000, { via: 'bank', difference: 'partial' }) // the due's own account
  await pay(h, 'p3', 3000, { via: 'bank' })
  assert.deepEqual(await owed(h), [])
  // A refund after the edit reduces the coverage of the payment it refunds, nothing else.
  const list = [{ categoryId: 'food', minor: 3000n }]
  await send(h, command('rf', 'money.record', { movement: { type: 'refund', date: h.time.today, minor: '1000', reason: 'R', originalId: 'p3',
    confirmed: { version: 0, residuals: text(list), parts: text(allocateRefund(1000n, list)) } } }))
  assert.deepEqual(await owed(h), [[DUE, 'verify', 1000n]])
  // A payment on an instrument the plan never had stays refused.
  await unchanged(h, async () => pay(h, 'foreign', 1000, { via: 'saving' }), 'OCCURRENCE_LINK_ACCOUNT')
  assert.ok(await verified(h))
})
test('FC02-4 · D86 pagamento anticipato dal conto A, il piano passa a B prima della scadenza: resta pagato', async () => {
  const h = await book({}, '2026-07-10')
  const next = '2026-08-01'
  await send(h, command('early', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: next, decision: 'confirm', confirmed: await conditions(h, next),
    movement: { type: 'expense', date: h.time.today, minor: '10000', accountId: 'bank', categoryId: 'food', reason: 'Anticipo' } }))
  h.time.today = '2026-07-20'
  await edit(h, 'to-card', { accountId: null, cardId: 'gc-card' })
  h.time.today = '2026-08-05'
  assert.ok(!(await owed(h)).some(([due]) => due === next))
  const d = (await readRadar(h.port, await bookId(h))).decisions.bill[next]
  assert.equal(d.integrity.ok, true)
  assert.ok(await verified(h))
})
test('FC02-5 · D86 strumento archiviato: la carta del pagamento non è più del piano, il pagamento resta valido; storico e replay invariati', async () => {
  const h = await book({ accountId: null, cardId: 'gc-card' })
  await pay(h, 'card-paid', 10000, { via: 'gc-card' })
  await edit(h, 'to-bank', { accountId: 'bank', cardId: null })
  await edit(h, 'to-bank2', { accountId: 'bank2' })
  assert.deepEqual(await owed(h), [])
  const raw = await h.e.exportBackup()
  const t = harness(h.time.today)
  const p = await t.e.previewRestore(raw)
  const staged = await t.e.stageRestore({ raw, bookId: 'restored', expected: p.expected, confirmation: p.confirmation })
  await t.e.activate(staged.bookId, p.expected, staged.checksum)
  await t.e.verify()
  assert.deepEqual(await owed(t), [])
})

// ---------- FC-01 · D86 ----------
test('FC01-1 · D86 piano eliminato con scadenza maturata e mai decisa: resta dovuta, regolarizzabile; nulla matura dopo (Codex)', async () => {
  const h = await book()
  await retire(h, 'retire')
  assert.deepEqual(await owed(h), [[DUE, 'overdue', 10000n]])
  h.time.today = '2026-09-15'
  assert.deepEqual(await owed(h), [[DUE, 'overdue', 10000n]], 'no due after the deletion (1 Aug, 1 Sep)')
  assert.equal((await radar(h, 60)).some(i => i.phase === 'planned'), false)
  await unchanged(h, async () => pay(h, 'after', 10000, { due: '2026-08-01' }), 'OCCURRENCE_INVALID')
  await pay(h, 'pay-deleted', 10000)
  assert.deepEqual(await owed(h), [])
  assert.ok(await verified(h))
})
test('FC01-2 · D86 eliminazione dopo parziale, dopo saldo poi rimborso, dopo sospensione, rinvio; con e senza contratto di eliminazione', async () => {
  for (const contract of [{}, { contract: 'lifecycle' }]) {
    const tag = contract.contract ?? 'none'
    // after a partial
    let h = await book()
    await pay(h, 'p', 4000, { difference: 'partial' })
    await retire(h, 'r', contract)
    assert.deepEqual(await owed(h), [[DUE, 'partial', 6000n]], tag)
    await pay(h, 'rest', 6000)
    assert.deepEqual(await owed(h), [], tag)
    // after full payment, then a refund
    h = await book()
    await pay(h, 'full', 10000)
    await retire(h, 'r', contract)
    const list = [{ categoryId: 'food', minor: 10000n }]
    await send(h, command('rf', 'money.record', { movement: { type: 'refund', date: h.time.today, minor: '2500', reason: 'R', originalId: 'full',
      confirmed: { version: 0, residuals: text(list), parts: text(allocateRefund(2500n, list)) } } }))
    assert.deepEqual(await owed(h), [[DUE, 'verify', 2500n]], tag)
    await send(h, command('settle', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: DUE, decision: 'settle', confirmed: await conditions(h) }))
    assert.deepEqual(await owed(h), [], tag)
    // after a suspension: the due matured before it stays, nothing during it
    h = await book({}, '2026-07-10')
    await edit(h, 's', { state: 'suspended' })
    h.time.today = '2026-08-10'
    await retire(h, 'r', contract)
    h.time.today = '2026-10-10'
    assert.deepEqual(await owed(h), [[DUE, 'overdue', 10000n]], tag)
    // a postponed due of a deleted plan stays a due on its new date
    h = await book()
    await send(h, command('pp', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: DUE, decision: 'postpone', date: '2026-07-20', confirmed: await conditions(h) }))
    await retire(h, 'r', contract)
    h.time.today = '2026-07-25'
    assert.deepEqual(await owed(h), [[DUE, 'overdue', 10000n]], tag)
    await send(h, command('skip', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: DUE, decision: 'skip', confirmed: await conditions(h) }))
    assert.deepEqual(await owed(h), [], tag)
    assert.ok(await verified(h), tag)
  }
})
test('FC01-3 · D86 riattivazione dopo l’eliminazione: nessuna scadenza dei giorni in cui era eliminato (con e senza contratto)', async () => {
  for (const contract of [{}, { contract: 'lifecycle' }]) {
    const h = await book()
    await retire(h, 'r', contract) // 10 Jul
    h.time.today = '2026-09-10'
    const old = await record(h)
    await send(h, command('back', 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: old.version, value: { ...old.value, state: 'active' } }))
    h.time.today = '2026-10-02'
    assert.deepEqual((await owed(h)).map(([due]) => due), [DUE, '2026-10-01'], contract.contract ?? 'none')
    assert.ok(await verified(h))
  }
})
test('FC01-4 · D86 backup, ripristino e replay di un piano eliminato con scadenze dovute', async () => {
  const h = await book()
  await pay(h, 'p', 4000, { difference: 'partial' })
  h.time.today = '2026-08-10'
  await retire(h, 'r', { contract: 'lifecycle' })
  const before = await owed(h)
  assert.deepEqual(before, [[DUE, 'partial', 6000n], ['2026-08-01', 'overdue', 10000n]])
  const raw = await h.e.exportBackup()
  const t = harness(h.time.today)
  const p = await t.e.previewRestore(raw)
  const staged = await t.e.stageRestore({ raw, bookId: 'restored', expected: p.expected, confirmation: p.confirmation })
  await t.e.activate(staged.bookId, p.expected, staged.checksum)
  await t.e.verify()
  assert.deepEqual(await owed(t), before)
})

// ---------- FC-05 · D85, D88 ----------
// A weekly plan of 100 € anchored so that exactly N dues have matured by `today`.
async function weekly(N, today = '2026-12-10') {
  const { addDays } = await import('./radar.js')
  // The N-th due falls today: the anchor goes back N − 1 weeks.
  const schedule = { anchor: addDays(today, -7 * (N - 1)), frequency: 'weekly', interval: 1 }
  const h = harness(today)
  await seed(h.e, 'fc5', '900000000')
  await send(h, command('cat', 'account', { account: { id: 'food', class: 'expense', label: 'Food', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await send(h, command('setup', 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: 0, value: bill({ schedule, minor: '10000' }) }))
  return { h, schedule, today }
}
const totals = items => {
  const matured = items.filter(i => i.phase === 'matured' && i.amount > 0n)
  const dues = matured.filter(i => !i.aggregated).map(i => i.due)
  return { count: dues.length + matured.filter(i => i.aggregated).reduce((t, i) => t + i.aggregated.count, 0),
    amount: matured.reduce((t, i) => t + i.amount, 0n), distinct: new Set(dues).size === dues.length, dues, aggregated: matured.find(i => i.aggregated)?.aggregated ?? null }
}
test('FC05-1 · D85/D88 399…10.000 scadenze settimanali da 100 €: conteggi e importi esatti (5.001 → 500.100 €), nessun doppio, nessun troncamento', async () => {
  const { forecast } = await import('./radar.js')
  for (const N of [399, 400, 401, 1000, 4999, 5000, 5001, 10000]) {
    const { h } = await weekly(N)
    const items = await radar(h, 0)
    const t = totals(items)
    assert.equal(t.count, N, `count ${N}`)
    assert.equal(t.amount, BigInt(N) * 10000n, `amount ${N}`)
    assert.ok(t.distinct)
    assert.equal(t.dues.length, Math.min(N, 400), 'the 400 most recent listed one by one')
    if (N > 400) {
      assert.equal(t.aggregated.count, N - 400)
      assert.ok(t.aggregated.to < t.dues.slice().sort()[0], 'aggregated and listed dues never overlap')
    }
    // The forecast counts every euro owed.
    assert.equal(forecast('0', items, h.time.today, 0).balance, -BigInt(N) * 10000n)
  }
})
test('FC05-2 · D85 una scadenza aggregata si apre e si regolarizza da sola: parziale, pagamento, salto; il totale resta esatto', async () => {
  const { h, schedule } = await weekly(5001)
  const { nth } = await import('./radar.js')
  const { aggregatedPage, versionsOf } = await import('./dues.js')
  const old = nth(schedule, 10) // well inside the aggregated range
  const p = await readRadar(h.port, await bookId(h))
  const r = p.recurrences[0]
  const page = aggregatedPage(r, { decisions: p.decisions.bill ?? {}, today: h.time.today, versions: versionsOf(r, p.versions.bill), offset: 10, size: 3 })
  assert.deepEqual(page.map(i => [i.due, i.amount, i.status]), [10, 11, 12].map(n => [nth(schedule, n), 10000n, 'overdue']))
  await pay(h, 'part', 4000, { due: old, difference: 'partial' })
  let t = totals(await radar(h, 0))
  assert.deepEqual([t.count, t.amount], [5001, 500100n * 100n - 4000n])
  assert.ok(t.dues.includes(old), 'the partially paid due is listed on its own')
  await pay(h, 'rest', 6000, { due: old })
  await send(h, command('skip', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: nth(schedule, 11), decision: 'skip', confirmed: await conditions(h, nth(schedule, 11)) }))
  t = totals(await radar(h, 0))
  assert.deepEqual([t.count, t.amount], [4999, 4999n * 10000n])
  assert.ok(await verified(h))
})
test('FC05-3 · D85 piano eliminato con scadenze aggregate: restano tutte, esatte; decise singolarmente', async () => {
  const { h, schedule } = await weekly(1000, '2026-06-30')
  const { nth } = await import('./radar.js')
  await retire(h, 'r')
  h.time.today = '2026-12-10'
  let t = totals(await radar(h, 0))
  assert.deepEqual([t.count, t.amount], [1000, 1000n * 10000n])
  await pay(h, 'old', 10000, { due: nth(schedule, 3) })
  t = totals(await radar(h, 0))
  assert.deepEqual([t.count, t.amount], [999, 999n * 10000n])
})
test('FC05-4 · D88 versioni multiple (importo e periodicità) con 6.000 scadenze: segmenti esatti, nessuna enumerazione illimitata', async () => {
  // 3.000 dues until the edit (the edit's day is under the new amount), then 3.000 more: the edit is ~57 years back.
  const { h, schedule } = await weekly(6000)
  const { nth } = await import('./radar.js')
  const today = h.time.today
  h.time.today = nth(schedule, 2999)
  await edit(h, 'amount', { minor: '20000' })
  h.time.today = today
  const started = performance.now()
  const t = totals(await radar(h, 0))
  assert.equal(t.count, 6000)
  assert.equal(t.amount, 2999n * 10000n + 3001n * 20000n)
  assert.ok(performance.now() - started < 2000, 'bounded work')
})

// ---------- FC-06 · date reconstruction: economic incompatibility, derived projection, corruption ----------
import { readFileSync } from 'node:fs'
import { guardBook } from './guard.js'
import { classifyReplay } from './reconstruction.js'
function dumpBook(name) {
  const dump = JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url)))
  const port = memoryStore({ extraStores: PHASE03.stores })
  const clock = () => ({ today: dump.today, timestamp: dump.today + 'T11:00:00.000Z' })
  const e = createEngine(port, { accountsEnabled: true, clock, phase03: PHASE03 })
  return { port, e, dump, ready: port.transaction(Object.keys(dump.rows), 'readwrite', async tx => { for (const [s, rows] of Object.entries(dump.rows)) for (const r of rows) await tx.put(s, r) }) }
}
const replayError = async e => { try { await e.verify(); return null } catch (error) { return error } }

test('FC06-1 · 27be097 fuori ordine: differenza della sola proiezione derivata (data di pagamento), registro e importi identici, libro protetto e conservato', async () => {
  const { port, e, dump, ready } = dumpBook('prev-27be097-out-of-order.json'); await ready
  const error = await replayError(e)
  assert.equal(error.code, 'REPLAY_MISMATCH')
  assert.deepEqual(error.stores, ['claims'], 'journal, postings, balances, accounts and records replay identically')
  assert.deepEqual(classifyReplay(error), { kind: 'projection', code: 'REPLAY_MISMATCH', dates: [{ recurrenceId: 'gym', due: '2026-07-03', stored: '2026-07-05', rebuilt: '2026-07-09' }] })
  const journal = await port.transaction(['journal'], 'readonly', tx => tx.list('journal', []))
  const guarded = await guardBook(e, port)
  assert.equal(guarded.kind, 'projection')
  assert.match(guarded.reason, /05\/07 → 09\/07/)
  assert.deepEqual(await port.transaction(['journal'], 'readonly', tx => tx.list('journal', [])), journal, 'the journal is preserved as it is')
  void dump
})

test('FC06-2 · 85927fd: incompatibilità economica (BOOK_CONTRACT_INCOMPATIBLE), distinta dalla proiezione', async () => {
  const { e, port, ready } = dumpBook('prev-85927fd-reversed-partial.json'); await ready
  const error = await replayError(e)
  assert.deepEqual(classifyReplay(error), { kind: 'economic', code: 'BOOK_CONTRACT_INCOMPATIBLE', dates: [] })
  assert.equal((await guardBook(e, port)).kind, 'economic')
})

test('FC06-3 · corruzione reale: un saldo o una data di registro alterati non passano per «date ricostruite»', async () => {
  for (const [store, alter] of [['balances', r => ({ ...r, minor: String(BigInt(r.minor) + 1n) })], ['journal', r => ({ ...r, date: '2026-07-09' })]]) {
    const { e, port, ready } = dumpBook('prev-27be097-compatible.json'); await ready
    assert.equal(await replayError(e), null, 'the compatible book replays')
    await port.transaction([store], 'readwrite', async tx => { const [first] = await tx.list(store, []); await tx.put(store, alter(first)) })
    const error = await replayError(e)
    assert.equal(classifyReplay(error).kind, 'corruption', store)
    assert.ok(error.stores.includes(store), store)
    assert.equal((await guardBook(e, port)).kind, 'corruption', store)
  }
  // A claim difference beyond the payment date (an amount) is not a projection either.
  const { e, port, ready } = dumpBook('prev-27be097-out-of-order.json'); await ready
  await port.transaction(['claims'], 'readwrite', async tx => { const c = (await tx.list('claims', [])).find(x => x.type === 'occurrence'); await tx.put('claims', { ...c, value: { ...c.value, minor: '1' } }) })
  assert.equal(classifyReplay(await replayError(e)).kind, 'corruption')
})

test('FC06-4 · anteprima del ripristino del backup 27be097: data ricostruita dichiarata (06/07 → 10/07), importi invariati, ripristino verificabile', async () => {
  const raw = readFileSync(new URL('./fixtures/prev-27be097-out-of-order.backup.json', import.meta.url), 'utf8')
  const h = await book()
  const preview = await h.e.previewRestore(raw)
  assert.deepEqual(preview.reconstructions, [{ recurrenceId: 'bill', due: '2026-07-01', registered: '2026-07-06', rebuilt: '2026-07-10' }])
  const staged = await h.e.stageRestore({ raw, bookId: 'restored-27be', expected: preview.expected, confirmation: preview.confirmation })
  await h.e.activate(staged.bookId, preview.expected, staged.checksum)
  await h.e.verify()
  const claim = await h.port.transaction(['claims'], 'readonly', tx => tx.get('claims', ['restored-27be', 'occurrence', 'bill:2026-07-01']))
  assert.deepEqual([claim.value.paidOn, claim.value.minor, claim.value.payments.map(p => p.date)], ['2026-07-10', '1299', ['2026-07-10', '2026-07-10', '2026-07-06']])
  // A copy without payments out of order declares nothing.
  const plain = await (await book()).e.exportBackup()
  assert.deepEqual((await h.e.previewRestore(plain)).reconstructions, [])
})

test('FC01-5 · D88 funzione pura: un piano eliminato senza data di eliminazione conserva le maturate fino a oggi, nessuna omissione silenziosa', async () => {
  const { dueBook, versionsOf } = await import('./dues.js')
  const r = { id: 'x', label: 'x', kind: 'bill', minor: '10000', estimate: false, schedule: { anchor: '2026-04-01', frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null,
    categoryId: 'food', until: null, state: 'active', endedOn: null }
  const book = dueBook(r, { today: '2026-07-10', to: '2026-08-31', versions: versionsOf(r, [], '2026-04-01'), retired: true })
  assert.deepEqual(book.matured.map(d => d.due).sort(), ['2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01'])
  assert.equal(book.planned.length, 0, 'nothing matures or is planned after a deletion')
})

test('FC03-4 · D87 Movimenti: storno e correzione senza scope rifiutati (CONFIRMATION_SCOPE_REQUIRED), con lo scope di un altro libro BOOK_CHANGED; nulla scritto', async () => {
  const h = await book()
  await send(h, command('x1', 'money.record', { movement: { type: 'expense', date: h.time.today, minor: '2500', accountId: 'bank', categoryId: 'food', reason: 'Spesa sintetica' } }))
  const shown = scopeOf(await h.e.context())
  const reverse = command('rv', 'money.reverse', { originalId: 'x1', date: h.time.today, reason: 'Errore' })
  const correct = command('cr', 'money.correct', { originalId: 'x1', reason: 'Importo', movement: { type: 'expense', date: h.time.today, minor: '2400', accountId: 'bank', categoryId: 'food', reason: 'Spesa sintetica' } })
  for (const cmd of [reverse, correct]) {
    const before = await h.e.exportBackup()
    await assert.rejects(h.e.dispatch(cmd, await h.e.context()), { code: 'CONFIRMATION_SCOPE_REQUIRED' })
    assert.equal(await h.e.exportBackup(), before)
  }
  // The same book restored as another one: the operation prepared on the first is refused there.
  const raw = await h.e.exportBackup(), p = await h.e.previewRestore(raw)
  const s = await h.e.stageRestore({ raw, bookId: 'fc-other', expected: p.expected, confirmation: p.confirmation })
  await h.e.activate(s.bookId, p.expected, s.checksum)
  for (const cmd of [reverse, correct]) {
    const before = await h.e.exportBackup()
    await assert.rejects(send(h, cmd, shown), { code: 'BOOK_CHANGED' })
    assert.equal(await h.e.exportBackup(), before)
  }
  await send(h, reverse) // a new confirmation on the active book
  await h.e.verify()
})
