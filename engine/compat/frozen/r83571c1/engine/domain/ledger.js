import { bounded, integer, requireThat, sumIntermediate, MAX_INTERMEDIATE } from './money.js'
import { civilDate, timestamp } from './calendar.js'

export const ACCOUNT_CLASSES = Object.freeze(['asset', 'liability', 'equity', 'income', 'expense'])
export const EVENT_KINDS = Object.freeze(['opening', 'transfer', 'expense', 'income', 'cardPurchase', 'cardSettlement',
  'debtPayment', 'investmentPurchase', 'refund', 'adjustment', 'valuation', 'dividend', 'sale'])
// Phase 05 core mandate (C1, C5): kinds accepted only from the Phase 05 planner (`p05`); every other caller keeps the
// legacy kinds, so a book without them replays exactly as before and an earlier build never meets them.
export const P05_EVENT_KINDS = Object.freeze(['loanDisbursement', 'assetReclassification'])
const NEEDS_REASON = new Set(['adjustment', 'valuation', 'reversal', 'assetReclassification'])

export function identifier(value) {
  requireThat(typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/.test(value), 'INVALID_ID')
  return value
}

export function record(value, fields) {
  requireThat(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => fields.includes(key)), 'INVALID_RECORD')
  return value
}

export function note(value, required = false) {
  requireThat(typeof value === 'string' && value.length <= 500 && (!required || value.trim().length > 0), 'INVALID_NOTE')
  return value
}

export function accountRecord(input) {
  record(input, ['id', 'class', 'monetary', 'currency', 'openingDate', 'label'])
  identifier(input.id)
  civilDate(input.openingDate)
  note(input.label, true)
  requireThat(ACCOUNT_CLASSES.includes(input.class) && typeof input.monetary === 'boolean' &&
    (!input.monetary || input.class === 'asset') && input.currency === 'EUR', 'INVALID_ACCOUNT')
  return { ...input }
}

// `p03` (Phase 03 planner only): the D72 kind `reclassification` exists. `p05` (Phase 05 planner only): the C1 and C5
// kinds exist. Every other caller keeps the legacy kinds.
export function eventInput(input, lookup, endDate, allowReversal = false, p03 = false, p05 = false) {
  record(input, ['id', 'kind', 'date', 'postings', 'reason', 'originalId'])
  identifier(input.id)
  civilDate(input.date)
  requireThat(input.date <= endDate, 'FUTURE_EVENT')
  requireThat(EVENT_KINDS.includes(input.kind) || (allowReversal && input.kind === 'reversal') ||
    (p03 && input.kind === 'reclassification') || (p05 && P05_EVENT_KINDS.includes(input.kind)), 'INVALID_EVENT_KIND')
  note(input.reason, NEEDS_REASON.has(input.kind) || input.kind === 'reclassification')
  if (['reversal', 'refund', 'reclassification'].includes(input.kind)) identifier(input.originalId)
  else requireThat(input.originalId === undefined, 'INVALID_ORIGINAL')
  requireThat(Array.isArray(input.postings) && input.postings.length >= 2 && input.postings.length <= 1000, 'INVALID_POSTINGS')
  const accounts = []
  const amounts = input.postings.map(posting => {
    record(posting, ['accountId', 'minor'])
    const account = lookup(identifier(posting.accountId))
    requireThat(account && account.openingDate <= input.date, 'ACCOUNT_NOT_AVAILABLE')
    accounts.push(account)
    const minor = integer(posting.minor)
    requireThat(minor !== 0n, 'ZERO_POSTING')
    return minor
  })
  requireThat(sumIntermediate(amounts) === 0n, 'UNBALANCED')
  requireThat(new Set(accounts.map(x => x.id)).size >= 2, 'INVALID_POSTINGS')
  validateShape(input.kind, accounts, amounts)
  return { ...input, postings: input.postings.map(line => ({ ...line })) }
}

function validateShape(kind, accounts, amounts) {
  const matching = (index, type, positive) => accounts[index].class === type && (amounts[index] > 0n) === positive
  const has = (type, positive) => accounts.some((_, index) => matching(index, type, positive))
  const all = predicate => accounts.every(predicate)
  const cash = (index, positive) => accounts[index].monetary && (amounts[index] > 0n) === positive
  const only = (type, positive) => all((_, i) => cash(i, false) || matching(i, type, positive))
  switch (kind) {
    case 'opening':
      requireThat(accounts.length === 2 && accounts.filter(x => x.class === 'equity').length === 1 &&
        accounts.some(x => ['asset', 'liability'].includes(x.class)), 'INVALID_OPENING')
      break
    case 'transfer': {
      requireThat(all((account, i) => account.monetary || matching(i, 'expense', true)), 'INVALID_TRANSFER')
      const netCash = new Map()
      accounts.forEach((account, i) => {
        if (account.monetary) netCash.set(account.id, (netCash.get(account.id) ?? 0n) + amounts[i])
      })
      const deltas = [...netCash.values()]
      requireThat(deltas.some(value => value > 0n) && deltas.some(value => value < 0n), 'INVALID_TRANSFER')
      break
    }
    case 'cardPurchase':
      requireThat(all((_, i) => matching(i, 'expense', true) || matching(i, 'liability', false)) &&
        has('expense', true) && has('liability', false), 'INVALID_CARD_PURCHASE')
      break
    case 'cardSettlement':
      requireThat(only('liability', true) && has('liability', true) && accounts.some((_, i) => cash(i, false)), 'INVALID_CARD_SETTLEMENT')
      break
    case 'debtPayment':
      requireThat(all((_, i) => cash(i, false) || matching(i, 'liability', true) || matching(i, 'expense', true)) &&
        (has('liability', true) || has('expense', true)) && accounts.some((_, i) => cash(i, false)), 'INVALID_DEBT_PAYMENT')
      break
    case 'investmentPurchase':
      requireThat(all((account, i) => cash(i, false) || (!account.monetary && matching(i, 'asset', true)) ||
        matching(i, 'expense', true)) && accounts.some((a, i) => !a.monetary && matching(i, 'asset', true)) &&
        accounts.some((_, i) => cash(i, false)), 'INVALID_INVESTMENT')
      break
    case 'expense':
      requireThat(has('expense', true) && only('expense', true), 'INVALID_EXPENSE')
      break
    case 'income':
      requireThat(has('income', false) && all((_, i) => cash(i, true) || matching(i, 'income', false)), 'INVALID_INCOME')
      break
    case 'refund':
      requireThat(has('expense', false) && all((_, i) => cash(i, true) || matching(i, 'liability', true) ||
        matching(i, 'expense', false)), 'INVALID_REFUND')
      break
    case 'valuation':
      requireThat(all(a => a.class === 'equity' || (a.class === 'asset' && !a.monetary)) &&
        accounts.some(a => a.class === 'equity') && accounts.some(a => a.class === 'asset'), 'INVALID_VALUATION')
      break
    case 'adjustment':
      requireThat(all(a => ['asset', 'liability', 'equity'].includes(a.class)) &&
        accounts.some(a => a.class === 'equity') && accounts.some(a => a.class !== 'equity'), 'INVALID_ADJUSTMENT')
      break
    case 'dividend':
      requireThat(has('income', false) && all((_, i) => cash(i, true) || matching(i, 'income', false) ||
        matching(i, 'expense', true)), 'INVALID_DIVIDEND')
      break
    case 'reclassification':
      // D72: between expense categories only, at least one up and one down; the sum is zero like every event.
      requireThat(all(a => a.class === 'expense') && has('expense', true) && has('expense', false), 'RECLASSIFICATION_INVALID')
      break
    case 'loanDisbursement':
      // C1: money received, debt contracted, the loan's own costs as expenses; never income. Net worth changes only by
      // the costs (cash + 990, debt − 1.000, costs + 10 → PN − 10). At least one cash line in and one liability line up.
      requireThat(all((_, i) => cash(i, true) || matching(i, 'liability', false) || matching(i, 'expense', true)) &&
        accounts.some((_, i) => cash(i, true)) && has('liability', false), 'INVALID_LOAN_DISBURSEMENT')
      break
    case 'assetReclassification':
      // C5: value moved between non-monetary assets only (a legacy aggregate split into positions): sum zero, so net
      // worth, liquidity, income and expenses are unchanged by construction.
      requireThat(all(a => a.class === 'asset' && !a.monetary) && has('asset', true) && has('asset', false), 'INVALID_ASSET_RECLASSIFICATION')
      break
    case 'sale':
      requireThat(all((a, i) => cash(i, true) || (!a.monetary && matching(i, 'asset', false)) ||
        a.class === 'equity' || matching(i, 'income', false) || matching(i, 'expense', true)) &&
        accounts.some((a, i) => !a.monetary && matching(i, 'asset', false)), 'INVALID_SALE')
      break
  }
}

export function opposite(original, id, date, reason) {
  return {
    id, kind: 'reversal', date, reason, originalId: original.id,
    postings: original.postings.map(line => ({ accountId: line.accountId, minor: String(-integer(line.minor)) }))
  }
}

export function applyPostings(balances, postings) {
  const deltas = new Map()
  for (const { accountId, minor } of postings) {
    deltas.set(accountId, bounded((deltas.get(accountId) ?? 0n) + integer(minor), MAX_INTERMEDIATE))
  }
  for (const [id, delta] of deltas) balances.set(id, bounded((balances.get(id) ?? 0n) + delta))
  return balances
}

export function replay(events, through = '9999-12-31') {
  civilDate(through)
  const balances = new Map()
  for (const event of events) if (event.date <= through) applyPostings(balances, event.postings)
  return balances
}

export function position(accounts, balances, cardLiabilities = new Set()) {
  let cash = 0n
  let assets = 0n
  let liabilities = 0n
  let expenses = 0n
  let income = 0n
  for (const account of accounts) {
    const value = balances.get(account.id) ?? 0n
    if (account.monetary) cash += value
    if (account.class === 'asset') assets += value
    if (account.class === 'liability') {
      if (value > 0n && cardLiabilities.has(account.id)) assets += value
      else liabilities -= value
    }
    if (account.class === 'expense') expenses += value
    if (account.class === 'income') income -= value
  }
  return { cash: bounded(cash, MAX_INTERMEDIATE), assets: bounded(assets, MAX_INTERMEDIATE),
    liabilities: bounded(liabilities, MAX_INTERMEDIATE), netWorth: bounded(assets - liabilities, MAX_INTERMEDIATE),
    expenses: bounded(expenses, MAX_INTERMEDIATE), income: bounded(income, MAX_INTERMEDIATE) }
}
