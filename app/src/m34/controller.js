// Phase 03 · M3 Financial Radar and M4 Smart Import — state and actions, wired by main.js in Phase 03 builds only.
import * as data from '../app/data.js'
import { invalidateHistory } from '../history/controller.js'
import { italianDate } from '../history/controller.js'
import { euroToMinor } from '../history/model.js'
import { classifyFile, decide, dismiss, importCommand, learn, prepareFile, preview, profileFor, radarSummary, readPlans, runImport,
  saveProfile, saveRecurrence, suggestions as findSuggestions, undoImport, subscriptionView, IMPORT_LIMIT } from './source.js'
import { importView, M34_CSS, occurrenceView, radarView, recurrenceView } from './view.js'
import { liquidityBreakdown } from '../../../engine/experimental/card-matching.js'
import { occurrences } from '../../../engine/phase03/radar.js'

let hooks
export const m34 = { days: 30, suggestions: null, notice: null, imp: null }
const id = prefix => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const iso = date => date.split('-').reverse().join('/')
const amountText = m => `${m / 100n},${String(m % 100n).padStart(2, '0')}`
const MESSAGES = { OCCURRENCE_ALREADY_DECIDED: 'Questa scadenza è già stata decisa (registrata, associata o saltata).', OCCURRENCE_INVALID: 'Data o movimento non validi per questa scadenza.',
  PLAN_NOT_FOUND: 'Ricorrenza non trovata.', META_VERSION_CONFLICT: 'La ricorrenza è cambiata nel frattempo: riapri e riprova.', META_INVALID: 'Controlla i campi della ricorrenza.',
  IMPORT_DUPLICATE_SOURCE: 'Alcune righe risultano già importate: rianalizza il file.', IMPORT_TOO_LARGE: `Al massimo ${IMPORT_LIMIT} righe per importazione: dividi il file.`,
  IMPORT_REVIEW_PENDING: 'Decidi prima le righe «Da verificare».', IMPORT_UNDO_BLOCKED: 'Annullamento non possibile: periodo chiuso o movimenti già riconciliati.',
  ORIGINAL_HAS_REFUNDS: 'Annullamento non possibile: un movimento importato ha rimborsi collegati.', IMPORT_LINK_INVALID: 'Un movimento da associare non è più disponibile: rianalizza il file.',
  IMPORT_TARGET_MISMATCH: 'Una riga non appartiene al conto scelto.', BOOK_CHANGED: 'Il libro attivo è cambiato: nulla è stato registrato.', SENSITIVE_TEXT: 'Il testo sembra contenere dati sensibili.' }
const say = error => MESSAGES[error.code] ?? error.code ?? 'Operazione non completata'

export function installM34(h) {
  hooks = h
  const style = document.createElement('style'); style.textContent = M34_CSS; document.head.append(style)
  h.app.addEventListener('input', event => {
    const field = event.target.dataset?.field, s = hooks.ui.sheet
    if (!field) return
    const value = event.target.value
    if (s?.kind === 'radar-occurrence') { if (field === 'radar-amount') s.text = value; if (field === 'radar-date') s.dateText = value; validateOccurrence(s); sync(s) }
    if (s?.kind === 'radar-recurrence') { ({ 'radar-label': () => { s.value.label = value }, 'radar-amount': () => { s.text = value }, 'radar-interval': () => { s.value.schedule.interval = Number(value) || 0 },
      'radar-anchor': () => { s.anchorText = value }, 'radar-until': () => { s.untilText = value } })[field]?.(); validateRecurrence(s); sync(s) }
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
      st.step = 'target'; st.notice = null
    } catch { st.notice = 'File non leggibile come CSV.' }
    hooks.render()
  })
}
function sync(s) {
  const b = hooks.app.querySelector('[data-action="radar-confirm"], [data-action="radar-save"]')
  if (b) b.disabled = !s.valid || s.busy
  const box = hooks.app.querySelector('.history-refund-state')
  if (box) box.textContent = s.error ?? ''
}
export const m34Idle = () => !hooks?.ui.sheet?.kind?.startsWith('radar-') && !(hooks?.ui.tab === 'import' && m34.imp?.step !== 'file')

// ---------- Radar ----------
async function radarState() {
  const plans = await readPlans()
  const view = await data.store.engine.accountsView()
  const prudential = liquidityBreakdown(view).availablePrudential
  const today = data.now().date
  const summary = radarSummary(plans, prudential, view, today, m34.days)
  const subs = plans.recurrences.filter(r => r.kind === 'subscription').map(r => {
    const history = Object.entries(plans.decisions[r.id] ?? {}).filter(([, d]) => d?.minor).sort(([a], [b]) => a < b ? -1 : 1).map(([date, d]) => ({ date, minor: d.minor }))
    const next = occurrences(r.schedule, today, data.shiftDate(today, 400), { until: r.until, limit: 1 })[0]?.due ?? null
    return { ...subscriptionView(r, history), next: r.state === 'active' ? next : null }
  })
  const reminders = [
    ...summary.items.filter(i => i.status === 'overdue').map(i => ({ label: `Da confermare: ${i.label}`, detail: `Scaduto il ${iso(i.date)}`, action: 'radar-occurrence', id: i.recurrenceId + '|' + i.due })),
    ...summary.items.filter(i => !i.confirmed && i.status !== 'overdue' && i.status !== 'verify' && data.shiftDate(today, 3) >= i.date).map(i => ({ label: `In arrivo: ${i.label}`, detail: iso(i.date), action: 'radar-occurrence', id: i.recurrenceId + '|' + i.due })),
    ...(summary.forecast.deficit ? [{ label: 'Deficit di liquidità previsto', detail: `${iso(summary.forecast.deficit.date)}`, action: '', id: '' }] : [])]
  return { plans, summary, subs, suggestions: m34.suggestions, reminders, notice: m34.notice, today }
}
export async function drawRadar() { const st = await radarState(); m34.last = st; return radarView(st) }
export async function drawM34Sheet(s) {
  const names = { category: x => data.choices().categories?.[x] ?? x }
  if (s.kind === 'radar-occurrence') return occurrenceView(s, names)
  if (s.kind === 'radar-recurrence') return recurrenceView(s, names)
  return ''
}
export function validateOccurrence(s) {
  const minor = euroToMinor(s.text), date = italianDate(s.dateText)
  s.minor = minor; s.date = date
  s.error = minor === null || minor <= 0n ? 'Scrivi un importo, per esempio 12,50.' : !date ? 'Data non valida: gg/mm/aaaa.' : date > data.now().date ? 'La data del movimento non può essere futura: usa Rinvia.' : null
  s.valid = s.link ? true : !s.error
}
function validateRecurrence(s) {
  const v = s.value
  const minor = euroToMinor(s.text), anchor = italianDate(s.anchorText), until = s.untilText ? italianDate(s.untilText) : null
  v.minor = minor && minor > 0n ? String(minor) : '0'
  v.schedule.anchor = anchor ?? ''
  v.until = until
  s.error = !v.label.trim() ? 'Dai un nome.' : !(minor > 0n) ? 'Importo non valido.' : !anchor ? 'Prima scadenza non valida: gg/mm/aaaa.'
    : s.untilText && !until ? 'Fine non valida.' : until && until < anchor ? 'La fine precede la prima scadenza.' : !(v.schedule.interval >= 1 && v.schedule.interval <= 366) ? 'Intervallo non valido.' : null
  s.valid = !s.error
}
function methods() {
  const m = data.choices().methods ?? {}
  return Object.entries(m).map(([key, x]) => [key, x.label ?? key])
}
function openRecurrence(r, preset = null) {
  const today = data.now().date
  const v = r ? structuredClone({ label: r.label, kind: r.kind, minor: r.minor, estimate: r.estimate, schedule: r.schedule, accountId: r.accountId, cardId: r.cardId,
    categoryId: r.categoryId, until: r.until, state: r.state, endedOn: r.endedOn }) : { label: '', kind: 'subscription', minor: '0', estimate: false,
    schedule: { anchor: today, frequency: 'monthly', interval: 1 }, accountId: null, cardId: null, categoryId: null, until: null, state: 'active', endedOn: null, ...preset }
  const s = { kind: 'radar-recurrence', key: r?.id ?? null, version: r?.version ?? 0, value: v, text: amountText(BigInt(v.minor)), anchorText: iso(v.schedule.anchor),
    untilText: v.until ? iso(v.until) : '', methods: methods(), categories: [...data.choices().expenseCategories, ...data.choices().incomeCategories], scope: null, busy: false }
  validateRecurrence(s)
  hooks.ui.sheet = s
}
export const m34Actions = {
  radar: async () => { hooks.ui.tab = 'radar'; hooks.ui.sheet = null; m34.notice = null; m34.suggestions = null; scrollTo?.(0, 0) },
  'radar-back': () => { hooks.ui.tab = 'home' },
  'radar-close': () => { hooks.ui.sheet = null },
  'radar-horizon': (s, el) => { m34.days = Number(el.dataset.id) },
  'radar-new': () => openRecurrence(null),
  'radar-edit': async (s, el) => { const r = (await readPlans()).recurrences.find(x => x.id === el.dataset.id); if (r) openRecurrence(r) },
  'radar-analyze': async () => { m34.suggestions = await findSuggestions(await readPlans()) },
  'radar-accept': (s, el) => {
    const x = m34.suggestions[Number(el.dataset.id)]
    // The first due date is the next one after the last observed movement: the observed ones are history, not dues.
    openRecurrence(null, { label: x.label, kind: x.kind, minor: String(x.minor), estimate: x.estimate, schedule: { ...x.schedule, anchor: x.next ?? x.schedule.anchor }, categoryId: x.categoryId,
      ...(x.cardId ? { cardId: x.cardId } : { accountId: x.accountId }) })
    hooks.ui.sheet.suggestion = x.key
  },
  'radar-dismiss': async (s, el) => {
    const x = m34.suggestions[Number(el.dataset.id)]
    try { await dismiss(x.key, x.label, await data.currentScope()); m34.suggestions = m34.suggestions.filter(y => y !== x) } catch (e) { m34.notice = say(e) }
  },
  'radar-pick': (s, el) => {
    const v = s.value, k = el.dataset.key, idv = el.dataset.id
    if (k === 'kind') v.kind = idv
    else if (k === 'estimate') v.estimate = idv === 'estimate'
    else if (k === 'frequency') { v.schedule.frequency = idv; if (!idv.startsWith('custom')) v.schedule.interval = 1 }
    else if (k === 'category') v.categoryId = idv
    else if (k === 'method') { const m = data.choices().methods[idv]; v.accountId = m?.cardId ? null : (m?.accountId ?? idv); v.cardId = m?.cardId ?? null }
    validateRecurrence(s)
  },
  'radar-save': async s => {
    validateRecurrence(s); if (!s.valid || s.busy) return
    s.busy = true
    try {
      await saveRecurrence(s.key ?? id('rec').slice(0, 40), s.version, s.value, await data.currentScope()); hooks.ui.sheet = null; m34.notice = null
      if (m34.suggestions && s.suggestion) m34.suggestions = m34.suggestions.filter(x => x.key !== s.suggestion)
    }
    catch (e) { s.error = say(e) } finally { s.busy = false }
  },
  'radar-state': async (s, el) => {
    const today = data.now().date
    const value = { ...s.value, state: el.dataset.id, endedOn: el.dataset.id === 'ended' ? today : null }
    try { await saveRecurrence(s.key, s.version, value, await data.currentScope()); hooks.ui.sheet = null } catch (e) { s.error = say(e) }
  },
  'radar-occurrence': async (s, el) => {
    const [recurrenceId, due] = el.dataset.id.split('|')
    const st = m34.last ?? await radarState()
    const item = st.summary.items.find(i => i.recurrenceId === recurrenceId && i.due === due)
    if (!item) return
    const r = st.plans.recurrences.find(x => x.id === recurrenceId)
    const today = data.now().date
    // Candidates: movements of the same account or card, same direction, ±7 days, not yet bound to an occurrence.
    const h = await import('../history/source.js').then(m => m.readHistory())
    const bound = new Set(Object.values(st.plans.decisions).flatMap(x => Object.values(x ?? {})).map(d => d?.eventId).filter(Boolean))
    const candidates = h.movements.filter(m => !m.reversedBy && !bound.has(m.id) && ['expense', 'cardPurchase', 'income'].includes(m.kind) &&
      (r.cardId ? m.cardId === r.cardId : m.money.some(a => a.id === r.accountId)) && Math.abs(new Date(m.date) - new Date(item.date)) <= 7 * 86400000 &&
      (m.effect > 0n) === (item.sign > 0n)).map(m => ({ id: m.id, date: m.date, reason: m.reason, amount: m.effect < 0n ? -m.effect : m.effect }))
      // Same amount within 20% (an estimate may differ), the closest dates first: never a 1,50 € coffee for a 39 € subscription.
      .filter(c => (c.amount > item.amount ? c.amount - item.amount : item.amount - c.amount) * 5n <= item.amount)
      .sort((a, b) => Math.abs(new Date(a.date) - new Date(item.date)) - Math.abs(new Date(b.date) - new Date(item.date))).slice(0, 4)
    hooks.ui.sheet = { kind: 'radar-occurrence', item, recurrence: r, text: amountText(item.amount), dateText: iso(item.date > today ? today : item.date),
      candidates, link: null, commandId: id('p03-occ'), busy: false }
    validateOccurrence(hooks.ui.sheet)
  },
  'radar-link-pick': (s, el) => { s.link = s.link === el.dataset.id ? null : el.dataset.id; validateOccurrence(s) },
  'radar-confirm': async s => {
    validateOccurrence(s); if (!s.valid || s.busy) return
    const r = s.recurrence, i = s.item
    s.busy = true
    try {
      const scope = await data.currentScope()
      if (s.link) await decide(s.commandId, { recurrenceId: r.id, due: i.due, decision: 'link', eventId: s.link, minor: String(s.candidates.find(c => c.id === s.link).amount) }, scope)
      else {
        const pay = r.cardId ? { cardId: r.cardId } : { accountId: r.accountId }
        const movement = { type: i.sign > 0n ? 'income' : 'expense', date: s.date, minor: String(s.minor), ...pay, categoryId: r.categoryId, reason: r.label }
        await decide(s.commandId, { recurrenceId: r.id, due: i.due, decision: 'confirm', movement }, scope)
      }
      invalidateHistory(); hooks.ui.sheet = null
    } catch (e) { s.error = say(e) } finally { s.busy = false }
  },
  'radar-skip': async s => { try { await decide(id('p03-skip'), { recurrenceId: s.recurrence.id, due: s.item.due, decision: 'skip' }, await data.currentScope()); hooks.ui.sheet = null } catch (e) { s.error = say(e) } },
  'radar-postpone': async s => {
    const date = italianDate(s.dateText)
    if (!date || date < data.now().date) { s.error = 'Scrivi una data di rinvio da oggi in poi (gg/mm/aaaa).'; return }
    try { await decide(id('p03-postpone'), { recurrenceId: s.recurrence.id, due: s.item.due, decision: 'postpone', date }, await data.currentScope()); hooks.ui.sheet = null } catch (e) { s.error = say(e) }
  },

  // ---------- Import ----------
  import: async () => { hooks.ui.tab = 'import'; hooks.ui.sheet = null; m34.imp = { step: 'file', imports: (await readPlans()).imports, filter: 'all', limit: 60, selected: new Set() }; scrollTo?.(0, 0) },
  'import-back': () => { const st = m34.imp; if (st && ['target', 'map', 'preview'].includes(st.step)) { st.step = { target: 'file', map: 'target', preview: 'map' }[st.step]; return } hooks.ui.tab = 'movements' },
  'import-target': (s, el) => { m34.imp.targetId = el.dataset.id },
  'import-next': () => { m34.imp.step = 'map'; mapReady() },
  'import-map': (s, el) => { const f = m34.imp.file; if (el.dataset.id === '') delete f.mapping[el.dataset.key]; else f.mapping[el.dataset.key] = Number(el.dataset.id); mapReady() },
  'import-decimal': (s, el) => { m34.imp.file.decimal = el.dataset.id; mapReady() },
  'import-dateformat': (s, el) => { m34.imp.file.dateFormat = el.dataset.id; mapReady() },
  'import-analyze': async () => {
    const st = m34.imp
    st.busy = true
    try {
      const target = await targetOf(st.targetId)
      const plans = await readPlans()
      const planned = radarSummary(plans, null, null, data.now().date, 31).items.concat(radarSummary(plans, null, null, data.shiftDate(data.now().date, -60), 62).items)
      const { rows } = await classifyFile(st.file, target, { planned })
      if (rows.length > IMPORT_LIMIT) { st.error = MESSAGES.IMPORT_TOO_LARGE; return }
      for (const r of rows) if (r.status === 'manual') r.linkTo = r.candidates[0].id
      for (const r of rows) if (r.status === 'recurrence') r.occurrence = { recurrenceId: r.candidates[0].recurrenceId, due: r.candidates[0].due }
      for (const r of rows) if (r.status === 'transfer' && r.candidates.length === 1) r.transferTo = otherAccount(r.candidates[0].id, target)
      Object.assign(st, { rows, target, step: 'preview', summary: preview(rows), categories: [...data.choices().expenseCategories, ...data.choices().incomeCategories], commandId: id('p03-import'), error: null })
    } catch (e) { st.error = say(e) } finally { st.busy = false }
  },
  'import-filter': (s, el) => { m34.imp.filter = el.dataset.id; m34.imp.limit = 60 },
  'import-more': () => { m34.imp.limit += 60 },
  'import-row': (s, el) => { const sel = m34.imp.selected, i = Number(el.dataset.id); if (sel.has(i)) sel.delete(i); else sel.add(i) },
  'import-decide': (s, el) => { const [i, d] = el.dataset.id.split(':'); const r = m34.imp.rows[Number(i)]; r.decision = d; if (d === 'link' && !r.linkTo) r.linkTo = r.candidates.find(c => c.type === 'movement')?.id; m34.imp.summary = preview(m34.imp.rows); m34.imp.commandId = id('p03-import') },
  'import-candidate': (s, el) => { const [i, c] = el.dataset.id.split(':'); const r = m34.imp.rows[Number(i)]; if (r.status === 'transfer') r.transferTo = otherAccount(c, m34.imp.target); else { r.linkTo = c; r.decision = 'link' } m34.imp.summary = preview(m34.imp.rows); m34.imp.commandId = id('p03-import') },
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
  'import-confirm': async () => {
    const st = m34.imp
    if (st.busy) return
    const missing = st.rows.filter(r => r.decision === 'create' && !r.categoryId && r.status !== 'transfer')
    if (missing.length) { st.error = `${missing.length} righe senza categoria: sceglila (anche per più righe insieme).`; return }
    st.busy = true
    try {
      const scope = await data.currentScope()
      const command = importCommand(st.commandId.slice(0, 60), st.file, st.target, st.rows, { label: st.label || 'Importazione', profileId: null })
      const result = await runImport(command, scope)
      await learn(st.rows, scope)
      await saveProfile(st.file, st.label || 'Profilo', scope).catch(() => {})
      invalidateHistory()
      Object.assign(st, { step: 'result', result: { created: result.created, linked: result.linked } })
    } catch (e) { st.error = say(e) } finally { st.busy = false }
  },
  'import-undo': async (s, el) => {
    const st = m34.imp
    try { await undoImport(el.dataset.id, 'Importazione annullata', await data.currentScope()); invalidateHistory(); st.imports = (await readPlans()).imports; st.notice = 'Importazione annullata: i movimenti creati sono stati stornati.' }
    catch (e) { st.notice = say(e) }
  }
}
function mapReady() {
  const f = m34.imp.file
  m34.imp.mapReady = f.mapping.date !== undefined && (f.mapping.amount !== undefined || (f.mapping.debit !== undefined && f.mapping.credit !== undefined)) && f.mapping.description !== undefined && f.decimal && f.dateFormat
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
  const st = m34.imp
  if (st.step === 'target' && !st.targets) st.targets = Object.entries(data.choices().methods ?? {}).map(([k, v]) => [k, v.label ?? k])
  if (st.step === 'preview' && !st.historyById) st.historyById = new Map((await import('../history/source.js').then(m => m.readHistory())).movements.map(m => [m.id, m]))
  const names = { category: x => data.choices().categories?.[x] ?? x }
  return importView(st, names)
}

// Home: one row; records and claims by prefix plus the accounts view (no history read, Feature-First § 8).
export async function homeRadar() {
  try {
    const plans = await readPlans()
    const view = await data.store.engine.accountsView()
    const { radarRow } = await import('./view.js')
    if (!plans.recurrences.length && !view.contracts.some(c => BigInt(c.due ?? '0') > 0n)) return radarRow(null)
    return radarRow(radarSummary(plans, liquidityBreakdown(view).availablePrudential, view, data.now().date, 30))
  } catch { return '' }
}
