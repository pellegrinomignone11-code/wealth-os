// Phase 03 · M1 Smart Transaction History — state and actions, wired into the app by main.js in Phase 03 builds only.
// Writes only through existing engine contracts (money.reverse, refund); every other interaction is read-only.
import { scaled } from '../ui/scale.js'
import { SAFETY_MESSAGES } from '../security/messages.js'
import * as data from '../app/data.js'
import { applyFilters, EMPTY_FILTERS, euroToMinor, filterProblems, monthSummary, PROBLEM_TEXT, toCsv } from './model.js'
import { availableOf, effectiveOf, readHistory, reclassifyMovement, refundMovement, refundPreview, reverseMovement, saveMetadata, splitMovement } from './source.js'
import { bulkView, planBulk, previewBulk, applyBulk } from './bulk.js'
import { detailView, editView, filtersView, HISTORY_CSS, movementsView, refundAmount, refundState, refundView, resultsView, reverseView } from './view.js'
import { plain } from '../ui/components.js'
import { cover } from '../ui/privacy.js'
const amountText = minor => `${minor / 100n},${String(minor % 100n).padStart(2, '0')}`
const isoToItalian = iso => iso ? iso.split('-').reverse().join('/') : ''

const PAGE = 200
const fresh = () => ({ filters: { ...EMPTY_FILTERS }, month: null, selection: null, limit: PAGE, model: null, scope: null, notice: null, changes: 0 })
export const history = fresh()
let hooks = null

export function installHistory(h) {
  hooks = h // { app, ui, render, openQuick, apply, methodsFor }
  if (!document.querySelector('style[data-history]')) {
    const style = document.createElement('style'); style.dataset.history = ''; style.textContent = scaled(HISTORY_CSS); document.head.append(style)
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
    if (s?.kind === 'history-refund' && field === 'history-refund-part') { s.explicitText[event.target.dataset.id] = value; validateRefund(s); syncRefund(s); return }
    if (s?.kind === 'history-edit') { editInput(s, field, value, event.target.dataset.id); syncEdit(s); return }
    if (s?.kind === 'history-bulk' && field === 'history-bulk-tag') { s.tag = value; s.plan = null; s.ready = false; const b = h.app.querySelector('[data-action="history-bulk-apply"]'); if (b) b.disabled = true; return }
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
  box.innerHTML = cover(resultsView(h, { ...history, results: results(h) }))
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
  for (const span of hooks.app.querySelectorAll('.history-alloc')) {
    const part = s.preview?.parts?.find(p => p.categoryId === span.dataset.id)?.minor
    span.textContent = part === undefined || s.error ? '—' : plain(part)
  }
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
  // D68: same book, other conditions. The sheet shows the movement as it is now; a new confirmation is required.
  if (error.code === 'CONDITIONS_CHANGED') {
    invalidateHistory()
    if (!error.movement) { hooks.ui.sheet = null; history.notice = CONDITIONS_CHANGED; return }
    Object.assign(s, { movement: error.movement, conditions: CONDITIONS_CHANGED, commandId: commandId(s.kind === 'history-refund' ? 'p03-refund' : s.kind === 'history-edit' ? 'p03-' + s.op : 'p03-reverse') })
    if (s.kind === 'history-refund') { await model(); validateRefund(s) }
    if (s.kind === 'history-edit') validateEdit(s)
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
    status: await data.monthStatus(history.month), coverage: null }
  // D76 (Phase 03 QA build only): the month's coverage, stated like Analisi and Revisione mensile.
  if (typeof __PHASE03__ !== 'undefined' && __PHASE03__) {
    const { coverageFor } = await import('../p03/coverage.js')
    const first = h.movements.reduce((min, m) => min === null || m.date < min ? m.date : min, null)
    st.coverage = (await coverageFor(first, h.today)).month(history.month)
  }
  return movementsView(h, st)
}
export async function drawHistorySheet(s) {
  const h = await model()
  if (hooks.ui.sheet !== s) return drawHistory() // withdrawn: it belonged to the previous book
  const m = s.id ? h.byId.get(s.id) : null
  if (s.kind === 'history-movement') return detailView(m, h, (typeof __PHASE04__ !== 'undefined' && __PHASE04__ ? await (await import('../p04/controller.js')).movementPlanning(m) : '') +
    (typeof __PHASE05__ !== 'undefined' && __PHASE05__ ? await (await import('../p05/controller.js')).movementWealth(m) : ''))
  if (s.kind === 'history-refund') return refundView(m, s)
  if (s.kind === 'history-reverse') {
    return reverseView(m, s)
  }
  if (s.kind === 'history-edit') return editView(m, s, h)
  if (s.kind === 'history-bulk') return bulkView(s, h.names, [...data.choices().expenseCategories])
  if (s.kind === 'history-filters') {
    const categories = [...data.choices().expenseCategories, ...data.choices().incomeCategories]
    return (await drawHistory()) + filtersView(h, s.draft, results(h, s.draft).length, categories, s.dateText, problemsOf(s))
  }
  return ''
}

function validateRefund(s) {
  const m = s.movement
  let explicit = null
  let minor = euroToMinor(s.text)
  if (s.mode === 'explicit') {
    explicit = (s.preview?.list ?? refundPreview(m, 1n, history.model.byId).list).filter(r => s.explicitText[r.categoryId])
      .map(r => ({ categoryId: r.categoryId, minor: euroToMinor(s.explicitText[r.categoryId]) }))
    minor = explicit.some(p => p.minor === null) ? null : explicit.reduce((sum, p) => sum + p.minor, 0n)
  }
  s.minor = minor
  s.error = minor === null ? 'Scrivi un importo, per esempio 12,50.' : minor <= 0n ? 'L’importo deve essere maggiore di zero.'
    : m && minor > m.refundable ? 'Supera il residuo rimborsabile.' : null
  if (s.parts?.length > 1 && history.model) {
    s.explicit = explicit
    s.preview = refundPreview(m, minor && minor > 0n ? minor : 1n, history.model.byId, explicit)
    if (!s.error && s.preview.error) s.error = MESSAGES[s.preview.error] ?? 'Controlla gli importi per categoria.'
  }
  s.valid = !s.error && s.reason.trim().length > 0
}
// Engine refusals as the person reads them; any other code is shown as is by the app.
const MESSAGES = {
  ...SAFETY_MESSAGES,
  REFUND_EXCEEDS_RESIDUAL: 'Supera il residuo rimborsabile.', REFUND_EXCEEDS_CATEGORY: 'Supera il residuo di una categoria.',
  REFUND_CATEGORY_NOT_IN_ORIGINAL: 'Categoria non presente nel movimento.', REFUND_ALLOCATION_INVALID: 'Controlla gli importi per categoria.',
  REFUND_RESIDUALS_CHANGED: 'I residui sono cambiati: controlla la nuova ripartizione e conferma di nuovo.',
  SPLIT_INVALID: 'La ripartizione deve avere da 2 a 10 categorie e sommare al totale.', SPLIT_CORRECTION_INVALID: 'Stessa data, stesso conto o carta, stesso totale.',
  ORIGINAL_HAS_REFUNDS: 'Con rimborsi collegati la ripartizione non si cambia.', ORIGINAL_HAS_RECLASSIFICATIONS: 'Movimento già riclassificato.',
  CLOSED_ORIGINAL: 'Periodo chiuso: usa Riclassifica.', CORRECTION_REQUIRES_DOMAIN_WORKFLOW: 'Movimento legato a una verifica o a una pre-autorizzazione.',
  RECLASSIFICATION_EXCEEDS_AVAILABLE: 'Supera la parte disponibile della categoria.', RECLASSIFICATION_VERSION_CONFLICT: 'Il movimento è stato riclassificato nel frattempo: controlla e conferma di nuovo.',
  RECLASSIFICATION_CONDITIONS_CHANGED: 'La parte disponibile è cambiata: controlla e conferma di nuovo.', RECLASSIFICATION_PERIOD_OPEN: 'Periodo aperto: usa Dividi tra categorie.',
  RECLASSIFICATION_REVERSAL_BLOCKED: 'Prima annulla i rimborsi registrati dopo la riclassificazione.', ADJUSTMENT_PERIOD_CLOSED: 'Il periodo di oggi è chiuso: serve una decisione esplicita (riapertura).',
  META_VERSION_CONFLICT: 'Nota o tag cambiati nel frattempo: riapri e conferma di nuovo.', META_INVALID: 'Tag non validi (al massimo 20, ciascuno fino a 40 caratteri, senza doppioni).',
  SENSITIVE_TEXT: 'Il testo sembra contenere dati sensibili.', CARD_NOT_AVAILABLE: 'Carta chiusa: lo storno non è possibile.'
}
// ---- Phase 03 operation sheet (Dividi, Riclassifica, Nota e tag) ----
function editInput(s, field, value, id) {
  if (field === 'history-edit-amount' && s.op === 'split') s.rows.find(r => r.id === id).text = value
  else if (field === 'history-edit-amount') s.text = value
  else if (field === 'history-edit-reason') s.reason = value
  else if (field === 'history-edit-note') s.note = value
  else if (field === 'history-edit-tags') s.tags = value
  validateEdit(s)
}
const tagsOf = text => text.split(',').map(t => t.trim()).filter(Boolean)
function validateEdit(s) {
  const m = s.movement
  s.error = null
  if (s.op === 'split') {
    const total = -m.effect
    const amounts = s.rows.map(r => euroToMinor(r.text))
    const sum = amounts.reduce((a, b) => a + (b ?? 0n), 0n)
    s.rest = s.rows.length < 2 ? 'Scegli almeno due categorie.' : sum === total ? 'Ripartizione completa.' : `Da assegnare: ${plain(total - sum)}`
    s.valid = s.rows.length >= 2 && s.rows.length <= 10 && amounts.every(a => a !== null && a > 0n) && sum === total && s.reason.trim().length > 0
  } else if (s.op === 'reclassify') {
    const minor = euroToMinor(s.text)
    const available = s.available.find(a => a.categoryId === s.from)?.minor ?? 0n
    s.rest = s.from ? `Disponibile in ${s.name(s.from)}: ${plain(available)}` : 'Scegli la categoria di partenza.'
    s.valid = Boolean(s.from && s.to && minor && minor > 0n && minor <= available && s.reason.trim())
    if (minor && minor > available) s.error = MESSAGES.RECLASSIFICATION_EXCEEDS_AVAILABLE
  } else {
    const tags = tagsOf(s.tags)
    s.valid = s.note.length <= 500 && tags.length <= 20 && tags.every(t => t.length <= 40) && new Set(tags.map(t => t.toLowerCase())).size === tags.length
    if (!s.valid) s.error = MESSAGES.META_INVALID
  }
}
function syncEdit(s) {
  const button = hooks.app.querySelector('[data-action="history-edit-confirm"]')
  if (button) button.disabled = !s.valid || s.busy
  const rest = hooks.app.querySelector('.history-edit-rest'), box = hooks.app.querySelector('.history-refund-state')
  if (rest) rest.textContent = s.rest ?? ''
  if (box) box.textContent = s.error ?? s.conditions ?? ''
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

const say = error => error?.code ?? 'Operazione non completata'
const BULK_MESSAGES = { ...SAFETY_MESSAGES, STALE_CONTEXT: 'Qualcosa è cambiato dopo l’anteprima: nulla è stato registrato. Rifai l’anteprima.', INVALID_PLAN: 'Selezione troppo ampia o non valida.',
  CATEGORY_ARCHIVED: 'La categoria è archiviata.', BOOK_CHANGED: 'Il libro attivo è cambiato: nulla è stato registrato.' }
export const historyActions = {
  // P03-T4: multiple operations on the selection, with a preview and one atomic plan.
  'history-bulk': () => { if (history.selection?.size) hooks.ui.sheet = { kind: 'history-bulk', op: 'category', categoryId: null, tag: '', size: history.selection.size, plan: null, ready: false } },
  'history-bulk-close': () => { hooks.ui.sheet = null },
  'history-bulk-op': (s, el) => { Object.assign(s, { op: el.dataset.id, plan: null, ready: false, error: null }) },
  'history-bulk-cat': (s, el) => { Object.assign(s, { categoryId: el.dataset.id, plan: null, ready: false, error: null }) },
  'history-bulk-preview': async s => {
    const h = await current()
    if (!h) return
    const list = h.movements.filter(m => history.selection.has(m.id))
    s.plan = planBulk(s.op, list, h, { categoryId: s.categoryId, tag: s.tag })
    s.error = null; s.ready = false; s.preview = null
    if (!s.plan.steps.length || s.plan.tooMany) return
    try { s.preview = await previewBulk(s.plan.steps, h.scope); s.scope = h.scope; s.ready = true }
    catch (error) { s.error = BULK_MESSAGES[error.code] ?? `Anteprima non valida (${error.code ?? 'errore'}): nulla verrà registrato.` }
  },
  'history-bulk-apply': async s => {
    if (!s.ready || s.busy) return
    s.busy = true
    try {
      await applyBulk(s.preview, s.scope)
      invalidateHistory(); hooks.ui.sheet = null; history.selection = null
      history.notice = s.plan.steps.length === 1 ? 'Modifica applicata a 1 movimento.' : `Modifica applicata a ${s.plan.steps.length} movimenti in un’unica operazione.`
    } catch (error) { s.error = BULK_MESSAGES[error.code] ?? say(error); s.ready = false } finally { s.busy = false }
  },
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
    hooks.ui.sheet = { kind: 'history-refund', id: m.id, movement: m, scope: h.scope, text, reason: '', minor: m.refundable, valid: false, error: null,
      commandId: commandId('p03-refund'), parts: effectiveOf(m), mode: 'proportional', explicitText: {}, name: h.names.category }
    validateRefund(hooks.ui.sheet)
  },
  'history-refund-mode': s => { s.mode = s.mode === 'explicit' ? 'proportional' : 'explicit'; if (s.mode === 'proportional') s.explicitText = {}; validateRefund(s) },
  'history-edit': async (s, el) => {
    const h = await current()
    const m = h?.byId.get(el.dataset.id)
    if (!m) return
    const categories = data.choices().expenseCategories.map(c => c.id ?? c)
    const base = { kind: 'history-edit', op: el.dataset.op, id: m.id, movement: m, scope: h.scope, reason: '', valid: false, busy: false,
      commandId: commandId('p03-' + el.dataset.op), categories, name: h.names.category }
    if (base.op === 'split') Object.assign(base, { rows: effectiveOf(m).map(p => ({ id: p.id, text: amountText(p.minor) })) })
    if (base.op === 'reclassify') Object.assign(base, { available: availableOf(m, h.byId).filter(a => a.minor > 0n), from: null, to: null, text: '' })
    if (base.op === 'meta') Object.assign(base, { note: m.note, tags: m.tags.join(', ') })
    hooks.ui.sheet = base
    validateEdit(base)
  },
  'history-edit-pick': (s, el) => {
    const id = el.dataset.id
    if (el.dataset.key === 'category') s.rows = s.rows.some(r => r.id === id) ? s.rows.filter(r => r.id !== id) : [...s.rows, { id, text: '' }]
    else if (el.dataset.key === 'from') { s.from = id; if (s.to === id) s.to = null }
    else s.to = id
    validateEdit(s)
  },
  'history-edit-confirm': async s => {
    validateEdit(s)
    if (!s.valid || s.busy) return
    const m = s.movement
    s.busy = true; await hooks.render()
    try {
      if (s.op === 'split') await splitMovement(m, s.rows.map(r => ({ categoryId: r.id, minor: euroToMinor(r.text) })), s.reason.trim(), s.commandId, s.scope)
      if (s.op === 'reclassify') await reclassifyMovement(m, [{ from: s.from, to: s.to, minor: euroToMinor(s.text) }], s.reason.trim(), s.commandId, s.scope, s.available)
      if (s.op === 'meta') await saveMetadata(m, { note: s.note.trim(), tags: tagsOf(s.tags) }, s.commandId, s.scope)
      invalidateHistory()
      hooks.ui.sheet = { kind: 'history-movement', id: s.op === 'split' ? s.commandId + '.n' : m.id }
    } catch (error) {
      if (error.code === 'CONDITIONS_CHANGED' || error.code === 'BOOK_CHANGED') await refused(error, s)
      else { s.error = MESSAGES[error.code] ?? error.code; s.commandId = commandId('p03-' + s.op) }
    } finally { if (hooks.ui.sheet === s) s.busy = false }
  },
  'history-refund-confirm': async s => {
    validateRefund(s)
    if (!s.valid || s.busy) return
    const m = s.movement
    s.busy = true; await hooks.render()
    try {
      // A movement paid from an account goes back to that account; a card purchase follows the card's rules (engine).
      const accountId = m.cardId ? undefined : m.money.find(a => a.minor < 0n)?.id
      await refundMovement(m, { minor: s.minor, reason: s.reason.trim(), accountId, explicit: s.explicit ?? null, preview: s.preview ?? null }, s.commandId, s.scope)
      invalidateHistory()
      hooks.ui.sheet = { kind: 'history-movement', id: m.id }
    } catch (error) {
      if (MESSAGES[error.code] && error.code !== 'CONDITIONS_CHANGED') { s.error = MESSAGES[error.code]; s.valid = false; s.commandId = commandId('p03-refund'); if (error.code === 'REFUND_RESIDUALS_CHANGED') { invalidateHistory(); await model(); s.movement = history.model.byId.get(m.id) ?? m; validateRefund(s) } }
      else await refused(error, s)
    } finally { if (hooks.ui.sheet === s) s.busy = false }
  },
  'history-reverse': async (s, el) => {
    const h = await current()
    const m = h?.byId.get(el.dataset.id)
    if (m?.canReverse) hooks.ui.sheet = { kind: 'history-reverse', id: m.id, movement: m, scope: h.scope, reason: 'Registrato per errore', commandId: commandId('p03-reverse') }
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
