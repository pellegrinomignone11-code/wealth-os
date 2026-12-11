import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reconciliationToken } from './commands.js'
import { createEngine } from '../application/engine.js'
import { decodeBackup, encodeBackup } from '../application/snapshot.js'
import { memoryStore } from '../persistence/memory.js'
import { account, freshEngine } from '../qa/fixtures.js'
import { clock, command, credit, date, instrument, movement, openAccount, seed, send } from './fixtures.js'

async function fresh(port = memoryStore(), options = {}) {
  const engine = createEngine(port, { accountsEnabled: true, clock, ...options })
  await seed(engine)
  return engine
}
const expense = (id, fields = {}) => movement(id, 'expense', { accountId: 'bank', categoryId: 'expense', minor: '1000', ...fields })
const matchError = code => ({ code })

async function reconcile(engine, id, fields = {}) {
  const preview = await engine.previewReconciliation({ accountId: 'bank', date, minor: '5000', source: 'Estratto sintetico',
    kind: 'statement-eod', ...fields })
  return { preview, confirm: command(id, 'reconcile.record', { observation: preview.observation, evidence: preview.evidence,
    decision: 'adjusted', effectiveDate: date, equityId: 'equity', reason: 'Saldo da estratto' }) }
}

test('AC01/02 aperture bilanciate, zero, race, CAS e retry', async () => {
  const port = memoryStore()
  const e = await fresh(port)
  assert.equal((await e.query()).eventCount, 1)
  const other = createEngine(port, { accountsEnabled: true, clock })
  const expected = await e.context()
  const draft = openAccount('wallet', 'cash', '3000')
  const results = await Promise.allSettled([e.dispatch(draft, expected), other.dispatch({ ...draft, id: 'alternate' }, expected)])
  assert.equal(results.filter(row => row.status === 'fulfilled').length, 1)
  assert.equal(results.find(row => row.status === 'rejected').reason.code, 'STALE_CONTEXT')
  assert.equal((await other.dispatch(draft, expected)).retry, true)
  assert.equal((await e.verify()).totals.cash, '13000')
})

test('AC03/04/05/06 saldi derivati, spostamento, prepagata, fido e costi', async () => {
  const e = await fresh()
  await send(e, movement('transfer', 'transfer', { accountId: 'bank', to: 'saving', minor: '4000', feeMinor: '200', feeAccountId: 'expense' }))
  await send(e, movement('topup', 'transfer', { accountId: 'bank', to: 'prepaid', minor: '3000' }))
  await send(e, expense('purchase', { minor: '5800' }))
  await send(e, command('terms', 'account.terms', { accountId: 'bank', terms: { access: 'available', overdraftMinor: '10000', fee: '0',
    verifiedOn: date, source: 'Scheda sintetica' } }))
  const view = await e.accountsView()
  const bank = view.cash.find(a => a.id === 'bank')
  assert.equal(bank.booked, '-3000')
  assert.equal(bank.estimatedAvailable, '7000')
  assert.equal(bank.accessibleOwn, '0')
  assert.equal(bank.profile.terms.fee, '0')
  assert.equal(bank.profile.terms.transferFee, undefined)
  assert.equal(view.cash.find(a => a.id === 'prepaid').booked, '3000')
  assert.deepEqual((await e.query()).totals, (await e.verify()).totals)
  await assert.rejects(send(e, movement('self', 'transfer', { accountId: 'bank', to: 'bank', minor: '1' })), matchError('INVALID_TRANSFER'))
})

test('AC07/08 archivio, riattivazione e confini dei metadati', async () => {
  const e = await fresh()
  const archive = id => command('archive-' + id, 'account.state', { accountId: id, state: 'archived' })
  await assert.rejects(send(e, archive('bank')), matchError('ACCOUNT_HAS_COMMITMENTS'))
  await send(e, archive('saving'))
  await assert.rejects(send(e, expense('archived-expense', { accountId: 'saving' })), matchError('ACCOUNT_NOT_AVAILABLE'))
  await send(e, command('reactivate', 'account.state', { accountId: 'saving', state: 'active' }))
  await send(e, expense('savings-expense', { accountId: 'saving' }))
  await assert.rejects(send(e, { ...openAccount('invalid'), lastFour: '12345' }), matchError('INVALID_PARTIAL_IDENTIFIER'))
  await assert.rejects(send(e, expense('note', { reason: 'CVV: test' })), matchError('SENSITIVE_TEXT'))
  await assert.rejects(send(e, { ...openAccount('invalid-terms'), terms: { password: 'synthetic' } }), matchError('INVALID_RECORD'))
})

test('CC01/11 conto di debito condiviso e aggregazione hold', async () => {
  const e = await fresh()
  await send(e, command('contract-debit', 'card.contract', { contract: {
    id: 'debit', label: 'Debito', type: 'debit', funding: 'bank', liability: null, limitMinor: null
  }, openingMinor: '0' }))
  for (const id of ['debit-a', 'debit-b']) {
    await send(e, command('add-' + id, 'card.add', { instrument: instrument(id, 'debit') }))
    await send(e, command('hold-' + id, 'hold.create', { cardId: id, minor: '100', expiresAt: '2026-06-03T10:00:00.000Z' }))
  }
  await send(e, expense('spesa-debito', { cardId: 'debit-a' }))
  const view = await e.accountsView()
  assert.equal(view.cash.find(a => a.id === 'bank').committed, '200')
  assert.equal((await e.query()).totals.cash, '9000')
  assert.equal((await e.query()).totals.expenses, '1000')
})

test('CC02/07/09/10 credito positivo, pagamento parziale, cambio conto e rimborso dopo sostituzione', async () => {
  const e = await fresh()
  await credit(e)
  await send(e, expense('charge', { cardId: 'credit-card', minor: '5000' }))
  await send(e, movement('pay-20', 'settlement', { contractId: 'credit', minor: '2000' }))
  await send(e, command('funding', 'card.funding', { contractId: 'credit', funding: 'saving' }))
  await send(e, movement('pay-30', 'settlement', { contractId: 'credit', minor: '3000' }))
  await assert.rejects(send(e, movement('over', 'settlement', { contractId: 'credit', minor: '1' })), matchError('EXCESS_SETTLEMENT'))
  await send(e, command('replace', 'card.replace', { cardId: 'credit-card', instrument: instrument('successor', 'credit', 'physical') }))
  await send(e, movement('refund', 'refund', { originalId: 'charge', minor: '1200', categoryId: 'expense' }))
  await assert.rejects(send(e, movement('refund-excess', 'refund', { originalId: 'charge', minor: '3801', categoryId: 'expense' })),
    matchError('REFUND_EXCEEDS_ORIGINAL'))
  assert.deepEqual((await e.query()).totals, { cash: '5000', assets: '6200', liabilities: '0', netWorth: '6200', expenses: '3800', income: '0' })
  const restored = await decodeBackup(await e.exportBackup())
  assert.equal(restored.compiled.totals.assets, 6200n)
  assert.equal(restored.compiled.extras.cardContracts[0].funding, 'saving')
  const view = await e.accountsView()
  assert.equal(view.contracts[0].credit, '1200')
  assert.equal(view.contracts[0].estimatedLimit, '100000')
  const match = await e.previewReconciliation({ accountId: 'credit-debt', date, minor: '1200',
    kind: 'statement-eod', source: 'Estratto sintetico' })
  assert.equal(match.evidence.delta, '0')
})

test('CC03/04/05/06/08 hold con catture, release obsoleto, scadenza esatta e storno con dipendenza', async () => {
  let instant = '2026-06-02T10:00:00.000Z'
  const e = await fresh(memoryStore(), { clock: () => ({ ...clock(), timestamp: instant }) })
  await credit(e)
  await send(e, command('hold', 'hold.create', { cardId: 'credit-card', minor: '7000', expiresAt: '2026-06-02T11:00:00.000Z' }))
  const expected = await e.context()
  await e.dispatch(expense('capture', { cardId: 'credit-card', holdId: 'hold', minor: '5000' }), expected)
  await assert.rejects(e.dispatch(command('release', 'hold.release', { holdId: 'hold' }), expected), matchError('STALE_CONTEXT'))
  assert.equal((await e.accountsView()).contracts[0].committed, '2000')
  instant = '2026-06-02T11:00:00.000Z'
  assert.equal((await e.accountsView()).holds[0].effectiveState, 'expired')
  await assert.rejects(send(e, expense('late', { cardId: 'credit-card', holdId: 'hold', minor: '1' })), matchError('HOLD_CONFIRMATION_REQUIRED'))
  await send(e, expense('late', { cardId: 'credit-card', holdId: 'hold', minor: '1', confirmExcess: true, reason: 'Addebito arrivato dopo' }))
  await assert.rejects(send(e, command('reverse-capture', 'money.reverse', { date, originalId: 'capture', reason: 'Correzione' })),
    matchError('CORRECTION_REQUIRES_DOMAIN_WORKFLOW'))
  assert.equal((await e.verify()).totals.expenses, '5001')
})

test('RC01/02/03/04/05/07: T14 nessuna preview mutante, conferma atomica e storico riproducibile', async () => {
  const e = await fresh()
  const expected = await e.context()
  const { preview, confirm } = await reconcile(e, 't14')
  assert.equal(preview.evidence.delta, '-5000')
  assert.deepEqual(await e.context(), expected)
  await assert.rejects(e.dispatch(confirm, expected, 'not-a-token'), matchError('INVALID_RECONCILIATION_TOKEN'))
  await assert.rejects(e.dispatch({ ...confirm, reason: 'diverso' }, expected, reconciliationToken(expected, confirm)),
    matchError('INVALID_RECONCILIATION_TOKEN'))
  await e.dispatch(confirm, expected, reconciliationToken(expected, confirm))
  assert.equal((await e.dispatch(confirm, expected, reconciliationToken(expected, confirm))).retry, true)
  assert.equal((await e.verify()).totals.expenses, '0')
  const old = await e.accountsView({ through: date, watermark: preview.evidence.throughSequence })
  assert.equal(old.cash.find(a => a.id === 'bank').booked, '10000')
  const next = await reconcile(e, 'review', { minor: '3000' })
  await send(e, expense('new-expense'))
  await assert.rejects(e.dispatch(next.confirm, next.preview.expected, reconciliationToken(next.preview.expected, next.confirm)), matchError('STALE_CONTEXT'))
  assert.equal((await e.accountsView()).reconciliations[0].superseded, true)
  await assert.rejects(e.previewReconciliation({ ...preview.observation, kind: 'available' }), matchError('INVALID_OBSERVATION'))
})

test('RC06/08 periodo chiuso e abort dell’aggiornamento della riconciliazione', async () => {
  let fail = false
  const port = memoryStore({ beforeOperation: ({ name, action }) => {
    if (fail && name === 'reconciliations' && action === 'put') throw new Error('injected')
  } })
  const e = await fresh(port, { clock: () => ({ today: '2026-07-02', timestamp: '2026-07-02T10:00:00.000Z' }) })
  await send(e, command('close-june', 'close', { month: '2026-06', anomalies: [], reason: '' }))
  const { preview, confirm } = await reconcile(e, 'closed-adjust')
  await assert.rejects(e.dispatch(confirm, preview.expected, reconciliationToken(preview.expected, confirm)), matchError('PERIOD_CLOSED'))
  fail = true
  const open = { ...confirm, effectiveDate: '2026-07-02' }
  await assert.rejects(e.dispatch(open, preview.expected, reconciliationToken(preview.expected, open)), /injected/)
  fail = false
  assert.deepEqual(await e.context(), preview.expected)
  assert.equal((await e.verify()).totals.cash, '10000')
  await e.dispatch(open, preview.expected, reconciliationToken(preview.expected, open))
  assert.equal((await e.verify()).totals.cash, '5000')
})

test('DB04/05/07 restauro V1, promozione, replay V2 e purge dei nuovi store', async () => {
  const legacy = await freshEngine(memoryStore())
  const raw = await legacy.exportBackup()
  const engine = createEngine(memoryStore(), { accountsEnabled: true, clock })
  const preview = await engine.previewRestore(raw)
  const candidate = await engine.stageRestore({ raw, bookId: 'legacy', expected: preview.expected, confirmation: preview.confirmation })
  await engine.activate(candidate.bookId, preview.expected, candidate.checksum)
  await assert.rejects(send(engine, account('new-account', 'asset')), matchError('PROMOTION_REQUIRED'))
  const expected = await engine.context()
  const staged = await engine.stagePromotion('promoted', expected)
  await engine.activate(staged.bookId, expected, staged.checksum)
  await send(engine, command('profile', 'account.profile', { accountId: 'cash', type: 'current', terms: {} }))
  const exported = await engine.exportBackup()
  const decoded = await decodeBackup(exported)
  assert.equal(decoded.snapshot.datasetVersion, 2)
  decoded.snapshot.log.at(-1).command.accountId = 'absent'
  await assert.rejects(decodeBackup(await encodeBackup(decoded.snapshot)), matchError('INVALID_ACCOUNT_PROFILE'))
  const deleting = await engine.beginPurge(await engine.context(), 'PURGE', 'purge-v2')
  while (!(await engine.continuePurge('purge-v2', deleting.generation)).complete) { /* resumable */ }
  assert.equal((await engine.catalog()).books.length, 0)
  const stale = await engine.previewRestore(exported)
  await assert.rejects(engine.stageRestore({ bookId: 'old', raw: exported, expected: stale.expected, confirmation: stale.confirmation }),
    matchError('RETIRED_BOOK'))
})

test('DB04: un archivio V4 migrato, promosso ed esportato conserva il prefisso V1 e le evidenze', async () => {
  const { migrationFixture, fixed } = await import('../qa/fixtures.js')
  const { previewMigration } = await import('../application/migration.js')
  const source = migrationFixture()
  const port = memoryStore()
  const v1 = createEngine(port, { clock: fixed, legacyReader: source.readLegacy })
  const baseline = await v1.context()
  const migration = await previewMigration(source.readLegacy(), source.plan)
  const staged = await v1.stageMigration({ bookId: 'legacy-v4', snapshot: migration.snapshot, expected: baseline,
    confirmedChecksum: migration.checksum })
  await v1.activate(staged.bookId, baseline, staged.checksum)
  const v2 = createEngine(port, { accountsEnabled: true, clock, legacyReader: source.readLegacy })
  const expected = await v2.context()
  const promotion = await v2.stagePromotion('accounts-v2', expected)
  await v2.activate(promotion.bookId, expected, promotion.checksum)
  const raw = await v2.exportBackup()
  const result = await decodeBackup(raw)
  assert.deepEqual(result.snapshot.archive, migration.snapshot.archive)
  assert.equal(result.compiled.totals.netWorth, 47500n)
})

test('CC12: commissioni incluse e autonome, retry senza spesa duplicata', async () => {
  const e = await fresh()
  const moved = movement('move-fee', 'transfer', { accountId: 'bank', to: 'saving', minor: '1000', feeMinor: '200', feeAccountId: 'expense' })
  const before = await e.context()
  await e.dispatch(moved, before)
  assert.equal((await e.dispatch(moved, before)).retry, true)
  const fee = movement('fee', 'fee', { accountId: 'bank', minor: '300', categoryId: 'expense' })
  await send(e, fee)
  assert.equal((await e.verify()).totals.expenses, '500')
})

test('RC09: due spese uguali, suggerimenti, storno compensativo della correzione', async () => {
  const e = await fresh()
  await send(e, expense('legit-one'))
  await send(e, expense('legit-two'))
  const { preview, confirm } = await reconcile(e, 'adjusted', { minor: '7000' })
  assert.equal(preview.evidence.candidates.length, 2)
  assert.equal((await e.query()).totals.expenses, '2000')
  await e.dispatch(confirm, preview.expected, reconciliationToken(preview.expected, confirm))
  const cmd = command('reverse-adjustment', 'reconcile.reverse', { reconciliationId: 'adjusted', date, reason: 'Evidenza aggiornata' })
  await send(e, cmd)
  await assert.rejects(send(e, { ...cmd, id: 'reverse-again' }), matchError('ALREADY_REVERSED'))
  const view = await e.accountsView()
  assert.equal(view.reconciliations[0].reversed, true)
  assert.equal(view.reconciliations[1].decision, 'reversed')
  assert.equal((await e.verify()).totals.cash, '8000')
})

test('CC13: pagamento eccedente già eseguito conserva il credito in backup/restore e nel saldo as-of', async () => {
  const e = await fresh()
  await credit(e)
  await send(e, expense('credit-purchase', { cardId: 'credit-card', minor: '1000' }))
  const excess = movement('payment', 'settlement', { contractId: 'credit', minor: '1300', date: '2026-06-02' })
  await assert.rejects(send(e, excess), matchError('EXCESS_SETTLEMENT'))
  await send(e, { ...excess, movement: { ...excess.movement, confirmExcess: true, reason: 'Pagamento già avvenuto' } })
  const before = await e.query({ through: date })
  const after = await e.query()
  assert.equal(before.totals.liabilities, '1000')
  assert.deepEqual(after.totals, { cash: '8700', assets: '9000', liabilities: '0', netWorth: '9000', expenses: '1000', income: '0' })
  const raw = await e.exportBackup()
  const preview = await e.previewRestore(raw)
  const staged = await e.stageRestore({ raw, bookId: 'excess-copy', expected: preview.expected, confirmation: preview.confirmation })
  await e.activate(staged.bookId, preview.expected, staged.checksum)
  const view = await e.accountsView()
  assert.equal(view.contracts[0].credit, '300')
  assert.equal(view.contracts[0].estimatedLimit, '100000')
  const observed = await e.previewReconciliation({ accountId: 'credit-debt', date: '2026-06-02', minor: '300',
    source: 'Estratto di prova', kind: 'statement-eod' })
  assert.equal(observed.evidence.delta, '0')
})

test('RC04: verifica quadrata e discrepanza lasciata aperta conservano i saldi', async () => {
  const e = await fresh()
  const baseline = (await e.query()).totals
  const aligned = await reconcile(e, 'matched', { minor: '10000' })
  const cmd = { ...aligned.confirm, decision: 'matched', reason: '' }
  await e.dispatch(cmd, aligned.preview.expected, reconciliationToken(aligned.preview.expected, cmd))
  const different = await reconcile(e, 'review')
  const review = { ...different.confirm, decision: 'review', reason: '' }
  await e.dispatch(review, different.preview.expected, reconciliationToken(different.preview.expected, review))
  assert.deepEqual((await e.verify()).totals, baseline)
  assert.deepEqual((await e.accountsView()).reconciliations.map(row => row.decision), ['matched', 'review'])
})
