// Phase 03 · M1 — reads what the history needs from the active book, in one read-only transaction, and the operations
// it offers through the existing engine contracts (money.reverse, money.record refund). No new contract, no new store.
import * as data from '../app/data.js'
import { buildHistory, CLOSED_MOVEMENT_MESSAGE } from './model.js'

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
  const [events, claims, ledger, book] = await data.store.port.transaction(['journal', 'claims', 'accounts', 'books'], 'readonly', async tx =>
    [await tx.list('journal', [activeBookId]), await tx.list('claims', [activeBookId, 'card-event']),
      await tx.list('accounts', [activeBookId]), await tx.get('books', activeBookId)])
  const view = await data.store.engine.accountsView()
  const cardEvents = new Map(claims.map(c => [c.key, c.value]))
  const history = buildHistory({ events, cardEvents, ledger })
  const lastClosed = book?.meta.closed.at(-1)
  for (const movement of history.movements) movement.closedPeriod = Boolean(lastClosed && movement.date.slice(0, 7) <= lastClosed)
  return { ...history, ledger, names: names(ledger, view), today: data.now().date }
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
// What a refund or a reversal means financially for the person who confirms it (D68): the movement's amounts,
// accounts and categories, its status, what was refunded and what is still refundable.
export const conditionsOf = m => JSON.stringify([m.status, m.refundable, m.refunded, m.reversedBy, m.moved, m.effect, m.cardId,
  m.money, m.categories, m.refunds], (key, value) => typeof value === 'bigint' ? String(value) : value)
// The check run before each write, on the state the write will apply to (data.commit): same conditions, or nothing.
const unchanged = (movement, { reversal = false } = {}) => async () => {
  const now = (await readHistory()).byId.get(movement.id)
  // Temporary M1 guard until D71. data.commit couples this read to the dispatch revision via CAS.
  if (reversal && now?.closedPeriod) throw Object.assign(new Error(CLOSED_MOVEMENT_MESSAGE), { code: 'CLOSED_ORIGINAL' })
  if (!now || conditionsOf(now) !== conditionsOf(movement))
    throw Object.assign(new Error('Le condizioni sono cambiate'), { code: 'CONDITIONS_CHANGED', movement: now ?? null })
}
// Both operations are recorded only in the book (scope) where they were prepared, never carried to another book, and
// only on the conditions the person confirmed.
export async function reverseMovement(movement, reason, id, scope) {
  const today = data.now().date
  return data.commit({ id, action: 'money.reverse', originalId: movement.id, date: today, reason }, scope, unchanged(movement, { reversal: true }))
}

// Rimborso: the engine's refund, linked to the original, on the original category (the expense it reduces). The engine
// enforces the refundable residue (REFUND_EXCEEDS_ORIGINAL) and the destination rules; nothing is decided here.
export async function refundMovement(movement, { minor, reason, accountId }, id, scope) {
  const today = data.now().date
  const category = movement.categories.find(c => c.minor < 0n)?.id
  return data.commit({ id, action: 'money.record', movement: { type: 'refund', date: today, minor: String(minor), originalId: movement.id,
    categoryId: category, reason, ...(accountId ? { accountId } : {}) } }, scope, unchanged(movement))
}
