import { requireThat } from './money.js'

function monthParts(month) {
  requireThat(typeof month === 'string' && /^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$/.test(month), 'INVALID_MONTH')
  return month.split('-').map(Number)
}

export function monthEnd(month) {
  const [year, value] = monthParts(month)
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  return value === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(value) ? 30 : 31
}

export function civilDate(date) {
  requireThat(typeof date === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date), 'INVALID_DATE')
  const day = Number(date.slice(8))
  requireThat(day >= 1 && day <= monthEnd(date.slice(0, 7)), 'INVALID_DATE')
  return date
}

export function monthlyDate(month, anchor) {
  requireThat(Number.isInteger(anchor) && anchor >= 1 && anchor <= 31, 'INVALID_ANCHOR')
  return month + '-' + String(Math.min(anchor, monthEnd(month))).padStart(2, '0')
}

export function clockIn(zone, now = () => new Date()) {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit'
  })
  return () => {
    const instant = now()
    const parts = Object.fromEntries(format.formatToParts(instant).map(x => [x.type, x.value]))
    return { timestamp: instant.toISOString(), today: civilDate(parts.year.padStart(4, '0') + '-' + parts.month + '-' + parts.day) }
  }
}

export function timestamp(value) {
  requireThat(typeof value === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value, 'INVALID_TIMESTAMP')
  return value
}
