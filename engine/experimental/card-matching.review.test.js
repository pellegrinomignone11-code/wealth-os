// Codex independent review of PR #5 (commit 743692e). One regression per finding, reviewer numbering.
// Principles (Mandate 003): conservative liquidity, no double counting, a suggestion is never a confirmation (D34).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { FIXED, clock, command, credit, date, instrument, movement, seed, send } from '../accounts/fixtures.js'
// Expenses happen on the hold's day (fixture clock 2026-06-02): since the Codex review of 67418aa a movement dated before
// the hold's day never captures it. Test D9 in card-matching.test.js covers that case.
const TODAY = '2026-06-02'
import { holdEvidence, liquidityBreakdown, probableDuplicates, suggestHoldMatches } from './card-matching.js'

async function book({ terms = { access: 'available' } } = {}) {
  const port = memoryStore()
  const e = createEngine(port, { accountsEnabled: true, clock })
  await seed(e) // bank 100,00 €
  if (terms) await send(e, command('terms', 'account.terms', { accountId: 'bank', terms }))
  await send(e, command('c-debit', 'card.contract', { contract: { id: 'debit', label: 'Debito', type: 'debit', funding: 'bank',
    liability: null, limitMinor: null }, openingMinor: '0' }))
  await send(e, command('add-a', 'card.add', { instrument: instrument('debit-a', 'debit') }))
  await send(e, command('add-b', 'card.add', { instrument: instrument('debit-b', 'debit') }))
  return { e, port }
}
const hold = (id, card, minor, expiresAt = '2026-06-09T10:00:00.000Z') => command(id, 'hold.create', { cardId: card, minor, expiresAt })
const spend = (id, cardId, minor) => movement(id, 'expense', { cardId, categoryId: 'expense', minor })

test('P1 perimeter: a credit-card hold never changes the bank-side commitments or availability', async () => {
  const { e, port } = await book()
  await credit(e) // credit contract settled from the same bank account
  await send(e, spend('debit-paid', 'debit-a', '2000')) // bank 80 €
  await send(e, hold('debit-hold', 'debit-a', '2000'))
  await send(e, hold('credit-hold', 'credit-card', '4000'))
  await send(e, spend('credit-paid', 'credit-card', '4000'))
  const view = await holdEvidence(port, await e.accountsView())
  const bank = view.cash.find(a => a.id === 'bank')
  assert.equal(bank.committed, '2000', 'engine: only the debit hold commits bank money')
  const flagged = probableDuplicates(view, [{ id: 'credit-paid', cardId: 'credit-card', minor: '4000', date: TODAY, holdId: null, sequence: view.sequenceOf('credit-paid') }], FIXED)
  assert.deepEqual(flagged.map(f => f.holdId), ['credit-hold'])
  const result = liquidityBreakdown(view, flagged)
  assert.equal(result.committed, '2000')
  assert.equal(result.committedLikelyPaid, '0', 'a credit hold is not part of the bank commitments')
  assert.equal(result.availablePrudential, bank.accessibleOwn)
  assert.equal(result.availableEstimated, bank.accessibleOwn, 'a credit amount never raises bank availability')
})

test('P1 false captures: a historical expense never explains a later hold; estimate and confirmed figures stay apart', async () => {
  const { e, port } = await book()
  await send(e, spend('old-coffee', 'debit-a', '500'))   // recorded BEFORE the hold exists
  await send(e, hold('current', 'debit-a', '2000'))
  const view = await holdEvidence(port, await e.accountsView())
  const old = { id: 'old-coffee', cardId: 'debit-a', minor: '500', date: TODAY, holdId: null, sequence: view.sequenceOf('old-coffee') }
  assert.equal(suggestHoldMatches(view, old, FIXED).preselect, null)
  assert.deepEqual(probableDuplicates(view, [old], FIXED), [])
  // A later partial capture keeps the residual committed: only the captured part can be estimated as paid.
  await send(e, spend('fuel', 'debit-a', '1500'))
  const after = await holdEvidence(port, await e.accountsView())
  const fuel = { id: 'fuel', cardId: 'debit-a', minor: '1500', date: TODAY, holdId: null, sequence: after.sequenceOf('fuel') }
  const flagged = probableDuplicates(after, [fuel], FIXED)
  assert.deepEqual(flagged.map(f => [f.holdId, f.minor]), [['current', '1500']])
  const result = liquidityBreakdown(after, flagged)
  const bank = after.cash.find(a => a.id === 'bank')
  assert.equal(result.availablePrudential, bank.accessibleOwn, 'confirmed figure = engine view, never reduced by a suggestion')
  assert.equal(BigInt(result.availableEstimated) - BigInt(result.availablePrudential), 1500n, 'only the captured 15 € are estimated as paid')
  // Without temporal evidence (no sequences), nothing is estimated.
  const blind = probableDuplicates(await e.accountsView(), [{ ...fuel, sequence: undefined }], FIXED)
  assert.deepEqual(blind, [])
})

test('P1 two equivalent holds: no hold is singled out, nothing is estimated as paid', async () => {
  const { e, port } = await book()
  await send(e, hold('h1', 'debit-a', '2000'))
  await send(e, hold('h2', 'debit-a', '2000'))
  await send(e, spend('paid', 'debit-a', '2000'))
  const view = await holdEvidence(port, await e.accountsView())
  const paid = { id: 'paid', cardId: 'debit-a', minor: '2000', date: TODAY, holdId: null, sequence: view.sequenceOf('paid') }
  const flagged = probableDuplicates(view, [paid], FIXED)
  assert.ok(flagged.every(f => f.ambiguous), 'an ambiguous pairing is reported as such')
  const result = liquidityBreakdown(view, flagged)
  assert.equal(result.availableEstimated, result.availablePrudential)
})

test('P2 other card of the same contract: never proposed, as the engine captures only on the same card', async () => {
  const { e, port } = await book()
  await send(e, hold('on-b', 'debit-b', '2000'))
  await send(e, spend('on-a', 'debit-a', '2000'))
  const view = await holdEvidence(port, await e.accountsView())
  const m = { id: 'on-a', cardId: 'debit-a', minor: '2000', date: TODAY, holdId: null, sequence: view.sequenceOf('on-a') }
  assert.deepEqual(suggestHoldMatches(view, m, FIXED).candidates, [])
  assert.deepEqual(probableDuplicates(view, [m], FIXED), [])
})

test('P2 expiry: suggester and detector apply the same rule on both sides of the boundary', async () => {
  const { e, port } = await book()
  await send(e, hold('h', 'debit-a', '2000', '2026-06-03T10:00:00.000Z'))
  await send(e, spend('paid', 'debit-a', '2000'))
  const view = await holdEvidence(port, await e.accountsView())
  const m = { id: 'paid', cardId: 'debit-a', minor: '2000', date: TODAY, holdId: null, sequence: view.sequenceOf('paid') }
  for (const [now, expired] of [['2026-06-03T09:59:59.999Z', false], ['2026-06-03T10:00:00.000Z', true], ['2026-06-04T10:00:00.000Z', true]]) {
    const suggestion = suggestHoldMatches(view, m, now).candidates.find(c => c.holdId === 'h')
    const detected = probableDuplicates(view, [m], now).some(f => f.holdId === 'h')
    assert.equal(suggestion.needsConfirmation, expired, now)
    assert.equal(detected, !suggestion.needsConfirmation, 'detector flags exactly what the suggester would not ask to confirm: ' + now)
  }
})

test('P2 unknown accessibility: unknown stays distinct from available and from zero', async () => {
  const { e, port } = await book({ terms: {} }) // bank profile without access: unknown
  const partial = liquidityBreakdown(await holdEvidence(port, await e.accountsView()))
  assert.equal((await e.accountsView()).cash.find(a => a.id === 'bank').accessibleOwn, null, 'engine: unknown')
  assert.deepEqual(partial.unknownAccess, ['bank'])
  assert.equal(partial.availabilityComplete, false, 'the 100 € of the bank are neither available nor zero')
  for (const id of ['saving', 'prepaid']) await send(e, command('terms-' + id, 'account.terms', { accountId: id, terms: {} }))
  const unknown = liquidityBreakdown(await holdEvidence(port, await e.accountsView()))
  assert.equal(unknown.availablePrudential, null)
  assert.equal(unknown.availableEstimated, null)
  assert.deepEqual(unknown.unknownAccess, ['bank', 'prepaid', 'saving'])
  assert.equal(unknown.overdraftUsable, '0')
})
