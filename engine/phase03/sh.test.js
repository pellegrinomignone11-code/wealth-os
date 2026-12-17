// Phase 03 · Structural Hardening — permanent regressions, one or more per point of the mandate (§1–§5) and per
// scenario of scripts/probes/sh-probe.mjs (SH-01…SH-16), plus the upgrade from the previous builds (D83 fixtures) and
// backup / restore / replay of the new rows. Synthetic data only.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { command, seed, send } from '../accounts/fixtures.js'
import { PHASE03 } from './index.js'
import { bound } from './qa/bound.js'
import { guardBook } from './guard.js'
import { conditionsFor, readRadar } from './read.js'
import { allocateRefund, text } from './allocation.js'
import { calendar } from './radar.js'

function harness(start = '2026-06-01') {
  const time = { today: start }
  const port = memoryStore({ extraStores: PHASE03.stores })
  const options = { accountsEnabled: true, clock: () => ({ today: time.today, timestamp: time.today + 'T10:00:00.000Z' }), phase03: PHASE03 }
  const raw = createEngine(port, options)
  return { time, port, raw, e: bound(raw, port), options }
}
async function book() {
  const h = harness()
  await seed(h.e, 'sh', '900000')
  await send(h.e, command('cat-subs', 'account', { account: { id: 'subs', class: 'expense', label: 'subs', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  return h
}
const value = (key, minor, anchor) => ({ label: key, kind: 'subscription', minor, estimate: false, schedule: { anchor, frequency: 'monthly', interval: 1 },
  accountId: 'bank', cardId: null, categoryId: 'subs', until: null, state: 'active', endedOn: null })
const plan = (h, key, minor, anchor) => send(h.e, command('rec-' + key, 'meta.put', { kind: 'recurrence', key, expectedVersion: 0, value: value(key, minor, anchor) }))
const bookOf = h => h.port.transaction(['control'], 'readonly', async tx => (await tx.get('control', 'active')).activeBookId)
const record = async (h, key) => { const id = await bookOf(h); return h.port.transaction(['records'], 'readonly', tx => tx.get('records', [id, 'recurrence:' + key])) }
async function edit(h, key, changes, id) {
  const old = await record(h, key)
  return send(h.e, command(id, 'meta.put', { kind: 'recurrence', key, expectedVersion: old.version, value: { ...old.value, ...changes } }))
}
const occ = (h, id, key, due, fields) => send(h.e, command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: key, due, ...fields }))
const movement = (date, minor) => ({ type: 'expense', date, minor, accountId: 'bank', categoryId: 'subs', reason: 'Pagamento sintetico' })
const pay = (h, id, key, due, date, minor, extra = {}) => occ(h, id, key, due, { decision: 'confirm', ...extra, movement: movement(date, minor) })
const reverse = (h, id, originalId) => send(h.e, command(id, 'money.reverse', { originalId, date: h.time.today, reason: 'Storno sintetico' }))
function refund(h, id, originalId, minor, gross) {
  const list = [{ categoryId: 'subs', minor: BigInt(gross) }]
  return send(h.e, command(id, 'money.record', { movement: { type: 'refund', date: h.time.today, minor, reason: 'Rimborso sintetico', originalId,
    confirmed: { version: 0, residuals: text(list), parts: text(allocateRefund(BigInt(minor), list)) } } }))
}
async function radar(h, days = 30) {
  const p = await readRadar(h.port, await bookOf(h))
  return calendar([...p.recurrences, ...p.retired], h.time.today, days, p.decisions, { versions: p.versions, changedOn: p.changedOn })
}
const dues = async (h, key, days) => (await radar(h, days)).filter(i => i.recurrenceId === key && i.date <= h.time.today).map(i => [i.due, i.status, i.amount])
const claim = async (h, key) => { const id = await bookOf(h); return (await h.port.transaction(['claims'], 'readonly', tx => tx.get('claims', [id, 'occurrence', key])))?.value }
// D87: a raw dispatch as the app sends it — with the scope (book, generation) of the context it is sent with.
const sendScoped = async (engine, cmd) => { const c = await engine.context(); return engine.dispatch({ ...cmd, scope: { activeBookId: c.activeBookId, generation: c.generation } }, c) }
const rejectsUnchanged = async (h, attempt, code) => {
  const before = await h.e.exportBackup()
  await assert.rejects(attempt(), { code })
  assert.equal(await h.e.exportBackup(), before)
}

// ---------- §1 lifecycle of dues ----------
test('SH-01 · §1 scadenze maturate non decise restano rilevabili oltre ogni finestra', async () => {
  const h = await book(); await plan(h, 'gym', '3900', '2026-06-05')
  h.time.today = '2026-12-20'
  assert.deepEqual((await dues(h, 'gym', 7)).map(([due]) => due), ['2026-06-05', '2026-07-05', '2026-08-05', '2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05'])
  assert.ok((await dues(h, 'gym', 7)).every(([, status, amount]) => status === 'overdue' && amount === 3900n))
})
test('SH-02/03 · §1 sospensione e riattivazione: maturate prima restano, nessuna durante la pausa né retroattiva', async () => {
  const h = await book(); await plan(h, 'ins', '2000', '2026-06-10')
  h.time.today = '2026-07-15'; await edit(h, 'ins', { state: 'suspended' }, 'pause')
  h.time.today = '2026-10-01'
  assert.deepEqual(await dues(h, 'ins'), [['2026-06-10', 'overdue', 2000n], ['2026-07-10', 'overdue', 2000n]])
  assert.equal((await radar(h, 60)).some(i => i.recurrenceId === 'ins' && i.phase === 'planned'), false, 'a suspended plan forecasts nothing')
  await edit(h, 'ins', { state: 'active' }, 'resume')
  h.time.today = '2026-10-20'
  assert.deepEqual((await dues(h, 'ins')).map(([due]) => due), ['2026-06-10', '2026-07-10', '2026-10-10'])
  // A due of the suspended period cannot be decided either (no retroactive generation through the command).
  await rejectsUnchanged(h, () => pay(h, 'x', 'ins', '2026-08-10', '2026-10-20', '2000'), 'OCCURRENCE_INVALID')
})
test('SH-04 · §1 terminazione: le maturate restano, nessuna previsione dopo la fine', async () => {
  const h = await book(); await plan(h, 'tv', '1500', '2026-06-15')
  h.time.today = '2026-07-20'; await edit(h, 'tv', { state: 'ended', endedOn: '2026-07-20' }, 'end')
  h.time.today = '2026-10-01'
  assert.deepEqual(await dues(h, 'tv'), [['2026-06-15', 'overdue', 1500n], ['2026-07-15', 'overdue', 1500n]])
  assert.equal((await radar(h, 60)).some(i => i.recurrenceId === 'tv' && i.phase === 'planned'), false)
  await pay(h, 'tv1', 'tv', '2026-06-15', '2026-10-01', '1500')
  assert.deepEqual((await dues(h, 'tv')).map(([due]) => due), ['2026-07-15'])
})
test('SH-05/06 · §1 calendario o importo modificati: nessuna scadenza retroattiva, le maturate conservano l’importo', async () => {
  const h = await book(); await plan(h, 'net', '1299', '2026-06-30')
  h.time.today = '2026-08-10'
  const old = await record(h, 'net')
  await edit(h, 'net', { schedule: { ...old.value.schedule, anchor: '2026-06-15' }, minor: '1599' }, 'move')
  const list = (await radar(h, 10)).filter(i => i.recurrenceId === 'net').map(i => [i.due, i.amount])
  assert.deepEqual(list, [['2026-06-30', 1299n], ['2026-07-30', 1299n], ['2026-08-15', 1599n]])
  // The matured due is decided at the amount in force on its date.
  await rejectsUnchanged(h, () => pay(h, 'n1', 'net', '2026-06-30', '2026-08-10', '1599'), 'OCCURRENCE_AMOUNT_DIFFERS')
  await pay(h, 'n2', 'net', '2026-06-30', '2026-08-10', '1299')
  assert.deepEqual([(await claim(h, 'net:2026-06-30')).minor, (await claim(h, 'net:2026-06-30')).expected], ['1299', '1299'])
})
test('SH-14 · §1 piano eliminato: la scadenza pagata in parte resta dovuta e si può completare', async () => {
  const h = await book(); await plan(h, 'g3', '3000', '2026-06-25')
  h.time.today = '2026-06-26'; await pay(h, 'q1', 'g3', '2026-06-25', '2026-06-25', '1000', { difference: 'partial' })
  await send(h.e, command('del', 'meta.retire', { kind: 'recurrence', key: 'g3', expectedVersion: 1 }))
  assert.deepEqual(await dues(h, 'g3'), [['2026-06-25', 'partial', 2000n]])
  await pay(h, 'q2', 'g3', '2026-06-25', '2026-06-26', '2000')
  assert.deepEqual(await dues(h, 'g3'), [])
  await h.e.verify()
})
test('SH-16 · §1 nessuna duplicazione: scadenza rinviata una volta sola, alla nuova data', async () => {
  const h = await book(); await plan(h, 'dup', '1000', '2026-06-25')
  h.time.today = '2026-07-20'
  await occ(h, 'd1', 'dup', '2026-07-25', { decision: 'postpone', date: '2026-08-02' })
  const items = (await radar(h, 40)).filter(i => i.recurrenceId === 'dup')
  assert.deepEqual(items.map(i => [i.due, i.date]), [['2026-06-25', '2026-06-25'], ['2026-07-25', '2026-08-02'], ['2026-08-25', '2026-08-25']])
})
test('SH-17 · §1 oltre il limite le maturate non decise sono aggregate, non perse', async () => {
  const h = await book()
  await send(h.e, command('rec-daily', 'meta.put', { kind: 'recurrence', key: 'daily', expectedVersion: 0,
    value: { ...value('daily', '100', '2026-06-01'), schedule: { anchor: '2026-06-01', frequency: 'custom-days', interval: 1 } } }))
  h.time.today = '2027-08-01'
  const items = (await radar(h, 1)).filter(i => i.recurrenceId === 'daily' && i.phase === 'matured')
  const aggregated = items.find(i => i.aggregated)
  const listed = items.filter(i => !i.aggregated).length
  assert.ok(aggregated, 'the excess is summarized')
  assert.equal(listed + aggregated.aggregated.count, 427, 'every matured due is counted once')
  assert.equal(aggregated.amount, BigInt(aggregated.aggregated.count) * 100n)
})

// ---------- §2 net residue, reversals, refunds, regularization ----------
test('SH-07 · §2 rimborso dopo il saldo: residuo in verifica, pagamento di regolarizzazione esatto accettato', async () => {
  const h = await book(); await plan(h, 'ph', '3000', '2026-06-25')
  h.time.today = '2026-06-26'; await pay(h, 'f1', 'ph', '2026-06-25', '2026-06-25', '3000')
  h.time.today = '2026-06-28'; await refund(h, 'rf1', 'f1', '1000', '3000')
  assert.deepEqual(await dues(h, 'ph'), [['2026-06-25', 'verify', 1000n]])
  await rejectsUnchanged(h, () => pay(h, 'f2', 'ph', '2026-06-25', '2026-06-28', '900'), 'OCCURRENCE_AMOUNT_DIFFERS')
  await pay(h, 'f3', 'ph', '2026-06-25', '2026-06-28', '1000')
  const c = await claim(h, 'ph:2026-06-25')
  assert.deepEqual(c.payments.map(p => [p.eventId, p.minor]), [['f1', '2000'], ['f3', '1000']])
  assert.deepEqual(await dues(h, 'ph'), [])
  await h.e.verify()
})
test('SH-08 · §2 storno di uno fra più pagamenti di una scadenza saldata: residuo regolarizzabile', async () => {
  const h = await book(); await plan(h, 'gas', '3000', '2026-06-25')
  h.time.today = '2026-06-26'
  await pay(h, 'g1', 'gas', '2026-06-25', '2026-06-25', '1000', { difference: 'partial' })
  await pay(h, 'g2', 'gas', '2026-06-25', '2026-06-26', '2000')
  await reverse(h, 'rg1', 'g1')
  assert.deepEqual(await dues(h, 'gas'), [['2026-06-25', 'verify', 1000n]])
  await pay(h, 'g3', 'gas', '2026-06-25', '2026-06-26', '400', { difference: 'partial' })
  assert.deepEqual(await dues(h, 'gas'), [['2026-06-25', 'partial', 600n]])
  await pay(h, 'g4', 'gas', '2026-06-25', '2026-06-26', '600')
  assert.deepEqual(await dues(h, 'gas'), [])
  await h.e.verify()
})
test('SH-09 · §2 chiusura esplicita al coperto (settle) e suoi limiti', async () => {
  const h = await book(); await plan(h, 'web', '3000', '2026-06-25')
  h.time.today = '2026-06-26'
  await rejectsUnchanged(h, () => occ(h, 's0', 'web', '2026-06-25', { decision: 'settle' }), 'OCCURRENCE_NOTHING_TO_SETTLE')
  await pay(h, 'w1', 'web', '2026-06-25', '2026-06-25', '3000')
  await rejectsUnchanged(h, () => occ(h, 's1', 'web', '2026-06-25', { decision: 'settle' }), 'OCCURRENCE_NOTHING_TO_SETTLE')
  await refund(h, 'rw1', 'w1', '500', '3000')
  await occ(h, 's2', 'web', '2026-06-25', { decision: 'settle' })
  const c = await claim(h, 'web:2026-06-25')
  assert.deepEqual([c.state, c.minor, c.expected, c.difference, c.settled], ['confirmed', '2500', '3000', 'final', true])
  assert.deepEqual(await dues(h, 'web'), [])
  // A later refund reduces the coverage the person closed at: the due reopens for the difference (§2, D77).
  await refund(h, 'rw2', 'w1', '400', '2500')
  assert.deepEqual(await dues(h, 'web'), [['2026-06-25', 'verify', 400n]])
  await h.e.verify()
})
test('SH-09b · §2 movimento mai stato un pagamento (direzione errata): resta dovuto l’importo del piano', async () => {
  const h = await book(); await plan(h, 'x', '1299', '2026-06-25')
  h.time.today = '2026-06-26'
  await send(h.e, command('cat-sal', 'account', { account: { id: 'salary', class: 'income', label: 'salary', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await send(h.e, command('inc', 'money.record', { movement: { type: 'income', date: '2026-06-26', minor: '5000', accountId: 'bank', categoryId: 'salary', reason: 'Entrata' } }))
  await rejectsUnchanged(h, () => occ(h, 'l', 'x', '2026-06-25', { decision: 'link', eventId: 'inc', minor: '1299' }), 'OCCURRENCE_LINK_DIRECTION')
})

// ---------- §3 D68 conditions ----------
test('SH-10 · §3 condizioni mostrate cambiate da uno storno concorrente: rifiuto senza mutazioni, nuova conferma accettata', async () => {
  const h = await book(); await plan(h, 'car', '4000', '2026-06-25')
  h.time.today = '2026-06-26'; await pay(h, 'c1', 'car', '2026-06-25', '2026-06-25', '1000', { difference: 'partial' })
  const shown = await conditionsFor(h.port, await bookOf(h), 'car', '2026-06-25')
  assert.deepEqual(shown, { obligation: '4000', covered: '1000', version: 1 })
  await reverse(h, 'rc1', 'c1')
  await rejectsUnchanged(h, () => pay(h, 'c2', 'car', '2026-06-25', '2026-06-26', '3000', { confirmed: shown }), 'OCCURRENCE_CONDITIONS_CHANGED')
  const now = await conditionsFor(h.port, await bookOf(h), 'car', '2026-06-25')
  assert.deepEqual(now, { obligation: '4000', covered: '0', version: 1 })
  await pay(h, 'c3', 'car', '2026-06-25', '2026-06-26', '4000', { confirmed: now })
  assert.deepEqual(await dues(h, 'car'), [])
})
test('SH-10b · §3 modifica concorrente della ricorrenza (versione) richiede una nuova conferma', async () => {
  const h = await book(); await plan(h, 'v', '2000', '2026-06-25')
  h.time.today = '2026-06-26'
  const shown = await conditionsFor(h.port, await bookOf(h), 'v', '2026-06-25')
  await edit(h, 'v', { label: 'Nuovo nome' }, 'rename')
  await rejectsUnchanged(h, () => pay(h, 'v1', 'v', '2026-06-25', '2026-06-26', '2000', { confirmed: shown }), 'OCCURRENCE_CONDITIONS_CHANGED')
})
test('SH-10c · §3 senza condizioni nessuna decisione live; senza contratto nessuna ricorrenza live', async () => {
  const h = await book(); await plan(h, 'r', '2000', '2026-06-25')
  h.time.today = '2026-06-26'
  // FC-03 (D87): first of all, a live confirmed operation without the scope it was confirmed on is refused.
  await rejectsUnchanged(h, () => send(h.raw, command('raw', 'plan.occurrence', { contract: 'd77', recurrenceId: 'r', due: '2026-06-25', decision: 'confirm', movement: movement('2026-06-26', '2000') })), 'CONFIRMATION_SCOPE_REQUIRED')
  await rejectsUnchanged(h, () => sendScoped(h.raw, command('raw', 'plan.occurrence', { contract: 'd77', recurrenceId: 'r', due: '2026-06-25', decision: 'confirm', movement: movement('2026-06-26', '2000') })), 'OCCURRENCE_CONFIRMATION_REQUIRED')
  await rejectsUnchanged(h, () => sendScoped(h.raw, command('raw-rec', 'meta.put', { kind: 'recurrence', key: 'z', expectedVersion: 0, value: value('z', '100', '2026-06-25') })), 'RECURRENCE_CONTRACT_REQUIRED')
  await rejectsUnchanged(h, () => sendScoped(h.raw, command('raw-rec2', 'meta.put', { kind: 'recurrence', key: 'z', expectedVersion: 0, contract: 'other', value: value('z', '100', '2026-06-25') })), 'META_INVALID')
})
test('SH-11 · §3 riga C3 con condizioni superate: intero lotto rifiutato, nulla scritto', async () => {
  const h = await book(); await plan(h, 'isp', '2500', '2026-06-25')
  h.time.today = '2026-06-26'
  const shown = await conditionsFor(h.port, await bookOf(h), 'isp', '2026-06-25')
  await pay(h, 'i1', 'isp', '2026-06-25', '2026-06-25', '1000', { difference: 'partial' })
  const batch = { target: { accountId: 'bank' }, profileId: null, label: 'Estratto', namespace: 'csv', counts: { rows: 1, duplicates: 0, errors: 0, skipped: 0 } }
  const row = { ref: 0, op: 'create', source: { key: 'row:0123456789abcdef' }, movement: { ...movement('2026-06-26', '1500'), reason: 'ISP' },
    occurrence: { recurrenceId: 'isp', due: '2026-06-25', confirmed: shown } }
  await rejectsUnchanged(h, () => send(h.e, command('imp', 'import.batch', { contract: 'd77', batch, rows: [row] })), 'OCCURRENCE_CONDITIONS_CHANGED')
  const now = await conditionsFor(h.port, await bookOf(h), 'isp', '2026-06-25')
  await send(h.e, command('imp2', 'import.batch', { contract: 'd77', batch, rows: [{ ...row, occurrence: { ...row.occurrence, confirmed: now } }] }))
  assert.deepEqual(await dues(h, 'isp'), [])
})
test('SH-12 · §3 idempotenza e ricevuta: stesso comando → stesso risultato; stesso id con condizioni diverse → errore', async () => {
  const h = await book(); await plan(h, 'mob', '1000', '2026-06-25')
  h.time.today = '2026-06-26'
  const shown = await conditionsFor(h.port, await bookOf(h), 'mob', '2026-06-25')
  const cmd = command('m1', 'plan.occurrence', { contract: 'd77', recurrenceId: 'mob', due: '2026-06-25', decision: 'confirm', confirmed: shown, movement: movement('2026-06-25', '1000') })
  const first = await sendScoped(h.raw, cmd)
  const raw = await h.e.exportBackup()
  const again = await sendScoped(h.raw, cmd)
  assert.deepEqual([again.id, again.eventIds, again.retry], [first.id, first.eventIds, true])
  assert.equal(await h.e.exportBackup(), raw)
  assert.deepEqual((await h.raw.receipt(cmd, await h.raw.context())).eventIds, first.eventIds)
  await assert.rejects(sendScoped(h.raw, { ...cmd, confirmed: { ...shown, covered: '1' } }), { code: 'COMMAND_PAYLOAD_MISMATCH' })
})

// ---------- §5 financial dates ----------
test('SH-13 · §5 parziali fuori ordine: pagato il = ultima data economica; ordine di registrazione e scadenza distinti', async () => {
  const h = await book(); await plan(h, 'g', '3900', '2026-07-03')
  h.time.today = '2026-07-10'
  await pay(h, 'o1', 'g', '2026-07-03', '2026-07-09', '2000', { difference: 'partial' })
  await pay(h, 'o2', 'g', '2026-07-03', '2026-07-05', '1900')
  const c = await claim(h, 'g:2026-07-03')
  assert.deepEqual(c.payments.map(p => [p.eventId, p.date]), [['o1', '2026-07-09'], ['o2', '2026-07-05']])
  assert.equal(c.paidOn, '2026-07-09')
  const view = (await radar(h, 40)).find(i => i.recurrenceId === 'g' && i.due === '2026-07-03')
  assert.equal(view, undefined, 'settled past due hidden')
  const p = await readRadar(h.port, await bookOf(h))
  assert.equal(p.decisions.g['2026-07-03'].integrity.paidOn, '2026-07-09')
  // Reversing the later-dated payment moves paidOn to the remaining one.
  await reverse(h, 'ro1', 'o1')
  const after = await readRadar(h.port, await bookOf(h))
  assert.equal(after.decisions.g['2026-07-03'].integrity.paidOn, '2026-07-05')
  await h.e.verify()
})

// ---------- §4 D83: upgrade from the previous builds ----------
function load(name) {
  const dump = JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url)))
  const h = harness(dump.today)
  return { h, dump, ready: h.port.transaction(Object.keys(dump.rows), 'readwrite', async tx => { for (const [s, rows] of Object.entries(dump.rows)) for (const r of rows) await tx.put(s, r) }) }
}
test('SH-15a · §4 libro compatibile della build precedente: verificato, scrivibile, nessuna protezione', async () => {
  const { h, ready } = load('prev-27be097-compatible.json'); await ready
  assert.deepEqual(await guardBook(h.raw, h.port), { state: 'compatible', verified: true, bookId: await bookOf(h) })
  await send(h.e, command('after', 'money.record', { movement: movement(h.time.today, '100') }))
  await h.e.verify()
})
for (const name of ['prev-27be097-out-of-order.json', 'prev-85927fd-reversed-partial.json']) {
  test(`SH-15b · §4 libro incompatibile (${name}): protetto prima di ogni scrittura, recupero esplicito, nulla cancellato`, async () => {
    const { h, dump, ready } = load(name); await ready
    const id = await bookOf(h)
    const before = Object.fromEntries(await Promise.all(Object.keys(dump.rows).filter(s => s !== 'control' && s !== 'books')
      .map(async s => [s, await h.port.transaction([s], 'readonly', tx => tx.list(s, []))])))
    const guarded = await guardBook(h.raw, h.port)
    assert.equal(guarded.state, 'protected')
    // FC-06: the 27be097 book differs only in a derived payment date; the 85927fd one is economically incompatible.
    if (name.includes('out-of-order')) assert.deepEqual([guarded.kind, guarded.reason], ['projection', 'Date ricostruite: una data di pagamento derivata differisce (scadenza 03/07: 05/07 → 09/07). Registro e importi identici.'])
    else assert.deepEqual([guarded.kind, guarded.reason], ['economic', 'Replay non riuscito: BOOK_CONTRACT_INCOMPATIBLE'])
    assert.deepEqual(await guardBook(h.raw, h.port), guarded, 'a second guard writes nothing more')
    // Every write is refused, indirect and planned ones too.
    for (const [cmdId, action, fields] of [
      ['w1', 'money.record', { movement: movement(h.time.today, '100') }],
      ['w2', 'meta.put', { kind: 'recurrence', key: 'n', expectedVersion: 0, contract: 'lifecycle', value: value('n', '100', '2026-07-10') }],
      ['w3', 'plan.occurrence', { contract: 'd77', recurrenceId: 'gym', due: '2026-07-03', decision: 'skip' }],
      ['w4', 'account', { account: { id: 'fees', class: 'expense', label: 'fees', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }]
    ]) await assert.rejects(send(h.raw, command(cmdId, action, fields)), { code: 'BOOK_PROTECTED' }, cmdId)
    await assert.rejects(h.raw.dispatch({ id: 'd83-protect-2', action: 'book.protect', rule: 'D83', reason: 'x' }, await h.raw.context()), { code: 'BOOK_PROTECTED' })
    // The book's own rows are untouched apart from the protection row and its trace.
    for (const [s, rows] of Object.entries(before)) {
      const now = await h.port.transaction([s], 'readonly', tx => tx.list(s, []))
      if (s === 'records') assert.deepEqual(now.filter(r => r.id !== 'protection:book'), rows)
      else if (s === 'claims') assert.deepEqual(now.filter(r => r.key !== 'd83-protect'), rows)
      else if (s === 'audit' || s === 'journal') assert.deepEqual(now.slice(0, rows.length), rows)
      else assert.deepEqual(now, rows, s)
    }
    // Recovery: a new book; the protected one stays, retained, still protected.
    const expected = await h.raw.context()
    const fresh = await h.raw.stageEmpty('book-recovered', 'Europe/Rome', expected)
    await h.raw.activate(fresh.bookId, expected, fresh.checksum)
    assert.equal((await h.port.transaction(['books'], 'readonly', tx => tx.get('books', id))).status, 'retained')
    assert.equal((await h.port.transaction(['records'], 'readonly', tx => tx.get('records', [id, 'protection:book']))).state, 'active')
    assert.equal((await guardBook(h.raw, h.port)).state, 'compatible')
    await send(h.e, command('cat-subs', 'account', { account: { id: 'subs', class: 'expense', label: 'subs', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  })
}

// ---------- backup / restore / replay of the new rows ----------
test('SH-18 · backup, ripristino e replay: righe di versione, regolarizzazioni, chiusure e protezione si conservano', async () => {
  const h = await book(); await plan(h, 'a', '3000', '2026-06-25')
  h.time.today = '2026-06-26'
  await pay(h, 'a1', 'a', '2026-06-25', '2026-06-25', '3000')
  await refund(h, 'ra1', 'a1', '700', '3000')
  await occ(h, 'a-settle', 'a', '2026-06-25', { decision: 'settle' })
  h.time.today = '2026-08-01'; await edit(h, 'a', { state: 'suspended' }, 'a-pause')
  h.time.today = '2026-09-01'; await edit(h, 'a', { state: 'active', minor: '3300' }, 'a-resume')
  await h.e.verify()
  const radarBefore = await radar(h)
  const raw = await h.e.exportBackup()
  const target = await book()
  const preview = await target.raw.previewRestore(raw)
  const staged = await target.raw.stageRestore({ bookId: 'book-restored', raw, expected: preview.expected, confirmation: preview.confirmation })
  await target.raw.activate(staged.bookId, preview.expected, staged.checksum)
  target.time.today = h.time.today
  await target.e.verify()
  assert.deepEqual(await radar(target), radarBefore)
  const p = await readRadar(target.port, 'book-restored')
  assert.deepEqual(p.versions.a.map(({ value: v }) => [v.version, v.recordedOn, v.value.state, v.value.minor]),
    [[1, '2026-06-01', 'active', '3000'], [2, '2026-08-01', 'suspended', '3000'], [3, '2026-09-01', 'active', '3300']])
  // A protected book restored elsewhere stays protected: the protection is part of the book.
  await send(h.raw, command('prot', 'book.protect', { rule: 'D83', reason: 'Prova' }))
  const raw2 = await h.e.exportBackup()
  const t2 = await book()
  const pv = await t2.raw.previewRestore(raw2)
  const st = await t2.raw.stageRestore({ bookId: 'book-restored-2', raw: raw2, expected: pv.expected, confirmation: pv.confirmation })
  await t2.raw.activate(st.bookId, pv.expected, st.checksum)
  assert.equal((await guardBook(t2.raw, t2.port)).state, 'protected')
})

// FC UI «Pagato più del dovuto»: a due settled after a refund, then the refund is reversed. The payments now cover more
// than the obligation: nothing is owed, the surplus is the actual one, no operation uses it.
test('FC-OVER · rimborso, regolarizzazione e storno del rimborso: eccedenza effettiva, nulla da pagare, nessun riuso', async () => {
  const h = await book(); await plan(h, 'ph', '3000', '2026-06-25')
  h.time.today = '2026-06-26'; await pay(h, 'f1', 'ph', '2026-06-25', '2026-06-25', '3000')
  h.time.today = '2026-06-28'; await refund(h, 'rf1', 'f1', '1000', '3000')
  await pay(h, 'f3', 'ph', '2026-06-25', '2026-06-28', '1000')
  await reverse(h, 'rrf1', 'rf1')
  const all = await radar(h, 0)
  const item = all.find(i => (i.recurrenceId ?? i.id) === 'ph' && i.date === '2026-06-25')
  // To verify (the coverage differs from the obligation), nothing owed, the actual surplus (the view: «Pagato più del dovuto»).
  assert.deepEqual([item?.status, item?.amount, item?.surplus], ['verify', 0n, 1000n])
  await rejectsUnchanged(h, () => pay(h, 'f4', 'ph', '2026-06-25', '2026-06-28', '1000'), 'OCCURRENCE_ALREADY_DECIDED')
  await h.e.verify()
})
