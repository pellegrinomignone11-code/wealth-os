export function localDate(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function localYearMonth(d = new Date()) {
  return localDate(d).slice(0, 7)
}

export function shiftYearMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number)
  const dt = new Date(y, m - 1 + delta, 15)
  return localYearMonth(dt)
}

export function shiftLocalDate(iso, deltaMonths) {
  const [y, m, d] = iso.split('-').map(Number)
  return localDate(new Date(y, m - 1 + deltaMonths, d))
}

export function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number)
  const label = new Date(y, m - 1, 15).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
  return label.charAt(0).toLocaleUpperCase('it-IT') + label.slice(1)
}

export function periodCutoff(todayISO, period) {
  const months = { '1M': 1, '3M': 3, '6M': 6, '1A': 12 }[period]
  if (!months) return null
  return shiftLocalDate(todayISO, -months)
}

export function isYearMonth(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}$/.test(value)
}

export function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}
