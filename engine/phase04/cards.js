// Phase 04 · F-6 — the debit date of a credit card (PHASE04-DECISIONS.md D94).
// Terms { closingDay, debitDay } (1–28), versioned: the version in force on a date is the latest recorded on or before
// it (the first one for earlier dates). Purchases up to the closing day of month m are debited on the debit day of month
// m (debitDay > closingDay) or m + 1 (debitDay ≤ closingDay). The card debt is ONE figure (the liability of the card,
// engine view): it is split in two planned items, never counted twice —
//   statement: the debt of purchases up to the last closing → its debit date (today if that date has passed unpaid);
//   current:   purchases after the last closing → the debit date of the next cycle.
// Without terms the whole debt is one item of unknown date (the planning formulas place it today: the prudent choice).
import { addMonths, daysInMonth } from './dates.js'

const on = (month, day) => `${month}-${String(Math.min(day, daysInMonth(month))).padStart(2, '0')}`
export function termsAt(versions, date) {
  const list = [...versions].sort((a, b) => a.since < b.since ? -1 : a.since > b.since ? 1 : 0)
  if (!list.length) return null
  return [...list].reverse().find(v => v.since <= date) ?? list[0]
}
export function lastClosing(terms, today) {
  const month = today.slice(0, 7)
  const here = on(month, terms.closingDay)
  return here <= today ? here : on(addMonths(month, -1), terms.closingDay)
}
export const debitFor = (terms, closing) => on(addMonths(closing.slice(0, 7), terms.debitDay > terms.closingDay ? 0 : 1), terms.debitDay)

// due: bigint card debt today; afterClosing(date) → net purchases dated after `date` (bigint, ≥ 0).
export function cardDebits({ id, label, funding, due }, versions, today, afterClosing) {
  if (due <= 0n) return []
  const terms = versions.length ? termsAt(versions, today) : null
  if (!terms) return [{ key: `card:${id}`, cardId: id, label, accountId: funding, part: 'all', date: null, amount: due, known: false }]
  const closing = lastClosing(terms, today)
  const recent = afterClosing(closing)
  const current = recent < 0n ? 0n : recent > due ? due : recent
  const statement = due - current
  const statementDate = debitFor(terms, closing)
  const nextClosing = on(addMonths(closing.slice(0, 7), 1), terms.closingDay)
  const out = []
  if (statement > 0n) out.push({ key: `card:${id}:${closing}`, cardId: id, label, accountId: funding, part: 'statement',
    date: statementDate < today ? today : statementDate, scheduled: statementDate, overdue: statementDate < today, amount: statement, known: true, closing })
  if (current > 0n) out.push({ key: `card:${id}:${nextClosing}`, cardId: id, label, accountId: funding, part: 'current',
    date: debitFor(terms, nextClosing), scheduled: debitFor(terms, nextClosing), overdue: false, amount: current, known: true, closing: nextClosing })
  return out
}
