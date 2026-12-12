export function localDate(d = new Date()) {
  const y = String(d.getFullYear()).padStart(4, '0')
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function localYearMonth(d = new Date()) {
  return localDate(d).slice(0, 7)
}

function calendarDate(year, monthIndex, day) {
  const date = new Date(2000, 0, 1, 12)
  date.setFullYear(year, monthIndex, day)
  return date
}

export function shiftYearMonth(ym, delta) {
  if (!isYearMonth(ym)) return null
  const [y, m] = ym.split('-').map(Number)
  const next = localYearMonth(calendarDate(y, m - 1 + delta, 15))
  return isYearMonth(next) ? next : null
}

export function shiftLocalDate(iso, deltaMonths) {
  if (!isIsoDate(iso)) return null
  const target = shiftYearMonth(iso.slice(0, 7), deltaMonths)
  if (!target) return null
  const [y, m] = target.split('-').map(Number)
  return target + '-' + String(Math.min(Number(iso.slice(8)), daysInMonth(y, m))).padStart(2, '0')
}

export function monthLabel(ym) {
  if (!isYearMonth(ym)) return 'Seleziona un mese'
  const [y, m] = ym.split('-').map(Number)
  const label = calendarDate(y, m - 1, 15).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
  return label.charAt(0).toLocaleUpperCase('it-IT') + label.slice(1)
}

export function periodCutoff(todayISO, period) {
  const months = { '1M': 1, '3M': 3, '6M': 6, '1A': 12 }[period]
  if (!months) return null
  return shiftLocalDate(todayISO, -months)
}

function daysInMonth(year, month) {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

export function isYearMonth(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && !value.startsWith('0000-')
}

export function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !isYearMonth(value.slice(0, 7))) return false
  const [year, month, day] = value.split('-').map(Number)
  return day >= 1 && day <= daysInMonth(year, month)
}
