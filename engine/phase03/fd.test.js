// Phase 03 · Final Differential Certification — permanent regressions for the findings FD-1 … FD-5 (engine side).
// Each test reproduces the scenario of the Codex report (17/12/2026) and asserts the corrected behaviour.
// Synthetic data only. Expected values are written by hand from each scenario.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { command, credit, seed, send } from '../accounts/fixtures.js'
import { liquidityBreakdown } from '../experimental/card-matching.js'
import { PHASE03 } from './index.js'
import { bound } from './qa/bound.js'
import { coverage } from './coverage.js'
import { allocateRefund, text } from './allocation.js'
import { associationState, calendar, forecast, occurrenceView, startingLiquidity } from './radar.js'

const day = today => ({ today, timestamp: today + 'T10:00:00.000Z' })
async function book(today) {
  const port = memoryStore({ extraStores: PHASE03.stores })
  const e = bound(createEngine(port, { accountsEnabled: true, clock: () => day(today), phase03: PHASE03 }), port)
  await seed(e, 'fd', '500000')
  for (const [id, cls] of [['subs', 'expense'], ['salary', 'income']])
    await send(e, command('cat-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await credit(e)
  return { e, port }
}
const claimOf = (port, type, key) => port.transaction(['control', 'claims'], 'readonly', async tx => (await tx.get('claims', [(await tx.get('control', 'active')).activeBookId, type, key]))?.value)
// The facts the app reads for an association (same rules as app/src/m34/source.js).
async function facts(port, ids) {
  return port.transaction(['control', 'journal', 'claims', 'accounts'], 'readonly', async tx => {
    const b = (await tx.get('control', 'active')).activeBookId
    const classes = new Map((await tx.list('accounts', [b])).map(a => [a.id, a.class]))
    const out = new Map()
    for (const id of ids) {
      const ev = await tx.get('journal', [b, id], 'eventId')
      if (!ev) continue
      const gross = ev.postings.reduce((t, l) => classes.get(l.accountId) === 'expense' ? t + BigInt(l.minor) : t, 0n)
      const refunded = Object.values((await tx.get('claims', [b, 'refund-total', id]))?.value ?? {}).reduce((t, v) => t + BigInt(v), 0n)
      out.set(id, { kind: ev.kind, date: ev.date, reversed: Boolean(await tx.get('claims', [b, 'reversal', id])), net: gross - refunded, account: ev.postings.some(l => l.accountId === 'bank') })
    }
    return out
  })
}
const netflix = (extra = {}) => ({ id: 'netflix', label: 'Netflix', kind: 'subscription', minor: '1299', estimate: false, accountId: 'bank', cardId: null, categoryId: 'subs',
  schedule: { anchor: '2026-01-31', frequency: 'monthly', interval: 1 }, state: 'active', endedOn: null, until: null, ...extra })

// ---------- FD-1 · D77: dues already payable never leave the forecast ----------
test('FD-1 · scadenze decise e ancora aperte: nel calendario e nel forecast per il residuo, oltre la finestra e in ogni stato', () => {
  const today = '2026-07-10'
  const wrong = { state: 'linked', eventId: 'salary-event', minor: '1299' }
  const integrity = associationState(netflix(), wrong, new Map([['salary-event', { kind: 'income', date: '2026-03-15', net: 0n, account: true }]]))
  const partial = { state: 'partial', eventId: 'p', minor: '500', payments: [{ eventId: 'p', minor: '500', date: '2026-02-27' }],
    integrity: { ok: true, covered: 500n, reason: null, paidOn: '2026-02-27' } }
  const decisions = { netflix: { '2026-02-28': partial, '2026-03-31': { ...wrong, integrity }, '2026-06-30': { ...wrong, integrity } } }
  const dues = r => calendar([r], today, 30, decisions).filter(i => i.date < today).map(i => [i.due, i.status, i.amount])
  const open = [['2026-02-28', 'partial', 799n], ['2026-03-31', 'verify', 1299n], ['2026-06-30', 'verify', 1299n]]
  // Structural Hardening § 1 (supersedes the R5 residual of the Final Differential): every matured due still owed stays,
  // the undecided ones too, whatever their age. A plan of an earlier build has no lifecycle history: suspended, it
  // matures nothing after its last change (changedOn); without that date, only the dues already decided are certain.
  const undecided = due => [due, 'overdue', 1299n]
  const all = [undecided('2026-01-31'), open[0], open[1], undecided('2026-04-30'), undecided('2026-05-31'), open[2]]
  assert.deepEqual(dues(netflix()), all, 'active: every matured due, each once')
  assert.deepEqual(dues(netflix({ state: 'suspended' })), open, 'suspended, history unknown: the decided debts stay')
  const paused = r => calendar([r], today, 30, decisions, { changedOn: { netflix: '2026-04-15' } }).filter(i => i.date < today).map(i => [i.due, i.status, i.amount])
  assert.deepEqual(paused(netflix({ state: 'suspended' })), [undecided('2026-01-31'), open[0], open[1], open[2]], 'suspended on 15/04: dues up to the pause')
  assert.deepEqual(dues(netflix({ state: 'ended', endedOn: '2026-06-30' })), all, 'ended: every due up to the end')
  const f = forecast(5000n, calendar([netflix({ state: 'suspended' })], today, 30, decisions), today, 30)
  assert.equal(f.balance, 5000n - 799n - 1299n - 1299n, 'every open residue is forecast')
  assert.equal(f.status, 'none')
  const g = forecast(3000n, calendar([netflix({ state: 'ended', endedOn: '2026-06-30' })], today, 30, decisions), today, 30)
  assert.deepEqual([g.status, g.deficit.date, g.deficit.amount], ['future', today, 799n + 4n * 1299n + 1299n - 3000n], 'the debts already payable fall due today')
})

// ---------- FD-2 · D77: the net of earlier partial payments, read now ----------
test('FD-2 · parziali dopo uno storno o un rimborso: il saldo usa il netto attuale, stesso criterio della lettura; retry idempotente', async () => {
  const { e, port } = await book('2026-07-10')
  await send(e, command('rec', 'meta.put', { kind: 'recurrence', key: 'netflix', expectedVersion: 0, value: (({ id, ...v }) => v)(netflix()) }))
  const exec = (id, fields) => send(e, command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: 'netflix', due: '2026-07-31', ...fields }))
  const pay = (id, date, minor, extra = {}) => exec(id, { decision: 'confirm', ...extra,
    movement: { type: 'expense', date, minor, accountId: 'bank', categoryId: 'subs', reason: 'Pagamento sintetico' } })
  await pay('p1', '2026-07-07', '500', { difference: 'partial' })
  await pay('p2', '2026-07-08', '300', { difference: 'partial' })
  await send(e, command('rp1', 'money.reverse', { originalId: 'p1', date: '2026-07-10', reason: 'Storno sintetico' }))
  const before = await e.exportBackup()
  await assert.rejects(pay('p4', '2026-07-10', '499'), { code: 'OCCURRENCE_AMOUNT_DIFFERS' }, '4,99 € does not complete a due with 9,99 € still owed')
  assert.equal(await e.exportBackup(), before, 'no mutation after the refusal')
  await pay('p3', '2026-07-10', '999')
  const claim = await claimOf(port, 'occurrence', 'netflix:2026-07-31')
  assert.deepEqual([claim.state, claim.minor, claim.payments.map(p => [p.eventId, p.minor])], ['confirmed', '1299', [['p2', '300'], ['p3', '999']]],
    'the reversed payment no longer counts and leaves the list')
  const view = occurrenceView(netflix(), '2026-07-31', '2026-07-10', { '2026-07-31': { ...claim, integrity: associationState(netflix(), claim, await facts(port, ['p1', 'p2', 'p3'])) } })
  assert.deepEqual([view.status, view.confirmed, view.amount, view.reason], ['confirmed', true, 1299n, null], 'the reading agrees with the engine')
  await pay('p3', '2026-07-10', '999') // retry of the same command: the durable result, no second movement
  assert.equal((await claimOf(port, 'occurrence', 'netflix:2026-07-31')).payments.length, 2)
  // A refund of an earlier partial payment lowers what it counts for.
  const list = [{ categoryId: 'subs', minor: 300n }]
  await send(e, command('rf', 'money.record', { movement: { type: 'refund', date: '2026-07-10', minor: '100', reason: 'Rimborso sintetico', originalId: 'p2',
    confirmed: { version: 0, residuals: text(list), parts: text(allocateRefund(100n, list)) } } }))
  const after = associationState(netflix(), await claimOf(port, 'occurrence', 'netflix:2026-07-31'), await facts(port, ['p2', 'p3']))
  assert.deepEqual([after.ok, after.covered], [false, 1199n], 'a later refund is reported, never silently covered')
  await e.verify()
})

test('FD-2 · rimborso prima del completamento: il resto da pagare tiene conto del rimborso', async () => {
  const { e, port } = await book('2026-07-10')
  await send(e, command('rec', 'meta.put', { kind: 'recurrence', key: 'netflix', expectedVersion: 0, value: (({ id, ...v }) => v)(netflix()) }))
  const pay = (id, minor, extra = {}) => send(e, command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: 'netflix', due: '2026-07-31', decision: 'confirm', ...extra,
    movement: { type: 'expense', date: '2026-07-08', minor, accountId: 'bank', categoryId: 'subs', reason: 'Pagamento sintetico' } }))
  await pay('a1', '300', { difference: 'partial' })
  const list = [{ categoryId: 'subs', minor: 300n }]
  await send(e, command('rf', 'money.record', { movement: { type: 'refund', date: '2026-07-09', minor: '100', reason: 'Rimborso sintetico', originalId: 'a1',
    confirmed: { version: 0, residuals: text(list), parts: text(allocateRefund(100n, list)) } } }))
  await assert.rejects(pay('a2', '999'), { code: 'OCCURRENCE_AMOUNT_DIFFERS' }, 'the refunded part is owed again: 9,99 € is not the rest')
  await pay('a3', '1099')
  const claim = await claimOf(port, 'occurrence', 'netflix:2026-07-31')
  assert.deepEqual([claim.state, claim.minor, claim.payments.map(p => [p.eventId, p.minor])], ['confirmed', '1299', [['a1', '200'], ['a3', '1099']]])
  assert.equal(associationState(netflix(), claim, await facts(port, ['a1', 'a3'])).ok, true)
  await e.verify()
})

// ---------- FD-3 · D78: an overdraft already present reaches the Radar ----------
const cash = (id, booked, committed = '0', access = 'available') => ({ id, booked, committed, profile: { terms: { access } }, overdraft: null })
const radarStart = view => startingLiquidity(liquidityBreakdown(view).availablePrudential, view.cash)
test('FD-3 · composizione Home → Radar: lo scoperto è un deficit già presente; Home invariata; nessun doppio conteggio', () => {
  const today = '2026-07-10'
  const only = { cash: [cash('bank', '-5000')], contracts: [], holds: [] }
  assert.equal(liquidityBreakdown(only).availablePrudential, '0', 'Home: money owned, unchanged')
  const f = forecast(radarStart(only), [], today, 30)
  assert.deepEqual([f.status, f.deficit.current, f.deficit.amount], ['current', true, 5000n])
  const two = { cash: [cash('bank', '10000'), cash('other', '-5000')], contracts: [], holds: [] }
  assert.equal(liquidityBreakdown(two).availablePrudential, '10000')
  assert.equal(radarStart(two), '5000', 'the overdraft is subtracted once')
  const held = { cash: [cash('bank', '1000', '3000')], contracts: [], holds: [] }
  assert.equal(radarStart(held), '-2000', 'committed beyond the balance is exposure too')
  const restricted = { cash: [cash('bank', '10000'), cash('locked', '-5000', '0', 'restricted')], contracts: [], holds: [] }
  assert.equal(radarStart(restricted), '10000', 'only the accessible accounts, as Home')
  // A card debt is a planned item (cardItems), not part of the exposure: not counted twice.
  const card = { cash: [cash('bank', '-5000')], contracts: [{ id: 'cc', type: 'credit', due: '20000', estimatedLimit: null }], holds: [] }
  assert.equal(radarStart(card), '-5000')
  assert.equal(startingLiquidity(null, []), null, 'unknown availability: N/D')
  assert.equal(forecast(startingLiquidity(null, []), [], today, 30).status, 'unknown')
})

// ---------- FD-5 · D76: overlapping exclusions count once ----------
test('FD-5 · esclusioni sovrapposte o contigue: ogni giorno escluso una sola volta; dichiarazione in replay invariata', async () => {
  const today = '2026-07-10'
  const overlap = { since: '2026-04-01', until: null, gaps: [{ from: '2026-04-10', to: '2026-04-15' }, { from: '2026-04-12', to: '2026-04-14' }] }
  const c = coverage({ today, declaration: overlap })
  assert.equal(c.month('2026-04').confirmedDays, 24)
  assert.equal(c.month('2026-04').status, 'partial')
  const chain = coverage({ today, declaration: { since: '2026-04-01', until: null, gaps: [{ from: '2026-04-13', to: '2026-04-14' }, { from: '2026-04-10', to: '2026-04-12' }, { from: '2026-04-14', to: '2026-04-20' }] } })
  assert.equal(chain.month('2026-04').confirmedDays, 19, '11 days excluded, whatever the order')
  assert.equal(chain.isConfirmed('2026-04-15'), false); assert.equal(chain.isConfirmed('2026-04-21'), true)
  const { e } = await book(today)
  await send(e, command('cov', 'meta.put', { kind: 'coverage', key: 'book', expectedVersion: 0, value: overlap }))
  await e.verify()
})
