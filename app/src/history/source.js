// Phase 03 · M1 — reads what the history needs from the active book, in one read-only transaction, and the operations
// it offers through the existing engine contracts (money.reverse, money.record refund). No new contract, no new store.
import * as data from '../app/data.js'
import { ENGINE_EXTENSION } from '../app/database.js'
import { buildHistory } from './model.js'
import { allocateRefund, explicitRefund, text } from '../../../engine/phase03/allocation.js'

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
  const p03 = ENGINE_EXTENSION !== null
  const [events, claims, ledger, book, historical, reclassified, records, reversals, refundTotals] = await data.store.port.transaction(
    ['journal', 'claims', 'accounts', 'books', ...(p03 ? ['records'] : [])], 'readonly', async tx =>
    [await tx.list('journal', [activeBookId]), await tx.list('claims', [activeBookId, 'card-event']),
      await tx.list('accounts', [activeBookId]), await tx.get('books', activeBookId),
      p03 ? await tx.list('claims', [activeBookId, 'historical-adjustment']) : [],
      p03 ? await tx.list('claims', [activeBookId, 'reclassification']) : [],
      p03 ? await tx.list('records', [activeBookId]) : [],
      await tx.list('claims', [activeBookId, 'reversal']), await tx.list('claims', [activeBookId, 'refund-total'])])
  const view = await data.store.engine.accountsView()
  const cardEvents = new Map(claims.map(c => [c.key, c.value]))
  const history = buildHistory({ events, cardEvents, ledger, records,
    historical: new Map(historical.map(c => [c.key, c.value])), reclassified: new Map(reclassified.map(c => [c.key, c.value])) })
  const lastClosed = book?.meta.closed.at(-1)
  const byKey = list => new Map(list.map(c => [c.key, c.value]))
  const claimMaps = { reversal: byKey(reversals), refunds: byKey(refundTotals), reclass: byKey(reclassified), historical: byKey(historical),
    records: new Map(records.map(r => [r.id, r.version])) }
  for (const m of history.movements) {
    m.closedPeriod = Boolean(lastClosed && m.date.slice(0, 7) <= lastClosed)
    m.fingerprint = fingerprint(m, lastClosed, { reversal: claimMaps.reversal.get(m.id), refunds: claimMaps.refunds.get(m.id),
      reclass: claimMaps.reclass.get(m.id), historical: claimMaps.historical.get(m.id), version: claimMaps.records.get('movement:' + m.id) })
    // Phase 03 operations offered on a movement (the engine re-checks every rule: these only avoid dead buttons).
    const spending = ['expense', 'cardPurchase'].includes(m.kind) && !m.reversedBy
    m.canSplit = p03 && spending && !m.closedPeriod && m.liveRefunds.length === 0 && !m.holdId && !m.effective
    m.canReclassify = p03 && spending && m.closedPeriod
    m.canAnnotate = p03 && !['reversal'].includes(m.kind)
  }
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
// The economic conditions of a movement as the engine keeps them (D68): reversal, net refunds per category, effective
// parts and their version (D72), historical tag, metadata version, closed period. A movement's own amounts, accounts
// and date never change after it is recorded, so these claims are all that can change what a confirmation means.
function fingerprint(m, lastClosed, c) {
  return JSON.stringify([Boolean(lastClosed && m.date.slice(0, 7) <= lastClosed), c.reversal ?? null, c.refunds ?? null,
    c.reclass ?? null, c.historical ?? null, c.version ?? 0])
}
// The check run before each write, on the state the write will apply to (data.commit): same conditions, or nothing.
// It reads only the claims of the movement (≈ 1–2 ms at 50.000 movements on IndexedDB, instead of the whole history,
// ≈ 2 s: Excellence Backlog EB-01 measurement); the whole history is read again only to show the new conditions.
const unchanged = movement => async () => {
  const id = (await data.store.engine.context()).activeBookId
  const p03 = ENGINE_EXTENSION !== null
  const now = await data.store.port.transaction(['claims', 'books', ...(p03 ? ['records'] : [])], 'readonly', async tx => {
    const get = type => tx.get('claims', [id, type, movement.id]).then(row => row?.value)
    const book = await tx.get('books', id)
    return fingerprint(movement, book?.meta.closed.at(-1), { reversal: await get('reversal'), refunds: await get('refund-total'),
      reclass: p03 ? await get('reclassification') : undefined, historical: p03 ? await get('historical-adjustment') : undefined,
      version: p03 ? (await tx.get('records', [id, 'movement:' + movement.id]))?.version : undefined })
  })
  if (now !== movement.fingerprint) {
    const fresh = (await readHistory()).byId.get(movement.id) ?? null
    throw Object.assign(new Error('Le condizioni sono cambiate'), { code: 'CONDITIONS_CHANGED', movement: fresh })
  }
}
const commit = (command, scope, movement) => data.commit(command, scope, unchanged(movement))

// D71: a movement of a closed period is reversed today, as an explicit historical adjustment referring to its period
// (the period of the event itself; a reclassification's reversal refers to its original and needs no acknowledgement).
export const adjustmentOf = m => m.closedPeriod && m.kind !== 'reclassification' ? { period: m.date.slice(0, 7) } : null
export async function reverseMovement(movement, reason, id, scope) {
  const today = data.now().date
  const adjustment = adjustmentOf(movement)
  return commit({ id, action: 'money.reverse', originalId: movement.id, date: today, reason, ...(adjustment ? { adjustment } : {}) }, scope, movement)
}

// C2: what the engine will allocate, computed with its own pure helpers on the parts and residuals shown (D68).
export function effectiveOf(m) {
  return m.effective ?? m.categories.filter(c => c.minor < 0n).map(c => ({ id: c.id, minor: -c.minor }))
}
export function refundPreview(m, minor, byHistory, explicit = null) {
  const refunded = new Map()
  for (const id of m.liveRefunds) for (const c of byHistory.get(id)?.categories ?? []) refunded.set(c.id, (refunded.get(c.id) ?? 0n) + c.minor)
  const list = effectiveOf(m).map(p => ({ categoryId: p.id, minor: p.minor - (refunded.get(p.id) ?? 0n) }))
  const total = list.reduce((sum, p) => sum + p.minor, 0n)
  let parts = []
  try {
    parts = (explicit ? explicitRefund(minor, list, explicit) : allocateRefund(minor, list)).filter(p => p.minor > 0n)
  } catch (error) { return { list, total, parts: [], error: error.code } }
  return { list, total, parts, confirmed: { version: m.reclassVersion ?? 0, residuals: text(list), parts: text(parts) } }
}
// Rimborso. One category and no reclassification: the engine's refund on that category (unchanged M1 path). Several
// effective parts (C2): proportional by default, explicit as the alternative, bound to the confirmed preview.
export async function refundMovement(movement, { minor, reason, accountId, explicit = null, preview = null }, id, scope) {
  const today = data.now().date
  const parts = effectiveOf(movement)
  if (ENGINE_EXTENSION !== null && (parts.length > 1 || movement.effective || explicit)) {
    return commit({ id, action: 'money.record', movement: { type: 'refund', date: today, minor: String(minor), originalId: movement.id, reason,
      ...(accountId ? { accountId } : {}), ...(explicit ? { allocation: { mode: 'explicit', parts: text(explicit) } } : {}),
      confirmed: preview.confirmed } }, scope, movement)
  }
  return commit({ id, action: 'money.record', movement: { type: 'refund', date: today, minor: String(minor), originalId: movement.id,
    categoryId: parts[0].id, reason, ...(accountId ? { accountId } : {}) } }, scope, movement)
}
// C2 / D70: a different split of the same expense (same total, date and payment), as one typed correction.
export async function splitMovement(movement, parts, reason, id, scope) {
  const source = movement.cardId ? { cardId: movement.cardId } : { accountId: movement.money.find(a => a.minor < 0n).id }
  const total = parts.reduce((sum, p) => sum + p.minor, 0n)
  return commit({ id, action: 'money.correct', originalId: movement.id, reason, movement: { type: 'expense', date: movement.date,
    minor: String(total), ...source, ...(parts.length > 1 ? { split: text(parts) } : { categoryId: parts[0].categoryId }) } }, scope, movement)
}
// D72: moves between categories of a closed-period expense, bound to the version and availability shown.
export function availableOf(m, byHistory) {
  return refundPreview(m, 1n, byHistory).list
}
export async function reclassifyMovement(movement, moves, reason, id, scope, available) {
  return commit({ id, action: 'money.reclassify', originalId: movement.id, reason, moves: moves.map(x => ({ from: x.from, to: x.to, minor: String(x.minor) })),
    confirmed: { version: movement.reclassVersion ?? 0, available: text(available) } }, scope, movement)
}
// C1: note and tags of a movement, versioned (META_VERSION_CONFLICT if changed meanwhile).
export async function saveMetadata(movement, { note, tags }, id, scope) {
  return commit({ id, action: 'meta.put', kind: 'movement', key: movement.id, expectedVersion: movement.metaVersion,
    value: { note, tags, merchantId: null } }, scope, movement)
}
