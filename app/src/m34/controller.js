// Phase 03 · M3 Financial Radar and M4 Smart Import — navigation (a stack of pages inside the Radar and Import tabs,
// always above the bottom navigation), state and actions. Wired by main.js in Phase 03 builds only.
import { scaled } from '../ui/scale.js'
import { SAFETY_MESSAGES } from '../security/messages.js'
import * as data from '../app/data.js'
import { invalidateHistory, italianDate } from '../history/controller.js'
import { euroToMinor } from '../history/model.js'
import { cardsFor, aggregatedDues, classifyFile, conditionsOfDue, instrumentsOfDue, decide, dueItem, dismiss, distinctDues, importCommand, learn, prepareFile, preview, profileFor, radarLiquidity, radarSummary, readPlans, runImport,
  saveProfile, saveRecurrence, suggestions as findSuggestions, paymentHistory, undoImport, subscriptionView, slug, IMPORT_LIMIT } from './source.js'
import * as V from './view.js'
import { EDITORIAL_CSS } from '../p03/editorial.js'
import { occurrences } from '../../../engine/phase03/radar.js'

let hooks
export const m34 = { days: 30, suggestions: null, suggestionsScope: null, notice: null, stack: [], imp: null, last: null }
// D87: the scope of the Radar state on screen (book and generation it was read from), for a page opened on it.
const shown = () => m34.last?.plans.scope ?? data.shownScope()
const id = prefix => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const iso = date => date.split('-').reverse().join('/')
const amountText = m => `${m / 100n},${String(m % 100n).padStart(2, '0')}`
const MESSAGES = { ...SAFETY_MESSAGES, OCCURRENCE_ALREADY_DECIDED: 'Questa scadenza è già stata decisa (registrata, associata o saltata).', OCCURRENCE_INVALID: 'Data o movimento non validi per questa scadenza.',
  OCCURRENCE_LINK_DIRECTION: 'Il movimento non è compatibile con la scadenza (direzione o tipo diversi).', OCCURRENCE_LINK_ACCOUNT: 'Il movimento non riguarda il conto o la carta della scadenza.',
  OCCURRENCE_AMOUNT_DIFFERS: 'Importo diverso dal previsto: scegli se è l’importo reale o un pagamento parziale.', OCCURRENCE_PARTIAL: 'La scadenza è pagata in parte: registra o associa il resto.',
  IMPORT_LINK_MISMATCH: 'Una riga da associare non corrisponde più al movimento registrato (importo o data): rianalizza il file.', OCCURRENCE_FUTURE_PAYMENT: 'La data del pagamento non può essere futura: una scadenza non ancora pagata resta una previsione.',
  PLAN_NOT_FOUND: 'Ricorrenza non trovata.', META_VERSION_CONFLICT: 'Il dato è cambiato nel frattempo: riapri e riprova.', META_INVALID: 'Controlla i campi della ricorrenza.',
  CATEGORY_ARCHIVED: 'La categoria è archiviata: scegline un’altra o ripristinala.',
  FUTURE_EVENT: 'Il file contiene movimenti con una data futura: salta quelle righe, perché un movimento non ancora avvenuto non si registra.',
  IMPORT_DUPLICATE_SOURCE: 'Alcune righe risultano già importate: rianalizza il file.', IMPORT_TOO_LARGE: `Al massimo ${IMPORT_LIMIT} righe per importazione: dividi il file.`,
  IMPORT_REVIEW_PENDING: 'Decidi prima le righe «Da verificare».', IMPORT_UNDO_BLOCKED: 'Annullamento non possibile: periodo chiuso o movimenti già riconciliati.',
  ORIGINAL_HAS_REFUNDS: 'Annullamento non possibile: un movimento importato ha rimborsi collegati.', IMPORT_LINK_INVALID: 'Un movimento da associare non è più disponibile: rianalizza il file.',
  IMPORT_TARGET_MISMATCH: 'Una riga non appartiene al conto scelto.', IMPORT_TRANSFER_MIRROR_INVALID: 'Il movimento corrispondente del giroconto è cambiato o non è più sostituibile: rianalizza il file.', BOOK_CHANGED: 'Il libro attivo è cambiato dopo l’apertura: nulla è stato registrato. Controlla i dati aggiornati e conferma di nuovo.', SENSITIVE_TEXT: 'Il testo sembra contenere dati sensibili.',
  STALE_CONTEXT: 'Il libro è cambiato nel frattempo: riprova.',
  SCOPE_REQUIRED: 'Riapri l’operazione e conferma di nuovo: nulla è stato registrato.',
  OCCURRENCE_CONDITIONS_CHANGED: 'La scadenza è cambiata nel frattempo (pagamenti, storni, rimborsi o ricorrenza): controlla i nuovi valori e conferma di nuovo.',
  OCCURRENCE_NOTHING_TO_SETTLE: 'Non c’è un residuo da chiudere: la scadenza è già saldata oppure non ha pagamenti associati.',
  OCCURRENCE_CONFIRMATION_REQUIRED: 'Conferma di nuovo la scadenza con i valori mostrati.', RECURRENCE_CONTRACT_REQUIRED: 'Salva di nuovo la ricorrenza.',
  BOOK_PROTECTED: 'Questo libro è protetto e si consulta in sola lettura: da Altro puoi creare un nuovo libro.' }
export const say = error => MESSAGES[error?.code] ?? error?.code ?? 'Operazione non completata'
const top = () => m34.stack.at(-1)
const AGG_PAGE = 50
const push = page => { m34.stack.push(page); scrollTo?.(0, 0) }

export function installM34(h) {
  hooks = h
  const style = document.createElement('style'); style.textContent = scaled(EDITORIAL_CSS + V.M34_CSS); document.head.append(style)
  h.app.addEventListener('input', event => {
    const field = event.target.dataset?.field, p = top()
    if (!field || !p) return
    const value = event.target.value
    if (p.name === 'occurrence') {
      if (field === 'radar-amount') p.text = value
      if (field === 'radar-date') p.dateText = value
      if (field === 'radar-postpone-date') p.postponeText = value
      validateOccurrence(p); sync(p); syncDifference(p)
    }
    if (p.name === 'form') {
      ({ 'radar-label': () => { p.value.label = value }, 'radar-amount': () => { p.text = value }, 'radar-interval': () => { p.value.schedule.interval = Number(value) || 0 },
        'radar-anchor': () => { p.anchorText = value }, 'radar-until': () => { p.untilText = value } })[field]?.()
      validateRecurrence(p); sync(p)
    }
    if (field === 'import-label' && m34.imp) m34.imp.label = value
  })
  h.app.addEventListener('change', async event => {
    if (event.target.dataset?.field !== 'import-file' || !event.target.files?.[0]) return
    const st = m34.imp
    const file = event.target.files[0]
    try {
      st.file = await prepareFile(await file.arrayBuffer())
      st.profile = profileFor(st.file, (await readPlans()).profiles)
      if (st.profile) Object.assign(st.file, { mapping: { ...st.profile.value.mapping }, decimal: st.profile.value.decimal, dateFormat: st.profile.value.dateFormat })
      st.label = file.name.replace(/\.[^.]+$/, '').slice(0, 80)
      st.step = 'target'; st.notice = null; st.targetId = null
    } catch { st.notice = 'File non leggibile come CSV.' }
    hooks.render()
  })
}
// Finding 6 (Final Differential, D77): the choice an amount needs follows the amount as it is typed. Only that block is
// redrawn (the amount field keeps focus and caret); a choice made for another amount was dropped by validateOccurrence.
function syncDifference(p) {
  const slot = hooks.app.querySelector('[data-slot="radar-difference"]')
  if (!slot || p.mode === 'link') return
  const html = V.differenceChoice(p, p.minor)
  if (slot.dataset.html !== html) { slot.innerHTML = html; slot.dataset.html = html }
}
// Typing never redraws the page (focus and caret stay): only the primary button and the error line follow.
function sync(p) {
  const b = hooks.app.querySelector('[data-action="radar-confirm"], [data-action="radar-save"]')
  if (b) b.disabled = !p.valid || p.busy
  const box = hooks.app.querySelector('.ed-error')
  if (box) box.textContent = p.error ?? ''
}
// Idle for the QA package's update script: no form or decision in progress.
export const m34Idle = () => !['occurrence', 'form'].includes(top()?.name) && !(hooks?.ui.tab === 'import' && m34.imp && !['file', 'result'].includes(m34.imp.step))
export const m34Reset = () => { m34.stack = []; m34.imp = null; m34.suggestions = null; m34.notice = null }

// ---------- Names ----------
function names() {
  const c = data.choices()
  return {
    category: x => c.categories?.[x] ?? x,
    method: r => (r.cardId ? c.methods?.[r.cardId]?.label : c.methods?.[r.accountId]?.label) ?? (r.cardId || r.accountId ? 'Conto non più attivo' : '—'),
    target: t => (t.cardId ? c.methods?.[t.cardId]?.label : c.methods?.[t.accountId]?.label) ?? 'Conto'
  }
}

// ---------- Radar state ----------
async function radarState() {
  const plans = await readPlans()
  const view = await data.store.engine.accountsView()
  const prudential = radarLiquidity(view) // D78: overdrawn accounts are a deficit already present (finding 3)
  const today = data.now().date
  const summary = radarSummary(plans, prudential, view, today, m34.days, await cardsFor(view, today, plans, m34.days))
  const subs = plans.recurrences.filter(r => r.kind === 'subscription').map(r => {
    const history = paymentHistory(plans, r.id) // D79: observed payments by payment date
    const next = occurrences(r.schedule, today, data.shiftDate(today, 400), { until: r.until, limit: 1 })[0]?.due ?? null
    return { ...subscriptionView(r, history), next: r.state === 'active' ? next : null }
  })
  const open = i => 'occurrence|' + i.recurrenceId + '|' + i.due
  const reminders = [
    ...summary.items.filter(i => i.status === 'overdue').map(i => ({ icon: 'alert', label: `Da confermare: ${i.label}`, detail: `Scaduto il ${iso(i.date)}`, action: 'm34-open', id: open(i) })),
    ...summary.items.filter(i => !i.confirmed && i.status !== 'overdue' && i.status !== 'verify' && i.status !== 'skipped' && data.shiftDate(today, 3) >= i.date)
      .map(i => ({ icon: 'bell', label: `In arrivo: ${i.label}`, detail: iso(i.date), action: 'm34-open', id: open(i) })),
    ...(summary.forecast.deficit ? [{ icon: 'alert', label: 'Deficit di liquidità previsto', detail: iso(summary.forecast.deficit.date), action: '', id: '' }] : [])]
  return { plans, summary, subs, suggestions: m34.suggestions, reminders, notice: m34.notice, today }
}
// A longer horizon for the calendar (90 days), the same rules.
async function calendarState() { const days = m34.days; m34.days = 90; try { return await radarState() } finally { m34.days = days } }

export async function drawRadar() {
  if (!m34.stack.length) m34.stack = [{ name: 'radar' }]
  const p = top()
  const st = p.name === 'calendar' ? await calendarState() : await radarState()
  m34.last = st
  const n = names()
  switch (p.name) {
    case 'calendar': return V.calendarView(st, p)
    case 'subscriptions': return V.subscriptionsView(st, p.tab)
    case 'recurrences': return V.recurrencesView(st)
    case 'recurrence': { const r = st.plans.recurrences.find(x => x.id === p.id); if (!r) { m34.stack.pop(); return drawRadar() } return V.recurrenceDetail({ ...st, error: p.error }, r, n) }
    case 'form': return V.recurrenceForm(p, n)
    case 'suggestions': return V.suggestionsView(st)
    case 'suggestion': return V.suggestionView(p.suggestion)
    case 'reminders': return V.remindersView(st)
    case 'occurrence': return V.occurrenceView(p, n)
    case 'aggregate': {
      // FC-05 (D85): the dues of an aggregated row, one page of 50 at a time, each one openable and decidable.
      const total = st.summary.items.find(i => i.aggregated && i.recurrenceId === p.id)?.aggregated ?? null
      const r = [...st.plans.recurrences, ...st.plans.retired].find(x => x.id === p.id)
      if (!r || !total) { m34.stack.pop(); return drawRadar() }
      return V.aggregateView({ total, label: r.label, retired: r.retired === true, offset: p.offset, size: AGG_PAGE, items: aggregatedDues(st.plans, p.id, st.today, p.offset, Math.min(AGG_PAGE, total.count - p.offset)) })
    }
    default: return V.radarView(st)
  }
}

export function validateOccurrence(p) {
  const minor = euroToMinor(p.text), date = italianDate(p.dateText)
  p.minor = minor; p.date = date
  // A difference chosen for another amount no longer holds: the person chooses again (finding 6).
  if (p.difference && p.mode !== 'link' && p.differenceFor !== minor) p.difference = null
  const today = data.now().date
  p.error = minor === null || minor <= 0n ? 'Scrivi un importo, per esempio 12,50.' : !p.dateText?.trim() ? 'Scrivi la data effettiva del pagamento.' : !date ? 'Data non valida: gg/mm/aaaa.'
    : date > today ? 'La data del pagamento non può essere futura: una scadenza non ancora pagata resta una previsione.'
    : p.item.due > today && !p.happened ? 'Conferma che il pagamento è già avvenuto.'
    : minor !== p.item.amount && !p.difference ? 'Importo diverso dal previsto: scegli se è l’importo reale della scadenza o un pagamento parziale.'
    : p.difference === 'partial' && minor >= p.item.amount ? 'Un pagamento parziale è inferiore all’importo ancora dovuto.' : null
  p.valid = !p.error
}
// D77: amount differing from the due (an estimated bill, a partial payment) is accepted only with an explicit choice.
const differenceOf = (p, amount) => amount === p.item.amount ? undefined : p.difference
function validateRecurrence(p) {
  const v = p.value
  const minor = euroToMinor(p.text), anchor = italianDate(p.anchorText), until = p.untilText ? italianDate(p.untilText) : null
  v.minor = minor && minor > 0n ? String(minor) : '0'
  v.schedule.anchor = anchor ?? ''
  v.until = until
  p.error = !v.label.trim() ? 'Dai un nome.' : !(minor > 0n) ? 'Importo non valido.' : !anchor ? 'Prima scadenza non valida: gg/mm/aaaa.'
    : p.untilText && !until ? 'Fine non valida.' : until && until < anchor ? 'La fine precede la prima scadenza.' : !(v.schedule.interval >= 1 && v.schedule.interval <= 366) ? 'Intervallo non valido.' : null
  p.valid = !p.error
}
const methods = () => Object.entries(data.choices().methods ?? {}).map(([key, x]) => [key, x.label ?? key])
function openForm(r, preset = null, scope = shown()) {
  const today = data.now().date
  const v = r ? structuredClone({ label: r.label, kind: r.kind, minor: r.minor, estimate: r.estimate, schedule: r.schedule, accountId: r.accountId, cardId: r.cardId,
    categoryId: r.categoryId, until: r.until, state: r.state, endedOn: r.endedOn }) : { label: '', kind: 'subscription', minor: '0', estimate: false,
    schedule: { anchor: today, frequency: 'monthly', interval: 1 }, accountId: null, cardId: null, categoryId: null, until: null, state: 'active', endedOn: null, ...preset }
  const p = { name: 'form', key: r?.id ?? null, version: r?.version ?? 0, value: v, text: amountText(BigInt(v.minor)), anchorText: iso(v.schedule.anchor),
    untilText: v.until ? iso(v.until) : '', methods: methods(), categories: [...data.choices().expenseCategories, ...data.choices().incomeCategories], busy: false, scope }
  validateRecurrence(p)
  push(p)
  return p
}
async function openOccurrence(recurrenceId, due) {
  let st = m34.last ?? await radarState()
  let item = st.summary.items.find(i => !i.aggregated && i.recurrenceId === recurrenceId && i.due === due)
  if (!item) { st = await calendarState(); item = st.summary.items.find(i => !i.aggregated && i.recurrenceId === recurrenceId && i.due === due) }
  // FC-05 (D85): a due summarized by an aggregated row is opened on its own, with the same rules.
  if (!item) item = dueItem(st.plans, recurrenceId, due, st.today)
  if (!item) return
  const r = [...st.plans.recurrences, ...st.plans.retired].find(x => x.id === recurrenceId)
  const today = data.now().date
  // Candidates to associate: movements of the same account or card, same direction, ±7 days, amount within 20 %, not
  // already bound to another due; the closest dates first (never a 1,50 € coffee for a 39 € subscription).
  const h = await import('../history/source.js').then(m => m.readHistory())
  const bound = new Set(Object.values(st.plans.decisions).flatMap(x => Object.values(x ?? {})).flatMap(d => (d?.payments ?? [d]).map(q => q?.eventId)).filter(Boolean))
  // The same rules as the engine (D77): direction and type; D86: the account or card of this due (not the plan's current
  // one when it changed later), or for an advance the one in force on the movement's date. The engine checks them again.
  const pays = m => instrumentsOfDue(st.plans, recurrenceId, due, m.date).some(i => item.sign > 0n ? m.kind === 'income' && (!i.accountId || m.money.some(a => a.id === i.accountId))
    : i.cardId ? ['expense', 'cardPurchase'].includes(m.kind) && m.cardId === i.cardId : m.kind === 'expense' && (!i.accountId || m.money.some(a => a.id === i.accountId)))
  const candidates = h.movements.filter(m => !m.reversedBy && !bound.has(m.id) && pays(m) && Math.abs(new Date(m.date) - new Date(item.date)) <= 7 * 86400000 &&
    (m.effect > 0n) === (item.sign > 0n)).map(m => ({ id: m.id, date: m.date, reason: m.reason, amount: m.effect < 0n ? -m.effect : m.effect }))
    // Similar amount (±20 %), or lower: a possible partial payment, which the person must then state (D77).
    .filter(c => c.amount <= item.amount || (c.amount - item.amount) * 5n <= item.amount)
    .sort((a, b) => { const da = a.amount > item.amount ? a.amount - item.amount : item.amount - a.amount, db = b.amount > item.amount ? b.amount - item.amount : item.amount - b.amount
      return da !== db ? (da < db ? -1 : 1) : Math.abs(new Date(a.date) - new Date(item.date)) - Math.abs(new Date(b.date) - new Date(item.date)) }).slice(0, 4)
  // F-2: the date proposed is the due date when it has passed, otherwise empty — a future due is registered only with
  // the explicit actual payment date and the confirmation that it happened. Finding 7 (D79): the rest of a due already
  // partly paid (or to verify) is a new payment, after the first: no date is proposed, the person writes the real one.
  const residue = item.status === 'partial' || item.status === 'verify'
  const p = { name: 'occurrence', item, recurrence: r, today, text: amountText(item.amount), dateText: item.due <= today && !residue ? iso(item.date > today ? today : item.date) : '',
    postponeText: '', happened: false, candidates, link: null, mode: 'view', difference: null,
    // D68: the conditions shown here bind every decision taken on this sheet. A due still owed (a partial, a reversal,
    // a refund) is regularized here; one whose payments still cover something can also be closed at that amount.
    confirmed: conditionsOfDue(st.plans, item), canSettle: item.paid > 0n && ['partial', 'verify'].includes(item.status),
    commandId: id('p03-occ'), busy: false,
    // D87: the conditions above were read from this book and activation; every decision of the sheet is bound to it.
    scope: st.plans.scope }
  validateOccurrence(p)
  push(p)
}

// D68: conditions changed under the sheet (another tab, a reversal, a refund, an edit of the plan). Nothing was written;
// the sheet opens again on the new values and waits for a new, explicit confirmation — never an automatic resend.
async function failed(p, e) {
  if (['BOOK_CHANGED', 'SCOPE_REQUIRED'].includes(e?.code)) return bookChanged(e)
  if (e?.code !== 'OCCURRENCE_CONDITIONS_CHANGED') { p.error = say(e); return }
  m34.last = null
  m34.stack.pop()
  await openOccurrence(p.recurrence.id, p.item.due)
  const q = top()
  if (q?.name === 'occurrence') q.notice = say(e)
  else m34.notice = say(e)
}

// D87: a page prepared on another book or activation is closed (nothing was written); the Radar is read again from the
// active book and the person decides again there.
function bookChanged(e) {
  m34.last = null; m34.suggestions = null; m34.suggestionsScope = null
  m34.stack = m34.stack.length ? [{ name: 'radar' }] : []
  if (m34.imp) m34.imp = { step: 'file', imports: [], importsScope: null, filter: 'all', limit: 60, selected: new Set(), from: m34.imp.from, notice: say(e) }
  m34.notice = say(e)
  invalidateHistory()
}
const fail = (target, e) => ['BOOK_CHANGED', 'SCOPE_REQUIRED'].includes(e?.code) ? bookChanged(e) : target(say(e))

export const m34Actions = {
  radar: () => { hooks.ui.tab = 'radar'; hooks.ui.sheet = null; m34.notice = null; m34.suggestions = null; m34.stack = [{ name: 'radar' }]; scrollTo?.(0, 0) },
  'radar-back': () => { hooks.ui.tab = 'home'; m34.stack = [] },
  'm34-back': () => {
    if (m34.stack.length > 1) { m34.stack.pop(); scrollTo?.(0, 0); return }
    if (hooks.ui.tab === 'import') return m34Actions['import-back']()
    hooks.ui.tab = 'home'; m34.stack = []
  },
  'm34-go': (s, el) => {
    const name = el.dataset.id
    if (name === 'calendar') push({ name, month: data.now().date.slice(0, 7), chosen: null })
    else if (name === 'subscriptions') push({ name, tab: 'active' })
    else push({ name })
  },
  'm34-open': async (s, el) => {
    const [kind, a, b] = el.dataset.id.split('|')
    if (kind === 'occurrence' && a.startsWith('p5:')) return hooks.actions?.['p5-due']?.(s, { dataset: { id: a.slice(3) } }) // Phase 05: the installment of a financing opens in Patrimonio
    if (kind === 'occurrence') return openOccurrence(a, b)
    if (kind === 'recurrence') return push({ name: 'recurrence', id: a, scope: shown() })
    if (kind === 'aggregate') return push({ name: 'aggregate', id: a, offset: 0, scope: shown() })
    if (kind === 'suggestion') return push({ name: 'suggestion', suggestion: m34.suggestions[Number(a)] })
    if (kind === 'import') return push({ name: 'import-detail', key: a })
  },
  'm34-new': (s, el) => { openForm(null, { kind: el.dataset.id === 'subscription' ? 'subscription' : 'bill' }) },
  'm34-edit': async (s, el) => { const plans = await readPlans(); const r = plans.recurrences.find(x => x.id === el.dataset.id); if (r) openForm(r, null, plans.scope) },
  'radar-horizon': (s, el) => { m34.days = Number(el.dataset.id) },
  'radar-agg-page': (s, el) => { const p = top(); p.offset = Math.max(0, p.offset + Number(el.dataset.id) * AGG_PAGE); scrollTo?.(0, 0) },
  'radar-month': (s, el) => { const p = top(); const [y, mo] = p.month.split('-').map(Number); const t = y * 12 + mo - 1 + Number(el.dataset.id); p.month = `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; p.chosen = null },
  'radar-day': (s, el) => { const p = top(); p.chosen = p.chosen === el.dataset.id ? null : el.dataset.id },
  'radar-subtab': (s, el) => { top().tab = el.dataset.id },
  'radar-analyze': async () => { const plans = await readPlans(); m34.suggestions = await findSuggestions(plans); m34.suggestionsScope = plans.scope },
  'radar-accept': () => {
    const x = top().suggestion
    // The first due date is the next one after the last observed movement: the observed ones are history, not dues.
    const p = openForm(null, { label: x.label, kind: x.kind, minor: String(x.minor), estimate: x.estimate, schedule: { ...x.schedule, anchor: x.next ?? x.schedule.anchor },
      categoryId: x.categoryId, ...(x.cardId ? { cardId: x.cardId } : { accountId: x.accountId }) }, m34.suggestionsScope)
    p.suggestion = x.key
    p.replace = true
  },
  'radar-dismiss': async () => {
    const x = top().suggestion
    try { await dismiss(x.key, x.label, m34.suggestionsScope); m34.suggestions = m34.suggestions.filter(y => y !== x); m34.stack.pop() } catch (e) { fail(t => { m34.notice = t }, e) }
  },
  'radar-dismiss-all': async () => {
    try { for (const x of m34.suggestions ?? []) await dismiss(x.key, x.label, m34.suggestionsScope); m34.suggestions = [] } catch (e) { fail(t => { m34.notice = t }, e) }
  },
  'radar-pick': (s, el) => {
    const p = top(), v = p.value, k = el.dataset.key, idv = el.dataset.id
    if (k === 'kind') v.kind = idv
    else if (k === 'frequency') { v.schedule.frequency = idv; if (!idv.startsWith('custom')) v.schedule.interval = 1 }
    else if (k === 'category') v.categoryId = v.categoryId === idv ? null : idv
    else if (k === 'method') { const m = data.choices().methods[idv]; v.accountId = m?.cardId ? null : (m?.accountId ?? idv); v.cardId = m?.cardId ?? null }
    validateRecurrence(p)
  },
  'radar-pick-estimate': (s, el) => { const p = top(); p.value.estimate = el.dataset.id === 'estimate'; validateRecurrence(p) },
  'radar-save': async () => {
    const p = top()
    validateRecurrence(p); if (!p.valid || p.busy) return
    p.busy = true
    try {
      await saveRecurrence(p.key ?? id('rec').slice(0, 40), p.version, p.value, p.scope)
      m34.notice = null
      if (m34.suggestions && p.suggestion) m34.suggestions = m34.suggestions.filter(x => x.key !== p.suggestion)
      m34.stack.pop()
      if (p.replace && top()?.name === 'suggestion') m34.stack.pop()
    } catch (e) { fail(t => { p.error = t }, e) } finally { p.busy = false }
  },
  'radar-state': async (s, el) => {
    const p = top()
    try {
      // D87: the plan is changed only in the book its page was opened on (its version is read there, or BOOK_CHANGED).
      const plans = await readPlans()
      if (!data.sameScope(plans.scope, p.scope)) throw Object.assign(new Error('Il libro attivo è cambiato'), { code: 'BOOK_CHANGED' })
      const r = plans.recurrences.find(x => x.id === p.id)
      if (!r) throw Object.assign(new Error('Ricorrenza non trovata'), { code: 'PLAN_NOT_FOUND' })
      // `represented` is the Phase 05 representation of a bound plan (read side only), never part of the plan.
      const { id: _, version, represented: __, ...value } = r
      await saveRecurrence(r.id, version, { ...value, state: el.dataset.id, endedOn: el.dataset.id === 'ended' ? data.now().date : null }, p.scope)
      p.error = null
    } catch (e) { fail(t => { p.error = t }, e) }
  },
  'radar-mode': (s, el) => { const p = top(); p.mode = el.dataset.id; p.error = null; p.difference = null }, // a choice belongs to one mode and amount
  'radar-happened': () => { const p = top(); p.happened = !p.happened; validateOccurrence(p) },
  'radar-link-pick': (s, el) => { const p = top(); p.link = p.link === el.dataset.id ? null : el.dataset.id; p.error = null },
  'radar-difference': (s, el) => { const p = top(); p.difference = p.difference === el.dataset.id ? null : el.dataset.id; p.differenceFor = p.minor; p.commandId = id('p03-occ')
    // The confirm form is validated on its own amount; in link mode the amount is the movement's (checked again by the engine).
    if (p.mode === 'link') p.error = null; else validateOccurrence(p) },
  'radar-link': async () => {
    const p = top()
    if (!p.link || p.busy) return
    p.busy = true
    try {
      const amount = p.candidates.find(c => c.id === p.link).amount
      if (amount !== p.item.amount && !p.difference) { p.error = 'Importo diverso dal previsto: scegli se è l’importo reale della scadenza o un pagamento parziale.'; return }
      const difference = differenceOf(p, amount)
      await decide(p.commandId, { recurrenceId: p.recurrence.id, due: p.item.due, decision: 'link', eventId: p.link, ...(difference ? { difference } : {}), confirmed: p.confirmed }, p.scope)
      invalidateHistory(); m34.stack.pop()
    } catch (e) { await failed(p, e) } finally { p.busy = false }
  },
  'radar-confirm': async () => {
    const p = top()
    validateOccurrence(p); if (!p.valid || p.busy) return
    const r = p.recurrence, i = p.item
    p.busy = true
    try {
      // D86: the due's own account or card (the version in force on its date), never the plan's current one.
      const pay = i.cardId ? { cardId: i.cardId } : i.accountId ? { accountId: i.accountId } : r.cardId ? { cardId: r.cardId } : { accountId: r.accountId }
      const movement = { type: i.sign > 0n ? 'income' : 'expense', date: p.date, minor: String(p.minor), ...pay, categoryId: r.categoryId, reason: r.label }
      const difference = differenceOf(p, p.minor)
      await decide(p.commandId, { recurrenceId: r.id, due: i.due, decision: 'confirm', movement, ...(difference ? { difference } : {}), confirmed: p.confirmed }, p.scope)
      invalidateHistory(); m34.stack.pop()
    } catch (e) { await failed(p, e) } finally { p.busy = false }
  },
  'radar-skip': async () => {
    const p = top()
    try { await decide(id('p03-skip'), { recurrenceId: p.recurrence.id, due: p.item.due, decision: 'skip', confirmed: p.confirmed }, p.scope); m34.stack.pop() } catch (e) { await failed(p, e) }
  },
  // Closes a due at what its payments cover now: the person's explicit choice, bound to the coverage shown.
  'radar-settle': async () => {
    const p = top()
    if (p.busy || !p.canSettle) return
    p.busy = true
    try { await decide(id('p03-settle'), { recurrenceId: p.recurrence.id, due: p.item.due, decision: 'settle', confirmed: p.confirmed }, p.scope); m34.stack.pop() }
    catch (e) { await failed(p, e) } finally { p.busy = false }
  },
  'radar-postpone': async () => {
    const p = top()
    const date = italianDate(p.postponeText)
    if (!date || date < data.now().date) { p.error = 'Scrivi una data di rinvio da oggi in poi (gg/mm/aaaa).'; return }
    try { await decide(id('p03-postpone'), { recurrenceId: p.recurrence.id, due: p.item.due, decision: 'postpone', date, confirmed: p.confirmed }, p.scope); m34.stack.pop() } catch (e) { await failed(p, e) }
  },

  // ---------- Import ----------
  import: async () => { hooks.ui.tab = 'import'; hooks.ui.sheet = null; m34.stack = []; const plans = await readPlans()
    m34.imp = { step: 'file', imports: plans.imports, importsScope: plans.scope, filter: 'all', limit: 60, selected: new Set(), from: hooks.ui.tab }; scrollTo?.(0, 0) },
  'import-back': () => {
    const st = m34.imp
    if (m34.stack.length) { m34.stack.pop(); return }
    if (st && ['target', 'map', 'preview'].includes(st.step)) { st.step = { target: 'file', map: 'target', preview: 'map' }[st.step]; st.error = null; return }
    hooks.ui.tab = 'movements'; m34.imp = null
  },
  'import-done': () => { m34.imp = null; hooks.ui.tab = 'movements' },
  'import-target': (s, el) => { m34.imp.targetId = el.dataset.id },
  'import-next': () => { m34.imp.step = 'map'; mapReady() },
  'import-map': (s, el) => { const f = m34.imp.file; if (el.dataset.id === '') delete f.mapping[el.dataset.key]; else f.mapping[el.dataset.key] = Number(el.dataset.id); mapReady() },
  'import-decimal': (s, el) => { m34.imp.file.decimal = el.dataset.id; mapReady() },
  'import-dateformat': (s, el) => { m34.imp.file.dateFormat = el.dataset.id; mapReady() },
  'import-analyze': async () => {
    const st = m34.imp
    st.busy = true
    try { await analyze(st) } catch (e) { st.error = say(e) } finally { st.busy = false }
  },
  'import-filter': (s, el) => { m34.imp.filter = el.dataset.id; m34.imp.limit = 60 },
  'import-more': () => { m34.imp.limit += 60 },
  'import-row': (s, el) => { const sel = m34.imp.selected, i = Number(el.dataset.id); if (sel.has(i)) sel.delete(i); else sel.add(i) },
  'import-decide': (s, el) => {
    const [i, d] = el.dataset.id.split(':'); const r = m34.imp.rows[Number(i)]
    if (d.startsWith('occ-')) {
      const choice = d.slice(4)
      if (choice === 'none') { delete r.occurrence } else { r.occurrence = { recurrenceId: r.candidates[0].recurrenceId, due: r.candidates[0].due, difference: choice, confirmed: conditionsOfDue(m34.imp.plans, r.candidates[0]) } }
      r.occurrenceChoice = choice; r.decision = 'create'
      m34.imp.summary = preview(m34.imp.rows); m34.imp.commandId = id('p03-import'); return
    }
    if (r.status === 'transfer' && d === 'create' && !r.transferTo) { m34.imp.notice = 'Scegli prima il movimento corrispondente sull’altro conto.'; return }
    r.decision = d; if (d === 'link' && !r.linkTo) r.linkTo = r.candidates.find(c => c.type === 'movement')?.id
    m34.imp.summary = preview(m34.imp.rows); m34.imp.commandId = id('p03-import'); m34.imp.notice = null
  },
  'import-candidate': (s, el) => {
    const [i, c] = el.dataset.id.split(':'); const r = m34.imp.rows[Number(i)]
    if (r.status === 'transfer') { r.transferFrom = c; r.transferTo = otherAccount(c, m34.imp.target); r.decision = 'create' } else { r.linkTo = c; r.decision = 'link' }
    m34.imp.summary = preview(m34.imp.rows); m34.imp.commandId = id('p03-import')
  },
  'import-bulk': (s, el) => {
    const st = m34.imp
    // A spending category only on outflows, an income category only on inflows: never a silent wrong direction.
    const income = data.choices().incomeCategories.includes(el.dataset.id)
    const fits = i => st.rows[i].minor !== null && (st.rows[i].minor > 0n) === income && st.rows[i].status !== 'transfer'
    const targets = (st.selected.size ? [...st.selected] : st.rows.map((r, i) => i).filter(i => !st.rows[i].categoryId && st.rows[i].decision === 'create')).filter(fits)
    for (const i of targets) { st.rows[i].categoryId = el.dataset.id; st.rows[i].corrected = true }
    st.notice = targets.length ? null : 'Nessuna riga adatta a questa categoria (le categorie di spesa valgono per le uscite, quelle di entrata per le entrate).'
    st.selected.clear(); st.summary = preview(st.rows); st.commandId = id('p03-import')
  },
  'import-confirm': async (s, el) => {
    const st = m34.imp
    // R1: a tap confirms the preview it was drawn with. A second tap still in flight never confirms one read again since.
    if (st.busy || (el?.dataset.id && el.dataset.id !== st.commandId)) return
    const missing = st.rows.filter(r => r.decision === 'create' && !r.categoryId && r.status !== 'transfer' && !(st.target.cardId && r.minor > 0n))
    if (missing.length) { st.error = `${missing.length} righe senza categoria: sceglila (anche per più righe insieme).`; return }
    st.busy = true
    try {
      const scope = st.scope
      const command = importCommand(st.commandId.slice(0, 60), st.file, st.target, st.rows, { label: st.label || 'Importazione', profileId: null })
      // R1: what is written is the preview the person saw. The engine accepts the batch only at the revision checked here,
      // so a movement recorded after the analysis (another tab, another connection) always leads to a new analysis.
      const result = await runImport(command, scope, context => { if (context.revision !== st.revision) throw Object.assign(new Error('Anteprima superata'), { code: 'IMPORT_PREVIEW_OBSOLETE' }) })
      await learn(st.rows, scope).catch(() => {})
      await saveProfile(st.file, st.label || 'Profilo', scope).catch(() => {})
      invalidateHistory()
      Object.assign(st, { step: 'result', result: { created: result.created, linked: result.linked } })
    } catch (e) {
      // The book changed meanwhile (any write after the preview): the file is read again against it and the
      // choices still valid are kept; the person confirms again. Nothing was written.
      if (['IMPORT_DUPLICATE_SOURCE', 'IMPORT_PREVIEW_OBSOLETE', 'STALE_CONTEXT'].includes(e?.code)) { await reanalyze(st).catch(x => fail(t => { st.error = t }, x)); return }
      fail(t => { st.error = t }, e)
    } finally { st.busy = false }
  },
  'import-undo': async (s, el) => {
    const st = m34.imp
    try {
      await undoImport(el.dataset.id, 'Importazione annullata', st.importsScope); invalidateHistory()
      const plans = await readPlans()
      st.imports = plans.imports; st.importsScope = plans.scope; st.notice = 'Importazione annullata: i movimenti creati sono stati stornati.'
    } catch (e) { fail(t => { st.notice = t }, e) }
  }
}
// The preview of the file against the book as it is now (nothing is written).
async function analyze(st, attempt = 0) {
  const read = await data.store.engine.context()
  const target = await targetOf(st.targetId)
  const plans = await readPlans()
  st.scope = plans.scope // D87: the preview, its rows and their conditions belong to this book and activation
  // Every matured due still owed (whatever its age) and the dues of the next month: one read, one item per due.
  const planned = distinctDues(radarSummary(plans, null, null, data.now().date, 31).items.filter(i => !i.aggregated && !i.confirmed))
  st.plans = plans
  const { rows } = await classifyFile(st.file, target, { planned })
  if (rows.length > IMPORT_LIMIT) { st.error = MESSAGES.IMPORT_TOO_LARGE; return }
  st.historyById = new Map((await import('../history/source.js').then(m => m.readHistory())).movements.map(m => [m.id, m]))
  for (const r of rows) if (r.status === 'manual') r.linkTo = r.candidates[0].id
  for (const r of rows) if (r.status === 'recurrence') {
    // D68: each row is bound to the conditions of its due shown in this preview.
    r.occurrence = { recurrenceId: r.candidates[0].recurrenceId, due: r.candidates[0].due, confirmed: conditionsOfDue(plans, r.candidates[0]) }
    // D77: an imported amount different from the due needs the person's choice (real amount, partial, no due).
    const paid = r.minor < 0n ? -r.minor : r.minor
    if (paid !== r.candidates[0].amount) { r.expectedAmount = r.candidates[0].amount; r.decision = 'review'; r.reasons.push(`Importo diverso dal previsto (${(Number(r.candidates[0].amount) / 100).toFixed(2).replace('.', ',')} €): scegli`) }
  }
  // A transfer with one mirror movement on another own account: recorded as a transfer (never twice as expense and
  // income). With several candidates the person chooses; until then the row stays to review.
  for (const r of rows) if (r.status === 'transfer') {
    if (r.candidates.length === 1) { r.transferFrom = r.candidates[0].id; r.transferTo = otherAccount(r.candidates[0].id, target) }
    else r.decision = 'review'
  }
  // R1: the preview belongs to one book, activation and revision; a read crossed by a write is repeated.
  const now = await data.store.engine.context()
  if (now.revision !== read.revision || !data.sameScope(data.scopeOf(now), plans.scope)) {
    if (attempt === 2) throw Object.assign(new Error('Il libro sta cambiando'), { code: 'STALE_CONTEXT' })
    return analyze(st, attempt + 1)
  }
  Object.assign(st, { revision: read.revision, rows, target, step: 'preview', summary: preview(rows), categories: [...data.choices().expenseCategories, ...data.choices().incomeCategories], commandId: id('p03-import'), error: null })
}
const sameCandidates = (a, b) => a.candidates.map(c => c.id).sort().join() === b.candidates.map(c => c.id).sort().join()
async function reanalyze(st) {
  const before = st.rows, label = st.label
  await analyze(st)
  st.rows.forEach((r, i) => {
    const old = before[i]
    if (old?.corrected) { r.categoryId = old.categoryId; r.corrected = true }
    // A choice is kept only where the person would see the same thing again: same outcome, same movements to compare with.
    if (old && old.status === r.status && sameCandidates(old, r) && !['error', 'duplicate', 'transfer', 'recurrence', 'possible-duplicate'].includes(r.status)) {
      r.decision = old.decision; if (r.decision === 'link') r.linkTo = old.linkTo }
  })
  Object.assign(st, { label, summary: preview(st.rows), notice: 'Il libro è cambiato nel frattempo: ho riletto il file. Controlla le righe da verificare e conferma di nuovo. Nulla è stato registrato.' })
}
function mapReady() {
  const f = m34.imp.file
  m34.imp.mapReady = f.mapping.date !== undefined && (f.mapping.amount !== undefined || (f.mapping.debit !== undefined && f.mapping.credit !== undefined)) && f.mapping.description !== undefined && Boolean(f.decimal) && Boolean(f.dateFormat)
}
async function targetOf(key) {
  const m = data.choices().methods?.[key]
  if (m?.cardId) {
    const view = await data.store.engine.accountsView()
    const card = view.cards.find(c => c.id === m.cardId), contract = view.contracts.find(c => c.id === card?.contractId)
    return { cardId: m.cardId, liability: contract?.liability, contractId: contract?.id }
  }
  return { accountId: m?.accountId ?? key }
}
function otherAccount(eventId, target) {
  const movement = m34.imp?.historyById?.get(eventId)
  return movement?.money.find(a => a.id !== target.accountId)?.id ?? null
}
export async function drawImport() {
  const st = m34.imp ?? (m34.imp = { step: 'file', imports: (await readPlans()).imports, filter: 'all', limit: 60, selected: new Set() })
  const n = names()
  const p = top()
  if (p?.name === 'imports') { st.imports = (await readPlans()).imports; return V.importsView(st, n) }
  if (p?.name === 'import-detail') { st.imports = (await readPlans()).imports; const r = st.imports.find(x => x.key === p.key); return r ? V.importDetail(st, r, n) : V.importsView(st, n) }
  if (st.step === 'target' && !st.targets) st.targets = Object.entries(data.choices().methods ?? {}).map(([k, v]) => [k, v.label ?? k, v.cardId ? 'accounts' : v.icon ?? 'bank'])
  if (st.step === 'file') return V.importFileView(st)
  if (st.step === 'target') return V.importTargetView(st)
  if (st.step === 'map') return V.importMapView(st)
  if (st.step === 'preview') return V.importPreviewView(st, n)
  return V.importResultView(st)
}

// Home: one row; records and claims by prefix plus the accounts view (no history read, Feature-First § 8).
export async function homeRadar() {
  try {
    const plans = await readPlans()
    const view = await data.store.engine.accountsView()
    if (!plans.recurrences.length && !view.contracts.some(c => BigInt(c.due ?? '0') > 0n)) return V.radarRow(null)
    return V.radarRow(radarSummary(plans, radarLiquidity(view), view, data.now().date, 30, await cardsFor(view, data.now().date, plans)))
  } catch { return '' }
}
export { slug }
