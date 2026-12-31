// M3 · Annual plan (B2) and wish list (B3): pages of the Piano stack, wired in Phase 05+ builds only. A wish is a goal of
// Piano (same record, same money set aside, counted once) whose key starts with «w-»; its priority is a personal preference.
// Writes only through the existing engine commands, each on an explicit confirmation and bound to the book shown (D87).
import { scaled } from '../ui/scale.js'
import * as data from '../app/data.js'
import * as I from '../../../engine/phase03/insights.js'
import { decimal } from '../../../engine/phase05/decimal.js'
import { addMonthsToDate, monthIndex } from '../../../engine/phase04/dates.js'
import { cardsFor, distinctDues, radarLiquidity, radarSummary } from '../m34/source.js'
import { addPages, p04, parseEuro, push, write } from '../p04/controller.js'
import { nextId, planningBase, saveReserve, simulateOn } from '../p04/source.js'
import { parseDecimal } from '../p05/controller.js'
import * as R from './rules.js'
import * as V from './view.js'

const top = () => p04.stack.at(-1)
const isWish = id => id.startsWith('w-')
const PRIORITIES = ['alta', 'media', 'bassa']
const prioritySlot = id => 'wish-priority:' + id
const priorityOf = (records, id) => { const r = records.find(x => x.kind === 'm4-preference' && x.state === 'active' && x.key === prioritySlot(id)); return PRIORITIES.includes(r?.value.value) ? r.value.value : 'media' }
const italianDate = text => { const x = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(text).trim()); if (!x) return null; const d = `${x[3]}-${x[2].padStart(2, '0')}-${x[1].padStart(2, '0')}`; return new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d ? d : null }
const dateText = d => d ? d.split('-').reverse().join('/') : ''
const euroText = v => `${v / 100n},${String(v % 100n).padStart(2, '0')}`
const optional = t => String(t ?? '').trim() === '' || /^0+([.,]0{1,2})?$/.test(String(t).trim()) ? 0n : parseEuro(t)
const PLAN_OF = pb => [...pb.base.plans.recurrences]

async function gather(st) {
  const pb = st.pb, base = pb.base, today = st.today
  // Recurrences and the installments of the financings, from the same read model as Radar and Piano (one commitment each).
  const loans = (await cardsFor(null, today, base.plans, 366)) ?? []
  const items = distinctDues([...radarSummary(base.plans, null, null, today, 366).items, ...loans])
  const series = I.monthly(base.all, today, 36, { coverage: base.coverage })
  const capacity = R.savingCapacity(series)
  const goals = st.snap.goals.filter(g => g.def.kind === 'goal' && g.target !== null).map(g => ({ ...g, priority: priorityOf(pb.records, g.id) }))
  return { pb, base, today, items, series, capacity, goals }
}
function wishOf(g, x) {
  const others = x.goals.filter(o => o.id !== g.id && o.def.date && o.missing > 0n), othersNeeded = others.reduce((t, o) => t + (o.needed ?? 0n), 0n)
  const need = othersNeeded + (g.needed ?? 0n), monthly = x.capacity.available ? x.capacity.monthly : 0n
  return { ...g, capacity: x.capacity, others: others.length, othersNeeded, short: need > monthly ? need - monthly : 0n, timing: R.wishTiming({ missing: g.missing, capacity: x.capacity, othersNeeded, today: x.today }) }
}
const pages = {
  year: async (st, p) => {
    const x = await gather(st), reserves = x.pb.reserves.filter(r => r.state === 'active'), cur = x.today.slice(0, 4)
    const firstYear = x.series.find(m => m.available)?.month.slice(0, 4) ?? cur
    const years = [...new Set(x.series.map(m => m.month.slice(0, 4)))].filter(y => y >= firstYear)
    const provisions = R.provisions(PLAN_OF(x.pb), x.items, reserves, x.today)
    return V.yearView(st, { year: R.yearView(x.series, p.year ?? cur), years, seasonal: I.trends(x.base.all, x.today, { coverage: x.base.coverage }).seasonal, dues: R.dueYear(x.items, x.today), provisions, plan: R.allocationPlan(x.capacity, provisions, x.goals) })
  },
  wishes: async st => { const x = await gather(st), list = R.priorityOrder(x.goals.filter(g => isWish(g.id))).map(g => wishOf(g, x))
    return V.wishesView(st, list, { missing: list.reduce((t, w) => t + w.missing, 0n), saved: list.reduce((t, w) => t + w.accumulated, 0n) }) },
  wish: async (st, p) => { const x = await gather(st), g = x.goals.find(q => q.id === p.id); if (!g) return null
    const w = wishOf(g, x); return V.wishView(st, { ...w, sim: simulateOn(x.pb, p04.horizon, { amount: g.target, reserveId: g.accumulated > 0n ? g.id : null }) }) },
  'wish-edit': (st, p) => V.wishForm(st, p), trip: (st, p) => V.tripForm(st, tripOf(p, st.today)), pay: (st, p) => V.payForm(st, p), 'pay-result': (st, p) => V.payResult(st, p)
}
function tripOf(p, today) {
  const values = Object.values(p.parts).map(optional), bad = values.includes(null), total = bad ? null : values.reduce((a, b) => a + b, 0n), date = italianDate(p.dateText)
  const months = date && date > today ? Math.max(1, monthIndex(date.slice(0, 7)) - monthIndex(today.slice(0, 7))) : null
  return Object.assign(p, { total: total || null, date, monthly: total && months ? (total + BigInt(months) - 1n) / BigInt(months) : null })
}
export function installPlan(h) {
  const style = document.createElement('style'); style.textContent = scaled(V.PLAN_CSS); document.head.append(style)
  addPages(pages, { links: st => V.planLinks({ wishes: st.snap.goals.filter(g => isWish(g.id)).length }), forms: ['wish-edit', 'trip', 'pay'] })
  h.app.addEventListener('input', event => {
    const f = event.target.dataset?.field, p = top()
    if (!f?.startsWith('plan-') || !p) return
    const v = event.target.value, key = { 'plan-label': 'label', 'plan-price': 'priceText', 'plan-date': 'dateText', 'plan-three': 'threeText', 'plan-down': 'downText', 'plan-rate': 'rateText', 'plan-months': 'monthsText', 'plan-setup': 'setupText', 'plan-monthly': 'monthlyText' }[f]
    if (key) p[key] = v
    if (f.startsWith('plan-trip-')) p.parts[f.slice(10)] = v
    const slot = h.app.querySelector('[data-slot=trip]'); if (slot && p.name === 'trip') slot.innerHTML = V.tripTotal(tripOf(p, data.now().date))
  })
}
// R7: the priority is saved on the version the form was opened with, checked before the wish itself is written.
const priorityVersion = (records, id) => records.find(r => r.kind === 'm4-preference' && r.key === prioritySlot(id))?.version ?? 0
const samePriority = p => async () => { if (p.key && priorityVersion((await planningBase()).records, p.key) !== p.priorityVersion) throw Object.assign(new Error('Priorità cambiata'), { code: 'PLAN_VERSION_CONFLICT' }) }
async function setPriority(p, id, scope) {
  if (p.priority === p.priorityWas) return
  await data.commit({ id: nextId('w-pri'), action: 'personal.put', kind: 'preference', key: prioritySlot(id), expectedVersion: p.priorityVersion, value: { value: p.priority } }, scope)
}
const goalValue = (label, target, date) => ({ kind: 'goal', label, target: target.toString(), months: null, date, recurrenceId: null, usable: false })
const edit = async (id, shift = 0) => {
  const pb = await planningBase(), r = pb.ledger.get(id), today = pb.today
  const from = r.def.date && r.def.date > today ? r.def.date : today
  push({ name: 'wish-edit', key: id, version: r.version, label: r.def.label, priceText: euroText(BigInt(r.def.target)), dateText: shift ? dateText(addMonthsToDate(from, shift)) : dateText(r.def.date), priority: priorityOf(pb.records, id), priorityWas: priorityOf(pb.records, id), priorityVersion: priorityVersion(pb.records, id), error: null }, pb)
}
export const planActions = {
  'plan-year': (s, el) => { top().year = el.dataset.id },
  'plan-wish': async (s, el) => push({ name: 'wish', id: el.dataset.id }, await planningBase()),
  'plan-wish-new': async () => push({ name: 'wish-edit', key: null, version: 0, label: '', priceText: '', dateText: '', priority: 'media', priorityWas: 'media', priorityVersion: 0, error: null }, await planningBase()),
  'plan-wish-edit': (s, el) => edit(el.dataset.id), 'plan-postpone': (s, el) => edit(el.dataset.id, 3),
  'plan-priority': (s, el) => { top().priority = el.dataset.id },
  'plan-wish-save': async () => {
    const p = top(), label = p.label.trim(), price = parseEuro(p.priceText), date = p.dateText.trim() ? italianDate(p.dateText) : null
    p.error = !label ? 'Dai un nome.' : !price ? 'Indica il prezzo, per esempio 450,00.' : p.dateText.trim() && (!date || date <= data.now().date) ? 'La data deve essere valida e futura (gg/mm/aaaa).' : null
    if (p.error) return
    const id = p.key ?? 'w-' + nextId('d')
    if (await write(p, async () => { await saveReserve(id, p.version, goalValue(label, price, date), p.bound, samePriority(p)); await setPriority(p, id, p.bound) })) {
      p04.stack.pop(); if (!p.key) push({ name: 'wish', id }, { scope: p.bound }); p04.notice = 'Salvato.' }
  },
  'plan-trip': async () => push({ name: 'trip', label: 'Vacanze ' + (Number(data.now().date.slice(0, 4)) + 1), dateText: '', parts: { travel: '', stay: '', daily: '', other: '' }, error: null }, await planningBase()),
  'plan-trip-save': async () => {
    const p = tripOf(top(), data.now().date)
    p.error = !p.label.trim() ? 'Dai un nome.' : Object.values(p.parts).map(optional).includes(null) ? 'Controlla gli importi.' : !p.total ? 'Scrivi almeno un importo.' : !p.date || p.date <= data.now().date ? 'Indica una partenza futura (gg/mm/aaaa).' : null
    if (p.error) return
    const id = 'w-' + nextId('t')
    if (await write(p, () => saveReserve(id, 0, goalValue(p.label.trim(), p.total, p.date), p.bound))) { p04.stack.pop(); push({ name: 'wish', id }, { scope: p.bound }); p04.notice = 'Obiettivo creato: accantona quando vuoi.' }
  },
  // A reserve for a rare due, filled in and not saved: the person confirms it in the form of Riserve.
  'plan-provision': async (s, el) => { const pb = await planningBase(), r = PLAN_OF(pb).find(x => x.id === el.dataset.id); if (!r) return
    push({ name: 'reserve-edit', key: null, version: 0, kind: 'reserve', label: r.label.slice(0, 40), targetText: euroText(BigInt(r.minor)), dateText: '', monthsChoice: '6', monthsText: '', recurrenceId: r.id, usable: false, error: null }, pb) },
  'plan-allocate': async (s, el) => { const [id, minor] = el.dataset.id.split('|'), pb = await planningBase()
    push({ name: 'move', op: 'allocate', reserveId: id, text: euroText(BigInt(minor)), minor: BigInt(minor), to: null, error: null }, pb) },
  'plan-pay': async (s, el) => push({ name: 'pay', priceText: /^\d+$/.test(el.dataset.id ?? '') ? euroText(BigInt(el.dataset.id)) : '', threeText: '', downText: '', rateText: '', monthsText: '12', setupText: '', monthlyText: '', error: null }, await planningBase()),
  'plan-pay-run': async () => {
    const p = top(), price = parseEuro(p.priceText), fee = optional(p.threeText), down = optional(p.downText), setup = optional(p.setupText), monthlyFee = optional(p.monthlyText), months = Number(p.monthsText)
    const withLoan = p.rateText.trim() !== '', rate = withLoan ? parseDecimal(p.rateText, { allowZero: true }) : null
    p.error = !price ? 'Scrivi il prezzo.' : price < 3n ? 'Prezzo troppo basso.' : [fee, down, setup, monthlyFee].includes(null) ? 'Controlla gli importi.' : withLoan && (rate === null || decimal(rate) > decimal('100')) ? 'TAN non valido.' : withLoan && !(Number.isSafeInteger(months) && months >= 1 && months <= 480) ? 'Rate da 1 a 480.' : withLoan && down >= price ? 'L’anticipo deve essere inferiore al prezzo.' : null
    if (p.error) return
    const pb = await planningBase(), plans = pb.base.plans, today = pb.today
    const items = radarSummary(plans, null, pb.view, today, R.HORIZON_DAYS, await cardsFor(pb.view, today, plans, R.HORIZON_DAYS)).items
    push({ name: 'pay-result', price, options: R.paymentOptions({ price, today, three: { fee }, effective: radarLiquidity(pb.view), items, loan: withLoan ? { down, setup, monthlyFee, months, rate: decimal(rate) / 100n } : null }) }, pb)
  }
}
