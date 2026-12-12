// Chart of accounts of every book (D46): equity, the approved Signature expense and income categories, the suspense
// account of reconciliation. Configuration, not data: no account with money, no movement. Idempotent: the command ids
// are the ones the demo seed uses, so a second call returns the stored result and both paths build the same structure.
import { ensureSuspense } from '../../../engine/experimental/reconciliation2.js'
import { CATEGORIES, INCOME_CATEGORIES } from '../seed.js'

export async function ensureStructure(engine) {
  const technical = [['equity', 'equity', 'Patrimonio iniziale'],
    ...Object.entries(CATEGORIES).map(([id, label]) => [id, 'expense', label]),
    ...Object.entries(INCOME_CATEGORIES).map(([id, label]) => [id, 'income', label])]
  for (const [id, cls, label] of technical) await engine.dispatch({ id: 'setup-' + id, action: 'account',
    account: { id, class: cls, label, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }, await engine.context())
  await ensureSuspense(engine)
}

// A new, empty book for the normal build: nothing demonstrative is inserted (D46 / Unified Foundation).
export async function createEmptyBook(engine) {
  const expected = await engine.context()
  const book = await engine.stageEmpty('book-' + crypto.randomUUID(), 'Europe/Rome', expected)
  await engine.activate(book.bookId, expected, book.checksum)
  await ensureStructure(engine)
}
