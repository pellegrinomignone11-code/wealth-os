import { fixedCents } from './budget.js'

export const RUNWAY_MODEL = 'total-liquidity-v1'

export function essentialCents(state) {
  return fixedCents(state) + state.living + state.extra
}

export function totalRunwayDays(cashCents, essential) {
  if (!(essential > 0)) return null
  return cashCents / essential * 365.2425 / 12
}

export function financialRunway(state) {
  const essential = essentialCents(state)
  return {
    model: RUNWAY_MODEL,
    totalDays: totalRunwayDays(state.cash, essential),
    freeDays: null,
    freeModelReady: false
  }
}

export function displayRunway(days, unit) {
  if (days == null) return '—'
  if (unit === 'mesi') return (days * 12 / 365.2425).toFixed(1)
  if (unit === 'anni') return (days / 365.2425).toFixed(2)
  return String(Math.floor(days))
}
