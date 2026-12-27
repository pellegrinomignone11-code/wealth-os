// Civil-date arithmetic of the planning formulas (UTC dates, no time of day; the book's civil today is injected).
export const DATE = /^\d{4}-\d{2}-\d{2}$/
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const ms = date => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)))
export const addDays = (date, n) => new Date(ms(date) + n * 86400000).toISOString().slice(0, 10)
// Days from a to b, both included (a ≤ b → ≥ 1).
export const daysIncl = (a, b) => Math.round((ms(b) - ms(a)) / 86400000) + 1
export const monthIndex = month => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1
export const monthOfIndex = i => `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`
export const addMonths = (month, n) => monthOfIndex(monthIndex(month) + n)
export const daysInMonth = month => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
export const monthEndDate = month => `${month}-${String(daysInMonth(month)).padStart(2, '0')}`
// The same day n months later, clamped to the month's last day.
export function addMonthsToDate(date, n) {
  const m = addMonths(date.slice(0, 7), n)
  return `${m}-${String(Math.min(Number(date.slice(8, 10)), daysInMonth(m))).padStart(2, '0')}`
}
export const validDate = date => typeof date === 'string' && DATE.test(date) && addDays(date, 0) === date
export const validMonth = month => typeof month === 'string' && MONTH.test(month)
