import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { reconciliationToken } from './commands.js'
import { clock, command, credit, date, movement, seed, send } from './fixtures.js'

const purchase = (id, minor = '2000') => movement(id, 'expense', { cardId: 'credit-card', categoryId: 'expense', minor })
const pay = (id, minor = '2000', other = {}) => movement(id, 'settlement', { contractId: 'credit', minor, ...other })
const reverse = (id, originalId) => command(id, 'money.reverse', { originalId, date, reason: 'Storno sintetico' })
const close = command('close-card', 'card.contractState', { contractId: 'credit', state: 'closed' })
const refund = (id, originalId, minor) => movement(id, 'refund', { originalId, categoryId: 'expense', minor })
const view = async e => (await e.accountsView()).contracts[0]
const observe = (e, minor = '5000') => e.previewReconciliation({
  accountId: 'bank', date, minor, source: 'Estratto sintetico', kind: 'statement-eod'
})
const decision = (id, preview, kind = 'adjusted', effectiveDate = date) => command(id, 'reconcile.record', {
  observation: preview.observation, evidence: preview.evidence, decision: kind,
  effectiveDate, equityId: 'equity', reason: 'Verifica sintetica'
})
const reconcile = (e, p, cmd) => e.dispatch(cmd, p.expected, reconciliationToken(p.expected, cmd))
const undo = (id, reconciliationId) => command(id, 'reconcile.reverse', { reconciliationId, date, reason: 'Nuova verifica' })
async function fixture(options = {}) {
  const e = createEngine(memoryStore(), { accountsEnabled: true, clock, ...options })
  await seed(e)
  return e
}
async function closedCard(e) {
  await credit(e)
  await send(e, purchase('purchase'))
  await send(e, pay('pay'))
  await send(e, close)
}
async function roundtrip(e, id) {
  const raw = await e.exportBackup()
  const p = await e.previewRestore(raw)
  const staged = await e.stageRestore({ raw, bookId: id, expected: p.expected, confirmation: p.confirmation })
  await e.activate(staged.bookId, p.expected, staged.checksum)
  assert.equal(await e.exportBackup(), raw)
}

test('D16: chiusa → storno → regolarizzazione parziale → chiusa a zero', async () => {
  const e = await fixture()
  await closedCard(e)
  const context = await e.context()
  const cmd = reverse('reverse', 'pay')
  await e.dispatch(cmd, context)
  assert.equal((await e.dispatch(cmd, context)).retry, true)
  await assert.rejects(send(e, reverse('reverse2', 'pay')), { code:'ALREADY_REVERSED' })
  assert.equal((await view(e)).operationalState, 'closed-unsettled')
  assert.equal((await view(e)).estimatedLimit, null)
  for (const [invalid, code] of [
    [purchase('new-purchase'), 'CARD_NOT_AVAILABLE'],
    [command('hold', 'hold.create', { cardId:'credit-card', minor:'200', expiresAt:'2026-07-01T10:00:00.000Z' }), 'CARD_NOT_AVAILABLE'],
    [pay('excess', '2001', { confirmExcess: true, reason: 'Pagamento eccedente' }), 'EXCESS_SETTLEMENT']
  ]) await assert.rejects(send(e, invalid), { code })
  const stale = await e.context()
  await roundtrip(e, 'restored-closed')
  await assert.rejects(e.dispatch(pay('stale'), stale), { code:'STALE_CONTEXT' })
  await send(e, pay('partial-a', '700'))
  assert.equal((await view(e)).due, '1300')
  await send(e, pay('partial-b', '1300'))
  assert.equal((await view(e)).state, 'closed')
  assert.equal((await view(e)).operationalState, 'closed')
  assert.equal((await e.verify()).totals.expenses, '2000')
})

test('D16: storno del solo pagamento parziale, rimborso eccedente e credito noncash', async () => {
  const e = await fixture()
  await credit(e)
  await send(e, purchase('purchase'))
  await send(e, pay('part', '500'))
  await send(e, pay('rest', '1500'))
  await send(e, close)
  await send(e, reverse('reverse-part', 'part'))
  assert.equal((await view(e)).due, '500')
  const cash = (await e.verify()).totals.cash
  await send(e, refund('refund', 'purchase', '800'))
  assert.equal((await view(e)).credit, '300')
  assert.equal((await view(e)).operationalState, 'closed-unsettled')
  await roundtrip(e, 'restored-credit')
  assert.equal((await view(e)).estimatedLimit, null)
  assert.equal((await e.verify()).totals.cash, cash)
})

test('D16: cambio conto di regolarizzazione quando quello storico è stato archiviato', async () => {
  const e = await fixture()
  await credit(e)
  await send(e, command('move-funding', 'card.funding', { contractId:'credit', funding:'saving' }))
  await send(e, purchase('p'))
  await send(e, pay('paid'))
  await send(e, close)
  await send(e, reverse('reversed', 'paid'))
  await send(e, command('archive-saving', 'account.state', { accountId:'saving', state:'archived' }))
  await assert.rejects(send(e, pay('old-funding')), { code:'ACCOUNT_NOT_AVAILABLE' })
  await send(e, command('new-funding', 'card.funding', { contractId:'credit', funding:'bank' }))
  await send(e, pay('repaid'))
  assert.equal((await view(e)).due, '0')
})

test('D16: periodo chiuso impedisce la contabilizzazione retrodatata', async () => {
  const e = await fixture({ clock: () => ({ today:'2026-07-02', timestamp:'2026-07-02T10:00:00.000Z' }) })
  await closedCard(e)
  await send(e, reverse('reverse', 'pay'))
  await assert.rejects(send(e, pay('before-purchase', '2000', { date:'2026-05-01' })), error =>
    ['EXCESS_SETTLEMENT','ACCOUNT_NOT_AVAILABLE'].includes(error.code))
  await send(e, command('close-period', 'close', { month:'2026-06', anomalies:[], reason:'' }))
  await assert.rejects(send(e, pay('closed-period')), { code:'PERIOD_CLOSED' })
  await send(e, pay('open-period', '2000', { date:'2026-07-02' }))
  assert.equal((await view(e)).due, '0')
})

test('D17: tre versioni, conferme superate, retry immutabili, replay e restore', async () => {
  const e = await fixture()
  let previous
  for (let version = 1; version <= 3; version++) {
    const p = await observe(e)
    assert.equal(p.evidence.delta, '-5000')
    const cmd = decision('adjust-' + version, p)
    const result = await reconcile(e, p, cmd)
    assert.equal(result.observationVersion ?? 1, version)
    assert.equal(result.previousResolutionId, previous)
    assert.equal((await reconcile(e, p, cmd)).retry, true)
    const before = await e.context()
    const reversal = undo('undo-' + version, cmd.id)
    await e.dispatch(reversal, before)
    assert.equal((await e.dispatch(reversal, before)).retry, true)
    assert.equal((await reconcile(e, p, cmd)).retry, true)
    await assert.rejects(reconcile(e, p, decision('other-' + version, p)), { code:'STALE_CONTEXT' })
    previous = cmd.id
  }
  await roundtrip(e, 'restored-observations')
  const rec = (await e.accountsView()).reconciliations
  assert.deepEqual(rec.map(r => [r.decision, r.observationVersion ?? 1]), [
    ['adjusted',1], ['reversed',1], ['adjusted',2], ['reversed',1], ['adjusted',3], ['reversed',1]
  ])
  assert.equal((await e.verify()).totals.expenses, '0')
  assert.equal((await e.verify()).totals.cash, '10000')
})

test('D17: modifica concorrente, zero, in verifica e nuovo claim ancora attivo', async () => {
  const e = await fixture()
  const p = await observe(e)
  await reconcile(e, p, decision('review', p, 'review'))
  await assert.rejects(reconcile(e, p, decision('stale', p)), { code:'STALE_CONTEXT' })
  const matching = await observe(e,'10000')
  await reconcile(e, matching, decision('matched', matching,'matched'))
  const again = await observe(e,'10000')
  await assert.rejects(reconcile(e, again, decision('duplicate', again,'matched')), { code:'RECONCILIATION_ALREADY_RESOLVED' })
  assert.equal((await e.verify()).totals.cash,'10000')
})
