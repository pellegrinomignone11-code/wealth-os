// M2 · Wealth Intelligence 1.0 — the inputs of the checks, gathered from the read models the app already has (Analisi,
// Radar, Piano, Patrimonio): nothing is computed twice. Read-only. The two choices of the person (ignore a signal, switch a
// check off) are «dismissal» records, the kind the engine already keeps for Analisi and Radar suggestions.
import * as data from '../app/data.js'
import * as I from '../../../engine/phase03/insights.js'
import { analysisBase, merchantLabel, nextId, normalizeMerchant, retire } from '../m5/source.js'
import { cardsFor, distinctDues, radarLiquidity, radarSummary, slug } from '../m34/source.js'
import { planningBase, snapshotOf } from '../p04/source.js'
import { wealthCore } from '../p05/source.js'
import { TYPE } from '../p05/view.js'
import { evaluate, LIMITS, RULES, subscriptionSpending } from './rules.js'

const OFF = 'insight-off:'
const keyOf = key => slug('m5:' + key) // the same key as Analisi: a signal ignored there is ignored here, and the other way round
let cache = null
// M4: dates without an amount and conditions about to end, inside the notice chosen (30 days for the conditions).
function reminders(records, today) {
  const active = records.filter(r => r.state === 'active'), methods = data.choices().methods ?? {}
  return [...active.filter(r => r.kind === 'm4-deadline' && r.value.recurrenceId === null && !(r.value.doneOn && r.value.every === null)).map(r => ({ id: r.key, label: r.value.label, date: r.value.date, notice: r.value.notice, go: ['tl-open', 'deadlines'] })),
    ...active.filter(r => r.kind === 'm4-terms').flatMap(r => [['promoUntil', 'fine del tasso promozionale'], ['cashbackUntil', 'fine del cashback']].filter(([k]) => r.value[k] && r.value[k] >= today).map(([k, t]) => ({ id: r.key + ':' + k, label: `${methods[r.key]?.label ?? 'Conto'}, ${t}`, date: r.value[k], notice: 30, go: ['tl-open', 'costs'] })))]
}
export const invalidateInsights = () => { cache = null }
export const cached = () => cache

export async function insights() {
  const base = await analysisBase(), today = base.today
  if (cache?.key === base.key && cache.today === today) return cache
  const pb = await planningBase(), snap = snapshotOf(pb, 'month')
  const { model } = await wealthCore()
  const view = await data.store.engine.accountsView()
  const cards = await cardsFor(view, today, base.plans, LIMITS.liquidityDays)
  const radar = radarSummary(base.plans, radarLiquidity(view), view, today, LIMITS.liquidityDays, cards)
  const C = { coverage: base.coverage }
  const anomalies = I.anomalies(base.all, today, C)
  const recurrences = base.plans.recurrences, byId = new Map([...recurrences, ...base.plans.retired].map(r => [r.id, r]))
  const first = new Map()
  for (const i of radar.items) if (i.date >= today && !first.has(i.recurrenceId)) first.set(i.recurrenceId, i.date)
  const choices = data.choices(), category = id => choices.categories?.[id] ?? id
  const merchant = key => merchantLabel(base, key)
  const confirmed = I.monthly(base.all, today, 13, C).filter(m => m.complete && m.coverage.status === 'confirmed').map(m => m.month)
  // The last month over that has movements: its review, with the figures of Analisi.
  const lastMonth = [...new Set(base.all.map(l => l.month))].filter(m => m < today.slice(0, 7)).sort().at(-1) ?? null
  const review = lastMonth ? I.review(base.all, lastMonth, today, { subscriptions: base.subscriptions, overdue: distinctDues(radar.items).filter(i => i.status === 'overdue'), closedThrough: base.closedThrough, ...C }) : null
  const feeFrom = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 8)}01`
  const feeLines = base.all.filter(l => l.class === 'expense' && l.categoryId === 'fees' && l.date >= feeFrom && l.date <= today)
  const feeBy = new Map(); for (const l of feeLines) feeBy.set(l.merchant ?? null, (feeBy.get(l.merchant ?? null) ?? 0n) + l.minor)
  const start = feeLines.reduce((m, l) => l.date < m ? l.date : m, today)
  const span = Math.max(1, (Number(today.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(start.slice(5, 7)) + 1)
  const positions = model.positions.filter(p => p.state === 'active').map(p => ({ ...p, typeLabel: TYPE[p.type] ?? 'Altro' }))
  const input = {
    today, category, merchant, normalize: normalizeMerchant, type: k => TYPE[k] ?? k,
    forecast: radar.forecast, items: distinctDues(radar.items), reminders: reminders(base.plans.records, today), noticeOf: id => base.plans.records.find(r => r.kind === 'm4-deadline' && r.state === 'active' && r.value.recurrenceId === id)?.value.notice ?? null, frequencyOf: id => byId.get(id)?.schedule.frequency ?? 'monthly',
    budget: snap.budget, subscriptions: base.subscriptions, anomalies, enough: base.all.filter(l => l.class === 'expense' && l.purchase).length >= I.THRESHOLDS.anomalyHistory,
    recurrences, financings: model.financings, nextOf: id => first.get(id) ?? null,
    declared: Boolean(base.coverage.declaration || base.coverage.closed?.length), gap: base.coverage.range(today.slice(0, 7) + '-01', today).gap ?? 0n, liquidityComplete: pb.liquidity.complete,
    unknownCards: pb.cards.filter(c => c.estimated && c.amount > 0n).map(c => ({ id: c.cardId ?? c.key, label: c.label })), noValue: positions.filter(p => p.quality.state === 'nd').map(p => p.label),
    autonomy: snap.autonomy, goalMonths: snap.emergencyId ? pb.ledger.get(snap.emergencyId).def.months : null,
    review: review && { ...review, toVerify: review.toVerify.length, variations: review.variations.map(v => ({ ...v, label: category(v.id) })) },
    trends: I.trends(base.all, today, C), covered: confirmed.length > I.THRESHOLDS.averageMonths, patterns: I.patterns(base.all, today, C),
    goals: snap.goals.filter(g => g.def.kind !== 'emergency' && g.target !== null),
    fees: { known: choices.expenseCategories.includes('fees'), total: feeLines.reduce((t, l) => t + l.minor, 0n), from: feeLines.length ? start : feeFrom, to: today, months: span, ids: [...new Set(feeLines.map(l => l.id))],
      byMerchant: [...feeBy].sort((a, b) => b[1] > a[1] ? 1 : -1) },
    positions, drift: model.drift, instruments: positions.filter(p => p.class === 'instrument'), totalInvestments: model.totalInvestments,
    indicators: model.indicators, purchases: base.all.filter(l => l.class === 'expense' && l.purchase).length
  }
  const records = new Map(base.plans.records.filter(r => r.kind === 'dismissal').map(r => [r.key, r]))
  const active = k => records.get(k)?.state === 'active'
  const disabled = new Set(RULES.map(([id]) => id).filter(id => base.plans.records.some(r => r.kind === 'm4-preference' && r.state === 'active' && r.key === OFF + id && r.value.value === 'yes')))
  const result = evaluate(input, { disabled, dismissed: k => active(keyOf(k)) })
  const hiddenKeys = new Set(evaluate(input, { disabled }).signals.filter(s => active(keyOf(s.key))).map(s => s.key))
  const subscriptionIds = new Set([...recurrences.filter(r => r.kind === 'subscription' && r.categoryId).map(r => r.categoryId), 'subscriptions'])
  cache = { key: base.key, today, scope: base.scope, base, records, ...result, hidden: evaluate(input, { disabled }).signals.filter(s => hiddenKeys.has(s.key)),
    subscriptions: subscriptionSpending(base.all, confirmed, subscriptionIds), opportunities: I.opportunities(base.all, today, { ...C, subscriptions: base.subscriptions }).filter(o => !base.isDismissed(o.key)) }
  return cache
}

async function mark(key, label, on, scope) {
  const st = await insights(), k = keyOf(key), old = st.records.get(k)
  cache = null
  if (on) { if (old?.state === 'active') return
    return data.commit({ id: nextId('wi-dis'), action: 'meta.put', kind: 'dismissal', key: k, expectedVersion: old?.version ?? 0, value: { label: label.slice(0, 80) } }, scope) }
  if (old?.state === 'active') return retire('dismissal', k, old.version, scope)
}
export const ignore = (signal, scope) => mark(signal.key, signal.title, true, scope)
export const restore = (signal, scope) => mark(signal.key, signal.title, false, scope)
export async function toggleRule(id, off, scope) {
  const old = (await insights()).base.plans.records.find(r => r.kind === 'm4-preference' && r.key === OFF + id)
  cache = null
  return data.commit({ id: nextId('wi-off'), action: 'personal.put', kind: 'preference', key: OFF + id, expectedVersion: old?.version ?? 0, value: { value: off ? 'yes' : 'no' } }, scope)
}
