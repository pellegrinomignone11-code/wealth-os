import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { FIXED, clock, command, credit, date, instrument, movement, seed, send } from '../accounts/fixtures.js'
import { holdEvidence, liquidityBreakdown, probableDuplicates, suggestHoldMatches } from './card-matching.js'

// Codex review of 743692e: suggestions now need temporal evidence (holdEvidence) and the same card. Tests D1, D4, D5
// and D8 were updated accordingly; the scenarios are unchanged.
let port
async function book() {
  port = memoryStore()
  const e = createEngine(port, { accountsEnabled: true, clock })
  await seed(e)   // bank 100,00 €
  await send(e, command('c-debit', 'card.contract', { contract: { id: 'debit', label: 'Debito', type: 'debit', funding: 'bank',
    liability: null, limitMinor: null }, openingMinor: '0' }))
  await send(e, command('add-a', 'card.add', { instrument: instrument('debit-a', 'debit') }))
  await send(e, command('add-b', 'card.add', { instrument: instrument('debit-b', 'debit') }))
  return e
}
const hold = (id, card, minor, expiresAt = '2026-06-09T10:00:00.000Z') => command(id, 'hold.create', { cardId: card, minor, expiresAt })
// Expenses in these scenarios happen on the day the hold is recorded (fixture clock: 2026-06-02). Since the Codex review
// of 67418aa an expense dated before the hold's day can never be its capture (test D9).
const TODAY = '2026-06-02'
const expense = (cardId, minor, extra = {}) => ({ cardId, minor, date: TODAY, ...extra })

test('D1 fuel: one smaller capture on the same card is preselected, still to be confirmed by the user', async () => {
  const e = await book()
  await send(e, hold('fuel', 'debit-a', '10000'))
  const view = await holdEvidence(port, await e.accountsView())
  const s = suggestHoldMatches(view, expense('debit-a', '6340', { sequence: view.nextSequence }), FIXED)
  assert.equal(s.preselect, 'fuel')
  assert.equal(suggestHoldMatches(await e.accountsView(), expense('debit-a', '6340'), FIXED).preselect, null, 'no evidence, no preselection')
  assert.equal(s.candidates[0].capture, 'partial')
  assert.ok(s.candidates[0].reasons.includes('stessa carta'))
})

test('D2 restaurant tip: amount above the hold needs confirmation and is never preselected', async () => {
  const e = await book()
  await send(e, hold('dinner', 'debit-a', '5000'))
  const s = suggestHoldMatches(await e.accountsView(), expense('debit-a', '5800'), FIXED)
  assert.equal(s.preselect, null)
  assert.equal(s.candidates[0].capture, 'excess')
  assert.equal(s.candidates[0].needsConfirmation, true)
  assert.equal(suggestHoldMatches(await e.accountsView(), expense('debit-a', '6100'), FIXED).candidates.length, 0, 'beyond 20% no match')
})

test('D3 ambiguity: two compatible holds are both proposed, none preselected; exact amount ranks first', async () => {
  const e = await book()
  await send(e, hold('h1', 'debit-a', '2000'))
  await send(e, hold('h2', 'debit-a', '3000'))
  const s = suggestHoldMatches(await e.accountsView(), expense('debit-a', '2000'), FIXED)
  assert.equal(s.preselect, null)
  assert.deepEqual(s.candidates.map(c => c.holdId), ['h1', 'h2'])
  assert.equal(s.reason, 'Più preautorizzazioni compatibili: scegli tu')
})

test('D4 expiry and other instruments: recent expiry needs confirmation, old expiry and released holds are ignored', async () => {
  const e = await book()
  await send(e, hold('old', 'debit-a', '2000', '2026-06-02T10:00:01.000Z'))
  await send(e, hold('other-card', 'debit-b', '2000'))
  await send(e, hold('released', 'debit-a', '2000'))
  await send(e, command('rel', 'hold.release', { holdId: 'released' }))
  const view = await e.accountsView()
  const later = '2026-06-05T10:00:00.000Z'
  const s = suggestHoldMatches(view, expense('debit-a', '2000'), later)
  assert.deepEqual(s.candidates.map(c => [c.holdId, c.needsConfirmation]), [['old', true]], 'a just expired hold needs confirmation; another card of the contract is never a capture (Codex P2)')
  assert.equal(s.preselect, null)
  assert.equal(suggestHoldMatches(view, expense('debit-a', '2000'), '2026-06-20T10:00:00.000Z').candidates.some(c => c.holdId === 'old'), false)
})

test('D5 liquidity: an unlinked capture is counted once; overdraft and card credit are separate, never "owned"', async () => {
  const e = await book()
  await send(e, command('terms', 'account.terms', { accountId: 'bank', terms: { access: 'available', overdraftMinor: '50000' } }))
  await credit(e)
  await send(e, hold('fuel', 'debit-a', '2000'))
  await send(e, movement('fuel-paid', 'expense', { cardId: 'debit-a', categoryId: 'expense', minor: '2000' }))
  const view = await holdEvidence(port, await e.accountsView())
  const naive = liquidityBreakdown(view)
  assert.equal(naive.booked, '8000')
  assert.equal(naive.availablePrudential, '6000', 'confirmed figure: the 20 € stay committed until the user confirms')
  const duplicates = probableDuplicates(view, [{ id: 'fuel-paid', cardId: 'debit-a', minor: '2000', date: TODAY, holdId: null, sequence: view.sequenceOf('fuel-paid') }], FIXED)
  assert.deepEqual(duplicates.map(d => d.holdId), ['fuel'])
  const fixed = liquidityBreakdown(view, duplicates)
  assert.deepEqual(fixed, { booked: '8000', committed: '2000', committedLikelyPaid: '2000', availablePrudential: '6000',
    availableEstimated: '8000', availabilityComplete: true, unknownAccess: [], overdraftUsable: '50000', cardCreditAvailable: '100000' })
  assert.equal((await e.query()).totals.netWorth, '8000', 'credit lines never enter net worth')
})

test('D6 linked capture: a hold captured through the existing flow is not flagged again', async () => {
  const e = await book()
  await send(e, hold('fuel', 'debit-a', '10000'))
  await send(e, movement('fuel-paid', 'expense', { cardId: 'debit-a', holdId: 'fuel', categoryId: 'expense', minor: '6340' }))
  const view = await e.accountsView()
  assert.deepEqual(probableDuplicates(view, [{ id: 'fuel-paid', cardId: 'debit-a', minor: '6340', date, holdId: 'fuel' }], FIXED), [])
  assert.equal(liquidityBreakdown(view).committed, '3660')
})

test('D7 no false capture: a coffee never explains a fuel hold; a purchase before the hold never captures it', async () => {
  const e = await book()
  await send(e, hold('fuel', 'debit-a', '10000'))
  const view = await e.accountsView()
  assert.equal(suggestHoldMatches(view, expense('debit-a', '150'), FIXED).candidates.length, 0, '1,50 € is 1.5% of the hold')
  const dated = { ...view, holds: view.holds.map(h => ({ ...h, createdOn: '2026-06-02' })) }
  assert.equal(suggestHoldMatches(dated, expense('debit-a', '6340', { date: '2026-06-01' }), FIXED).candidates.length, 0)
  assert.equal(suggestHoldMatches(dated, expense('debit-a', '6340', { date: '2026-06-02' }), FIXED).candidates.length, 1)
})

test('D8 D28: two identical purchases, same card and day, stay independent; one hold explains at most one of them', async () => {
  const e = await book()
  await send(e, hold('h1', 'debit-a', '2000'))
  for (const id of ['m1', 'm2']) await send(e, movement(id, 'expense', { cardId: 'debit-a', categoryId: 'expense', minor: '2000' }))
  const view = await holdEvidence(port, await e.accountsView())
  const twin = ['m1', 'm2'].map(id => ({ id, cardId: 'debit-a', minor: '2000', date: TODAY, holdId: null, sequence: view.sequenceOf(id) }))
  const flagged = probableDuplicates(view, twin, FIXED)
  assert.deepEqual(flagged.map(f => [f.holdId, f.movementId, f.ambiguous]), [['h1', 'm1', true]], 'one hold, at most one movement; the tie is declared')
  const breakdown = liquidityBreakdown(view, flagged)
  assert.equal(breakdown.committed, '2000', 'nothing is released: the hold stays committed until the user confirms')
  assert.equal(breakdown.committedLikelyPaid, '2000')
  assert.equal(breakdown.availableEstimated, breakdown.availablePrudential, 'an ambiguous pairing never moves the estimate')
})

test('D9 Codex 67418aa: recording order and effective date are two conditions; incomplete evidence never estimates', async () => {
  const e = await book()
  await send(e, command('terms', 'account.terms', { accountId: 'bank', terms: { access: 'available', overdraftMinor: '0' } }))
  await send(e, hold('fuel', 'debit-a', '500'))
  // Recorded AFTER the hold, but dated before the hold's day (Codex used 2020 against 2026): it cannot be its capture.
  await send(e, movement('old', 'expense', { cardId: 'debit-a', categoryId: 'expense', minor: '500', date: '2026-06-01' }))
  const view = await holdEvidence(port, await e.accountsView())
  assert.equal(view.holds[0].createdOn, TODAY, 'the hold day comes from the audit clock, no format change')
  const old = { id: 'old', cardId: 'debit-a', minor: '500', date: '2026-06-01', holdId: null, sequence: view.sequenceOf('old') }
  assert.equal(suggestHoldMatches(view, old, FIXED).candidates.length, 0)
  assert.deepEqual(probableDuplicates(view, [old], FIXED), [])
  const base = liquidityBreakdown(view)
  assert.equal(liquidityBreakdown(view, probableDuplicates(view, [old], FIXED)).availableEstimated, base.availableEstimated, 'the estimate does not grow by 5 €')
  // Only one of the two conditions known: a candidate to confirm, never preselected, never in the estimate.
  const noDate = { id: 'x', cardId: 'debit-a', minor: '500', holdId: null, sequence: view.nextSequence }
  const s = suggestHoldMatches(view, noDate, FIXED)
  assert.equal(s.candidates.length, 1); assert.equal(s.preselect, null); assert.equal(s.candidates[0].needsConfirmation, true)
  assert.ok(s.candidates[0].reasons.includes('evidenza temporale incompleta: serve conferma'))
  assert.deepEqual(probableDuplicates(view, [noDate], FIXED), [])
  // Both known and both after: preselected as before.
  assert.equal(suggestHoldMatches(view, { ...noDate, date: TODAY }, FIXED).preselect, 'fuel')
})
