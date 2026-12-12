// Synthetic scenarios for the permanent backup corpus. Every book here is fictional.
// The scenarios exercise each command family of dataset 1 (Phase 01) and dataset 2 (Phase 02),
// so that a future planner change can be checked against a backup of every kind already released.
import { createEngine } from '../../application/engine.js'
import { reconciliationToken } from '../../accounts/commands.js'
import { memoryStore } from '../../persistence/memory.js'
import { account, expense, fixed, freshEngine, line, post, send as sendCore } from '../../qa/fixtures.js'
import { clock, command, credit, date, instrument, movement, openAccount, seed, send } from '../../accounts/fixtures.js'

// Dataset 1: core journal with every Phase 01 event kind, a correction, a close and a reopen.
export async function coreBook() {
  const e = await freshEngine(memoryStore())
  const steps = [
    post('transfer', 'transfer', [line('cash', -1500), line('bank', 1500)]),
    expense('groceries', 420),
    post('card', 'cardPurchase', [line('expense', 900), line('credit', -900)]),
    post('card-pay', 'cardSettlement', [line('credit', 900), line('bank', -900)]),
    post('loan-pay', 'debtPayment', [line('loan', 300), line('expense', 40), line('cash', -340)]),
    post('buy', 'investmentPurchase', [line('portfolio', 2000), line('expense', 15), line('bank', -2015)]),
    post('revalue', 'valuation', [line('portfolio', 120), line('equity', -120)], { reason: 'Prezzo manuale sintetico' }),
    post('salary', 'income', [line('bank', 2500), line('income', -2500)]),
    post('coupon', 'dividend', [line('bank', 26), line('expense', 7), line('income', -33)]),
    post('sell', 'sale', [line('bank', 1100), line('portfolio', -1060), line('income', -40)]),
    post('refund-1', 'refund', [line('cash', 100), line('expense', -100)], { originalId: 'groceries' }),
    { id: 'command-fix', action: 'correct', originalId: 'transfer', reversalId: 'transfer-rev',
      replacement: { id: 'transfer-new', kind: 'transfer', date: '2026-03-01', reason: '',
        postings: [line('cash', -1400), line('bank', 1400)] }, date: '2026-03-01', reason: 'Importo errato' },
    { id: 'command-close-03', action: 'close', month: '2026-03', anomalies: [], reason: '' },
    { id: 'command-reopen-03', action: 'reopen', month: '2026-03', reason: 'Verifica sintetica' },
    { id: 'command-close-03b', action: 'close', month: '2026-03',
      anomalies: [{ severity: 'informative', detail: 'Ricevuta mancante sintetica' }], reason: 'Chiusura con nota' },
    { ...expense('april', 75), event: { ...expense('april', 75).event, date: '2026-04-02' } }
  ]
  for (const step of steps) await sendCore(e, step)
  return e
}

const purchase = (id, minor, card = 'credit-card') => movement(id, 'expense', { cardId: card, categoryId: 'expense', minor })
const pay = (id, minor, contractId = 'credit') => movement(id, 'settlement', { contractId, minor })

async function reconcile(e, id, accountId, minor, decision, extra = {}) {
  const p = await e.previewReconciliation({ accountId, date, minor, source: 'Estratto sintetico', kind: 'statement-eod' })
  const cmd = command(id, 'reconcile.record', { observation: p.observation, evidence: p.evidence, decision,
    effectiveDate: date, equityId: 'equity', reason: decision === 'adjusted' ? 'Saldo da estratto sintetico' : '', ...extra })
  return e.dispatch(cmd, p.expected, reconciliationToken(p.expected, cmd))
}

// Dataset 2: accounts and cards, including D16 and D17 paths.
export async function accountsBook() {
  const e = createEngine(memoryStore(), { accountsEnabled: true, clock })
  await seed(e)
  const steps = [
    command('edit-bank', 'account.edit', { accountId: 'bank', displayName: 'Conto principale', lastFour: '0042', institution: 'Banca Sintetica' }),
    command('terms-bank', 'account.terms', { accountId: 'bank', terms: { access: 'available', overdraftMinor: '50000', fee: '200',
      fxFeeBps: '150', cashbackBps: '50', verifiedOn: date, source: 'Foglio informativo sintetico' } }),
    movement('salary', 'income', { accountId: 'bank', categoryId: 'income', minor: '250000' }),
    movement('save', 'transfer', { accountId: 'bank', to: 'saving', minor: '40000', feeMinor: '100', feeAccountId: 'expense',
      reason: 'Bonifico rif. 123456789' }),
    movement('topup', 'transfer', { accountId: 'bank', to: 'prepaid', minor: '5000' }),
    movement('coffee', 'expense', { accountId: 'bank', categoryId: 'expense', minor: '150', reason: 'Bar sintetico' }),
    movement('bank-fee', 'fee', { accountId: 'bank', categoryId: 'expense', minor: '200' }),
    command('contract-debit', 'card.contract', { contract: { id: 'debit', label: 'Debito', type: 'debit', funding: 'bank',
      liability: null, limitMinor: null }, openingMinor: '0' }),
    command('add-debit', 'card.add', { instrument: instrument('debit-card', 'debit', 'physical') }),
    command('hold-fuel', 'hold.create', { cardId: 'debit-card', minor: '10000', expiresAt: '2026-06-09T10:00:00.000Z' }),
    movement('fuel', 'expense', { cardId: 'debit-card', holdId: 'hold-fuel', categoryId: 'expense', minor: '6340' }),
    command('release-fuel', 'hold.release', { holdId: 'hold-fuel' }),
    command('hold-hotel', 'hold.create', { cardId: 'debit-card', minor: '20000', expiresAt: '2026-06-09T10:00:00.000Z' }),
    command('contract-prepaid', 'card.open', { contract: { id: 'pre', label: 'Prepagata', type: 'prepaid', funding: 'prepaid',
      liability: null, limitMinor: null }, openingMinor: '0', instrument: instrument('pre-card', 'pre') }),
    movement('online', 'expense', { cardId: 'pre-card', categoryId: 'expense', minor: '1999' })
  ]
  for (const step of steps) await send(e, step)
  await credit(e)
  for (const step of [
    purchase('shoes', '8000'), purchase('dinner', '4500'),
    movement('shoes-refund', 'refund', { originalId: 'shoes', categoryId: 'expense', minor: '3000' }),
    pay('pay-partial', '5000'), pay('pay-rest', '4500'),
    command('replace-card', 'card.replace', { cardId: 'credit-card', instrument: { ...instrument('credit-card-2', 'credit'), lastFour: '9876' } }),
    command('freeze-card', 'card.state', { cardId: 'credit-card-2', state: 'suspended' }),
    command('unfreeze-card', 'card.state', { cardId: 'credit-card-2', state: 'active' }),
    movement('mistake', 'expense', { accountId: 'bank', categoryId: 'expense', minor: '999' }),
    command('undo-mistake', 'money.reverse', { originalId: 'mistake', date, reason: 'Registrazione doppia sintetica' }),
    openAccount('wallet', 'cash', '0'),
    command('archive-wallet', 'account.state', { accountId: 'wallet', state: 'archived' }),
    command('reactivate-wallet', 'account.state', { accountId: 'wallet', state: 'active' })
  ]) await send(e, step)
  // D16: closed card, reversed settlement, settled again.
  await send(e, command('contract-old', 'card.contract', { contract: { id: 'old', type: 'credit', label: 'Vecchia carta',
    funding: 'bank', liability: { id: 'old-debt', openingDate: date }, limitMinor: '50000' }, openingMinor: '0', equityId: 'equity' }))
  await send(e, command('add-old', 'card.add', { instrument: instrument('old-card', 'old') }))
  for (const step of [purchase('old-buy', '2000', 'old-card'), pay('old-pay', '2000', 'old'),
    command('close-old', 'card.contractState', { contractId: 'old', state: 'closed' }),
    command('reverse-old-pay', 'money.reverse', { originalId: 'old-pay', date, reason: 'Addebito respinto sintetico' }),
    pay('old-pay-again', '2000', 'old')]) await send(e, step)
  // D17: matched, then adjusted, reversed and adjusted again for the same observation.
  const bank = (await e.query()).totals
  const savingView = (await e.accountsView()).cash.find(a => a.id === 'saving')
  await reconcile(e, 'rec-saving-match', 'saving', savingView.booked, 'matched')
  await reconcile(e, 'rec-bank-adj', 'bank', '100000', 'adjusted')
  await send(e, command('rec-bank-undo', 'reconcile.reverse', { reconciliationId: 'rec-bank-adj', date, reason: 'Estratto riletto' }))
  await reconcile(e, 'rec-bank-adj-2', 'bank', '100000', 'adjusted')
  // Month close on dataset 2 goes through the core planner.
  await send(e, { id: 'close-05', action: 'close', month: '2026-05', anomalies: [], reason: '' })
  void bank
  return e
}
