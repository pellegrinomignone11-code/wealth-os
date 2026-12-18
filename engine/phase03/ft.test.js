// Phase 03 · Final Targeted Fix (Product First) — permanent regressions of the findings Codex reported on bb21a6c.
// Synthetic data only.
//   FC-02 (D86) a due keeps the instrument of the version in force on its date: after the plan moved from A to B, a payment
//               from B never settles a due of A (engine, read model, C3); an advance paid on the terms of its day stays paid;
//   FC-05 (D88) the forecast and the decisions ahead never depend on how many dues came before (no cap on the history);
//   FC-04 (D83) the barrier mark is lifted only with a proof: a replay passed on the same book, generation and revision,
//               a protected book, or a book without d77 associations.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { command, instrument, openAccount, seed } from '../accounts/fixtures.js'
import { PHASE03 } from './index.js'
import { conditionsFor, readRadar } from './read.js'
import { addDays, calendar, nth, occurrences } from './radar.js'
import { guardBook } from './guard.js'

const JULY = '2026-07-01', AUGUST = '2026-08-01', SEPTEMBER = '2026-09-01'
function harness(start) {
  const time = { today: start }
  const port = memoryStore({ extraStores: PHASE03.stores })
  const e = createEngine(port, { accountsEnabled: true, clock: () => ({ today: time.today, timestamp: time.today + 'T10:00:00.000Z' }), phase03: PHASE03 })
  return { time, port, e }
}
const scopeOf = c => ({ activeBookId: c.activeBookId, generation: c.generation })
const send = async (h, cmd) => { const c = await h.e.context(); return h.e.dispatch({ ...cmd, scope: scopeOf(c) }, c) }
const bill = (fields = {}) => ({ label: 'Bolletta sintetica', kind: 'bill', minor: '10000', estimate: false, schedule: { anchor: JULY, frequency: 'monthly', interval: 1 },
  accountId: 'bank', cardId: null, categoryId: 'food', until: null, state: 'active', endedOn: null, ...fields })
async function book(fields = {}, start = '2026-07-10') {
  const h = harness(start)
  await seed(h.e, 'ft', '9000000')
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
const conditions = async (h, due) => conditionsFor(h.port, await bookId(h), 'bill', due)
const using = i => i.startsWith('gc') ? { type: 'expense', cardId: i } : { type: 'expense', accountId: i }
async function pay(h, id, minor, { due, via, date = h.time.today, difference } = {}) {
  return send(h, command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due, decision: 'confirm', confirmed: await conditions(h, due),
    ...(difference ? { difference } : {}), movement: { date, minor: String(minor), ...using(via), categoryId: 'food', reason: 'Pagamento sintetico' } }))
}
async function edit(h, id, fields) {
  const old = await record(h)
  return send(h, command(id, 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: old.version, value: { ...old.value, ...fields } }))
}
async function radar(h, days = 0) {
  const p = await readRadar(h.port, await bookId(h))
  return calendar([...p.recurrences, ...p.retired], h.time.today, days, p.decisions, { versions: p.versions, changedOn: p.changedOn })
}
const owed = async h => (await radar(h)).filter(i => i.phase === 'matured' && i.amount > 0n).map(i => [i.due, i.status, i.amount])
const unchanged = async (h, attempt, code) => {
  const before = await h.e.exportBackup()
  await assert.rejects(attempt(), { code })
  assert.equal(await h.e.exportBackup(), before)
}
// The plan of July on account A (bank) moves to B (bank2) on 5 August: July and 1 August are A's dues, 1 September B's.
async function movedToB(fields = {}, to = { accountId: 'bank2', cardId: null }) {
  const h = await book(fields)
  h.time.today = '2026-08-05'
  await edit(h, 'to-b', to)
  return h
}

// ---------- FC-02 · D86 ----------
test('FT02-1 · D86 scadenza di luglio del conto A, piano spostato su B ad agosto: un pagamento da B è rifiutato, nulla scritto; da A è accettato (Codex)', async () => {
  const h = await movedToB()
  await unchanged(h, () => pay(h, 'from-b', 10000, { due: JULY, via: 'bank2' }), 'OCCURRENCE_LINK_ACCOUNT')
  // The same through an association with a movement already recorded on B.
  await send(h, command('spent-b', 'money.record', { movement: { type: 'expense', date: h.time.today, minor: '10000', accountId: 'bank2', categoryId: 'food', reason: 'Spesa B' } }))
  await unchanged(h, async () => send(h, command('link-b', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: JULY, decision: 'link', eventId: 'spent-b',
    confirmed: await conditions(h, JULY) })), 'OCCURRENCE_LINK_ACCOUNT')
  assert.deepEqual((await owed(h)).filter(([due]) => due === JULY), [[JULY, 'overdue', 10000n]], 'July stays owed, on its own account')
  await pay(h, 'from-a', 10000, { due: JULY, via: 'bank' })
  assert.ok(!(await owed(h)).some(([due]) => due === JULY))
  await h.e.verify()
})
test('FT02-2 · D86 ogni scadenza con il proprio strumento: 1 agosto (prima della modifica) solo A, 1 settembre (dopo) solo B', async () => {
  const h = await movedToB()
  await unchanged(h, () => pay(h, 'aug-b', 10000, { due: AUGUST, via: 'bank2' }), 'OCCURRENCE_LINK_ACCOUNT')
  await pay(h, 'aug-a', 10000, { due: AUGUST, via: 'bank' })
  h.time.today = '2026-09-03'
  await unchanged(h, () => pay(h, 'sep-a', 10000, { due: SEPTEMBER, via: 'bank' }), 'OCCURRENCE_LINK_ACCOUNT')
  await pay(h, 'sep-b', 10000, { due: SEPTEMBER, via: 'bank2' })
  const items = await radar(h, 40)
  for (const due of [AUGUST, SEPTEMBER]) assert.ok(!items.some(i => i.due === due && i.amount > 0n), due + ' paid')
  // The Radar shows each due with its own instrument (the UI and C3 match on it).
  assert.deepEqual(items.filter(i => [JULY, '2026-10-01'].includes(i.due)).map(i => [i.due, i.accountId]), [[JULY, 'bank'], ['2026-10-01', 'bank2']])
  await h.e.verify()
})
test('FT02-3 · D86 carta→conto e conto→carta: la scadenza maturata resta dello strumento di allora', async () => {
  const h = await movedToB({ accountId: null, cardId: 'gc-card' }, { accountId: 'bank', cardId: null })
  await unchanged(h, () => pay(h, 'jul-bank', 10000, { due: JULY, via: 'bank' }), 'OCCURRENCE_LINK_ACCOUNT')
  await pay(h, 'jul-card', 10000, { due: JULY, via: 'gc-card' })
  const k = await movedToB({}, { accountId: null, cardId: 'gc-card' })
  await unchanged(k, () => pay(k, 'jul-card', 10000, { due: JULY, via: 'gc-card' }), 'OCCURRENCE_LINK_ACCOUNT')
  await pay(k, 'jul-bank', 10000, { due: JULY, via: 'bank' })
  for (const x of [h, k]) { assert.ok(!(await owed(x)).some(([due]) => due === JULY)); await x.e.verify() }
})
test('FT02-4 · D86 parziale su A, poi piano su B: il resto si paga solo da A; i pagamenti storici restano', async () => {
  const h = await book()
  await pay(h, 'p1', 4000, { due: JULY, via: 'bank', difference: 'partial' })
  h.time.today = '2026-08-05'
  await edit(h, 'to-b', { accountId: 'bank2' })
  assert.deepEqual((await owed(h)).filter(([due]) => due === JULY), [[JULY, 'partial', 6000n]], 'the 40 € paid from A still count')
  await unchanged(h, () => pay(h, 'p2', 6000, { due: JULY, via: 'bank2' }), 'OCCURRENCE_LINK_ACCOUNT')
  await pay(h, 'p2', 6000, { due: JULY, via: 'bank' })
  assert.ok(!(await owed(h)).some(([due]) => due === JULY))
  await h.e.verify()
})
test('FT02-5 · D86 anticipo: pagato da A prima della modifica per una scadenza successiva a B resta pagato; dopo la modifica un nuovo anticipo usa B', async () => {
  const h = await book({}, '2026-08-10')
  await pay(h, 'early-a', 10000, { due: SEPTEMBER, via: 'bank' }) // advance on the terms of 10 August (A)
  h.time.today = '2026-08-20'
  await edit(h, 'to-b', { accountId: 'bank2' })
  h.time.today = '2026-09-05'
  assert.ok(!(await owed(h)).some(([due]) => due === SEPTEMBER), 'the advance of then stays valid')
  assert.equal((await readRadar(h.port, await bookId(h))).decisions.bill[SEPTEMBER].integrity.ok, true)
  // A new advance, now: the terms of today are B's.
  await unchanged(h, () => pay(h, 'oct-a', 10000, { due: '2026-10-01', via: 'bank' }), 'OCCURRENCE_LINK_ACCOUNT')
  await pay(h, 'oct-b', 10000, { due: '2026-10-01', via: 'bank2' })
  await h.e.verify()
})
test('FT02-6 · D86 importazione C3: una riga sul conto B non salda la scadenza di luglio del conto A; una riga sul conto A sì', async () => {
  const h = await movedToB()
  const batch = target => ({ target, profileId: null, label: 'Estratto', namespace: 'csv', counts: { rows: 1, duplicates: 0, errors: 0, skipped: 0 } })
  const row = (account, key) => ({ ref: 0, op: 'create', source: { key }, movement: { type: 'expense', date: h.time.today, minor: '10000', accountId: account, categoryId: 'food', reason: 'Bolletta' },
    occurrence: { recurrenceId: 'bill', due: JULY } })
  await unchanged(h, async () => send(h, command('imp-b', 'import.batch', { contract: 'd77', batch: batch({ accountId: 'bank2' }),
    rows: [{ ...row('bank2', 'row:00000000000000b2'), occurrence: { recurrenceId: 'bill', due: JULY, confirmed: await conditions(h, JULY) } }] })), 'OCCURRENCE_LINK_ACCOUNT')
  await send(h, command('imp-a', 'import.batch', { contract: 'd77', batch: batch({ accountId: 'bank' }),
    rows: [{ ...row('bank', 'row:00000000000000a1'), occurrence: { recurrenceId: 'bill', due: JULY, confirmed: await conditions(h, JULY) } }] }))
  assert.ok(!(await owed(h)).some(([due]) => due === JULY))
  // The import classification proposes the due only on its own account (C3 matching on the due's instrument).
  const { classify } = await import('./import.js')
  const planned = (await radar(h, 31)).filter(i => !i.aggregated && !i.confirmed && i.amount > 0n)
  const line = { date: h.time.today, minor: -10000n, description: 'Bolletta', problems: [], source: { key: 'row:x', certain: true } }
  const status = target => classify([line], { existing: [], target, sources: new Set(), planned }).map(r => [r.status, r.candidates[0]?.due ?? null])[0]
  assert.deepEqual(status({ accountId: 'bank2' }), ['new', null], 'no due of A proposed for a row of B')
  await h.e.verify()
})
test('FT02-7 · D86 modello di lettura: pagamento da B registrato per la scadenza di luglio non la copre (funzione pura); anticipo del giorno sì', async () => {
  const { dueInstruments, versionsOf } = await import('./dues.js')
  const { paymentFact, settlement } = await import('./settlement.js')
  const r = { id: 'bill', version: 2, ...bill() }
  const vs = versionsOf(r, [{ state: 'active', value: { version: 1, recordedOn: '2026-06-01', value: bill() } },
    { state: 'active', value: { version: 2, recordedOn: '2026-08-05', value: bill({ accountId: 'bank2' }) } }])
  const event = (accountId, date) => ({ kind: 'expense', date, postings: [{ accountId: 'food', minor: '10000' }, { accountId, minor: '-10000' }] })
  const fact = (accountId, date, due) => paymentFact({ event: event(accountId, date), reversed: false, refunded: 0n, cardId: null, classOf: id => id === 'food' ? 'expense' : 'asset' },
    bill(), d => dueInstruments(vs, due, d))
  assert.equal(fact('bank2', '2026-08-10', JULY).account, false)
  assert.equal(fact('bank', '2026-08-10', JULY).account, true)
  assert.equal(fact('bank', '2026-07-20', SEPTEMBER).account, true, 'advance on the terms of its day')
  assert.equal(fact('bank', '2026-08-20', SEPTEMBER).account, false)
  const s = settlement(bill(), { state: 'confirmed', eventId: 'x', minor: '10000', expected: '10000', payments: [{ eventId: 'x', minor: '10000' }] },
    new Map([['x', fact('bank2', '2026-08-10', JULY)]]))
  assert.deepEqual([s.ok, s.residue], [false, 10000n])
})

test('FT02-8 · D86 modifica nello stesso giorno del pagamento: il pagamento da A di quel giorno (scadenza o anticipo) resta valido dopo il passaggio a B (generativo seed 91)', async () => {
  const h = await book({}, JULY)
  await pay(h, 'jul-a', 10000, { due: JULY, via: 'bank' })
  await pay(h, 'aug-a', 10000, { due: AUGUST, via: 'bank' }) // advance, same day
  await edit(h, 'to-b', { accountId: 'bank2' })
  const d = (await readRadar(h.port, await bookId(h))).decisions.bill
  assert.deepEqual([d[JULY].integrity.ok, d[AUGUST].integrity.ok], [true, true])
  h.time.today = '2026-08-05'
  assert.deepEqual(await owed(h), [])
  // On another day the due keeps its own instrument only (Codex case).
  h.time.today = '2026-09-02'
  await unchanged(h, () => pay(h, 'sep-a', 10000, { due: SEPTEMBER, via: 'bank' }), 'OCCURRENCE_LINK_ACCOUNT')
  await h.e.verify()
})

// ---------- FC-05 · D88 ----------
// A weekly plan of 100 € anchored so that exactly N dues have matured by `today` (the N-th falls today).
async function weekly(N, today = '2026-12-10') {
  const schedule = { anchor: addDays(today, -7 * (N - 1)), frequency: 'weekly', interval: 1 }
  const h = harness(today)
  await seed(h.e, 'ft5', '900000000')
  await send(h, command('cat', 'account', { account: { id: 'food', class: 'expense', label: 'Food', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await send(h, command('setup', 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: 0, value: bill({ schedule }) }))
  return { h, schedule }
}
test('FT05-1 · D88 previsione futura con 4.998…10.000 scadenze maturate: sempre le 4 settimanali dei prossimi 28 giorni (Codex: 4.999 → 1, 5.000 → 0)', async () => {
  for (const N of [1, 4998, 4999, 5000, 5001, 10000]) {
    const { h, schedule } = await weekly(N)
    const planned = (await radar(h, 28)).filter(i => i.phase === 'planned').map(i => i.due)
    assert.deepEqual(planned, [N, N + 1, N + 2, N + 3].map(n => nth(schedule, n)), `N = ${N}`)
  }
})
test('FT05-2 · D88 occurrences: la finestra è indipendente dal numero di scadenze precedenti (pura)', () => {
  for (const frequency of ['weekly', 'monthly', 'quarterly', 'annual']) {
    const schedule = { anchor: '1900-01-31', frequency, interval: 1 }
    const from = '2026-12-11', to = '2027-12-31'
    const naive = []
    for (let n = 0; ; n++) { const due = nth(schedule, n); if (due > to) break; if (due >= from) naive.push({ n, due }) }
    assert.deepEqual(occurrences(schedule, from, to, { limit: Infinity }), naive, frequency)
    assert.deepEqual(occurrences(schedule, naive[0].due, naive[0].due), [naive[0]], frequency + ': a single day')
  }
})
test('FT05-3 · D88 decisioni anticipate oltre 5.000 scadenze: pagamento e salto della prossima scadenza accettati; il Radar resta esatto', async () => {
  for (const N of [4999, 5000, 5001]) {
    const { h, schedule } = await weekly(N)
    const next = nth(schedule, N), after = nth(schedule, N + 1)
    await send(h, command('early', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: next, decision: 'confirm', confirmed: await conditions(h, next),
      movement: { type: 'expense', date: h.time.today, minor: '10000', accountId: 'bank', categoryId: 'food', reason: 'Anticipo' } }))
    await send(h, command('skip', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: after, decision: 'skip', confirmed: await conditions(h, after) }))
    const items = await radar(h, 28)
    assert.deepEqual(items.filter(i => i.phase === 'planned' && !i.settled).map(i => i.due), [N + 2, N + 3].map(n => nth(schedule, n)), `N = ${N}`)
    assert.deepEqual(items.filter(i => i.due === next).map(i => [i.status, i.amount]), [['confirmed', 10000n]], 'the advance shown as paid in its window')
    await h.e.verify()
  }
})

// ---------- FC-04 · D83 ----------
const mark = async h => { const id = await bookId(h); await h.port.transaction(['control'], 'readwrite', async tx => { const c = await tx.get('control', 'active'); await tx.put('control', { ...c, unverified: [id] }) }) }
const marked = async h => (await h.e.context()).unverified ?? []
const income = id => command(id, 'money.record', { movement: { type: 'income', date: '2026-07-10', minor: '100', accountId: 'bank', categoryId: 'income', reason: 'Sintetico' } })
async function d77Book() {
  const h = await book()
  await pay(h, 'paid', 10000, { due: JULY, via: 'bank' })
  const id = await bookId(h)
  const b = await h.port.transaction(['books'], 'readonly', tx => tx.get('books', id))
  assert.ok(b.capabilities.includes('d77-association'))
  await mark(h)
  return h
}
test('FT04-1 · D83 clearVerification senza replay superato: rifiutata (BOOK_VERIFICATION_REQUIRED), il blocco resta e nessuna scrittura passa (Codex)', async () => {
  const h = await d77Book()
  const id = await bookId(h)
  await assert.rejects(h.e.clearVerification(await h.e.context()), { code: 'BOOK_VERIFICATION_REQUIRED' })
  assert.deepEqual(await marked(h), [id])
  await unchanged(h, () => send(h, income('after')), 'BOOK_UNVERIFIED')
})
test('FT04-2 · D83 replay superato sullo stesso contesto: lo sblocco è ammesso; una verifica di un altro contesto o una prova superata da una scrittura no', async () => {
  const h = await d77Book()
  await h.e.verify()
  // A proof of another revision: the control row moved on since the replay (simulated: another tab's protection undone).
  const c = await h.e.context()
  await h.port.transaction(['control'], 'readwrite', async tx => tx.put('control', { ...(await tx.get('control', 'active')), revision: c.revision + 1 }))
  await assert.rejects(h.e.clearVerification(await h.e.context()), { code: 'BOOK_VERIFICATION_REQUIRED' })
  await assert.rejects(h.e.clearVerification(c), { code: 'STALE_CONTEXT' })
  await h.e.verify()
  assert.equal(await h.e.clearVerification(await h.e.context()), true)
  assert.deepEqual(await marked(h), [])
  await send(h, income('after'))
  // A replay that fails sets no proof, even after an earlier one passed.
  const k = await d77Book()
  await k.e.verify()
  const id = await bookId(k)
  await k.port.transaction(['balances'], 'readwrite', async tx => { const row = await tx.get('balances', [id, 'bank']); await tx.put('balances', { ...row, minor: '1' }) })
  await assert.rejects(k.e.verify(), { code: 'REPLAY_MISMATCH' })
  await assert.rejects(k.e.clearVerification(await k.e.context()), { code: 'BOOK_VERIFICATION_REQUIRED' })
})
test('FT04-3 · D83 libro verificato in un altro motore o un altro libro verificato: nessuna prova per questo contesto', async () => {
  const h = await d77Book()
  const other = createEngine(h.port, { accountsEnabled: true, clock: () => ({ today: h.time.today, timestamp: h.time.today + 'T10:00:00.000Z' }), phase03: PHASE03 })
  await other.verify()
  await assert.rejects(h.e.clearVerification(await h.e.context()), { code: 'BOOK_VERIFICATION_REQUIRED' }, 'the proof is the engine\'s own')
  assert.equal(await other.clearVerification(await other.context()), true)
})
test('FT04-4 · D83 guardia: libro compatibile sbloccato dopo il replay, libro protetto sbloccato solo con la protezione; barriera mantenuta', async () => {
  const h = await d77Book()
  assert.deepEqual(await guardBook(h.e, h.port), { state: 'compatible', verified: true, bookId: await bookId(h) })
  assert.deepEqual(await marked(h), [])
  // A protected book: the mark is lifted on the protection (no write can follow), never on a failed replay alone.
  const k = await d77Book()
  const id = await bookId(k)
  await k.port.transaction(['balances'], 'readwrite', async tx => { const row = await tx.get('balances', [id, 'bank']); await tx.put('balances', { ...row, minor: '1' }) })
  const g = await guardBook(k.e, k.port)
  assert.equal(g.state, 'protected')
  assert.deepEqual(await marked(k), [])
  await assert.rejects(send(k, income('after')), { code: 'BOOK_PROTECTED' })
})
