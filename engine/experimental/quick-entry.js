// Quick Entry suggestions — EXPERIMENTAL (Mandate 001, Workstream G).
// Deterministic, explainable and offline: every suggestion is a count over the local history, with its reasons.
// Nothing here records a movement; the caller asks for confirmation.
//
// history item: { id, merchant, categoryId, method, minor, date: 'YYYY-MM-DD', hour: 0-23, weekday: 0-6, at: ISO }
// now:          { date, hour, weekday, at }
const DAY = 86_400_000
const days = (a, b) => (Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY
const weekend = weekday => weekday === 0 || weekday === 6
const euro = minor => (Number(minor) / 100).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
export const WINDOW_DAYS = 90
export const DUPLICATE_SECONDS = 120

function mode(values) {
  const counts = new Map()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || values.lastIndexOf(b[0]) - values.lastIndexOf(a[0]))[0]?.[0]
}
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

// Ranked merchants for this moment, each with a complete prefill and the reasons that produced it.
export function suggest(history, now, { limit = 4 } = {}) {
  const recent = history.filter(item => item.merchant && days(item.date, now.date) >= 0 && days(item.date, now.date) <= WINDOW_DAYS)
  const groups = new Map()
  for (const item of recent) groups.set(item.merchant, [...(groups.get(item.merchant) ?? []), item])
  const ranked = []
  for (const [merchant, items] of groups) {
    items.sort((a, b) => a.at < b.at ? -1 : 1)
    const last = items.at(-1)
    const usual = median(items.map(i => i.hour))
    const sameTime = Math.abs(usual - now.hour) <= 1
    const sameDayType = items.filter(i => weekend(i.weekday) === weekend(now.weekday)).length / items.length >= 0.6
    let score = items.reduce((sum, item) => sum + Math.exp(-days(item.date, now.date) / 30), 0)
    if (sameTime) score *= 2
    else if (Math.abs(usual - now.hour) > 3) score *= 0.25 // a morning coffee is not a likely purchase at 18
    if (sameDayType) score *= 1.3
    const lastFive = items.slice(-5)
    const amount = mode(lastFive.map(i => i.minor))
    const month = items.filter(i => days(i.date, now.date) <= 30).length
    const reasons = [month ? `${month} ${month === 1 ? 'volta' : 'volte'} negli ultimi 30 giorni` : `ultima volta ${days(last.date, now.date)} giorni fa`]
    if (sameTime) reasons.push(`di solito verso le ${usual}`)
    reasons.push(`importo abituale ${euro(amount)}`)
    ranked.push({ merchant, score, reasons, prefill: { merchant, minor: amount, categoryId: mode(lastFive.map(i => i.categoryId)),
      method: last.method } })
  }
  ranked.sort((a, b) => b.score - a.score || (a.merchant < b.merchant ? -1 : 1))
  return ranked.slice(0, limit).map(({ score, ...rest }) => ({ ...rest, score: Math.round(score * 100) / 100 }))
}

export const repeatLast = history => {
  const last = [...history].sort((a, b) => a.at < b.at ? -1 : 1).at(-1)
  return last ? { merchant: last.merchant, minor: last.minor, categoryId: last.categoryId, method: last.method } : null
}

// Categories used most in the window, for the chips under the keypad.
export function frequentCategories(history, now, limit = 6) {
  const counts = new Map()
  for (const item of history) if (days(item.date, now.date) <= WINDOW_DAYS) counts.set(item.categoryId, (counts.get(item.categoryId) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, limit).map(([id]) => id)
}

// Same merchant, same amount, same method in the last two minutes: ask before recording a second time.
export function duplicateRisk(history, draft, now) {
  const match = [...history].reverse().find(item => item.merchant === draft.merchant && item.minor === draft.minor &&
    item.method === draft.method && (Date.parse(now.at) - Date.parse(item.at)) / 1000 <= DUPLICATE_SECONDS)
  return match ? { itemId: match.id, seconds: Math.max(1, Math.round((Date.parse(now.at) - Date.parse(match.at)) / 1000)) } : null
}

// Monthly recurrences recognised from history (same merchant, intervals of 26–35 days, same amount at least twice).
// Returned as expectations for the next `horizon` days, each with the reason it was recognised. Never recorded.
export function expectedRecurring(history, now, horizon = 21) {
  const groups = new Map()
  for (const item of history) groups.set(item.merchant, [...(groups.get(item.merchant) ?? []), item])
  const out = []
  for (const [merchant, items] of groups) {
    items.sort((a, b) => a.date < b.date ? -1 : 1)
    if (items.length < 2) continue
    const gaps = items.slice(1).map((item, i) => days(items[i].date, item.date))
    if (!gaps.every(gap => gap >= 26 && gap <= 35)) continue
    const last = items.at(-1)
    const day = Number(last.date.slice(8))
    const [y, m] = last.date.split('-').map(Number)
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
    const next = new Date(Date.UTC(y, m, Math.min(day, lastDay))).toISOString().slice(0, 10)
    const ahead = days(now.date, next)
    if (ahead < 0 || ahead > horizon) continue
    out.push({ merchant, date: next, minor: last.minor, categoryId: last.categoryId,
      reason: `ogni mese intorno al giorno ${day} · ${items.length} volte` })
  }
  return out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.merchant < b.merchant ? -1 : 1)
}
