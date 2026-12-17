// Phase 03 · Consolidated Certification Closure — permanent regressions for P03-FG-01–FG-04 (D76–D79).
// Probes reconstructed from the PO mandate (17/12/2026); `scripts/probes/fg-probes.mjs` shows the baseline behaviour.
// Synthetic data only. Expected values are written by hand from each scenario.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { canonical } from '../application/canonical.js'
import { memoryStore } from '../persistence/memory.js'
import { command, credit, seed, send } from '../accounts/fixtures.js'
import { PHASE03 } from './index.js'
import { bound } from './qa/bound.js'
import * as I from './insights.js'
import { coverage, validDeclaration } from './coverage.js'
import { associationState, calendar, forecast, occurrenceView, subscriptionView } from './radar.js'
import { allocateRefund, text } from './allocation.js'

let n = 0
const mov = (date, cat, minor, kind = 'expense') => ({ id: 'm' + (++n), kind, date, reason: 'Esercente', historical: null, reversedBy: null, originalId: null,
  categories: [{ id: cat, minor: kind === 'income' ? minor : -minor }] })
const CLS = id => (id === 'salary' ? 'income' : 'expense')

// ---------- FG-01 · D76 coverage ----------
test('FG-01 · copertura: prima dei dati, primo mese parziale, mesi intermedi non dimostrati, futuro, zero osservato e N/D', () => {
  const today = '2026-07-15'
  // Data observed from 2026-01-01; the person declares «every movement since 15 March, except 1–30 April».
  const ms = [mov('2026-01-10', 'food', 1000n), mov('2026-03-20', 'food', 2000n), mov('2026-05-10', 'food', 3000n), mov('2026-05-01', 'salary', 100000n, 'income')]
  const all = I.lines(ms, CLS)
  const c = coverage({ today, firstData: '2026-01-10', declaration: { since: '2026-03-15', until: null, gaps: [{ from: '2026-04-01', to: '2026-04-30' }] } })
  const st = m => c.month(m).status
  assert.deepEqual(['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08'].map(st),
    ['none', 'unknown', 'unknown', 'partial', 'unknown', 'confirmed', 'confirmed', 'partial', 'future'])
  const O = m => I.overview(all, { kind: 'month', value: m }, today, { coverage: c })
  assert.equal(O('2026-02').expenses, 0n, 'observed total shown (zero observed)…'); assert.equal(O('2026-02').saving, null, '…but no saving: absence of movements proves nothing')
  assert.equal(O('2026-03').saving, null, 'first month only partly covered: N/D')
  assert.equal(O('2026-06').saving, 0n, 'a confirmed month with no movement: a true zero'); assert.equal(O('2026-06').expenses, 0n)
  assert.ok(O('2026-06').change !== null, 'June vs May: both over and confirmed, comparison allowed')
  assert.equal(O('2026-05').change, null, 'May vs April: April not covered (excluded period), no comparison')
  assert.equal(O('2026-07').coverage.status, 'partial'); assert.equal(O('2026-07').saving, 0n, 'in progress, covered up to today: observed saving to date')
  assert.ok(O('2026-07').change !== null, 'July (covered to date) vs June (confirmed): comparison allowed, partial period stated by the view')
  assert.equal(O('2026-09').coverage.status, 'future'); assert.equal(O('2026-09').saving, null)
  assert.equal(O('2025-11').coverage.status, 'none'); assert.equal(O('2025-11').saving, null)
  // Months between movements are never covered by inference: the average uses confirmed months only.
  const t = I.trends(all, today, { coverage: c })
  assert.equal(t.averageMonths, 2); assert.equal(t.average, null, 'two confirmed complete months (May, June): below the threshold')
  assert.equal(t.series.find(s => s.month === '2026-02').coverage.status, 'unknown')
  assert.equal(t.series.find(s => s.month === '2025-12').expenses, null, 'no data: null, never 0')
  // Opening of the book, opening balance and first movement are not coverage.
  const bare = coverage({ today, firstData: '2026-01-10' })
  assert.equal(bare.range('2026-01-10', '2026-06-30').status, 'unknown')
  assert.equal(I.projection(all, today, { coverage: c }).reason, 'coverage')
})

test('FG-01 · copertura: periodi chiusi confermano; differenze da riconciliare aperte e poi risolte; dichiarazione valida', () => {
  const today = '2026-07-15'
  const all = I.lines([mov('2026-05-02', 'salary', 100000n, 'income'), mov('2026-05-03', 'food', 4000n)], CLS)
  const closed = coverage({ today, firstData: '2026-05-02', closed: ['2026-05'] })
  assert.equal(closed.month('2026-05').status, 'confirmed')
  const open = coverage({ today, firstData: '2026-05-02', closed: ['2026-05'], incomplete: new Map([['2026-05', '1250']]) })
  assert.equal(open.month('2026-05').status, 'incomplete'); assert.equal(open.month('2026-05').gap, 1250n)
  const O = c => I.overview(all, { kind: 'month', value: '2026-05' }, today, { coverage: c })
  assert.equal(O(open).saving, null, 'open differences: saving N/D'); assert.equal(O(open).expenses, 4000n, 'observed totals still shown')
  assert.equal(O(closed).saving, 96000n, 'once resolved: the figure returns')
  assert.ok(validDeclaration({ since: '2026-01-01', until: null, gaps: [] }, today))
  for (const bad of [{ since: '2026-08-01', until: null, gaps: [] }, { since: '2026-02-01', until: '2026-01-01', gaps: [] },
    { since: '2026-01-01', until: null, gaps: [{ from: '2025-12-01', to: '2026-01-05' }] }, { since: '2026-01-01', until: null }])
    assert.equal(validDeclaration(bad, today), false, JSON.stringify(bad))
})

// ---------- Engine book ----------
const day = today => ({ today, timestamp: today + 'T10:00:00.000Z' })
async function book(today = '2026-12-10') {
  const time = { now: day(today) }
  const port = memoryStore({ extraStores: PHASE03.stores })
  const e = bound(createEngine(port, { accountsEnabled: true, clock: () => time.now, phase03: PHASE03 }), port)
  await seed(e, 'fg', '500000')
  for (const [id, cls] of [['subs', 'expense'], ['bills', 'expense'], ['salary', 'income']])
    await send(e, command('cat-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await credit(e)
  return { e, port, time }
}
const rec = (key, value = {}, v = 0) => command('rec-' + key + '-' + v, 'meta.put', { kind: 'recurrence', key, expectedVersion: v, value: { label: key, kind: 'bill', minor: '8000',
  estimate: true, schedule: { anchor: '2026-12-05', frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'bills', until: null, state: 'active', endedOn: null, ...value } })
const expense = (id, date, minor, extra = {}) => command(id, 'money.record', { movement: { type: 'expense', date, minor, accountId: 'bank', categoryId: 'bills', reason: 'Bolletta', ...extra } })
const link = (id, recurrenceId, eventId, extra = {}) => command(id, 'plan.occurrence', { contract: 'd77', recurrenceId, due: '2026-12-05', decision: 'link', eventId, ...extra })
const claimOf = (port, type, key) => port.transaction(['control', 'claims'], 'readonly', async tx => (await tx.get('claims', [(await tx.get('control', 'active')).activeBookId, type, key]))?.value)
async function facts(port, ids) {
  return port.transaction(['control', 'journal', 'claims', 'accounts'], 'readonly', async tx => {
    const book = (await tx.get('control', 'active')).activeBookId
    const classes = new Map((await tx.list('accounts', [book])).map(a => [a.id, a.class]))
    const out = new Map()
    for (const id of ids) {
      const ev = await tx.get('journal', [book, id], 'eventId')
      if (!ev) continue
      const gross = ev.postings.reduce((t, l) => classes.get(l.accountId) === 'expense' ? t + BigInt(l.minor) : t, 0n)
      const refunded = Object.values((await tx.get('claims', [book, 'refund-total', id]))?.value ?? {}).reduce((t, v) => t + BigInt(v), 0n)
      out.set(id, { kind: ev.kind, date: ev.date, reversed: Boolean(await tx.get('claims', [book, 'reversal', id])), net: gross - refunded, account: ev.postings.some(l => l.accountId === 'bank') })
    }
    return out
  })
}

// ---------- FG-02 · D77 association integrity ----------
test('FG-02 · associazioni: direzione, tipo, conto, carta, importo dal movimento, unicità; nessuna mutazione dopo un rifiuto', async () => {
  const { e, port } = await book()
  for (const k of ['a', 'b', 'c', 'd', 'e']) await send(e, rec(k))
  await send(e, rec('card', { cardId: 'credit-card', accountId: null }))
  await send(e, command('in', 'money.record', { movement: { type: 'income', date: '2026-12-05', minor: '8000', accountId: 'bank', categoryId: 'salary', reason: 'Entrata' } }))
  await send(e, command('tr', 'money.record', { movement: { type: 'transfer', date: '2026-12-05', minor: '8000', accountId: 'bank', to: 'saving' } }))
  await send(e, expense('sav', '2026-12-05', '8000', { accountId: 'saving' }))
  await send(e, expense('ok', '2026-12-05', '8000'))
  await send(e, expense('low', '2026-12-05', '6500'))
  await send(e, command('cp', 'money.record', { movement: { type: 'expense', date: '2026-12-05', minor: '8000', cardId: 'credit-card', categoryId: 'bills', reason: 'Bolletta' } }))
  const before = await e.exportBackup()
  await assert.rejects(send(e, link('x1', 'a', 'in')), { code: 'OCCURRENCE_LINK_DIRECTION' })
  await assert.rejects(send(e, link('x2', 'a', 'tr')), { code: 'OCCURRENCE_LINK_DIRECTION' })
  await assert.rejects(send(e, link('x3', 'a', 'sav')), { code: 'OCCURRENCE_LINK_ACCOUNT' })
  await assert.rejects(send(e, link('x4', 'a', 'cp')), { code: 'OCCURRENCE_LINK_ACCOUNT' }, 'a bank due is not paid by a card purchase')
  await assert.rejects(send(e, link('x5', 'card', 'ok')), { code: 'OCCURRENCE_LINK_ACCOUNT' }, 'a card due takes a purchase on that card')
  await assert.rejects(send(e, link('x6', 'a', 'low', { minor: '8000' })), { code: 'OCCURRENCE_AMOUNT_DIFFERS' }, 'the amount comes from the movement, not from the interface')
  await assert.rejects(send(e, command('x7', 'plan.occurrence', { recurrenceId: 'a', due: '2026-12-05', decision: 'link', eventId: 'ok' })), { code: 'OCCURRENCE_CONTRACT_REQUIRED' })
  assert.equal(await e.exportBackup(), before, 'no partial mutation after a refusal')
  await send(e, link('y1', 'card', 'cp'))
  await send(e, link('y2', 'a', 'ok', { minor: '1' }))
  assert.equal((await claimOf(port, 'occurrence', 'a:2026-12-05')).minor, '8000', 'a value sent by the interface is ignored')
  await assert.rejects(send(e, link('y3', 'b', 'ok')), { code: 'OCCURRENCE_ALREADY_DECIDED' }, 'one due per movement')
  // An estimated bill paid 65,00 instead of 80,00: «final» closes the due with the real amount.
  await send(e, link('y4', 'b', 'low', { difference: 'final' }))
  const b = await claimOf(port, 'occurrence', 'b:2026-12-05')
  assert.deepEqual([b.state, b.minor, b.expected, b.difference, b.paidOn], ['linked', '6500', '8000', 'final', '2026-12-05'])
  await e.verify()
})

test('FG-02 · pagamenti parziali, storni e rimborsi successivi: l’obbligo non risulta mai coperto per errore', async () => {
  const { e, port } = await book()
  await send(e, rec('p')); await send(e, rec('r')); await send(e, rec('f'))
  await send(e, expense('p1', '2026-12-05', '3000')); await send(e, expense('p2', '2026-12-07', '5000'))
  await send(e, expense('pf', '2026-12-05', '8000'))
  await assert.rejects(send(e, link('z0', 'f', 'pf', { difference: 'partial' })), { code: 'OCCURRENCE_INVALID' }, '«partial» is refused when the payment already reaches the due')
  await send(e, link('z1', 'p', 'p1', { difference: 'partial' }))
  const r = { id: 'p', label: 'p', kind: 'bill', minor: '8000', estimate: true, schedule: { anchor: '2026-12-05', frequency: 'monthly', interval: 1 }, state: 'active' }
  let claim = await claimOf(port, 'occurrence', 'p:2026-12-05')
  let view = occurrenceView(r, '2026-12-05', '2026-12-10', { '2026-12-05': { ...claim, integrity: associationState(r, claim, await facts(port, ['p1'])) } })
  assert.deepEqual([view.status, view.confirmed, view.amount, view.paid], ['partial', false, 5000n, 3000n], 'the rest stays open')
  assert.equal(forecast(100000n, [view], '2026-12-10', 30).balance, 95000n, 'the rest is still forecast')
  await assert.rejects(send(e, command('z2', 'plan.occurrence', { contract: 'd77', recurrenceId: 'p', due: '2026-12-05', decision: 'skip' })), { code: 'OCCURRENCE_PARTIAL' })
  await send(e, link('z3', 'p', 'p2'))
  claim = await claimOf(port, 'occurrence', 'p:2026-12-05')
  assert.deepEqual([claim.state, claim.minor, claim.payments.map(x => x.eventId)], ['linked', '8000', ['p1', 'p2']])
  // Reversal of the associated payment: the due is open again («verify»), the next decision is accepted.
  await send(e, expense('r1', '2026-12-05', '8000')); await send(e, link('z4', 'r', 'r1'))
  await send(e, command('rv', 'money.reverse', { originalId: 'r1', date: '2026-12-08', reason: 'Addebito annullato' }))
  claim = await claimOf(port, 'occurrence', 'r:2026-12-05')
  const s = associationState({ ...r, id: 'r' }, claim, await facts(port, ['r1']))
  assert.deepEqual([s.ok, s.covered], [false, 0n]); assert.match(s.reason, /stornato/)
  view = occurrenceView({ ...r, id: 'r' }, '2026-12-05', '2026-12-10', { '2026-12-05': { ...claim, integrity: s } })
  assert.deepEqual([view.status, view.confirmed, view.amount], ['verify', false, 8000n])
  await send(e, expense('r2', '2026-12-09', '8000')); await send(e, link('z5', 'r', 'r2'))
  assert.equal((await claimOf(port, 'occurrence', 'r:2026-12-05')).eventId, 'r2')
  // A later refund lowers the coverage: reported, never silently covered.
  await send(e, expense('f1', '2026-12-05', '8000')); await send(e, link('z6', 'f', 'f1'))
  const list = [{ categoryId: 'bills', minor: 8000n }]
  await send(e, command('rf', 'money.record', { movement: { type: 'refund', date: '2026-12-09', minor: '2000', reason: 'Conguaglio', originalId: 'f1',
    confirmed: { version: 0, residuals: text(list), parts: text(allocateRefund(2000n, list)) } } }))
  const f = associationState({ ...r, id: 'f' }, await claimOf(port, 'occurrence', 'f:2026-12-05'), await facts(port, ['f1']))
  assert.deepEqual([f.ok, f.covered], [false, 6000n]); assert.match(f.reason, /Rimborso successivo/)
  await e.verify()
})

test('FG-02 · associazioni di libri precedenti incoerenti: segnalate, mai corrette in silenzio', () => {
  const r = { id: 'gym', kind: 'subscription', minor: '3900' }
  const legacy = { state: 'linked', eventId: 'inc', minor: '3900' } // recorded by a pre-D77 build, trusting the interface
  const s = associationState(r, legacy, new Map([['inc', { kind: 'income', date: '2026-12-05', reversed: false, net: -3900n, account: true }]]))
  assert.equal(s.ok, false); assert.match(s.reason, /direzione o tipo incompatibile/)
  const t = associationState(r, legacy, new Map([['inc', { kind: 'expense', date: '2026-12-05', reversed: false, net: 1000n, account: true }]]))
  assert.equal(t.ok, false); assert.match(t.reason, /Rimborso successivo|diverso/)
  assert.equal(legacy.minor, '3900', 'nothing rewritten')
})

test('FG-02 · C3: righe con scadenza o associazione incoerenti rifiutano l’intero lotto; concorrenza e idempotenza', async () => {
  const { e, port } = await book()
  await send(e, rec('q')); await send(e, expense('m1', '2026-12-04', '8000'))
  const before = await e.exportBackup()
  const batch = (id, rows) => command(id, 'import.batch', { contract: 'd77', batch: { target: { accountId: 'bank' }, profileId: null, label: 'Estratto', namespace: 'csv',
    counts: { rows: rows.length, duplicates: 0, errors: 0, skipped: 0 } }, rows })
  const ok = { ref: 0, op: 'create', source: { key: 'id:' + '1'.repeat(40) }, movement: { type: 'expense', date: '2026-12-02', minor: '1000', accountId: 'bank', categoryId: 'bills', reason: 'Spesa' } }
  await assert.rejects(send(e, batch('b1', [ok, { ref: 1, op: 'create', source: { key: 'id:' + '2'.repeat(40) }, occurrence: { recurrenceId: 'q', due: '2026-12-05' },
    movement: { type: 'income', date: '2026-12-05', minor: '8000', accountId: 'bank', categoryId: 'salary', reason: 'X' } }])), { code: 'OCCURRENCE_LINK_DIRECTION' })
  await assert.rejects(send(e, batch('b2', [ok, { ref: 1, op: 'link', eventId: 'm1', source: { key: 'id:' + '3'.repeat(40) }, expect: { minor: '-7999', date: '2026-12-04' } }])), { code: 'IMPORT_LINK_MISMATCH' })
  await assert.rejects(send(e, batch('b3', [ok, { ref: 1, op: 'link', eventId: 'm1', source: { key: 'id:' + '3'.repeat(40) }, expect: { minor: '-8000', date: '2026-12-20' } }])), { code: 'IMPORT_LINK_MISMATCH' })
  assert.equal(await e.exportBackup(), before, 'nothing of the rejected batches')
  await send(e, batch('b4', [ok, { ref: 1, op: 'link', eventId: 'm1', source: { key: 'id:' + '3'.repeat(40) }, expect: { minor: '-8000', date: '2026-12-04' }, occurrence: { recurrenceId: 'q', due: '2026-12-05' } }]))
  assert.equal((await claimOf(port, 'occurrence', 'q:2026-12-05')).paidOn, '2026-12-04')
  assert.equal((await send(e, batch('b4', [ok, { ref: 1, op: 'link', eventId: 'm1', source: { key: 'id:' + '3'.repeat(40) }, expect: { minor: '-8000', date: '2026-12-04' }, occurrence: { recurrenceId: 'q', due: '2026-12-05' } }]))).retry, true)
  // Two decisions on the same due from the same confirmed context: exactly one is recorded.
  await send(e, rec('w')); await send(e, expense('w1', '2026-12-05', '8000')); await send(e, expense('w2', '2026-12-05', '8000'))
  const ctx = await e.context()
  const race = await Promise.allSettled([e.dispatch(link('c1', 'w', 'w1'), ctx), e.dispatch(link('c2', 'w', 'w2'), ctx)])
  assert.deepEqual(race.map(r => r.status).sort(), ['fulfilled', 'rejected'])
  await e.verify()
})

// ---------- FG-03 · D78 initial liquidity ----------
test('FG-03 · liquidità iniziale: deficit già presente, recupero, deficit futuro, nessun deficit, disponibilità sconosciuta', () => {
  const due = (date, amount, sign = -1n) => ({ date, amount, sign, status: 'due', confirmed: false, label: 'x', estimated: false })
  const now = forecast(-5000n, [due('2026-12-20', 200000n, 1n), due('2026-12-28', 400000n)], '2026-12-10', 30)
  assert.equal(now.status, 'current'); assert.deepEqual([now.deficit.date, now.deficit.amount, now.deficit.current], ['2026-12-10', 5000n, true])
  assert.equal(now.recovery.date, '2026-12-20')
  const still = forecast(-5000n, [], '2026-12-10', 30)
  assert.equal(still.status, 'current'); assert.equal(still.recovery, null, 'no reassurance without a planned recovery')
  const later = forecast(10000n, [due('2026-12-15', 30000n), due('2026-12-27', 50000n, 1n)], '2026-12-10', 30)
  assert.deepEqual([later.status, later.deficit.date, later.deficit.amount, later.recovery.date], ['future', '2026-12-15', 20000n, '2026-12-27'])
  assert.equal(forecast(10000n, [due('2026-12-15', 3000n)], '2026-12-10', 30).status, 'none')
  assert.deepEqual(forecast(null, [], '2026-12-10', 30), { available: false, status: 'unknown' })
})

// ---------- FG-04 · D79 dates ----------
test('FG-04 · date: scadenza, pagamento e data contabile distinti — anticipo, ritardo, attraversamento mese, import, backup e ripristino', async () => {
  const { e, port, time } = await book('2026-12-10')
  await send(e, rec('n', { kind: 'subscription', minor: '1299', estimate: false, categoryId: 'subs', schedule: { anchor: '2026-11-03', frequency: 'monthly', interval: 1 } }))
  // Late: the November due paid on 20 November; early: the January due paid on 10 December (month crossing).
  await send(e, command('late', 'plan.occurrence', { contract: 'd77', recurrenceId: 'n', due: '2026-11-03', decision: 'confirm', movement: { type: 'expense', date: '2026-11-20', minor: '1299', accountId: 'bank', categoryId: 'subs', reason: 'n' } }))
  await assert.rejects(send(e, command('fut', 'plan.occurrence', { contract: 'd77', recurrenceId: 'n', due: '2027-01-03', decision: 'confirm', movement: { type: 'expense', date: '2026-12-11', minor: '1299', accountId: 'bank', categoryId: 'subs', reason: 'n' } })), { code: 'OCCURRENCE_FUTURE_PAYMENT' })
  await send(e, command('early', 'plan.occurrence', { contract: 'd77', recurrenceId: 'n', due: '2027-01-03', decision: 'confirm', movement: { type: 'expense', date: '2026-12-10', minor: '1399', accountId: 'bank', categoryId: 'subs', reason: 'n' }, difference: 'final' }))
  const late = await claimOf(port, 'occurrence', 'n:2026-11-03'), early = await claimOf(port, 'occurrence', 'n:2027-01-03')
  assert.deepEqual([late.paidOn, early.paidOn], ['2026-11-20', '2026-12-10'])
  const r = { id: 'n', label: 'n', kind: 'subscription', minor: '1299', estimate: false, schedule: { anchor: '2026-11-03', frequency: 'monthly', interval: 1 }, state: 'active' }
  const items = calendar([r], '2026-12-10', 40, { n: { '2026-11-03': late, '2027-01-03': early } })
  const jan = items.find(i => i.due === '2027-01-03')
  assert.deepEqual([jan.date, jan.paidOn, jan.status], ['2027-01-03', '2026-12-10', 'confirmed'], 'the calendar keeps the due; the payment date is shown apart')
  // Observed payments by payment date: the increase is dated 10 December, not 3 January.
  const history = [{ date: late.paidOn, due: '2026-11-03', minor: late.minor }, { date: early.paidOn, due: '2027-01-03', minor: early.minor }]
  assert.deepEqual(subscriptionView(r, history).increases.map(x => x.date), ['2026-12-10'])
  // Accounting: the payment counts in the month it was recorded (December), never in January.
  const events = await port.transaction(['control', 'journal'], 'readonly', async tx => tx.list('journal', [(await tx.get('control', 'active')).activeBookId]))
  assert.equal(events.find(x => x.id === 'early').date, '2026-12-10')
  // Backup and restore keep the three dates.
  const raw = await e.exportBackup()
  const port2 = memoryStore({ extraStores: PHASE03.stores })
  const e2 = createEngine(port2, { accountsEnabled: true, clock: () => time.now, phase03: PHASE03 })
  const p = await e2.previewRestore(raw)
  const staged = await e2.stageRestore({ raw, bookId: 'copy', expected: p.expected, confirmation: p.confirmation })
  await e2.activate('copy', p.expected, staged.checksum)
  assert.equal(await e2.exportBackup(), raw)
  assert.deepEqual(await claimOf(port2, 'occurrence', 'n:2027-01-03'), early)
  assert.match(raw, /d77-association/)
  await e2.verify()
})

test('D76 · dichiarazione di copertura nel motore: record versionato, capacità, backup e ripristino', async () => {
  const { e, port, time } = await book('2026-12-10')
  const put = (v, value) => send(e, command('cov-' + v, 'meta.put', { kind: 'coverage', key: 'book', expectedVersion: v, value }))
  await assert.rejects(put(0, { since: '2027-01-01', until: null, gaps: [] }), { code: 'META_INVALID' })
  await assert.rejects(send(e, command('cov-x', 'meta.put', { kind: 'coverage', key: 'other', expectedVersion: 0, value: { since: '2026-01-01', until: null, gaps: [] } })), { code: 'META_INVALID' })
  const totals = canonical((await e.query()).totals)
  await put(0, { since: '2026-06-01', until: null, gaps: [] })
  await put(1, { since: '2026-06-01', until: null, gaps: [{ from: '2026-08-01', to: '2026-08-31' }] })
  assert.equal(canonical((await e.query()).totals), totals, 'coverage is analytic only')
  const raw = await e.exportBackup()
  assert.match(raw, /d76-coverage/)
  const port2 = memoryStore({ extraStores: PHASE03.stores })
  const e2 = createEngine(port2, { accountsEnabled: true, clock: () => time.now, phase03: PHASE03 })
  const p = await e2.previewRestore(raw)
  const staged = await e2.stageRestore({ raw, bookId: 'copy', expected: p.expected, confirmation: p.confirmation })
  await e2.activate('copy', p.expected, staged.checksum)
  assert.equal(await e2.exportBackup(), raw)
  void port
})
