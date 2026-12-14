// Unified Foundation (UF2) on the integrated modules, in Node: one engine, one book. memoryStore stands for IndexedDB.
// - Quick Entry's methods and categories are the book's (Conti e Carte's cards and accounts, the ledger's categories);
// - D49: suggestions learn from every expense and income of the book, whatever screen recorded it; transfers,
//   reversed movements, refunds and settlements never enter; one row per command, no double counting;
// - D50: a hold is shown by its card (and amount and expiry), not by a merchant kept in interface preferences.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { memoryStore } from '../engine/persistence/memory.js'

globalThis.__QA_BUILD__ = true // the synthetic demo book
const data = await import('./src/app/data.js')

test('UF2: metodi e categorie dal libro, regola D49, preautorizzazioni D50', async () => {
  await data.boot(() => {}, { open: async () => memoryStore() })
  const book = data.choices()
  assert.deepEqual(book.expense, ['debit-card', 'credit-card', 'cash', 'bank'], 'cards first, then cash, then current accounts')
  assert.deepEqual(book.expense.map(id => book.methods[id].label), ['Debito •• 4821', 'Credito •• 7710', 'Contanti', 'Conto principale'])
  assert.equal(book.methods['debit-card'].detail, 'Conto principale', 'a debit card is drawn on its account')
  assert.deepEqual(book.income.slice(0, 2), ['bank', 'cash'])
  assert.ok(!book.income.some(id => book.methods[id].cardId), 'income only on accounts')
  assert.deepEqual(book.expenseCategories.slice(0, 3), ['groceries', 'bar', 'restaurants'], 'categories in the order the book created them')
  assert.deepEqual(book.incomeCategories, ['salary', 'refund', 'sale', 'other-income'])

  // D49: the demo salary was recorded outside Quick Entry; it is a suggestion now. Transfers never are.
  const merchants = kind => data.quickContext(kind).suggestions.map(s => s.merchant)
  assert.ok(merchants('income').includes('Stipendio Studio Rossi'))
  for (const kind of ['expense', 'income']) for (const transfer of ['Prelievo', 'Accantonamento mensile']) assert.ok(!merchants(kind).includes(transfer))

  // An expense recorded in Conti e Carte (Phase 02 editor, its own command id) is learned like a Quick Entry one.
  const engine = data.store.engine
  const t = data.quickContext().t
  const send = async command => engine.dispatch(command, await engine.context())
  for (const n of [1, 2]) await send({ id: 'conti-libri-' + n, action: 'money.record', movement: { type: 'expense', date: t.date, cardId: 'debit-card',
    categoryId: 'leisure', minor: '1800', reason: 'Libreria Centrale' } })
  await data.fresh()
  assert.equal(data.store.index.filter(i => i.merchant === 'Libreria Centrale').length, 2, 'one row per command')
  assert.ok(merchants('expense').includes('Libreria Centrale'))
  // Reversed (cancelled) movements leave the suggestions; a refund is not an expense.
  for (const n of [1, 2]) await send({ id: 'undo-libri-' + n, action: 'money.reverse', originalId: 'conti-libri-' + n, date: t.date, reason: 'Annullata' })
  const original = data.store.index.find(i => i.kind === 'expense' && !i.reversed && BigInt(i.minor) >= 500n)
  await send({ id: 'refund-test', action: 'money.record', movement: { type: 'refund', minor: '500', date: t.date, originalId: original.id,
    accountId: 'bank', categoryId: original.categoryId, reason: 'Rimborso Libreria' } })
  await data.fresh()
  assert.ok(!merchants('expense').includes('Libreria Centrale'))
  assert.ok(!data.store.index.some(i => i.merchant === 'Rimborso Libreria'))
  assert.equal(new Set(data.store.index.map(i => i.id)).size, data.store.index.length, 'no double counting')

  // Quick Entry records on the book's method and is seen at once by Conti (the engine's own view).
  const before = (await engine.accountsView()).cash.find(a => a.id === 'bank').booked
  await data.recordMovement({ kind: 'expense', id: 'qe-uf2', merchant: 'Forno Test', minor: '250', categoryId: 'groceries', method: 'bank', date: t.date, openedAt: 0 })
  assert.equal(BigInt((await engine.accountsView()).cash.find(a => a.id === 'bank').booked), BigInt(before) - 250n)
  await assert.rejects(data.recordMovement({ kind: 'expense', id: 'qe-none', merchant: 'X', minor: '1', categoryId: 'groceries', method: 'no-such', date: t.date, openedAt: 0 }),
    { code: 'METHOD_NOT_AVAILABLE' })

  // D50: holds by card; no merchant label in interface preferences.
  assert.equal(data.holdLabel('hold-fuel'), 'Debito •• 4821')
  assert.equal(data.holdLabel('hold-hotel'), 'Debito •• 4821')
})

// D52: Commissioni. Every book has the category (books that predate D52 receive it when opened). A transfer fee is
// one real expense on it; the transfer is never consumption; nothing is counted twice and nothing becomes a suggestion.
test('D52: commissione del trasferimento come spesa effettiva, una sola volta, trasferimento non consumo', async () => {
  const book = data.choices()
  assert.ok(book.expenseCategories.includes('fees'), 'the demo book (pre-D52) received Commissioni on opening')
  assert.equal(book.categories.fees, 'Commissioni')
  const engine = data.store.engine
  const t = data.quickContext().t
  const balance = async id => BigInt((await engine.accountsView()).cash.find(a => a.id === id).booked)
  const home = async () => data.homeData()
  const [bank0, savings0, h0] = [await balance('bank'), await balance('savings'), await home()]
  const suggestions0 = data.store.index.length
  // The command exactly as the Conti e Carte transfer editor builds it.
  await engine.dispatch({ id: 'conti-transfer-fee', action: 'money.record', movement: { type: 'transfer', date: t.date, minor: '10000',
    reason: 'Giroconto', accountId: 'bank', to: 'savings', feeMinor: '150', feeAccountId: 'fees' } }, await engine.context())
  await data.fresh()
  const h1 = await home()
  assert.equal(await balance('bank'), bank0 - 10150n, 'the account pays amount and fee')
  assert.equal(await balance('savings'), savings0 + 10000n, 'the destination receives the amount only')
  assert.equal(BigInt(h1.month.expenses) - BigInt(h0.month.expenses), 150n, 'month expenses: the fee only, once')
  assert.equal(h1.month.income, h0.month.income)
  assert.equal(BigInt(h1.netWorth.value) - BigInt(h0.netWorth.value), -150n, 'net worth moves by the fee only')
  assert.equal(data.store.index.length, suggestions0, 'neither transfer nor fee becomes a Quick Entry suggestion')
  // Idempotent: a second opening adds nothing.
  const bookId = (await engine.context()).activeBookId
  const accounts = await data.store.port.transaction(['accounts'], 'readonly', tx => tx.list('accounts', [bookId]))
  assert.equal(accounts.filter(a => a.id === 'fees').length, 1)
})

// D53: Quick Entry shows the account's own name. Long names stay on one line in the methods row (ellipsis in CSS, the
// full name in the picker and in the accessible label); the view layer gives the name unchanged.
test('D53: nome effettivo del conto in Quick Entry', async () => {
  const book = data.choices()
  assert.equal(book.methods.bank.label, 'Conto principale')
  assert.equal(book.methods.cash.label, 'Contanti')
})
