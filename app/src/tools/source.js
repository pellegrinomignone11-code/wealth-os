// M4–M5 · what the pages read, from the read models the app already has, and the writes of the personal data (engine
// commands personal.put / personal.retire and, for amounts, the existing recurrence and asset-link commands).
import * as data from '../app/data.js'
import * as I from '../../../engine/phase03/insights.js'
import { addDays, dayDiff, occurrences } from '../../../engine/phase03/radar.js'
import { balancesAt, classify } from '../../../engine/phase05/wealth.js'
import { decimal, shareOf } from '../../../engine/phase05/decimal.js'
import { analysisBase, merchantLabel, nextId } from '../m5/source.js'
import { distinctDues, radarSummary, saveRecurrence } from '../m34/source.js'
import { planningBase, snapshotOf } from '../p04/source.js'
import { wealthCore } from '../p05/source.js'
import * as R from './rules.js'

export { nextId, saveRecurrence }
// R7: `still` says whether what the person saw when the action was prepared is still true. It is asked on the revision the
// engine writes at (data.commit): when the answer is no nothing is written, never the action moved onto the newer data.
const bound = still => still ? async () => { if (!still(await toolsBase())) throw Object.assign(new Error('Dato cambiato'), { code: 'PERSONAL_VERSION_CONFLICT' }) } : null
export const put = (kind, key, expectedVersion, value, scope, still) => data.commit({ id: nextId('m4'), action: 'personal.put', kind, key, expectedVersion, value }, scope, bound(still))
export const retire = (kind, key, expectedVersion, scope, still) => data.commit({ id: nextId('m4'), action: 'personal.retire', kind, key, expectedVersion }, scope, bound(still))
const EMPTY = { annualFee: null, withdrawalFee: null, paymentFee: null, foreignFee: null, cashbackCap: null, cashbackMinimum: null, withdrawalBps: null, paymentBps: null, foreignBps: null, fxBps: null, cashbackBps: null, creditBps: null,
  promoBps: null, promoUntil: null, cashbackUntil: null, source: '', verifiedOn: null }
export const personal = (records, kind) => records.filter(r => r.kind === 'm4-' + kind && r.state === 'active')
export const version = (records, kind, key) => records.find(r => r.kind === 'm4-' + kind && r.key === key)?.version ?? 0
const abs = n => n < 0n ? -n : n

export async function toolsBase() {
  const base = await analysisBase(), records = base.plans.records, today = base.today
  const items = distinctDues(radarSummary(base.plans, null, null, today, 800).items).filter(i => !i.confirmed && !i.settled && i.status !== 'skipped').sort((a, b) => a.date < b.date ? -1 : 1)
  const nextDue = id => items.find(i => i.recurrenceId === id) ?? laterDue(base.plans, id, today)
  return { base, records, today, scope: base.scope, nextDue, deadlines: R.deadlineList(personal(records, 'deadline'), nextDue, today) }
}
// R2: whether a deadline is over never depends on how far the app looks ahead. Without a due in the window above: the next
// one of the plan, whatever its date (read with the rules of the Radar, decisions included); { date: null } while the plan
// is suspended or its dues are kept elsewhere; null only when no due is left (paid, skipped, ended or deleted).
function laterDue(plans, id, today) {
  const r = plans.recurrences.find(x => x.id === id)
  if (!r) return null
  const decisions = Object.entries(plans.decisions[id] ?? {}), end = [r.until, r.state === 'ended' ? r.endedOn : null].filter(Boolean).sort()[0] ?? null
  const dues = occurrences(r.schedule, addDays(today, 1), '9999-12-31', { until: end, limit: decisions.length + 1 }).map(x => x.due).filter(d => d.length === 10)
  const last = [...dues, ...decisions.filter(([, d]) => d?.state === 'postponed').map(([, d]) => d.date)].sort().at(-1)
  if (!last || last <= today) return null
  const open = radarSummary({ ...plans, recurrences: [r], retired: [] }, null, null, today, dayDiff(today, last)).items.filter(i => !i.confirmed && !i.settled && i.status !== 'skipped').sort((a, b) => a.date < b.date ? -1 : 1)[0]
  return open ?? (dues.some(d => !plans.decisions[id]?.[d]) ? { date: null, amount: null, estimated: false } : null)
}
// ---------- Accounts and cards ----------
export async function conditions(t) {
  const { base, records, today } = t, view = await data.store.engine.accountsView(), methods = data.choices().methods, month = today.slice(0, 7), yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`
  // R6: interest received is read only from a category of INCOME with that name («Interessi passivi» is a cost and proves
  // nothing). Without one, or without entries and without a confirmed coverage of the year, it is N/D: never a zero.
  const labels = Object.fromEntries(base.h.ledger.filter(a => a.class === 'income').map(a => [a.id, base.categories.get(a.id)?.label ?? a.label ?? ''])), named = pattern => id => pattern.test(labels[id] ?? ''), isInterest = named(/interess|remuneraz/i), isCashback = named(/cashback/i)
  const interestCategory = Object.keys(labels).some(isInterest), covered = base.coverage.range(addDays(yearAgo, 1), today).complete
  const out = []
  for (const [id, m] of Object.entries(methods)) {
    if (m.type === 'cash') continue
    const card = Boolean(m.cardId), row = personal(records, 'terms').find(r => r.key === id)
    const account = card ? null : view.cash.find(a => a.id === id), old = account?.profile?.terms ?? {}, n = v => v === null || v === undefined ? null : Number(v)
    // What was already recorded in Conti e carte is used where the person has not written something newer here.
    const terms = { ...EMPTY, ...(card ? {} : { withdrawalFee: old.withdrawalFee ?? null, fxBps: n(old.fxFeeBps), cashbackBps: n(old.cashbackBps), creditBps: n(old.creditRateBps) }), ...Object.fromEntries(Object.entries(row?.value ?? {}).filter(([k, v]) => k !== 'target' && v !== null)) }
    const spent = base.h.movements.filter(x => x.date.startsWith(month) && !x.reversedBy && ['expense', 'cardPurchase'].includes(x.kind) && (card ? x.cardId === id : !x.cardId && x.money.some(a => a.id === id))).map(x => abs(x.effect) - x.refunded).filter(v => v > 0n)
    const used = terms.cashbackBps === null ? 0n : spent.filter(v => terms.cashbackMinimum === null || v >= BigInt(terms.cashbackMinimum)).reduce((a, v) => a + I.divRound(v * BigInt(terms.cashbackBps), 10000n), 0n)
    const income = pick => {
      const list = card ? [] : base.h.movements.filter(x => x.date > yearAgo && x.date <= today && !x.reversedBy && x.kind === 'income' && x.money.some(a => a.id === id)).flatMap(x => x.categories.filter(c => pick(c.id)))
      return list.length ? list.reduce((a, c) => a + c.minor, 0n) : covered && !card && Object.keys(labels).some(pick) ? 0n : null
    }
    out.push({ id, card, label: m.label, terms, own: row?.value ?? null, version: version(records, 'terms', id), cashbackUsed: used, balance: account ? BigInt(account.booked) : null, received: income(isInterest), receivedCashback: income(isCashback) })
  }
  return { list: out, interestCategory }
}
export { EMPTY }
// ---------- Subscriptions ----------
export function subscriptions(t) {
  const unused = new Set(personal(t.records, 'preference').filter(r => r.key.startsWith('unused-subscription:') && r.value.value === 'yes').map(r => r.key.slice(20)))
  return t.base.subscriptions.filter(s => s.state === 'active').map(s => { const next = t.nextDue(s.id); return { ...s, unused: unused.has(s.id), next: next?.date ?? null } }).sort((a, b) => b.annual > a.annual ? 1 : -1)
}
// ---------- Property ----------
export async function properties(t) {
  const { rows, model } = await wealthCore(), types = new Map(personal(t.records, 'property-cost').map(r => [r.key, r.value.type]))
  return model.assets.filter(a => a.type === 'property' && a.state === 'active').map(a => {
    const links = rows.records.filter(r => r.kind === 'p5-link' && r.state === 'active' && r.value.positionId === a.id).map(r => { const m = t.base.h.byId.get(r.key); return m && !m.reversedBy ? { id: r.key, date: m.date, label: m.reason || 'Movimento', role: r.value.role, minor: abs(m.effect) - m.refunded, type: r.value.role === 'cost' ? types.get(r.key) ?? 'other' : null, version: r.version, typeVersion: version(t.records, 'property-cost', r.key), assetId: a.id } : null }).filter(Boolean).sort((x, y) => x.date < y.date ? 1 : -1)
    const ties = model.financings.filter(f => (f.assets ?? []).some(x => x.positionId === a.id)), portion = f => f.assets.find(x => x.positionId === a.id).portion
    // R3: every installment not reversed left the account, whether its split is known or not. Without a split the whole
    // amount is cash out and the two shares stay unknown (null): none is invented. Refunds received on it come back.
    const payments = ties.some(f => portion(f) === null) ? null : ties.flatMap(f => { const share = n => shareOf(BigInt(n), decimal(portion(f)))
      return f.installments.filter(i => !i.reversed).map(i => { const split = i.principal !== null && i.interest !== null
        return { id: i.eventId, date: i.date, principal: split ? share(i.principal) : null, interest: split ? share(BigInt(i.interest) + BigInt(i.cost ?? 0)) : null, total: share(i.total), refunded: share(i.refunded ?? 0n) } }) })
    const values = a.ops.filter(o => o.price && o.quantity && ['open', 'buy', 'value', 'adopt'].includes(o.type)).map(o => ({ date: o.date, value: decimal(o.price) * decimal(o.quantity) / 100000000000000n }))
    return { ...a, values, links, loans: ties.map(f => f.label), yield: R.propertyYield({ value: a.carrying, cost: a.results.cost, links, payments, today: t.today }) }
  })
}
export async function candidates(t, role, query) {
  // An installment of a loan is already counted among the payments of the property: it is not offered as a cost.
  const { rows, model } = await wealthCore(), linked = new Set([...rows.records.filter(r => r.kind === 'p5-link' && r.state === 'active').map(r => r.key), ...model.financings.flatMap(f => f.installments.map(i => i.eventId))]), q = query.trim().toLowerCase()
  const kinds = role === 'income' ? ['income'] : ['expense', 'cardPurchase']
  return t.base.h.movements.filter(m => kinds.includes(m.kind) && !m.reversedBy && !linked.has(m.id) && (!q || (m.reason ?? '').toLowerCase().includes(q))).slice(0, 25)
}
export const linkCommand = (positionId, eventId, role, remove = false) => ({ id: nextId('m5-lnk'), action: 'wealth.link', positionId, eventId, role, ...(remove ? { remove: true } : {}) })
export const send = (command, scope, still) => data.commit(command, scope, bound(still))

// ---------- Report ----------
// One set of rows, used by the page, the PDF and the CSV: the three can never disagree. Period figures come from Analisi,
// balances from the ledger at the last day of the period, goals and signals are those of today and say so.
export async function report(t, kind, value, plain, percent, day, monthLabel, insights) {
  const { base, today } = t, { rows, model } = await wealthCore(), o = I.overview(base.all, { kind, value }, today, { coverage: base.coverage }), prev = o.previousTotals
  const label = id => data.choices().categories?.[id] ?? id, pct = bp => bp === null || bp === undefined ? 'N/D' : percent(bp, false)
  const end = o.period.to < today ? o.period.to : today, before = o.previous.to
  const cards = new Set((rows.cards ?? []).map(c => c.liability).filter(Boolean)), first = base.h.movements.at(-1)?.date ?? today
  const at = points => balancesAt(rows.events, points).map((balances, i) => points[i] < first ? null : classify({ accounts: rows.accounts.filter(a => a.openingDate <= points[i]), balances, profiles: rows.profiles, cards, roleOf: model.roleOf }))
  const [now, then] = [at([end])[0], at([before])[0]], g = (c, k) => c === null ? 'N/D' : plain(c.groups[k] ?? 0n)
  const months = I.monthly(base.all, today, 24, { coverage: base.coverage }).filter(m => m.available && (kind === 'year' ? m.month.startsWith(value) : m.month <= value)).slice(kind === 'year' ? 0 : -6)
  const lastDay = m => { const [y, x] = m.split('-').map(Number), d = new Date(Date.UTC(y, x, 0)).toISOString().slice(0, 10); return d < today ? d : today }
  const liquid = at(months.map(m => lastDay(m.month))), pb = await planningBase(), snap = snapshotOf(pb, 'month')
  const partial = [...(o.partial ? ['Periodo ancora in corso.'] : []), ...(!o.coverage.complete ? ['Alcuni giorni non hanno la copertura confermata: il tasso di risparmio è N/D.'] : []), ...((o.coverage.gap ?? 0n) > 0n ? [`Differenze ancora da classificare: ${plain(o.coverage.gap)}.`] : [])]
  const goals = snap.goals.filter(x => x.target !== null && x.def.kind !== 'emergency'), found = insights.signals.filter(s => s.level !== 'know')
  // R4: what the two columns stand for, in full: a file is read away from the page that explains it.
  const span = p => `${day(p.from)} – ${day(p.to < today ? p.to : today)}`
  const periods = { title: 'Periodi confrontati', rows: [['Periodo', span(o.period)], ['Prima', span(o.previous)], ['Fine periodo (patrimonio)', day(end)], ['Prima (patrimonio)', day(before)], ['Sezioni «a oggi»', day(today)]] }
  const sections = [
    { title: 'Entrate e uscite', head: ['', 'Periodo', 'Prima'], rows: [['Entrate', plain(o.income), prev ? plain(prev.income) : 'N/D'], ['Uscite', plain(o.expenses), prev ? plain(prev.expenses) : 'N/D'], ['Saldo', plain(o.observedSaving), prev ? plain(prev.saving) : 'N/D'], ['Tasso di risparmio', pct(o.rateBp), prev ? pct(prev.rateBp) : 'N/D']] },
    { title: 'Bilancio per mese', rows: months.map(m => [monthLabel(m.month), plain(m.saving), `${plain(m.income)} − ${plain(m.expenses)}`]) },
    { title: 'Categorie principali', rows: o.top.length ? o.top.map(c => [label(c.id), plain(c.minor), pct(c.shareBp)]) : [['Nessuna uscita nel periodo.']] },
    { title: `Patrimonio al ${day(end)}`, head: ['', 'Fine periodo', 'Prima'], rows: [['Patrimonio netto', now ? plain(now.netWorth) : 'N/D', then ? plain(then.netWorth) : 'N/D'], ['Liquidità', g(now, 'liquidity'), g(then, 'liquidity')], ['Investimenti', g(now, 'investments'), g(then, 'investments')], ['Debiti', now ? plain(now.liabilities) : 'N/D', then ? plain(then.liabilities) : 'N/D']] },
    { title: 'Liquidità a fine mese', rows: months.map((m, i) => [monthLabel(m.month), g(liquid[i], 'liquidity')]) },
    { title: 'Obiettivi, a oggi', rows: goals.length ? goals.map(x => [x.def.label, plain(x.accumulated), 'di ' + plain(x.target)]) : [['Nessun obiettivo.']] },
    { title: 'Criticità rilevate, a oggi', rows: found.length ? found.slice(0, 12).map(s => [`${s.title}. ${s.detail}`]) : [['Nessuna.']] },
    { title: 'Opportunità di risparmio, a oggi', rows: insights.opportunities.length ? insights.opportunities.slice(0, 8).map(x => [x.type === 'small' ? merchantLabel(base, x.label) : x.type === 'subscription' ? x.label : label(x.label), plain(x.annual) + ' l’anno', 'stima']).concat([['Voci indipendenti che possono sovrapporsi: non vanno sommate.']]) : [['Nessuna.']] }
  ]
  return { sections, dates: periods, partial, end, saving: o.observedSaving, first }
}
