// Phase 03 · M1 Smart Transaction History — state and actions, wired into the app by main.js in Phase 03 builds only.
// Writes only through existing engine contracts (money.reverse, refund); every other interaction is read-only.
import * as data from '../app/data.js'
import { applyFilters, CLOSED_MOVEMENT_MESSAGE, EMPTY_FILTERS, euroToMinor, filterProblems, monthSummary, PROBLEM_TEXT, toCsv } from './model.js'
import { readHistory, refundMovement, reverseMovement } from './source.js'
import { detailView, filtersView, HISTORY_CSS, movementsView, refundAmount, refundState, refundView, resultsView, reverseView } from './view.js'
import { plain } from '../ui/components.js'
const isoToItalian = iso => iso ? iso.split('-').reverse().join('/') : ''

const PAGE = 200
const fresh = () => ({ filters: { ...EMPTY_FILTERS }, month: null, selection: null, limit: PAGE, model: null, scope: null, notice: null, changes: 0 })
export const history = fresh()
let hooks = null

export function installHistory(h) {
  hooks = h // { app, ui, render, openQuick, apply, methodsFor }
  if (!document.querySelector('style[data-history]')) {
    const style = document.createElement('style'); style.dataset.history = ''; style.textContent = HISTORY_CSS; document.head.append(style)
  }
  // Long press on a movement: selection mode (Specification § 3, interactions). The tap that ends it is swallowed.
  let timer = null, swallow = false
  h.app.addEventListener('pointerdown', event => {
    const row = event.target.closest('.history-row')
    if (!row || history.selection) return
    timer = setTimeout(() => { history.selection = new Set([row.dataset.id]); swallow = true; navigator.vibrate?.(10); h.render() }, 500)
  })
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'scroll']) h.app.addEventListener(type, () => clearTimeout(timer), true)
  h.app.addEventListener('click', event => { if (swallow) { swallow = false; event.stopImmediatePropagation(); event.preventDefault() } }, true)
  // The notice of a change of book is shown once: the next Movimenti action clears it (capture: before the action runs).
  h.app.addEventListener('click', event => { if (event.target.closest?.('[data-action^="history-"], [data-action=movements]')) history.notice = null }, true)
  h.app.addEventListener('input', event => {
    const field = event.target.dataset?.field
    if (!field?.startsWith('history-')) return
    const value = event.target.value
    const s = h.ui.sheet
    // Typing never redraws the field being typed in (the iPhone keyboard stays open): only what depends on it changes.
    if (field === 'history-query') { history.filters.query = value; history.limit = PAGE; void redrawResults(); return }
    if (s?.kind === 'history-refund' && field === 'history-refund-amount') { s.text = value; validateRefund(s); syncRefund(s); return }
    if (s?.kind === 'history-refund' && field === 'history-refund-reason') { s.reason = value; validateRefund(s); syncRefund(s); return }
    if (s?.kind === 'history-reverse' && field === 'history-reverse-reason') {
      s.reason = value; const button = h.app.querySelector('[data-action="history-reverse-confirm"]'); if (button) button.disabled = !value.trim() || s.busy || s.blocked; return
    }
    if (s?.kind === 'history-filters') {
      const key = { 'history-from': 'from', 'history-to': 'to', 'history-merchant': 'merchant', 'history-min': 'min', 'history-max': 'max' }[field]
      // Dates are typed the Italian way (gg/mm/aaaa) and kept as ISO: a date not yet complete filters nothing.
      if (key === 'from' || key === 'to') { s.dateText[key] = value; s.draft[key] = italianDate(value) ?? ''; syncDate(event.target, value) }
      else if (key) s.draft[key] = value
      if (key) void syncFilterCount(s)
    }
  })
}
async function redrawResults() {
  const box = hooks.app.querySelector('#history-results')
  if (!box) return
  const h = await model()
  box.innerHTML = resultsView(h, { ...history, results: results(h) })
}
function syncRefund(s) {
  const box = hooks.app.querySelector('.history-refund-state')
  const button = hooks.app.querySelector('[data-action="history-refund-confirm"]')
  if (button) button.disabled = !s.valid || s.busy
  if (box) box.textContent = refundState(s)
  const m = s.movement
  const amount = hooks.app.querySelector('.history-refund-amount'), after = hooks.app.querySelector('.history-refund-after')
  if (amount) amount.innerHTML = refundAmount(s.minor)
  if (after && m) after.textContent = s.minor !== null && !s.error ? plain(m.refundable - s.minor) : '—'
}
// gg/mm/aaaa → aaaa-mm-gg (a real calendar date), otherwise null.
// Pure integer check, no Date object: an impossible date (99/99/2026, 31/04, 29/02 of a common year, year 0000)
// is refused without any exception.
export function italianDate(text) {
  const match = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(text ?? '')
  if (!match) return null
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  if (year < 1 || !days || day < 1 || day > days) return null
  return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`
}
function syncDate(input, value) { input.setAttribute('aria-invalid', String(Boolean(value) && !italianDate(value))) }
// Every problem of the draft, typed dates included: a date not yet valid is not silently dropped.
const problemsOf = s => [...filterProblems(s.draft), ...(['from', 'to'].some(k => s.dateText?.[k] && !s.draft[k]) ? ['date'] : [])]
async function syncFilterCount(s) {
  const h = await model(), n = results(h, s.draft).length
  const problems = problemsOf(s)
  const button = hooks.app.querySelector('[data-action="history-filters-apply"]')
  if (button) { button.textContent = `Mostra ${n === 1 ? '1 risultato' : `${n} risultati`}`; button.disabled = problems.length > 0 }
  const state = hooks.app.querySelector('.history-filter-state')
  if (state) state.textContent = problems.map(p => PROBLEM_TEXT[p]).join(' ')
  for (const [field, keys] of [['history-min', ['min', 'amount-range']], ['history-max', ['max', 'amount-range']]]) {
    const input = hooks.app.querySelector(`[data-field="${field}"]`)
    if (input) input.setAttribute('aria-invalid', String(keys.some(k => problems.includes(k))))
  }
}

// Idle for the QA package's update script: an open selection is a choice in progress.
export const historyIdle = () => !history.selection

// Every view and operation of Movimenti belongs to one financial context: the active book and its activation generation
// (`scope`). A read that started before an invalidation is discarded, never shown. When the active book is no longer
// the one on screen (a restore or a change of book, in this tab or another), everything bound to the previous book is
// withdrawn: the open sheet with any pending refund or reversal, the selection, the filters. Nothing moves to the new book.
let epoch = 0
async function model() {
  for (;;) {
    if (history.model) {
      if (data.sameScope(history.model.scope, await data.currentScope())) return history.model
      history.model = null
    }
    const mine = epoch
    const h = await readHistory()
    if (mine !== epoch) continue
    if (history.scope && !data.sameScope(history.scope, h.scope)) bookChanged()
    history.scope = h.scope
    history.model = h
  }
}
export function invalidateHistory() { history.model = null; epoch++ }
const BOOK_CHANGED = 'Il libro attivo è cambiato: Movimenti mostra il libro attivo. Le operazioni preparate prima non sono state registrate.'
function bookChanged() {
  Object.assign(history, { filters: { ...EMPTY_FILTERS }, month: null, selection: null, limit: PAGE, notice: BOOK_CHANGED, changes: history.changes + 1 })
  if (hooks.ui.sheet?.kind?.startsWith('history-')) hooks.ui.sheet = null
}
// The book of the view the person acted on, or null when it is no longer active (the action then does nothing).
async function current() {
  const changes = history.changes
  const h = await model()
  return history.changes === changes ? h : null
}
// A write refused because the book changed: reread, which withdraws what belonged to the previous book.
const CONDITIONS_CHANGED = 'Le condizioni sono cambiate: nulla è stato registrato. Controlla i nuovi importi e conferma di nuovo.'
async function refused(error, s) {
  if (s.kind === 'history-reverse' && error.code === 'CLOSED_ORIGINAL') {
    invalidateHistory()
    Object.assign(s, { blocked: true, conditions: CLOSED_MOVEMENT_MESSAGE })
    return
  }
  // D68: same book, other conditions. The sheet shows the movement as it is now; a new confirmation is required.
  if (error.code === 'CONDITIONS_CHANGED') {
    invalidateHistory()
    if (!error.movement) { hooks.ui.sheet = null; history.notice = CONDITIONS_CHANGED; return }
    Object.assign(s, { movement: error.movement, conditions: CONDITIONS_CHANGED, commandId: commandId(s.kind === 'history-refund' ? 'p03-refund' : 'p03-reverse') })
    if (s.kind === 'history-refund') validateRefund(s)
    if (s.kind === 'history-reverse' && !error.movement.canReverse) s.blocked = true
    return
  }
  if (error.code !== 'BOOK_CHANGED') throw error
  invalidateHistory()
  await model()
  if (hooks.ui.sheet?.kind?.startsWith('history-')) bookChanged()
}

function results(h, filters = history.filters) {
  const custom = Boolean(filters.from || filters.to)
  const base = custom ? h.movements : h.movements.filter(m => m.date.startsWith(history.month))
  return applyFilters(base, filters, h.names)
}

export async function drawHistory() {
  const h = await model()
  history.month ??= h.today.slice(0, 7)
  const st = { ...history, custom: Boolean(history.filters.from || history.filters.to), results: results(h), summary: monthSummary(h.movements, history.month, h.ledger),
    status: await data.monthStatus(history.month) }
  return movementsView(h, st)
}
export async function drawHistorySheet(s) {
  const h = await model()
  if (hooks.ui.sheet !== s) return drawHistory() // withdrawn: it belonged to the previous book
  const m = s.id ? h.byId.get(s.id) : null
  if (s.kind === 'history-movement') return detailView(m, h)
  if (s.kind === 'history-refund') return refundView(m, s)
  if (s.kind === 'history-reverse') {
    if (m?.closedPeriod) Object.assign(s, { blocked: true, conditions: CLOSED_MOVEMENT_MESSAGE })
    return reverseView(m, s)
  }
  if (s.kind === 'history-filters') {
    const categories = [...data.choices().expenseCategories, ...data.choices().incomeCategories]
    return (await drawHistory()) + filtersView(h, s.draft, results(h, s.draft).length, categories, s.dateText, problemsOf(s))
  }
  return ''
}

function validateRefund(s) {
  const minor = euroToMinor(s.text)
  const m = s.movement
  s.minor = minor
  s.error = minor === null ? 'Scrivi un importo, per esempio 12,50.' : minor <= 0n ? 'L’importo deve essere maggiore di zero.'
    : m && minor > m.refundable ? 'Supera il residuo rimborsabile.' : null
  s.valid = !s.error && s.reason.trim().length > 0
}
const csvDownload = (movements, h) => {
  const blob = new Blob([toCsv(movements, h.names)], { type: 'text/csv;charset=utf-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `Wealth-OS-Movimenti-${h.today}.csv`
  document.body.append(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
const commandId = prefix => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export const historyActions = {
  movements: () => { Object.assign(history, fresh()); hooks.ui.tab = 'movements'; hooks.ui.sheet = null; requestAnimationFrame(() => scrollTo(0, 0)) },
  'history-back': () => { Object.assign(history, fresh()); hooks.ui.tab = 'home' },
  'history-open': (s, el) => {
    if (history.selection && !hooks.ui.sheet) {
      const id = el.dataset.id
      history.selection.has(id) ? history.selection.delete(id) : history.selection.add(id)
      return
    }
    hooks.ui.sheet = { kind: 'history-movement', id: el.dataset.id }
  },
  'history-back-detail': s => { hooks.ui.sheet = { kind: 'history-movement', id: s.id } },
  'history-select': () => { history.selection = history.selection ? null : new Set() },
  'history-month': (s, el) => {
    const [y, m] = history.month.split('-').map(Number)
    const d = new Date(Date.UTC(y, m - 1 + Number(el.dataset.id), 1))
    history.month = d.toISOString().slice(0, 7); history.limit = PAGE
  },
  'history-more': () => { history.limit += PAGE },
  'history-filters': () => { hooks.ui.sheet = { kind: 'history-filters', draft: structuredClone(history.filters), dateText: { from: isoToItalian(history.filters.from), to: isoToItalian(history.filters.to) } } },
  'history-filters-close': () => { hooks.ui.sheet = null },
  'history-filters-apply': s => { if (problemsOf(s).length) return; history.filters = { ...s.draft, query: history.filters.query }; history.limit = PAGE; hooks.ui.sheet = null },
  'history-filters-clear': s => { s.draft = { ...EMPTY_FILTERS }; s.dateText = { from: '', to: '' } },
  'history-toggle': (s, el) => {
    const list = s.draft[el.dataset.key], value = el.dataset.value
    s.draft[el.dataset.key] = list.includes(value) ? list.filter(v => v !== value) : [...list, value]
  },
  'history-unfilter': (s, el) => {
    const f = history.filters, key = el.dataset.key
    if (key === 'amount') Object.assign(f, { min: '', max: '' })
    else if (key === 'period') Object.assign(f, { from: '', to: '' })
    else if (key === 'merchant') f.merchant = ''
    else f[key] = f[key].filter(v => v !== el.dataset.value)
  },
  'history-reset': () => { history.filters = { ...EMPTY_FILTERS }; history.limit = PAGE },
  'history-export': async () => { const h = await current(); if (h) csvDownload(results(h), h) },
  'history-export-selected': async () => {
    const h = await current()
    if (!h || !history.selection) return
    csvDownload(h.movements.filter(m => history.selection.has(m.id)), h)
    history.selection = null
  },
  // Ripeti: Quick Entry opens with the movement's data, still a draft: nothing is recorded without the person's confirmation.
  'history-repeat': async (s, el) => {
    const h = await current()
    const m = h?.byId.get(el.dataset.id)
    if (!m) return
    const mode = m.type === 'income' ? 'income' : 'expense'
    hooks.openQuick(mode)
    const methods = hooks.methodsFor(mode).ids
    const method = [m.cardId, ...m.money.map(a => a.id)].find(id => id && methods.includes(id)) ?? hooks.ui.sheet.method
    const minor = String(m.effect < 0n ? -m.effect : m.effect)
    hooks.apply(hooks.ui.sheet, { merchant: m.reason, categoryId: m.categories[0]?.id ?? hooks.ui.sheet.categoryId, method, minor })
    hooks.ui.sheet.scope = h.scope // the draft is recorded only in this book (data.commit)
  },
  'history-refund': async (s, el) => {
    const h = await current()
    const m = h?.byId.get(el.dataset.id)
    if (!m) return
    const text = `${m.refundable / 100n},${String(m.refundable % 100n).padStart(2, '0')}`
    hooks.ui.sheet = { kind: 'history-refund', id: m.id, movement: m, scope: h.scope, text, reason: '', minor: m.refundable, valid: false, error: null, commandId: commandId('p03-refund') }
  },
  'history-refund-confirm': async s => {
    validateRefund(s)
    if (!s.valid || s.busy) return
    const m = s.movement
    s.busy = true; await hooks.render()
    try {
      // A movement paid from an account goes back to that account; a card purchase follows the card's rules (engine).
      const accountId = m.cardId ? undefined : m.money.find(a => a.minor < 0n)?.id
      await refundMovement(m, { minor: s.minor, reason: s.reason.trim(), accountId }, s.commandId, s.scope)
      invalidateHistory()
      hooks.ui.sheet = { kind: 'history-movement', id: m.id }
    } catch (error) { await refused(error, s) } finally { if (hooks.ui.sheet === s) s.busy = false }
  },
  'history-reverse': async (s, el) => {
    const h = await current()
    const m = h?.byId.get(el.dataset.id)
    if (m?.canReverse && !m.closedPeriod) hooks.ui.sheet = { kind: 'history-reverse', id: m.id, movement: m, scope: h.scope, reason: 'Registrato per errore', commandId: commandId('p03-reverse') }
  },
  'history-reverse-confirm': async s => {
    if (!s.reason.trim() || s.busy || s.blocked) return
    s.busy = true; await hooks.render()
    if (s.blocked || hooks.ui.sheet !== s) { s.busy = false; return }
    try {
      await reverseMovement(s.movement, s.reason.trim(), s.commandId, s.scope)
      invalidateHistory()
      hooks.ui.sheet = { kind: 'history-movement', id: s.id }
    } catch (error) { await refused(error, s) } finally { if (hooks.ui.sheet === s) s.busy = false }
  }
}
