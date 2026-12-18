// Phase 03 · M5 Spending Intelligence, P03-T1 (merchants and rules), T2/T3 (categories) — reads and writes of the app.
// Analyses come from ONE shared rule set (engine/phase03/insights.js) over the shared economic projection; the result
// is cached per book, activation generation and revision, so a render never recomputes it, and any write, restore or
// book change (a new revision or generation) invalidates it. Writes only through engine commands (data.commit).
import * as data from '../app/data.js'
import * as I from '../../../engine/phase03/insights.js'
import { matchMerchant, normalizeMerchant } from '../../../engine/phase03/metadata.js'
import { subscriptionView } from '../../../engine/phase03/radar.js'
import { readHistory } from '../history/source.js'
import { paymentHistory, readPlans, slug } from '../m34/source.js'
import { coverageFor } from '../p03/coverage.js'

let cache = null
export const invalidateAnalysis = () => { cache = null }
const nextId = prefix => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
export const commit = (command, scope) => data.commit(command, scope)

// The analytic base: history, records, lines. Keyed by book + generation + revision (Feature-First § 8).
export async function analysisBase(attempt = 0) {
  const ctx = await data.store.engine.context()
  const key = `${ctx.activeBookId}|${ctx.generation}|${ctx.revision}`
  if (cache?.key === key) return cache
  const built = await buildBase(ctx, key)
  // D87: a base read across a change of book or activation is never kept: it is read again from the active book.
  const now = await data.currentScope()
  if (![now, built.h.scope, built.plans.scope].every(x => data.sameScope(built.scope, x))) {
    if (attempt === 2) throw Object.assign(new Error('Il libro attivo è cambiato'), { code: 'BOOK_CHANGED' })
    return analysisBase(attempt + 1)
  }
  cache = built
  return cache
}
// D87: the scope of the analysis on screen; pages opened on it are bound to it.
export const baseScope = () => cache?.scope ?? data.shownScope()
async function buildBase(ctx, key) {
  const [h, plans] = [await readHistory(), await readPlans()]
  const classes = new Map(h.ledger.map(a => [a.id, a.class]))
  const categories = categoryMeta(plans.records)
  const parentOf = id => categories.get(id)?.parentId ?? undefined
  const merchantRecords = plans.records.filter(r => r.kind === 'merchant')
  const merchantName = new Map(merchantRecords.filter(r => r.state === 'active').map(r => [r.key, r.value.name]))
  // Merchant identity: a confirmed merchant (alias) first, else the exact normalised name; never a weak similarity.
  const merchantOf = m => { const k = matchMerchant(m.reason, merchantRecords); return k ? 'M:' + k : normalizeMerchant(m.reason) || null }
  const labels = new Map(h.ledger.map(a => [a.id, categories.get(a.id)?.label ?? a.label]))
  const structureOf = I.structureResolver(plans.records, parentOf, { iconOf: id => categories.get(id)?.icon, labelOf: id => labels.get(id) ?? id })
  const all = I.lines(h.movements, id => classes.get(id), { parentOf, merchantOf, structureOf })
  const subscriptions = plans.recurrences.filter(r => r.kind === 'subscription').map(r => subscriptionView(r, paymentHistory(plans, r.id)))
  const dismissed = new Set(plans.records.filter(r => r.kind === 'dismissal' && r.state === 'active').map(r => r.key))
  // The name shown for a merchant: its confirmed name, or the most recent description that produced the key.
  const display = new Map()
  for (const l of all) if (l.merchant && !l.merchant.startsWith('M:') && !display.has(l.merchant)) display.set(l.merchant, h.byId.get(l.rootId)?.reason ?? l.merchant)
  const book = await data.store.port.transaction(['books'], 'readonly', tx => tx.get('books', ctx.activeBookId))
  // D76: coverage from the person's declaration, closed periods and open differences; the first recorded economic
  // movement only marks where observed data begin (never completeness).
  const coverage = await coverageFor(I.dataStart(all), h.today)
  return { key, scope: data.scopeOf(ctx), h, plans, all, classes, categories, parentOf, structureOf, coverage, subscriptions, dismissed, merchantName, display, closedThrough: book?.meta.closed.at(-1) ?? null,
    today: h.today, isDismissed: k => dismissed.has(slug('m5:' + k)) }
}
export const merchantLabel = (base, key) => key?.startsWith('M:') ? base.merchantName.get(key.slice(2)) ?? key.slice(2) : base.display?.get(key) ?? key ?? '—'

// ---------- Categories (P03-T2/T3) ----------
export function categoryMeta(records) {
  return new Map(records.filter(r => r.kind === 'category' && r.state === 'active').map(r => [r.key, { ...r.value, version: r.version }]))
}
// D87: the list carries `scope`, the book and activation it was read from.
export async function categoryCatalog() {
  const { value: [ledger, records, audit], scope } = await data.scopedRead(({ activeBookId: id }) => data.store.port.transaction(['accounts', 'records', 'audit'], 'readonly',
    async tx => [await tx.list('accounts', [id]), await tx.list('records', [id]), await tx.list('audit', [id])]))
  const meta = categoryMeta(records)
  const created = new Map(audit.filter(r => r.command.action === 'account').map((r, i) => [r.command.account.id, i]))
  const list = ledger.filter(a => ['expense', 'income'].includes(a.class) && !['expense', 'income'].includes(a.id)).map(a => {
    const m = meta.get(a.id)
    return { id: a.id, class: a.class, label: m?.label ?? a.label, icon: m?.icon ?? null, parentId: m?.parentId ?? null, order: m?.order ?? 5000 + (created.get(a.id) ?? 0),
      archived: m?.archived ?? false, version: m?.version ?? 0, ledgerLabel: a.label }
  })
  return Object.assign(list.sort((a, b) => a.order - b.order || (a.label < b.label ? -1 : 1)), { scope })
}
export async function saveCategory(key, version, value, scope) {
  const r = await commit({ id: nextId('p03-cat'), action: 'meta.put', kind: 'category', key, expectedVersion: version, value }, scope)
  await data.fresh()
  return r
}
// A new category is a new ledger account (identifier fixed for ever) and its description record. The account opens
// in the first month that is not closed; if the description fails the category stays, top level, and can be edited.
export async function createCategory({ label, cls, icon, parentId, order }, scope) {
  const book = await data.store.port.transaction(['books'], 'readonly', tx => tx.get('books', scope.activeBookId))
  const closed = book?.meta.closed.at(-1)
  const opening = closed ? nextMonth(closed) + '-01' : '2000-01-01'
  const key = 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  await commit({ id: 'p03-newcat-' + key, action: 'account', account: { id: key, class: cls, label: label.slice(0, 40), currency: 'EUR', openingDate: opening, monetary: false } }, scope)
  await saveCategory(key, 0, { label, icon, parentId, order, archived: false }, scope)
  return key
}
const nextMonth = month => { const [y, m] = month.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}` }

// ---------- Structure (M5 § 2.7) ----------
export async function saveStructure(key, scope, value, version) {
  return commit({ id: nextId('p03-st'), action: 'meta.put', kind: 'structure', key, expectedVersion: version, value }, scope)
}
// ---------- Insight dismissals (anomalies, opportunities): persisted, never proposed again ----------
export async function dismissInsight(key, label, scope) {
  const k = slug('m5:' + key)
  return commit({ id: nextId('p03-dis'), action: 'meta.put', kind: 'dismissal', key: k, expectedVersion: 0, value: { label: label.slice(0, 80) } }, scope)
}

// ---------- Merchants and rules (P03-T1) ----------
export async function saveMerchant(key, version, value, scope) {
  return commit({ id: nextId('p03-mer'), action: 'meta.put', kind: 'merchant', key, expectedVersion: version, value }, scope)
}
export async function retire(kind, key, version, scope) {
  return commit({ id: nextId('p03-ret'), action: 'meta.retire', kind, key, expectedVersion: version }, scope)
}
export async function saveRule(key, version, value, scope) {
  return commit({ id: nextId('p03-rule'), action: 'meta.put', kind: 'rule', key, expectedVersion: version, value }, scope)
}
export { I, nextId, normalizeMerchant }
