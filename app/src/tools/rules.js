// M4–M5 · deadlines (B4), accounts and cards (B5), subscriptions (B6), property (B8), reports (B9): pure rules on figures
// the app already has and on conditions the person wrote. Nothing is written, nothing is assumed: a missing condition is N/D.
import { addMonths, addMonthsToDate } from '../../../engine/phase04/dates.js'
import { dayDiff } from '../../../engine/phase03/radar.js'
import { divRound } from '../../../engine/phase03/insights.js'

const sum = list => list.reduce((a, b) => a + b, 0n)
const rate = (minor, bp) => divRound(minor * BigInt(bp), 10000n)

// ---------- Deadlines ----------
export const TYPES = { 'road-tax': 'Bollo', inspection: 'Revisione', insurance: 'Assicurazione', utility: 'Utenza', tax: 'F24 e tasse', subscription: 'Abbonamento', renewal: 'Rinnovo', warranty: 'Garanzia', maintenance: 'Manutenzione', other: 'Altro' }
// One list: dates without an amount from the personal data, dues with an amount from the Radar (its date and amount, read
// there and never copied). state: done · late · soon (inside the notice the person chose) · later. nextDue: null when no due
// is left (R2: concluded, and nothing else is); { date: null } when the plan is suspended — active, with no date to show.
export function deadlineList(records, nextDue, today) {
  return records.map(r => {
    const v = r.value, due = v.recurrenceId ? nextDue(v.recurrenceId) : null
    const date = v.recurrenceId ? due?.date ?? null : v.date, done = v.recurrenceId ? due === null : v.doneOn !== null && v.every === null
    const days = date ? dayDiff(today, date) : null
    return { id: r.key, version: r.version, value: v, ...v, date, amount: due?.amount ?? null, estimated: due?.estimated ?? false, days, state: done ? 'done' : !date ? 'later' : days < 0 ? 'late' : days <= v.notice ? 'soon' : 'later' }
  }).sort((a, b) => (a.state === 'done') - (b.state === 'done') || ((a.date ?? (a.state === 'done' ? '' : '~')) < (b.date ?? (b.state === 'done' ? '' : '~')) ? -1 : 1))
}
// Done: a repeated date moves to its next one after today, a single one is closed.
export function completed(value, today) {
  if (value.every === null) return { ...value, doneOn: today }
  let date = value.date
  for (let k = 1; date <= today || k === 1; k++) date = addMonthsToDate(value.date, value.every * k)
  return { ...value, date, doneOn: today }
}

// ---------- Accounts and cards ----------
export const OPERATIONS = { payment: 'Pagamento', foreign: 'Pagamento in valuta', withdrawal: 'Prelievo', 'foreign-withdrawal': 'Prelievo in valuta' }
const valid = (until, today) => until === null || until === undefined || until >= today
// Cost of one operation under the recorded conditions. A part is known when its fixed amount or its percentage is recorded
// (0 is a condition, empty is unknown). Any unknown part makes the whole option N/D, naming what is missing.
export function operationCost(kind, minor, t, today, cashbackUsed = 0n) {
  const missing = []
  const part = (fixed, bps, name) => { if (t[fixed] === null && t[bps] === null) { missing.push(name); return 0n } return BigInt(t[fixed] ?? 0) + (t[bps] === null ? 0n : rate(minor, t[bps])) }
  const lines = [], add = (label, value) => { lines.push([label, value]); return value }
  const withdrawal = kind.endsWith('withdrawal'), abroad = kind.startsWith('foreign')
  let cost = withdrawal ? add('Commissione sul prelievo', part('withdrawalFee', 'withdrawalBps', 'commissione sui prelievi')) : add('Commissione sul pagamento', part('paymentFee', 'paymentBps', 'commissione sui pagamenti'))
  if (abroad) {
    cost += add('Commissione estero', part('foreignFee', 'foreignBps', 'commissione estero'))
    if (t.fxBps === null) missing.push('costo di conversione'); else cost += add('Conversione valuta', rate(minor, t.fxBps))
  }
  let cashback = 0n
  if (!withdrawal && t.cashbackBps !== null && valid(t.cashbackUntil, today) && (t.cashbackMinimum === null || minor >= BigInt(t.cashbackMinimum))) {
    cashback = rate(minor, t.cashbackBps)
    if (t.cashbackCap !== null) { const left = BigInt(t.cashbackCap) - cashbackUsed; cashback = left <= 0n ? 0n : cashback < left ? cashback : left }
  }
  return missing.length ? { nd: missing } : { nd: null, cost, cashback, net: cost - cashback, lines }
}
export function compareOperation(kind, minor, options, today) {
  const list = options.map(o => ({ ...o, result: operationCost(kind, minor, o.terms, today, o.cashbackUsed ?? 0n) }))
  const known = list.filter(o => !o.result.nd).sort((a, b) => a.result.net < b.result.net ? -1 : a.result.net > b.result.net ? 1 : 0)
  return { known, unknown: list.filter(o => o.result.nd), best: known.length > 1 && known[0].result.net < known[1].result.net ? known[0].id : null }
}
// Remuneration of a balance: an estimate, gross, at the rate in force today; what was received is read from the ledger.
export function remuneration(balance, t, today) {
  const promo = t.promoBps !== null && valid(t.promoUntil, today), bps = promo ? t.promoBps : t.creditBps
  if (bps === null) return null
  const base = balance > 0n ? balance : 0n
  return { bps, promo, until: promo ? t.promoUntil : null, yearly: rate(base, bps), monthly: divRound(rate(base, bps), 12n), after: promo && t.creditBps !== null ? rate(base, t.creditBps) : null }
}

// ---------- Subscriptions ----------
export const cancelling = (subs, chosen) => { const list = subs.filter(s => chosen.has(s.id)); return { count: list.length, monthly: sum(list.map(s => s.monthly)), annual: sum(list.map(s => s.annual)) } }

// ---------- Property ----------
export const COSTS = { maintenance: 'Manutenzione', insurance: 'Assicurazione', condo: 'Condominio', tax: 'Imposte', other: 'Altri costi' }
// Twelve months to today, from movements the person linked to the asset: each one counted once, where it already is.
// Three figures kept apart: the economic yield (rents less running costs), the taxes recorded, the cash left after the
// installments of the loan attributed to the property (principal is cash out, never a cost). An installment whose split is
// not known yet (R3) is cash out for its whole amount and is told apart: `unsplit` of `unsplitCount`; `split` is false when
// no share is known. A linked movement that is also an installment is counted once, as the installment.
export function propertyYield({ value, cost, links: linked, payments, today }) {
  const paidBy = new Set((payments ?? []).map(p => p.id).filter(Boolean)), links = linked.filter(l => !paidBy.has(l.id))
  const from = addMonthsToDate(today, -12), year = links.filter(l => l.date > from && l.date <= today)
  const rents = sum(year.filter(l => l.role === 'income').map(l => l.minor)), by = {}
  for (const l of year) if (l.role === 'cost') by[l.type] = (by[l.type] ?? 0n) + l.minor
  const taxes = by.tax ?? 0n, costs = sum(Object.values(by)) - taxes, bp = (n, base) => base !== null && base > 0n ? Number(divRound(n * 10000n, base)) : null
  const any = year.length > 0, paid = payments === null ? null : payments.filter(p => p.date > from && p.date <= today)
  const known = paid && paid.filter(p => p.principal !== null), open = paid && paid.filter(p => p.principal === null)
  const interest = paid && sum(known.map(p => p.interest)), principal = paid && sum(known.map(p => p.principal)), unsplit = paid && sum(open.map(p => p.total)), refunded = paid && sum(paid.map(p => p.refunded ?? 0n))
  return { any, from, rents, by, costs, taxes, net: rents - costs, afterTax: rents - costs - taxes, grossBp: any ? bp(rents, value) : null, netBp: any ? bp(rents - costs, value) : null, grossOnCostBp: any ? bp(rents, cost) : null,
    interest, principal, unsplit, unsplitCount: open?.length ?? 0, split: Boolean(known?.length), refunded, twice: linked.length - links.length,
    cash: paid === null ? null : rents - costs - taxes - interest - principal - unsplit + refunded, partial: any && !links.some(l => l.date <= from) }
}

// ---------- Report ----------
export function reportPeriods(first, today, kind) {
  const out = []
  if (kind === 'year') for (let y = Number(today.slice(0, 4)); y >= Number(first.slice(0, 4)); y--) out.push(String(y))
  else for (let m = today.slice(0, 7); m >= first.slice(0, 7); m = addMonths(m, -1)) out.push(m)
  return out.slice(0, 12)
}
const cell = v => { const s = String(v ?? ''); const safe = /^[=+@\t\r]|^-(?!\d)/.test(s) ? "'" + s : s; return /[;"\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe }
// R4: the file says on its own what the page and the PDF say: period, warnings (or that there are none) and column headings.
const aboutRows = about => about ? [[about.title], [about.subtitle], ...(about.warnings.length ? about.warnings.map(w => ['Avvertenze', w]) : [['Dati', 'completi e confermati']]), []] : []
export const reportCsv = (sections, about = null) => '\ufeff' + [...aboutRows(about), ...sections.flatMap(s => [[s.title], ...(s.head ? [s.head] : []), ...s.rows, []])].map(r => r.map(cell).join(';')).join('\r\n')
