function grouped(euros) {
  return String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

export function formatMoney(cents, mode = 'compact') {
  if (!Number.isInteger(cents)) return '—'
  const sign = cents < 0 ? '−' : ''
  const abs = Math.abs(cents)
  const euros = Math.floor(abs / 100)
  const frac = abs % 100
  const body = grouped(euros)
  if (mode === 'full' || frac !== 0) return `${sign}${body},${String(frac).padStart(2, '0')} €`
  return `${sign}${body} €`
}

export function formatPercent(hundredths) {
  if (!Number.isInteger(hundredths)) return '—'
  const sign = hundredths < 0 ? '−' : ''
  const abs = Math.abs(hundredths)
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  return `${sign}${whole},${frac}%`
}

export function formatMonths(n) {
  if (n == null || !Number.isFinite(n)) return 'Non calcolabile'
  const v = Math.round(n)
  if (v === 1) return '1 mese'
  return `${v} mesi`
}

export function formatDays(n) {
  if (n == null || !Number.isFinite(n)) return '—'
  const v = Math.round(n)
  return v === 1 ? '1 giorno' : `${v} giorni`
}

export function formatYears(n) {
  if (n == null || !Number.isFinite(n)) return '—'
  const v = Math.round(n)
  return v === 1 ? '1 anno' : `${v} anni`
}

export function formatCount(n, one, many) {
  if (!Number.isInteger(n)) return '—'
  return `${n} ${n === 1 ? one : many}`
}

export function moneyToInput(cents) {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

export function rateToInput(hundredths) {
  return moneyToInput(hundredths)
}

export function parseDecimalInput(str, decimals) {
  if (typeof str !== 'string') return null
  const t = str.trim().replace(/\s/g, '').replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(t)) return null
  const [w, f = ''] = t.split('.')
  const digits = (f + '0'.repeat(decimals + 1)).slice(0, decimals + 1)
  let base = BigInt(w + digits.slice(0, decimals))
  if (digits[decimals] >= '5') base += 1n
  if (base > BigInt(Number.MAX_SAFE_INTEGER)) return null
  return Number(base)
}

export function formatWhen(iso) {
  if (!iso) return 'mai'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' })
}
