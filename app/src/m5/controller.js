// Phase 03 · M5 Spending Intelligence (tab «analysis») and P03-T1/T2/T3 catalog (tab «catalog»): navigation stacks,
// state and actions. Wired by main.js in Phase 03 builds only. Derived analyses are memoised on the analytic base key
// (book · generation · revision) and on their own parameters: a render never recomputes an unchanged analysis.
import { scaled } from '../ui/scale.js'
import * as data from '../app/data.js'
import { invalidateHistory, italianDate } from '../history/controller.js'
import { analysisBase, baseScope, categoryCatalog, createCategory, dismissInsight, invalidateAnalysis, merchantLabel, retire, saveCategory, saveMerchant,
  saveRule, saveStructure, I, normalizeMerchant } from './source.js'
import * as V from './view.js'
import { CATEGORY_ICONS } from '../../../engine/phase03/commands.js'
import { say } from '../m34/controller.js'

let hooks
export const m5 = { stack: [], spec: null, notice: null, reviewMonth: null, scenarioBp: 0, cat: { stack: [], cls: 'expense', tab: 'merchants', notice: null, from: 'home' } }
const memo = new Map()
const derive = (base, name, params, f) => {
  const k = `${base.key}|${name}|${JSON.stringify(params)}`
  if (!memo.has(k)) { if (memo.size > 64) memo.clear(); memo.set(k, f()) }
  return memo.get(k)
}
export function invalidateM5() { invalidateAnalysis(); memo.clear() }
const top = () => m5.stack.at(-1)
const ctop = () => m5.cat.stack.at(-1)
// D87: every page is bound (`bound`) to the book and activation of the data it was opened on; its writes go only there.
const push = p => { p.bound ??= baseScope(); m5.stack.push(p); scrollTo?.(0, 0) }
const cpush = p => { p.bound ??= m5.cat.scope ?? baseScope(); m5.cat.stack.push(p); scrollTo?.(0, 0) }
const changed = () => Object.assign(new Error('Il libro attivo è cambiato'), { code: 'BOOK_CHANGED' })
// A page of another book or activation closes: nothing was written, the screens are read again from the active book.
function bookChanged(e) { m5.stack = m5.stack.slice(0, 1); m5.cat.stack = m5.cat.stack.slice(0, 1); m5.notice = say(e); m5.cat.notice = say(e); invalidateM5(); invalidateHistory() }
const unbound = e => ['BOOK_CHANGED', 'SCOPE_REQUIRED'].includes(e?.code)
const iso = date => date.split('-').reverse().join('/')

export function installM5(h) {
  hooks = h
  const style = document.createElement('style'); style.textContent = scaled(V.M5_CSS); document.head.append(style)
  h.app.addEventListener('input', event => {
    const field = event.target.dataset?.field
    if (!field) return
    const value = event.target.value
    if (field === 'm5-from') m5.fromText = value
    if (field === 'm5-to') m5.toText = value
    const cp = top()
    if (cp?.name === 'coverage') {
      if (field === 'cov-since') cp.sinceText = value
      if (field === 'cov-until') cp.untilText = value
      const g = event.target.dataset.id
      if (field === 'cov-gap-from') cp.gaps[Number(g)].fromText = value
      if (field === 'cov-gap-to') cp.gaps[Number(g)].toText = value
      return
    }
    const p = ctop()
    if (!p) return
    if (field === 'cat-label') p.label = value
    if (field === 'mer-name') p.label = value
    if (field === 'mer-aliases') p.aliasText = value
    if (field === 'rule-pattern') p.pattern = value
    const b = hooks.app.querySelector('[data-action="cat-save"], [data-action="mer-save"], [data-action="rule-save"]')
    if (b) b.disabled = p.busy || (field === 'cat-label' && !p.label.trim()) || (field === 'mer-name' && !p.label.trim()) || (field === 'rule-pattern' && (p.pattern.trim().length < 2 || !p.categoryId))
  })
}
export const m5Idle = () => !['classify', 'coverage'].includes(top()?.name) && !['category', 'merchant', 'rule'].includes(ctop()?.name)
export const m5Reset = () => { m5.stack = []; m5.cat.stack = []; memo.clear(); invalidateAnalysis() }

function names() { const c = data.choices(); return { category: x => c.categories?.[x] ?? x } }
const helpers = base => ({ merchant: key => merchantLabel(base, key) })

// ---------- Analysis ----------
// Same quality statement as Home and Movimenti (metric-quality, data.monthStatus): a period is incomplete while any of
// its months has differences to classify, with their amount. Memoised on the analytic base key.
async function periodQuality(base, period) {
  // The same statement as Home and Movimenti: reconciliation differences still open in the period (D76 «incomplete»).
  const c = base.coverage.range(period.from, period.to)
  const months = []
  for (let m = period.from.slice(0, 7); m <= period.to.slice(0, 7) && m <= base.today.slice(0, 7); ) {
    if (base.coverage.month(m).gap > 0n) months.push(m)
    const [y, mo] = m.split('-').map(Number); m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}` }
  return c.gap > 0n ? { quality: 'incomplete', gap: c.gap, months } : { quality: 'complete' }
}
async function state() {
  const base = await analysisBase()
  const today = base.today
  if (!m5.spec) m5.spec = { kind: 'month', value: today.slice(0, 7) }
  const C = { coverage: base.coverage }
  const overview = derive(base, 'overview', m5.spec, () => I.overview(base.all, m5.spec, today, C))
  const series = derive(base, 'monthly', 12, () => I.monthly(base.all, today, 12, C))
  const trends = derive(base, 'trends', 0, () => I.trends(base.all, today, C))
  const anomalies = derive(base, 'anomalies', 0, () => I.anomalies(base.all, today, C).filter(a => !base.isDismissed(a.key)))
  const opportunities = derive(base, 'opportunities', 0, () => I.opportunities(base.all, today, { ...C, subscriptions: base.subscriptions }).filter(o => !base.isDismissed(o.key)))
  const quality = await periodQuality(base, overview.period)
  return { base, today, spec: m5.spec, overview, series, trends, anomalies, opportunities, quality, declared: !!base.coverage.declaration, notice: m5.notice, fromText: m5.fromText ?? '', toText: m5.toText ?? '', error: m5.error }
}
export async function drawAnalysis() {
  if (!m5.stack.length) m5.stack = [{ name: 'overview' }]
  const st = await state()
  const n = names(), b = helpers(st.base)
  const p = top()
  switch (p.name) {
    case 'drill': return V.drillView(p, n)
    case 'trends': return V.trendsView(st, n)
    case 'anomalies': return V.anomaliesView(st, n, b)
    case 'anomaly': return V.anomalyView(p.item, n, b)
    case 'merchants': return V.merchantsView({ merchants: derive(st.base, 'merchants', 0, () => I.merchants(st.base.all, st.today)), limit: p.limit ?? 40 }, b)
    case 'merchant': return V.merchantView(p.item, n, b)
    case 'patterns': return V.patternsView({ patterns: derive(st.base, 'patterns', 0, () => I.patterns(st.base.all, st.today, { coverage: st.base.coverage })) }, n, b)
    case 'structure': return V.structureView({ ...st, structure: I.structure(st.base.all, st.overview.period), structureRows: structureRows(st.base) }, n)
    case 'classify': return V.classifyView(p, p.title, p.detail)
    case 'lifestyle': return V.lifestyleView({ lifestyle: derive(st.base, 'lifestyle', 0, () => I.lifestyle(st.base.all, st.today, { coverage: st.base.coverage })) }, n)
    case 'opportunities': return V.opportunitiesView(st, n, b)
    case 'opportunity': return V.opportunityView(p, n, b, I.simulate)
    case 'projection': return V.projectionView({ projection: derive(st.base, 'projection', m5.scenarioBp, () => projection(st.base, m5.scenarioBp)), scenarioBp: m5.scenarioBp })
    case 'coverage': return V.coverageView(p)
    case 'review': { const r = derive(st.base, 'review', m5.reviewMonth, () => review(st.base, m5.reviewMonth)); return V.reviewView({ review: r, quality: await periodQuality(st.base, r.overview.period) }, n, b) }
    default: return V.overviewView(st, n)
  }
}
// Annual projection: recurrences still due this year (no double count: their merchants and linked movements are left
// out of the historical average).
async function radarItems(base) {
  const { radarSummary } = await import('../m34/source.js')
  const days = Math.max(1, Math.round((Date.parse(base.today.slice(0, 4) + '-12-31T00:00:00Z') - Date.parse(base.today + 'T00:00:00Z')) / 86400000))
  return radarSummary(base.plans, null, null, base.today, days).items
}
let radarCache = { key: null, items: [] }
function projection(base, scenarioBp) {
  const covered = new Set(base.plans.recurrences.map(r => normalizeMerchant(r.label)))
  const coveredIds = new Set(Object.values(base.plans.decisions).flatMap(x => Object.values(x ?? {})).map(d => d?.eventId).filter(Boolean))
  return I.projection(base.all, base.today, { recurring: radarCache.key === base.key ? radarCache.items : [], coveredMerchants: covered, coveredIds, scenarioBp, coverage: base.coverage })
}
function review(base, month) {
  const overdue = (radarCache.key === base.key ? radarCache.items : []).filter(i => i.status === 'overdue')
  return I.review(base.all, month, base.today, { subscriptions: base.subscriptions, overdue, closedThrough: base.closedThrough, coverage: base.coverage,
    dismissedAnomalies: base.isDismissed, dismissedOpportunities: base.isDismissed })
}
async function ensureRadar(base) {
  if (radarCache.key === base.key) return
  // Overdue dues of the past year too (to verify in the review), and the dues still to come this year.
  const { radarSummary, distinctDues } = await import('../m34/source.js')
  const from = base.today.slice(0, 4) + '-01-01'
  const past = radarSummary(base.plans, null, null, from, Math.round((Date.parse(base.today + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000)).items
  radarCache = { key: base.key, items: distinctDues([...past.filter(i => i.date < base.today), ...await radarItems(base)]) }
}
function structureRows(base) {
  // Every active expense category, the custom ones (P03-T2) included, with the reason of its classification (D74).
  return data.choices().expenseCategories.map(id => ({ id, ...base.structureOf({ id: '-' }, id) }))
}
const linesOf = (base, ids) => {
  const set = new Set(ids)
  const byId = new Map()
  for (const l of base.all) if (set.has(l.id)) { const x = byId.get(l.id) ?? { id: l.id, date: l.date, reason: base.h.byId.get(l.id)?.reason ?? '', categoryId: l.categoryId, minor: 0n,
    classifiable: l.class === 'expense' && l.purchase, structure: [l.nature && { fixed: 'fissa', variable: 'variabile' }[l.nature], l.need && { essential: 'essenziale', discretionary: 'discrezionale' }[l.need]].filter(Boolean).join(', ') }
    x.minor += l.class === 'expense' ? -l.minor : l.minor; byId.set(l.id, x) }
  return [...byId.values()].sort((a, b) => (a.date < b.date ? 1 : -1))
}

export const m5Actions = {
  analysis: () => { hooks.ui.tab = 'analysis'; hooks.ui.sheet = null; m5.stack = [{ name: 'overview' }]; m5.notice = null; scrollTo?.(0, 0) },
  'm5-home': () => { hooks.ui.tab = 'home'; m5.stack = [] },
  'm34-back-m5': () => { if (m5.stack.length > 1) m5.stack.pop(); else hooks.ui.tab = 'home'; scrollTo?.(0, 0) },
  'm5-kind': (s, el) => {
    const today = data.now().date, kind = el.dataset.id
    if (kind === 'custom') { m5.custom = true; m5.fromText ??= iso(today.slice(0, 8) + '01'); m5.toText ??= iso(today); m5.spec = { kind: 'custom', from: today.slice(0, 8) + '01', to: today }; return }
    m5.spec = kind === 'month' ? { kind, value: today.slice(0, 7) } : kind === 'quarter' ? { kind, value: `${today.slice(0, 4)}-Q${Math.ceil(Number(today.slice(5, 7)) / 3)}` } : { kind, value: today.slice(0, 4) }
  },
  'm5-custom': () => {
    const from = italianDate(m5.fromText ?? ''), to = italianDate(m5.toText ?? '')
    if (!from || !to || from > to) { m5.error = 'Intervallo non valido: due date gg/mm/aaaa, la prima non successiva alla seconda.'; return }
    m5.error = null; m5.spec = { kind: 'custom', from, to }
  },
  'm5-shift': (s, el) => {
    const step = Number(el.dataset.id), sp = m5.spec
    if (sp.kind === 'month') { const [y, m] = sp.value.split('-').map(Number); const t = y * 12 + m - 1 + step; m5.spec = { kind: 'month', value: `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}` } }
    else if (sp.kind === 'quarter') { const [y, q] = sp.value.split('-Q').map(Number); const t = y * 4 + q - 1 + step; m5.spec = { kind: 'quarter', value: `${Math.floor(t / 4)}-Q${t % 4 + 1}` } }
    else if (sp.kind === 'year') m5.spec = { kind: 'year', value: String(Number(sp.value) + step) }
  },
  'm5-go': async (s, el) => {
    const name = el.dataset.id
    const base = await analysisBase()
    if (name === 'review') { m5.reviewMonth ??= base.today.slice(0, 7); await ensureRadar(base) }
    if (name === 'projection') await ensureRadar(base)
    push({ name })
  },
  'm5-review-shift': (s, el) => { const [y, m] = m5.reviewMonth.split('-').map(Number); const t = y * 12 + m - 1 + Number(el.dataset.id); m5.reviewMonth = `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}` },
  'm5-scenario': (s, el) => { m5.scenarioBp = Number(el.dataset.id) },
  // D76: the coverage declaration — once, then daily use needs no confirmation.
  'm5-coverage': async () => {
    const { readCoverage } = await import('../p03/coverage.js')
    const c = await readCoverage()
    const d = c.declaration
    push({ name: 'coverage', version: c.version, sinceText: d ? iso(d.since) : '', untilText: d?.until ? iso(d.until) : '', gaps: (d?.gaps ?? []).map(g => ({ fromText: iso(g.from), toText: iso(g.to) })), error: null, busy: false })
  },
  'm5-gap-add': () => { const p = top(); if (p.gaps.length < 50) p.gaps.push({ fromText: '', toText: '' }) },
  'm5-gap-remove': (s, el) => { top().gaps.splice(Number(el.dataset.id), 1) },
  'm5-coverage-save': async () => {
    const p = top()
    if (p.busy) return
    const since = italianDate(p.sinceText ?? ''), until = p.untilText?.trim() ? italianDate(p.untilText) : null
    const gaps = p.gaps.map(g => ({ from: italianDate(g.fromText), to: italianDate(g.toText) }))
    const today = data.now().date
    p.error = !since ? 'Scrivi la data da cui registri tutti i movimenti (gg/mm/aaaa).' : since > today ? 'La data non può essere futura.'
      : p.untilText?.trim() && (!until || until < since) ? 'La fine deve essere una data valida, non precedente all’inizio.'
      : gaps.some(g => !g.from || !g.to || g.from > g.to || g.from < since || (until && g.to > until)) ? 'Ogni periodo escluso deve avere due date valide, dentro la copertura.' : null
    if (p.error) return
    p.busy = true
    try {
      const { saveCoverage } = await import('../p03/coverage.js')
      await saveCoverage(p.version, { since, until, gaps }, p.bound)
      invalidateM5(); m5.stack.pop(); m5.notice = 'Copertura registrata: le analisi usano solo i periodi confermati.'
    } catch (e) { if (unbound(e)) bookChanged(e); else p.error = say(e) } finally { p.busy = false }
  },
  'm5-more': () => { const p = top(); p.limit = (p.limit ?? 40) + 40 },
  'm5-drill': async (s, el) => {
    const base = await analysisBase()
    const p = top()
    const period = p.name === 'review' ? I.period({ kind: 'month', value: m5.reviewMonth }, base.today) : I.period(m5.spec, base.today)
    const ids = I.movementsOf(base.all, period, { groupId: el.dataset.id, cls: 'expense' })
    const movements = linesOf(base, ids).map(m => ({ ...m, minor: base.all.filter(l => l.id === m.id && l.groupId === el.dataset.id && l.class === 'expense').reduce((t, l) => t - l.minor, 0n) }))
    push({ name: 'drill', title: names().category(el.dataset.id), subtitle: V.periodLabel(period), movements, total: -movements.reduce((t, m) => t + m.minor, 0n) })
  },
  'm5-drill-merchant': async (s, el) => {
    const base = await analysisBase()
    const ids = [...new Set(base.all.filter(l => l.merchant === el.dataset.id && l.class === 'expense').map(l => l.id))]
    const movements = linesOf(base, ids)
    push({ name: 'drill', title: merchantLabel(base, el.dataset.id), subtitle: 'Tutti i periodi', movements, total: -movements.reduce((t, m) => t + m.minor, 0n) })
  },
  'm5-open': async (s, el) => {
    const [kind, a] = el.dataset.id.split('|')
    const st = await state()
    if (kind === 'anomaly') { const item = st.anomalies[Number(a)]; push({ name: 'anomaly', item: { ...item, movements: item.movementIds.map(id => st.base.h.byId.get(id)).filter(Boolean) } }) }
    if (kind === 'merchant') push({ name: 'merchant', item: derive(st.base, 'merchants', 0, () => I.merchants(st.base.all, st.today))[Number(a)] })
    if (kind === 'opportunity') { const item = st.opportunities[Number(a)]; push({ name: 'opportunity', item, reductionBp: item.reductionBp ?? 2000 }) }
    if (kind === 'structure') {
      const row = structureRows(st.base).find(r => r.id === a)
      const rec = st.base.plans.records.find(r => r.kind === 'structure' && r.key === a)
      push({ name: 'classify', scope: 'category', key: a, version: rec?.version ?? 0, nature: row.nature, need: row.need, origin: row.origin, reason: row.reason,
        title: names().category(a), detail: 'Classificazione della categoria: vale per tutte le sue spese, salvo eccezioni sui singoli movimenti.' })
    }
  },
  'm5-classify': async (s, el) => {
    const base = await analysisBase()
    const m = base.h.byId.get(el.dataset.id)
    const line = base.all.find(l => l.id === el.dataset.id && l.class === 'expense')
    const rec = base.plans.records.find(r => r.kind === 'structure' && r.key === el.dataset.id)
    const why = base.structureOf(m, line?.categoryId)
    push({ name: 'classify', scope: 'movement', key: el.dataset.id, version: rec?.version ?? 0, nature: line?.nature ?? null, need: line?.need ?? null, origin: line?.structureOrigin, reason: why.reason,
      title: m?.reason || 'Movimento', detail: `Solo questo movimento · ${V.periodLabel({ kind: 'custom', from: m.date, to: m.date })}` })
  },
  'm5-nature': (s, el) => { const p = top(); p.nature = el.dataset.id || null },
  'm5-need': (s, el) => { const p = top(); p.need = el.dataset.id || null },
  'm5-classify-save': async () => {
    const p = top()
    if (p.busy) return
    p.busy = true
    try { await saveStructure(p.key, p.bound, { scope: p.scope, nature: p.nature, need: p.need }, p.version); invalidateM5(); m5.stack.pop() }
    catch (e) { if (unbound(e)) bookChanged(e); else p.error = say(e) } finally { p.busy = false }
  },
  'm5-reduction': (s, el) => { top().reductionBp = Number(el.dataset.id) },
  'm5-dismiss': async () => {
    const p = top(), item = p.item
    try { await dismissInsight(item.key, item.reason ?? item.type, p.bound); invalidateM5(); m5.stack.pop(); m5.notice = 'Segnalazione ignorata: non verrà più proposta.' }
    catch (e) { if (unbound(e)) bookChanged(e); else m5.notice = say(e) }
  },

  // ---------- Catalog ----------
  catalog: (s, el) => {
    const from = hooks.ui.tab
    hooks.ui.tab = 'catalog'; hooks.ui.sheet = null
    m5.cat.from = from === 'catalog' ? m5.cat.from : from
    m5.cat.root = el?.dataset.id === 'merchants' ? 'merchants' : 'categories'
    m5.cat.stack = [{ name: m5.cat.root }]; m5.cat.notice = null; scrollTo?.(0, 0)
  },
  'catalog-back': () => { hooks.ui.tab = ['analysis', 'movements'].includes(m5.cat.from) ? m5.cat.from : 'home'; m5.cat.stack = [] },
  'm34-back-cat': () => { if (m5.cat.stack.length > 1) m5.cat.stack.pop(); else m5Actions['catalog-back'](); scrollTo?.(0, 0) },
  'cat-class': (s, el) => { m5.cat.cls = el.dataset.id },
  'cat-new': () => cpush({ name: 'category', key: null, version: 0, label: '', icon: 'shopping', parentId: null, cls: m5.cat.cls, archived: false, icons: CATEGORY_ICONS, order: 0 }),
  'cat-open': async (s, el) => {
    const catalog = await categoryCatalog(), c = catalog.find(x => x.id === el.dataset.id)
    cpush({ name: 'category', key: c.id, version: c.version, label: c.label, icon: c.icon ?? 'shopping', parentId: c.parentId, cls: c.class, archived: c.archived, order: c.order, icons: CATEGORY_ICONS, bound: catalog.scope })
  },
  'cat-icon': (s, el) => { ctop().icon = el.dataset.id },
  'cat-new-class': (s, el) => { const p = ctop(); p.cls = el.dataset.id; p.parentId = null },
  'cat-parent': (s, el) => { ctop().parentId = el.dataset.id || null },
  'cat-move': async (s, el) => {
    // Order: the category swaps place with its neighbour of the same level and class (two versioned writes).
    const p = ctop()
    const catalog = await categoryCatalog()
    const list = catalog.filter(c => c.class === p.cls && (c.parentId ?? null) === (p.parentId ?? null) && !c.archived)
    const i = list.findIndex(c => c.id === p.key), j = i + Number(el.dataset.id)
    if (i < 0 || j < 0 || j >= list.length) return
    try {
      if (!data.sameScope(catalog.scope, p.bound)) throw changed()
      const value = c => ({ label: c.label, icon: c.icon ?? 'shopping', parentId: c.parentId, archived: c.archived })
      const orders = list.map((c, k) => k * 10)
      ;[orders[i], orders[j]] = [orders[j], orders[i]]
      for (const [k, c] of list.entries()) if (c.order !== orders[k]) await saveCategory(c.id, c.version, { ...value(c), order: orders[k] }, p.bound)
      p.order = orders[i]; p.version = (await categoryCatalog()).find(c => c.id === p.key).version
      invalidateM5(); invalidateHistory()
    } catch (e) { if (unbound(e)) bookChanged(e); else p.error = say(e) }
  },
  'cat-save': async () => {
    const p = ctop()
    if (p.busy || !p.label.trim()) return
    p.busy = true
    try {
      if (p.key) await saveCategory(p.key, p.version, { label: p.label.trim(), icon: p.icon, parentId: p.parentId, order: p.order, archived: p.archived }, p.bound)
      else {
        const catalog = await categoryCatalog()
        if (!data.sameScope(catalog.scope, p.bound)) throw changed()
        const list = catalog.filter(c => c.class === p.cls)
        await createCategory({ label: p.label.trim(), cls: p.cls, icon: p.icon, parentId: p.parentId, order: (list.reduce((m, c) => Math.max(m, c.order), 0) + 10) % 10000 }, p.bound)
      }
      invalidateM5(); invalidateHistory(); m5.cat.stack.pop(); m5.cat.notice = null
    } catch (e) { if (unbound(e)) bookChanged(e); else p.error = CAT_MESSAGES[e.code] ?? say(e) } finally { p.busy = false }
  },
  'cat-archive': async (s, el) => {
    const p = ctop()
    try {
      await saveCategory(p.key, p.version, { label: p.label.trim(), icon: p.icon, parentId: p.parentId, order: p.order, archived: el.dataset.id === 'archive' }, p.bound)
      invalidateM5(); invalidateHistory(); m5.cat.stack.pop()
      m5.cat.notice = el.dataset.id === 'archive' ? 'Categoria archiviata: resta nello storico, non si sceglie per nuove spese.' : 'Categoria ripristinata.'
    } catch (e) { if (unbound(e)) bookChanged(e); else p.error = CAT_MESSAGES[e.code] ?? say(e) }
  },
  'mer-tab': (s, el) => { m5.cat.tab = el.dataset.id },
  'mer-new': () => cpush({ name: 'merchant', key: null, version: 0, label: '', aliasText: '', categoryId: null, state: 'active', movements: [], total: 0n }),
  'mer-open': async (s, el) => {
    const base = await analysisBase()
    const r = base.plans.records.find(x => x.kind === 'merchant' && x.key === el.dataset.id)
    const ids = [...new Set(base.all.filter(l => l.merchant === 'M:' + r.key).map(l => l.id))]
    const movements = ids.map(id => base.h.byId.get(id)).filter(Boolean).sort((a, b) => (a.date < b.date ? 1 : -1))
    cpush({ name: 'merchant', key: r.key, version: r.version, label: r.value.name, aliasText: r.value.aliases.map(a => a.pattern).join(', '), categoryId: r.value.categoryId ?? null,
      state: r.state, movements, total: movements.reduce((t, m) => t - m.effect, 0n), origins: new Map(r.value.aliases.map(a => [a.pattern, a])) })
  },
  'mer-cat': (s, el) => { ctop().categoryId = el.dataset.id || null },
  'mer-save': async () => {
    const p = ctop()
    if (p.busy) return
    const patterns = [...new Set(p.aliasText.split(',').map(x => normalizeMerchant(x)).filter(Boolean))].slice(0, 20)
    const aliases = patterns.map(pattern => p.origins?.get(pattern) ?? { pattern, match: 'prefix', origin: 'user' })
    if (!aliases.length) aliases.push({ pattern: normalizeMerchant(p.label), match: 'prefix', origin: 'user' })
    p.busy = true
    try {
      await saveMerchant(p.key ?? 'm-' + crypto.randomUUID().slice(0, 13), p.state === 'active' ? p.version : p.version, { name: p.label.trim(), aliases, categoryId: p.categoryId }, p.bound)
      invalidateM5(); m5.cat.stack.pop()
    } catch (e) { if (unbound(e)) return bookChanged(e); p.error = e.code === 'META_ALIAS_COLLISION' ? 'Un alias appartiene già a un altro esercente: nessuna fusione automatica, cambialo o modifica l’altro.' : say(e) } finally { p.busy = false }
  },
  'mer-retire': async () => { const p = ctop(); try { await retire('merchant', p.key, p.version, p.bound); invalidateM5(); m5.cat.stack.pop() } catch (e) { if (unbound(e)) bookChanged(e); else p.error = say(e) } },
  'rule-new': () => cpush({ name: 'rule', key: null, version: 0, pattern: '', direction: 'out', categoryId: null, state: 'active' }),
  'rule-open': async (s, el) => {
    const base = await analysisBase()
    const r = base.plans.records.find(x => x.kind === 'rule' && x.key === el.dataset.id)
    cpush({ name: 'rule', key: r.key, version: r.version, pattern: r.value.pattern, direction: r.value.direction, categoryId: r.value.categoryId, state: r.state })
  },
  'rule-dir': (s, el) => { const p = ctop(); p.direction = el.dataset.id; p.categoryId = null },
  'rule-cat': (s, el) => { ctop().categoryId = el.dataset.id },
  'rule-save': async () => {
    const p = ctop()
    const pattern = normalizeMerchant(p.pattern)
    if (p.busy || pattern.length < 2 || !p.categoryId) return
    p.busy = true
    try {
      // A correction replaces the rule (new version); a retired rule is reactivated by the same write.
      await saveRule(p.key ?? 'r-' + crypto.randomUUID().slice(0, 13), p.version, { pattern, direction: p.direction, categoryId: p.categoryId }, p.bound)
      invalidateM5(); m5.cat.stack.pop()
    } catch (e) { if (unbound(e)) bookChanged(e); else p.error = say(e) } finally { p.busy = false }
  },
  'rule-retire': async () => { const p = ctop(); try { await retire('rule', p.key, p.version, p.bound); invalidateM5(); m5.cat.stack.pop() } catch (e) { if (unbound(e)) bookChanged(e); else p.error = say(e) } }
}
const CAT_MESSAGES = { CATEGORY_HIERARCHY_INVALID: 'Due livelli al massimo, stessa natura (spesa o entrata).', CATEGORY_HAS_ACTIVE_CHILDREN: 'Archivia prima le sue sottocategorie.',
  META_VERSION_CONFLICT: 'La categoria è cambiata nel frattempo: riapri e riprova.', ACCOUNT_OPENING_NOT_ALLOWED: 'Impossibile creare la categoria nel periodo chiuso.' }

export async function drawCatalog() {
  if (!m5.cat.stack.length) m5.cat.stack = [{ name: m5.cat.root ?? 'categories' }]
  const p = ctop()
  const n = names()
  const c = data.choices()
  if (p.name === 'categories' || p.name === 'category') {
    const catalog = await categoryCatalog()
    m5.cat.scope = catalog.scope // D87: a page opened on this list is bound to its book
    const st = { catalog, cls: m5.cat.cls, notice: m5.cat.notice }
    return p.name === 'category' ? V.categoryForm(p, st) : V.categoriesView(st)
  }
  const base = await analysisBase()
  const st = { records: base.plans.records, tab: m5.cat.tab, notice: m5.cat.notice, categories: [...c.expenseCategories, ...c.incomeCategories], income: c.incomeCategories }
  if (p.name === 'merchant') return V.merchantForm(p, st, n)
  if (p.name === 'rule') return V.ruleForm(p, st, n)
  return V.merchantsCatalogView(st, n)
}

// Home link: one static row (no analysis at Home render: the history is read only when Analisi opens).
export async function homeAnalysis() {
  try {
    const { readCoverage } = await import('../p03/coverage.js')
    const c = await readCoverage()
    return V.analysisRow(c.declaration || c.closed.length ? 'Spese, andamenti, esercenti e revisione mensile' : 'Copertura non dichiarata: alcune metriche N/D')
  } catch { return V.analysisRow('Spese, andamenti, esercenti e revisione mensile') }
}
