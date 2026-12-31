// Phase 04 · Pianificazione (tab «wealth», shown as «Piano», R-01): navigation stack, state and actions. Wired by
// main.js in Phase 04 QA builds only (D64, D89). Every page is bound (`bound`, D87) to the book and activation it was
// read on: its writes go only there. Every figure comes from one planning snapshot (source.js → planning.js).
import { scaled } from '../ui/scale.js'
import * as data from '../app/data.js'
import { history } from '../history/controller.js'
import { EMPTY_FILTERS } from '../history/model.js'
import { invalidateM5 } from '../m5/controller.js'
import { say } from '../m34/controller.js'
import { budgetStatus } from '../../../engine/phase04/planning.js'
import { addMonths } from '../../../engine/phase04/dates.js'
import { installCards, closeReserve, invalidatePlanning, moveReserve, newKey, nextId, planningBase, saveBudget, saveCycle, saveReserve, simulateOn, snapshotOf, suggestionFor, useReserve } from './source.js'
import * as V from './view.js'
import { money } from '../ui/components.js'

let hooks
export const p04 = { stack: [], horizon: 'month', notice: null }
const top = () => p04.stack.at(-1)
// Pages added by a later module of the same tab (M3, Phase 05+ builds): the stack, the binding and the writes are these.
const extra = { pages: {}, links: null }
export function addPages(pages, { links, forms }) { extra.pages = pages; extra.links = links; FORMS.push(...forms) }
export const push = (p, pb) => { p.bound ??= pb?.scope ?? data.shownScope(); p04.stack.push(p); if (Object.hasOwn(extra.pages, p.name)) p04.notice = null; scrollTo?.(0, 0) }
const FORMS = ['budget-edit', 'reserve-edit', 'move', 'close', 'use', 'afford', 'cycle']
export const p04Idle = () => !FORMS.includes(top()?.name)
export const p04Reset = () => { p04.stack = []; p04.notice = null }
export function invalidateP04() { invalidatePlanning() }
const GLYPHS = /* @__PURE__ */ new Set(['restaurants', 'groceries', 'shopping', 'transport', 'fuel', 'subscriptions', 'health', 'leisure', 'salary', 'bar', 'home', 'coins', 'shield', 'calendar', 'clock'])

// «12,50» → 1250n; null when not a valid positive amount (two decimals at most, up to 9 integer digits).
export function parseEuro(text) {
  const t = String(text ?? '').trim().replace(/\./g, '').replace(/\s|€/g, '')
  if (!/^\d{1,9}(,\d{1,2})?$/.test(t)) return null
  const [u, c = ''] = t.split(',')
  const v = BigInt(u) * 100n + BigInt((c + '00').slice(0, 2))
  return v > 0n ? v : null
}
const euroText = minor => minor === null || minor === undefined ? '' : `${minor / 100n},${String(minor % 100n).padStart(2, '0')}`
const italianDate = text => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(text).trim()); if (!m) return null; const d = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; return new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d ? d : null }

export function installP04(h) {
  hooks = h // { app, ui, render, actions }
  installCards()
  const style = document.createElement('style'); style.textContent = scaled(V.P04_CSS); document.head.append(style)
  h.app.addEventListener('input', event => {
    const field = event.target.dataset?.field
    const p = top()
    if (!field?.startsWith('p04-') || !p) return
    const v = event.target.value
    if (field === 'p04-total') p.totalText = v
    else if (field.startsWith('p04-line-')) p.lines[Number(field.slice(9))].text = v
    else if (field === 'p04-label') p.label = v
    else if (field === 'p04-target') p.targetText = v
    else if (field === 'p04-date') p.dateText = v
    else if (field === 'p04-months-text') p.monthsText = v
    else if (field === 'p04-amount' || field === 'p04-use-amount' || field === 'p04-afford-amount') { p.text = v; p.minor = parseEuro(v)
      const b = hooks.app.querySelector('.ed-primary'); if (b) b.disabled = p.busy || !p.minor || (p.name === 'use' && !p.reserveId)
      const entry = hooks.app.querySelector('.entry'); if (entry) entry.innerHTML = p.minor ? money(p.minor) : '<span class="money nd">0,00 €</span>' }
    else if (field.startsWith('p04-close-')) p.cards[Number(field.slice(10))].closingText = v
    else if (field.startsWith('p04-debit-')) p.cards[Number(field.slice(10))].debitText = v
  })
}

// ---------- State ----------
const categoryList = pb => {
  const c = data.choices()
  return c.expenseCategories.filter(id => id !== 'suspense').map(id => ({ id, label: pb.base.categories.get(id)?.label ?? c.categories[id] ?? id, parentId: pb.base.parentOf(id) ?? null }))
}
async function common() {
  const pb = await planningBase()
  const snap = snapshotOf(pb, p04.horizon)
  if (snap.horizon !== p04.horizon) p04.horizon = snap.horizon
  const c = data.choices()
  const label = id => pb.base.categories.get(id)?.label ?? c.categories[id] ?? id
  const iconOf = id => { const i = pb.base.categories.get(id)?.icon ?? id; return GLYPHS.has(i) ? i : 'coins' }
  const goals = snap.goals.filter(g => g.def.kind === 'goal')
  const L = pb.liquidity.minor
  return { pb, snap, today: pb.today, horizon: p04.horizon, notice: p04.notice, view: pb.view, label, iconOf, parentOf: pb.base.parentOf,
    credit: pb.view.contracts.filter(x => x.type === 'credit' && x.state !== 'closed'),
    reservesNonGoal: snap.goals.filter(g => g.def.kind !== 'goal').reduce((t, g) => t + g.accumulated, 0n), goalsTotal: goals.reduce((t, g) => t + g.accumulated, 0n),
    capacity: L === null ? null : L - snap.reservesTotal, categories: categoryList(pb),
    plans: pb.base.plans.recurrences.filter(r => !['income', 'salary', 'pension'].includes(r.kind) && r.state === 'active'),
    movementLabel: id => { const mv = pb.base.h.byId.get(id); return mv ? `${mv.reason || 'Movimento'} · ${V.monthName(mv.date.slice(0, 7))}` : 'Movimento non trovato' },
    recurrenceLabel: id => pb.base.plans.recurrences.find(r => r.id === id)?.label ?? 'scadenza',
    reserveDueLabel: id => { const rid = snap.goals.find(g => g.id === id)?.def.recurrenceId; return rid ? (pb.base.plans.recurrences.find(r => r.id === rid)?.label ?? null) : null } }
}
function budgetFor(st, month) {
  const pb = st.pb, cur = st.today.slice(0, 7)
  const record = pb.budgets.get(month)
  const confirmed = pb.base.coverage.month(month).status === 'confirmed'
  if (month === cur && st.snap.budget && record) return { b: st.snap.budget, record }
  if (!record) return { b: null, record: null }
  return { b: budgetStatus({ month, today: st.today, value: record.value, lines: pb.base.all, parentOf: pb.base.parentOf, recurring: pb.recurringOf(month), fromReserves: pb.fromReservesOf(month), paceAvailable: false }), record, observed: !confirmed }
}
function budgetState(st, p) {
  const pb = st.pb, cur = st.today.slice(0, 7), month = p.month ?? cur
  const { b, record } = budgetFor(st, month)
  const closedThrough = pb.base.closedThrough
  const historyRows = []
  for (let k = 1; k <= 6; k++) {
    const mo = addMonths(cur, -k), r = budgetFor(st, mo)
    if (r.b) historyRows.push({ month: mo, total: r.b.total, spent: r.b.spent, state: r.b.state, observed: r.observed })
  }
  return { ...st, month, budget: b, record, monthChoices: [addMonths(cur, -1), cur, addMonths(cur, 1)], history: month === cur ? historyRows : [],
    previous: pb.budgets.get(addMonths(month, -1)) ?? null, suggestTotal: suggestionFor(pb, null), paceAvailable: pb.monthConfirmed,
    closed: closedThrough !== null && month <= closedThrough }
}

export async function drawPlanning() {
  const st = await common()
  const p = top()
  if (!p) return V.planView({ ...st, links: extra.links?.(st) ?? [] })
  if (Object.hasOwn(extra.pages, p.name)) { const view = await extra.pages[p.name](st, p); if (view) return view; p04.stack.pop(); return drawPlanning() }
  if (p.name === 'free') return V.freeView(st)
  if (p.name === 'cycle') return V.cycleView(st, p)
  if (p.name === 'budget') return V.budgetView(budgetState(st, p))
  if (p.name === 'line') {
    const bs = budgetState(st, p)
    const r = bs.budget?.rows.find(x => x.target === p.target)
    if (!r) { p04.stack.pop(); return drawPlanning() }
    const lineMovements = bs.pb.base.h.movements.filter(mv => mv.date.startsWith(bs.month) && !mv.historical && mv.categories.some(c => c.id === p.target || bs.parentOf(c.id) === p.target) && ['expense', 'cardPurchase', 'refund'].includes(mv.kind))
    return V.budgetLineView({ ...bs, lineMovements, lineSuggestion: suggestionFor(bs.pb, p.target) }, r)
  }
  if (p.name === 'budget-edit') return V.budgetEditView(st, p)
  if (p.name === 'reserves') return V.reservesView(st)
  if (p.name === 'goals') return V.goalsView({ ...st, saving: savingProposal(st), savingGoal: p.savingGoal ?? null })
  if (p.name === 'reserve') {
    const g = st.snap.goals.find(x => x.id === p.id), entry = st.pb.ledger.get(p.id)
    if (!g || !entry) { p04.stack.pop(); return drawPlanning() }
    return V.reserveView(st, g, entry)
  }
  if (p.name === 'reserve-edit') return V.reserveEditView(st, p)
  if (p.name === 'move') return V.moveView(st, { ...p, available: st.pb.ledger.get(p.reserveId)?.accumulated ?? 0n })
  if (p.name === 'close') return V.closeView(st, { ...p, available: st.pb.ledger.get(p.key)?.accumulated ?? 0n })
  if (p.name === 'use') {
    const mv = st.pb.base.h.byId.get(p.eventId)
    const linked = st.pb.reserves.flatMap(r => r.uses.filter(u => u.eventId === p.eventId).map(u => ({ ...u, reserveId: r.id, label: r.def.label })))
    return V.useView(st, { ...p, label: mv?.reason || 'Spesa', date: mv?.date ?? st.today, net: mv ? mv.spent - mv.refunded : 0n, linked })
  }
  if (p.name === 'autonomy') return V.autonomyView(st)
  if (p.name === 'afford') return V.affordView(st, p)
  if (p.name === 'result') return V.resultView({ ...st, compare: Object.hasOwn(extra.pages, 'pay') }, p.result, p.input)
  return V.planView(st)
}
// D-02: the saving of the last month (budget total − spent, month confirmed) may go to a goal, only on explicit request.
function savingProposal(st) {
  const month = addMonths(st.today.slice(0, 7), -1)
  const r = budgetFor(st, month)
  if (!r.b || r.b.total === null || r.observed || r.b.rest <= 0n) return null
  if (st.pb.records.some(x => x.kind === 'reserve-move' && x.key === 'p04-saving-' + month)) return null
  return { month, minor: r.b.rest }
}

// ---------- Planning on Home and in the movement detail ----------
export async function homePlanning() {
  try { const pb = await planningBase(); return V.homeRow(snapshotOf(pb, 'month').sts) } catch { return V.homeRow(null) }
}
export async function movementPlanning(m) {
  if (!['expense', 'cardPurchase'].includes(m.kind)) return ''
  const pb = await planningBase()
  const month = m.date.slice(0, 7)
  const record = pb.budgets.get(month)
  let line = null
  if (record) {
    const b = budgetStatus({ month, today: pb.today, value: record.value, lines: pb.base.all, parentOf: pb.base.parentOf, paceAvailable: false })
    const cat = m.categories.find(c => pb.base.classes.get(c.id) === 'expense')?.id
    const r = b.rows.find(x => x.target === cat) ?? b.rows.find(x => x.target === pb.base.parentOf(cat))
    if (r) line = { label: pb.base.categories.get(r.target)?.label ?? data.choices().categories[r.target] ?? r.target, shareBp: r.shareBp, spent: r.spent, limit: r.limit }
  }
  const uses = pb.reserves.flatMap(r => r.uses.filter(u => u.eventId === m.id && u.effective > 0n).map(u => ({ label: r.def.label, effective: u.effective })))
  return V.movementPlanning({ line, uses, canUse: !m.reversedBy && pb.reserves.some(r => r.state === 'active'), id: m.id })
}

// ---------- Actions ----------
export async function write(p, f) {
  if (p.busy) return false
  p.busy = true; p.error = null
  try { await f(); invalidatePlanning(); invalidateM5(); return true }
  catch (e) { if (['BOOK_CHANGED', 'SCOPE_REQUIRED'].includes(e.code)) { p04.stack = []; p04.notice = say(e); invalidatePlanning(); return false } p.error = MESSAGES[e.code] ?? say(e); return false }
  finally { p.busy = false }
}
const MESSAGES = {
  RESERVE_CAPACITY: 'Non accantonato: supera la liquidità ammissibile non ancora accantonata. Nulla è stato salvato.',
  RESERVE_LIQUIDITY_UNKNOWN: 'Non accantonato: la liquidità ammissibile non è nota (accessibilità dei conti da indicare).',
  RESERVE_INSUFFICIENT: 'Importo superiore a quanto c’è nella riserva.', RESERVE_NOT_EMPTY: 'Prima libera o trasferisci quanto accumulato.',
  RESERVE_EMERGENCY_EXISTS: 'Esiste già un fondo di emergenza.', RESERVE_USE_EXISTS: 'Questa spesa è già collegata a questa riserva.',
  RESERVE_USE_EXCEEDS_EXPENSE: 'L’importo, sommato alle riserve già collegate, supera il netto della spesa.', RESERVE_USE_REVERSED: 'La spesa è annullata.',
  BUDGET_PERIOD_CLOSED: 'Il periodo è chiuso: il suo piano resta com’era.', PLAN_VERSION_CONFLICT: 'Il piano è cambiato nel frattempo: riapri e riprova. Nulla è stato salvato.',
  BUDGET_INVALID: 'Controlla gli importi del budget.', RESERVE_INVALID: 'Controlla i dati della riserva.', CARD_CYCLE_INVALID: 'I giorni vanno da 1 a 28.',
  BOOK_PROTECTED: 'Questo libro è protetto: si consulta in sola lettura.'
}
const reserveValue = p => ({ kind: p.kind, label: p.kind === 'emergency' ? 'Fondo di emergenza' : p.label.trim(), target: p.kind === 'emergency' ? null : (parseEuro(p.targetText)?.toString() ?? null),
  months: p.kind === 'emergency' ? (p.monthsChoice === 'custom' ? Number(p.monthsText) : Number(p.monthsChoice)) : null,
  date: p.kind === 'goal' && p.dateText.trim() ? italianDate(p.dateText) : null, recurrenceId: p.kind === 'reserve' ? p.recurrenceId ?? null : null, usable: p.kind === 'emergency' ? true : Boolean(p.usable) })

export const p04Actions = {
  'p04-open': () => { hooks.ui.tab = 'wealth'; hooks.ui.sheet = null; p04.stack = []; scrollTo?.(0, 0) },
  'p04-home': () => { hooks.ui.tab = 'home'; p04.stack = [] },
  'p04-back': () => { p04.stack.pop(); p04.notice = null },
  'p04-horizon': (s, el) => { p04.horizon = el.dataset.id },
  'p04-go': async (s, el) => {
    const pb = await planningBase(), id = el.dataset.id
    if (id === 'cycle') {
      const st = await common()
      push({ name: 'cycle', cards: st.credit.map(c => { const v = pb.cycles.get(c.id)?.slice().sort((a, b) => a.since < b.since ? 1 : -1)[0]
        return { id: c.id, label: c.label ?? 'Carta di credito', version: pb.records.find(r => r.kind === 'card-cycle' && r.key === c.id)?.version ?? 0, closingText: v ? String(v.closingDay) : '', debitText: v ? String(v.debitDay) : '' } }), error: null }, pb)
    } else if (id === 'afford') push({ name: 'afford', text: '', minor: null, categoryId: null, reserveId: null, error: null }, pb)
    else push({ name: id }, pb)
  },
  'p04-month': (s, el) => { const p = top(); if (p?.name === 'budget') p.month = el.dataset.id; else push({ name: 'budget', month: el.dataset.id }) },
  'p04-line': (s, el) => { const p = top(); push({ name: 'line', target: el.dataset.id, month: p?.month }) },
  'p04-movement': (s, el) => hooks.actions['history-open'](s, el),
  'p04-open-movements': () => {
    const p = top(), month = p.month ?? data.now().date.slice(0, 7)
    Object.assign(history, { filters: { ...EMPTY_FILTERS, categories: [p.target], from: month + '-01', to: month + '-31' }, selection: null })
    hooks.ui.tab = 'movements'; p04.stack = []
  },
  'p04-budget-edit': async () => {
    const st = await common(), cur = st.today.slice(0, 7)
    const month = top()?.month ?? cur
    const rec = st.pb.budgets.get(month)
    const value = rec?.value
    const list = st.categories.filter(c => !c.parentId).flatMap(c => [c, ...st.categories.filter(x => x.parentId === c.id)])
    push({ name: 'budget-edit', month, version: rec?.version ?? 0, totalText: euroText(value?.total ? BigInt(value.total) : null), totalSuggestion: suggestionFor(st.pb, null),
      lines: list.map(c => ({ target: c.id, label: c.label, child: Boolean(c.parentId), parentLabel: c.parentId ? st.label(c.parentId) : '',
        text: euroText(value?.lines.find(l => l.target === c.id) ? BigInt(value.lines.find(l => l.target === c.id).minor) : null), suggestion: suggestionFor(st.pb, c.id) })), origin: 'manual', error: null }, st.pb)
  },
  'p04-suggest': (s, el) => { const p = top(), l = p.lines[Number(el.dataset.id)]; l.text = euroText(l.suggestion.minor); p.origin = 'suggested' },
  'p04-suggest-all': () => { const p = top(); for (const l of p.lines) if (l.suggestion?.available && l.suggestion.minor > 0n) l.text = euroText(l.suggestion.minor); if (p.totalSuggestion?.available && !p.totalText) p.totalText = euroText(p.totalSuggestion.minor); p.origin = 'suggested' },
  'p04-budget-save': async () => {
    const p = top()
    const total = p.totalText.trim() ? parseEuro(p.totalText) : null
    const bad = (p.totalText.trim() && total === null) || p.lines.some(l => l.text.trim() && parseEuro(l.text) === null)
    if (bad) { p.error = 'Scrivi importi validi e positivi, per esempio 250,00 (lascia vuota una categoria senza limite).'; return }
    const lines = p.lines.filter(l => l.text.trim()).map(l => ({ target: l.target, minor: parseEuro(l.text).toString() }))
    if (total === null && !lines.length) { p.error = 'Indica almeno il budget complessivo o una categoria.'; return }
    if (await write(p, () => saveBudget(p.month, p.version, { total: total?.toString() ?? null, lines, origin: p.origin }, p.bound))) { p04.stack.pop(); p04.notice = `Budget di ${V.monthName(p.month)} salvato.` }
  },
  'p04-budget-copy': async () => {
    const st = await common(), p = top(), month = p.month ?? st.today.slice(0, 7)
    const prev = st.pb.budgets.get(addMonths(month, -1))
    if (!prev) return
    if (await write(p, () => saveBudget(month, st.pb.budgets.get(month)?.version ?? 0, { ...prev.value, origin: 'copied' }, p.bound))) p04.notice = `Usato il piano di ${V.monthName(prev.key)}: modificalo quando vuoi.`
  },
  'p04-reserve': (s, el) => push({ name: 'reserve', id: el.dataset.id }),
  'p04-new': (s, el) => push({ name: 'reserve-edit', key: null, version: 0, kind: el.dataset.id === 'emergency' ? 'emergency' : el.dataset.id === 'reserve' ? 'reserve' : 'goal',
    label: '', targetText: '', dateText: '', monthsChoice: '6', monthsText: '', recurrenceId: null, usable: false, error: null }),
  'p04-edit': async (s, el) => {
    const pb = await planningBase(), r = pb.ledger.get(el.dataset.id), d = r.def
    push({ name: 'reserve-edit', key: r.id, version: r.version, kind: d.kind, label: d.label, targetText: d.target ? euroText(BigInt(d.target)) : '', dateText: d.date ? d.date.split('-').reverse().join('/') : '',
      monthsChoice: ['3', '6', '12'].includes(String(d.months)) ? String(d.months) : 'custom', monthsText: d.months ? String(d.months) : '', recurrenceId: d.recurrenceId, usable: d.usable, error: null }, pb)
  },
  'p04-kind': (s, el) => { top().kind = el.dataset.id },
  'p04-months': (s, el) => { top().monthsChoice = el.dataset.id },
  'p04-due': (s, el) => { top().recurrenceId = el.dataset.id || null },
  'p04-usable': () => { const p = top(); p.usable = !p.usable },
  'p04-reserve-save': async () => {
    const p = top()
    const v = reserveValue(p)
    if (p.kind !== 'emergency' && !v.label) { p.error = 'Dai un nome.'; return }
    if (p.kind === 'goal' && !v.target) { p.error = 'Indica il traguardo, per esempio 2.400,00.'; return }
    if (p.kind === 'goal' && p.dateText.trim() && !v.date) { p.error = 'Data non valida (gg/mm/aaaa).'; return }
    if (p.kind === 'emergency' && !(Number.isSafeInteger(v.months) && v.months >= 1 && v.months <= 120)) { p.error = 'Mesi da 1 a 120.'; return }
    const key = p.key ?? newKey()
    if (await write(p, () => saveReserve(key, p.version, v, p.bound))) { p04.stack.pop(); if (!p.key) push({ name: 'reserve', id: key }, { scope: p.bound }); p04.notice = 'Salvato.' }
  },
  'p04-em-months': async (s, el) => {
    if (el.dataset.id === 'custom') return p04Actions['p04-edit'](s, { dataset: { id: top().id } })
    const pb = await planningBase(), r = pb.ledger.get(top().id)
    const p = top()
    await write(p, () => saveReserve(r.id, r.version, { ...r.def, months: Number(el.dataset.id) }, p.bound))
  },
  'p04-move': async (s, el) => {
    const pb = await planningBase(), p = top()
    push({ name: 'move', op: el.dataset.id, reserveId: p.id, text: '', minor: null, to: null, error: null }, pb)
  },
  'p04-to': (s, el) => { top().to = el.dataset.id },
  'p04-move-save': async () => {
    const p = top()
    if (!p.minor) { p.error = 'Scrivi un importo valido.'; return }
    if (p.op === 'transfer' && !p.to) { p.error = 'Scegli dove trasferire.'; return }
    p.commandId ??= nextId('p04-mv') // the same id across retries: a lost receipt is returned, never a second move
    if (await write(p, () => moveReserve(p.commandId, p.op, p.reserveId, p.minor.toString(), p.to, p.bound))) { p04.stack.pop(); p04.notice = p.op === 'allocate' ? 'Accantonato.' : p.op === 'release' ? 'Liberato.' : 'Trasferito.' }
  },
  'p04-close': async () => { const pb = await planningBase(), r = pb.ledger.get(top().id); push({ name: 'close', key: r.id, version: r.version, label: r.def.label, settle: null, error: null }, pb) },
  'p04-settle': (s, el) => { top().settle = el.dataset.id },
  'p04-close-save': async () => {
    const p = top(), pb = await planningBase()
    const A = pb.ledger.get(p.key)?.accumulated ?? 0n
    const settle = A > 0n ? (p.settle === 'release' ? { op: 'release' } : { op: 'transfer', to: p.settle.slice(3) }) : null
    if (await write(p, () => closeReserve(p.key, p.version, settle, p.bound))) { p04.stack = p04.stack.filter(x => !(x.name === 'reserve' && x.id === p.key) && x !== p); p04.notice = 'Chiuso: lo storico resta.' }
  },
  'p04-use-open': async (s, el) => {
    const pb = await planningBase()
    hooks.ui.sheet = null; hooks.ui.tab = 'wealth'
    p04.stack = []
    push({ name: 'use', eventId: el.dataset.id, reserveId: null, text: '', minor: null, error: null }, pb)
  },
  'p04-use-reserve': (s, el) => { top().reserveId = el.dataset.id },
  'p04-use-save': async () => {
    const p = top()
    if (!p.minor) { p.error = 'Scrivi l’importo coperto.'; return }
    p.commandId ??= nextId('p04-use')
    if (await write(p, () => useReserve(p.commandId, 'link', p.eventId, p.reserveId, p.minor.toString(), p.bound))) { p04.notice = 'Collegata alla riserva.'; p.commandId = null; p.text = ''; p.minor = null }
  },
  'p04-unlink': async (s, el) => { const p = top(); await write(p, () => useReserve(nextId('p04-unl'), 'unlink', p.eventId, el.dataset.id, null, p.bound)) },
  'p04-saving-goal': (s, el) => { top().savingGoal = el.dataset.id },
  'p04-saving-confirm': async () => {
    const st = await common(), p = top(), sv = savingProposal(st)
    if (!sv || !p.savingGoal) return
    if (await write(p, () => moveReserve('p04-saving-' + sv.month, 'allocate', p.savingGoal, sv.minor.toString(), null, p.bound))) p04.notice = `Accantonati ${V.monthName(sv.month)}: ${euroText(sv.minor)} €.`
  },
  'p04-cycle-save': async () => {
    const p = top()
    const values = p.cards.map(c => ({ c, closingDay: Number(c.closingText), debitDay: Number(c.debitText) })).filter(x => x.c.closingText.trim() || x.c.debitText.trim())
    if (values.some(x => ![x.closingDay, x.debitDay].every(d => Number.isInteger(d) && d >= 1 && d <= 28))) { p.error = MESSAGES.CARD_CYCLE_INVALID; return }
    for (const x of values) if (!await write(p, () => saveCycle(x.c.id, x.c.version, { closingDay: x.closingDay, debitDay: x.debitDay }, p.bound))) return
    p04.stack.pop(); p04.notice = 'Date delle carte salvate.'
  },
  'p04-afford-cat': (s, el) => { top().categoryId = el.dataset.id },
  'p04-afford-res': (s, el) => { top().reserveId = el.dataset.id || null },
  'p04-afford-run': async () => {
    const p = top()
    if (!p.minor) { p.error = 'Scrivi un importo valido.'; return }
    const pb = await planningBase()
    // In memory only (planning.js simulate): nothing is written, nothing is sent to the engine.
    push({ name: 'result', input: { ...p }, result: simulateOn(pb, p04.horizon, { amount: p.minor, categoryId: p.categoryId, reserveId: p.reserveId }) }, pb)
  },
  'p04-afford-again': () => { p04.stack.pop() },
  'p04-classify': () => { hooks.ui.tab = 'catalog'; p04.stack = [] }
}
