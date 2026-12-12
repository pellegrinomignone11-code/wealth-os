import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { FIXED, clock, command, credit, date, instrument, movement, seed, send } from '../accounts/fixtures.js'
import { liquidityBreakdown, probableDuplicates, suggestHoldMatches } from './card-matching.js'

async function book() {
  const e = createEngine(memoryStore(), { accountsEnabled: true, clock })
  await seed(e)   // bank 100,00 €
  await send(e, command('c-debit', 'card.contract', { contract: { id: 'debit', label: 'Debito', type: 'debit', funding: 'bank',
    liability: null, limitMinor: null }, openingMinor: '0' }))
  await send(e, command('add-a', 'card.add', { instrument: instrument('debit-a', 'debit') }))
  await send(e, command('add-b', 'card.add', { instrument: instrument('debit-b', 'debit') }))
  return e
}
const hold = (id, card, minor, expiresAt = '2026-06-09T10:00:00.000Z') => command(id, 'hold.create', { cardId: card, minor, expiresAt })
const expense = (cardId, minor, extra = {}) => ({ cardId, minor, date, ...extra })

test('D1 fuel: one smaller capture on the same card is preselected, still to be confirmed by the user', async () => {
  const e = await book()
  await send(e, hold('fuel', 'debit-a', '10000'))
  const s = suggestHoldMatches(await e.accountsView(), expense('debit-a', '6340'), FIXED)
  assert.equal(s.preselect, 'fuel')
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
  assert.deepEqual(s.candidates.map(c => [c.holdId, c.needsConfirmation]), [['old', true], ['other-card', false]], 'same card first, even if just expired')
  assert.equal(s.preselect, null)
  assert.equal(suggestHoldMatches(view, expense('debit-a', '2000'), '2026-06-20T10:00:00.000Z').candidates.some(c => c.holdId === 'old'), false)
})

test('D5 liquidity: an unlinked capture is counted once; overdraft and card credit are separate, never "owned"', async () => {
  const e = await book()
  await send(e, command('terms', 'account.terms', { accountId: 'bank', terms: { access: 'available', overdraftMinor: '50000' } }))
  await credit(e)
  await send(e, hold('fuel', 'debit-a', '2000'))
  await send(e, movement('fuel-paid', 'expense', { cardId: 'debit-a', categoryId: 'expense', minor: '2000' }))
  const view = await e.accountsView()
  const naive = liquidityBreakdown(view)
  assert.equal(naive.booked, '8000')
  assert.equal(naive.availableOwn, '6000', 'without the suggestion the 20 € are subtracted twice')
  const duplicates = probableDuplicates(view, [{ id: 'fuel-paid', cardId: 'debit-a', minor: '2000', date, holdId: null }], FIXED)
  assert.deepEqual(duplicates.map(d => d.holdId), ['fuel'])
  const fixed = liquidityBreakdown(view, duplicates)
  assert.deepEqual(fixed, { booked: '8000', committed: '2000', committedLikelyPaid: '2000', availableOwn: '8000',
    overdraftUsable: '50000', cardCreditAvailable: '100000' })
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
  const view = await e.accountsView()
  const twin = [{ id: 'm1', cardId: 'debit-a', minor: '2000', date, holdId: null }, { id: 'm2', cardId: 'debit-a', minor: '2000', date, holdId: null }]
  const flagged = probableDuplicates(view, twin, FIXED)
  assert.deepEqual(flagged.map(f => [f.holdId, f.movementId]), [['h1', 'm1']])
  const breakdown = liquidityBreakdown(view, flagged)
  assert.equal(breakdown.committed, '2000', 'nothing is released: the hold stays committed until the user confirms')
  assert.equal(breakdown.committedLikelyPaid, '2000')
})
