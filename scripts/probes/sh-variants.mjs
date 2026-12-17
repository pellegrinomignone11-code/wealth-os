// Phase 03 · Structural Hardening § 6 — search for further variants (card-paid due, income due, overpayment after a
// refund reversal, postponed due beyond the end of its plan, import link). Prints what the engine and the Radar do;
// the outcomes are discussed in docs/v5/P03-STRUCTURAL-HARDENING.md. Synthetic data only.
import { createEngine } from '../../engine/application/engine.js'
import { memoryStore } from '../../engine/persistence/memory.js'
import { command, credit, seed, send } from '../../engine/accounts/fixtures.js'
import { PHASE03 } from '../../engine/phase03/index.js'
import { bound } from '../../engine/phase03/qa/bound.js'
import { readRadar } from '../../engine/phase03/read.js'
import { calendar } from '../../engine/phase03/radar.js'
import { allocateRefund, text } from '../../engine/phase03/allocation.js'
const time = { today: '2026-06-01' }
async function mk() {
  const port = memoryStore({ extraStores: PHASE03.stores })
  const e = bound(createEngine(port, { accountsEnabled: true, clock: () => ({ today: time.today, timestamp: time.today + 'T10:00:00.000Z' }), phase03: PHASE03 }), port)
  time.today = '2026-06-01'
  await seed(e, 'v', '900000'); await credit(e)
  for (const [id, cls] of [['subs', 'expense'], ['salary', 'income']]) await send(e, command('cat-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  return { e, port }
}
const val = (key, extra) => ({ label: key, kind: 'subscription', minor: '3000', estimate: false, schedule: { anchor: '2026-06-05', frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'subs', until: null, state: 'active', endedOn: null, ...extra })
const show = async (w, label) => { const p = await readRadar(w.port, 'v'); console.log(label, calendar([...p.recurrences, ...p.retired], time.today, 1, p.decisions, { versions: p.versions, changedOn: p.changedOn }).filter(i => i.phase === 'matured').map(i => `${i.recurrenceId}:${i.due}:${i.status}:${i.amount}${i.reason ? ' (' + i.reason + ')' : ''}`).join(' | ') || '—') }
const refundCmd = (id, orig, minor, gross) => { const l = [{ categoryId: 'subs', minor: BigInt(gross) }]; return command(id, 'money.record', { movement: { type: 'refund', date: time.today, minor, reason: 'r', originalId: orig, confirmed: { version: 0, residuals: text(l), parts: text(allocateRefund(BigInt(minor), l)) } } }) }
const tryit = async (label, p) => { try { await p; console.log(label, 'OK') } catch (e) { console.log(label, e.code) } }

{ // V1 card-paid due: card refund and reversal
  const w = await mk(); await send(w.e, command('r', 'meta.put', { kind: 'recurrence', key: 'card', expectedVersion: 0, value: val('card', { accountId: null, cardId: 'credit-card' }) }))
  time.today = '2026-06-06'
  await send(w.e, command('cp', 'plan.occurrence', { contract: 'd77', recurrenceId: 'card', due: '2026-06-05', decision: 'confirm', movement: { type: 'expense', date: '2026-06-05', minor: '3000', cardId: 'credit-card', categoryId: 'subs', reason: 'x' } }))
  await show(w, 'V1 card paid:')
  await tryit('V1 card refund', send(w.e, refundCmd('crf', 'cp', '1000', '3000')))
  await show(w, 'V1 after card refund:')
  await tryit('V1 regularize by bank', send(w.e, command('cb', 'plan.occurrence', { contract: 'd77', recurrenceId: 'card', due: '2026-06-05', decision: 'confirm', movement: { type: 'expense', date: '2026-06-06', minor: '1000', accountId: 'bank', categoryId: 'subs', reason: 'x' } })))
  await tryit('V1 regularize by card', send(w.e, command('cc', 'plan.occurrence', { contract: 'd77', recurrenceId: 'card', due: '2026-06-05', decision: 'confirm', movement: { type: 'expense', date: '2026-06-06', minor: '1000', cardId: 'credit-card', categoryId: 'subs', reason: 'x' } })))
  await show(w, 'V1 end:'); await w.e.verify()
}
{ // V2 income due: partial receipts, reversal
  const w = await mk(); await send(w.e, command('r', 'meta.put', { kind: 'recurrence', key: 'pay', expectedVersion: 0, value: val('pay', { kind: 'salary', categoryId: 'salary', minor: '200000' }) }))
  time.today = '2026-06-06'
  const inc = (id, minor, extra = {}) => send(w.e, command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: 'pay', due: '2026-06-05', decision: 'confirm', ...extra, movement: { type: 'income', date: '2026-06-06', minor, accountId: 'bank', categoryId: 'salary', reason: 'x' } }))
  await inc('i1', '150000', { difference: 'partial' }); await show(w, 'V2 partial income:')
  await inc('i2', '50000'); await show(w, 'V2 complete:')
  await send(w.e, command('ri', 'money.reverse', { originalId: 'i2', date: time.today, reason: 'x' })); await show(w, 'V2 after reversal:')
  await tryit('V2 settle', send(w.e, command('is', 'plan.occurrence', { contract: 'd77', recurrenceId: 'pay', due: '2026-06-05', decision: 'settle' }))); await show(w, 'V2 end:'); await w.e.verify()
}
{ // V3 overpayment after a refund is reversed post-regularization
  const w = await mk(); await send(w.e, command('r', 'meta.put', { kind: 'recurrence', key: 'o', expectedVersion: 0, value: val('o') }))
  time.today = '2026-06-06'
  const pay = (id, minor) => send(w.e, command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: 'o', due: '2026-06-05', decision: 'confirm', movement: { type: 'expense', date: '2026-06-06', minor, accountId: 'bank', categoryId: 'subs', reason: 'x' } }))
  await pay('f1', '3000'); await send(w.e, refundCmd('rf', 'f1', '1000', '3000')); await pay('f2', '1000'); await show(w, 'V3 regularized:')
  await tryit('V3 reverse refund', send(w.e, command('rr', 'money.reverse', { originalId: 'rf', date: time.today, reason: 'x' }))); await show(w, 'V3 after refund reversal:'); await w.e.verify()
}
{ // V4 postponed due, then plan ended before the new date; partial on a postponed due
  const w = await mk(); await send(w.e, command('r', 'meta.put', { kind: 'recurrence', key: 'p', expectedVersion: 0, value: val('p') }))
  time.today = '2026-06-04'
  await send(w.e, command('pp', 'plan.occurrence', { contract: 'd77', recurrenceId: 'p', due: '2026-06-05', decision: 'postpone', date: '2026-06-20' }))
  time.today = '2026-06-10'
  const old = await w.port.transaction(['records'], 'readonly', tx => tx.get('records', ['v', 'recurrence:p']))
  await send(w.e, command('end', 'meta.put', { kind: 'recurrence', key: 'p', expectedVersion: 1, value: { ...old.value, state: 'ended', endedOn: '2026-06-10' } }))
  time.today = '2026-06-25'; await show(w, 'V4 postponed past end:')
  await tryit('V4 pay postponed', send(w.e, command('pq', 'plan.occurrence', { contract: 'd77', recurrenceId: 'p', due: '2026-06-05', decision: 'confirm', difference: 'partial', movement: { type: 'expense', date: '2026-06-25', minor: '1000', accountId: 'bank', categoryId: 'subs', reason: 'x' } })))
  await show(w, 'V4 end:'); await w.e.verify()
}
{ // V5 import link of an existing movement to a due, with conditions
  const w = await mk(); await send(w.e, command('r', 'meta.put', { kind: 'recurrence', key: 'l', expectedVersion: 0, value: val('l') }))
  time.today = '2026-06-06'
  await send(w.e, command('m', 'money.record', { movement: { type: 'expense', date: '2026-06-05', minor: '3000', accountId: 'bank', categoryId: 'subs', reason: 'x' } }))
  await tryit('V5 import link', send(w.e, command('imp', 'import.batch', { contract: 'd77', batch: { target: { accountId: 'bank' }, profileId: null, label: 'E', namespace: 'csv', counts: { rows: 1, duplicates: 0, errors: 0, skipped: 0 } },
    rows: [{ ref: 0, op: 'link', eventId: 'm', source: { key: 'row:00000000000000aa' }, expect: { minor: '-3000', date: '2026-06-05' }, occurrence: { recurrenceId: 'l', due: '2026-06-05' } }] })))
  await show(w, 'V5 end:'); await w.e.verify()
}
