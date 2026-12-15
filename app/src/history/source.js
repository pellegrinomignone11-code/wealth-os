// Phase 03 · M1 — reads what the history needs from the active book, in one read-only transaction, and the operations
// it offers through the existing engine contracts (money.reverse, money.record refund). No new contract, no new store.
import * as data from '../app/data.js'
import { buildHistory } from './model.js'

// The result carries its `scope` (book and activation generation). It is returned only if the same scope was active
// before and after every read, so it never mixes two books; a change during the read is retried with the new book.
// Another tab's activation is not announced to this one: the app index (categories, methods) is rebuilt whenever the
// history meets a scope it has not read yet.
let indexed = null
export async function readHistory() {
  for (let attempt = 0; ; attempt++) {
    const scope = await data.currentScope()
    if (!data.sameScope(indexed, scope)) data.invalidate()
    await data.fresh()
    indexed = scope
    const read = await readBook(scope.activeBookId)
    if (data.sameScope(scope, await data.currentScope())) return { ...read, scope }
    indexed = null // the index and the categories were read for another book: rebuild them too
    if (attempt === 2) throw Object.assign(new Error('Il libro attivo è cambiato'), { code: 'STALE_CONTEXT' })
  }
}
async function readBook(activeBookId) {
  if (!activeBookId) return { ...buildHistory({ events: [], ledger: [] }), ledger: [], names: names([], []), today: data.now().date }
  const [events, claims, ledger] = await data.store.port.transaction(['journal', 'claims', 'accounts'], 'readonly', async tx =>
    [await tx.list('journal', [activeBookId]), await tx.list('claims', [activeBookId, 'card-event']), await tx.list('accounts', [activeBookId])])
  const view = await data.store.engine.accountsView()
  const cardEvents = new Map(claims.map(c => [c.key, c.value]))
  return { ...buildHistory({ events, cardEvents, ledger }), ledger, names: names(ledger, view), today: data.now().date }
}

// Names as Conti e Carte shows them (an account renamed there shows its new name), categories as the ledger holds them.
function names(ledger, view) {
  const accounts = new Map((view.cash ?? []).map(a => [a.id, a.profile?.displayName ?? a.label]))
  const contracts = new Map((view.contracts ?? []).map(c => [c.id, c]))
  const cards = new Map((view.cards ?? []).map(card => [card.id, (card.label || 'Carta') + (card.lastFour ? ' •• ' + card.lastFour : '')]))
  const labels = new Map(ledger.map(a => [a.id, a.label]))
  for (const c of contracts.values()) if (c.liability) accounts.set(c.liability, 'Debito ' + (c.label ?? 'carta di credito'))
  return {
    account: id => accounts.get(id) ?? labels.get(id) ?? id,
    card: id => cards.get(id) ?? id,
    category: id => data.choices().categories[id] ?? labels.get(id) ?? id,
    accountIds: [...(view.cash ?? [])].filter(a => a.class === 'asset').map(a => a.id),
    cardIds: [...cards.keys()]
  }
}

// Annulla: the engine's reversal (money.reverse), dated today, with the person's reason. The original stays.
// Both operations are recorded only in the book (scope) where they were prepared: never carried to another book.
export async function reverseMovement(movement, reason, id, scope) {
  const today = data.now().date
  return data.commit({ id, action: 'money.reverse', originalId: movement.id, date: today, reason }, scope)
}

// Rimborso: the engine's refund, linked to the original, on the original category (the expense it reduces). The engine
// enforces the refundable residue (REFUND_EXCEEDS_ORIGINAL) and the destination rules; nothing is decided here.
export async function refundMovement(movement, { minor, reason, accountId }, id, scope) {
  const today = data.now().date
  const category = movement.categories.find(c => c.minor < 0n)?.id
  return data.commit({ id, action: 'money.record', movement: { type: 'refund', date: today, minor: String(minor), originalId: movement.id,
    categoryId: category, reason, ...(accountId ? { accountId } : {}) } }, scope)
}
