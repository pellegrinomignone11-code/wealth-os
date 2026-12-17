// D76 — Financial Data Coverage: the shared contract that says, day by day, whether the book is known to hold every
// movement. Pure and deterministic; meant for Phase 03 analyses and for Phases 04–07 alike.
//
// A day is CONFIRMED only by an explicit act of the person:
//   · a closed period (the closing certifies the month), or
//   · the coverage declaration «I record every movement since <since>» (optionally «until <until>», with excluded
//     gaps) — one declaration, no repeated confirmation in daily use.
// Never by inference: the absence of movements proves nothing, and months between two movements are not covered
// because of them. Opening the book, the opening balance and the first movement are facts kept apart from coverage:
// `firstData` only tells «observed data exist from here» (unknown coverage), never «complete».
//
// Statuses (day, month, any range):
//   confirmed  — every day confirmed and the period is over;
//   partial    — some days confirmed, or a period in progress confirmed up to today;
//   unknown    — data observed (on or after firstData) but no day confirmed;
//   none       — no data and no confirmation (before the data);
//   future     — entirely after today;
//   incomplete — accounting incompleteness: reconciliation differences still to classify in the period (it prevails
//                over confirmed and partial, as Home and Movimenti state it).
// `complete` (what completeness-dependent metrics need) = every day from the start to min(end, today) confirmed and no
// open difference; `ended` = the period is over.
const DAY = 86400000
const shift = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10)
const lastDay = month => { const [y, m] = month.split('-').map(Number); return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` }
const nextMonth = month => { const [y, m] = month.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}` }
const span = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY) + 1

export const COVERAGE_STATUS = Object.freeze(['confirmed', 'partial', 'unknown', 'none', 'future', 'incomplete'])

/**
 * @param today        'YYYY-MM-DD'
 * @param firstData    first date with recorded economic data (or null)
 * @param declaration  { since, until|null, gaps: [{ from, to }] } or null
 * @param closed       closed months ['YYYY-MM']
 * @param incomplete   Map month → amount still to classify (reconciliation differences)
 */
function mergeGaps(gaps) {
  const merged = []
  for (const g of [...gaps].sort((a, b) => a.from < b.from ? -1 : a.from > b.from ? 1 : 0)) {
    const last = merged.at(-1)
    if (last && g.from <= shift(last.to, 1)) { if (g.to > last.to) last.to = g.to } else merged.push({ from: g.from, to: g.to })
  }
  return merged
}
export function coverage({ today, firstData = null, declaration = null, closed = [], incomplete = new Map() }) {
  const closedSet = new Set(closed)
  // Finding 5 (Final Differential): excluded periods may overlap or touch; they are merged before counting, so a day is
  // excluded once. Merged here, in the reading, so that declarations already recorded keep replaying as they are.
  const gaps = mergeGaps(declaration?.gaps ?? [])
  const declared = d => declaration && d >= declaration.since && d <= (declaration.until ?? today) && !gaps.some(g => d >= g.from && d <= g.to)
  const confirmedDay = d => d <= today && (closedSet.has(d.slice(0, 7)) || declared(d))
  // Confirmed days of [from, to] (to ≤ today), counted by intervals, never day by day over long ranges.
  const confirmedDays = (from, to) => {
    if (to < from) return 0
    let n = 0
    for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = nextMonth(m)) {
      const a = m === from.slice(0, 7) ? from : m + '-01', b = m === to.slice(0, 7) ? to : lastDay(m)
      if (closedSet.has(m)) { n += span(a, b); continue }
      if (!declaration) continue
      const s = a > declaration.since ? a : declaration.since, e = b < (declaration.until ?? today) ? b : (declaration.until ?? today)
      if (s > e) continue
      let k = span(s, e)
      for (const g of gaps) { const gs = g.from > s ? g.from : s, ge = g.to < e ? g.to : e; if (gs <= ge) k -= span(gs, ge) }
      n += k
    }
    return n
  }
  function range(from, to) {
    if (from > today) return { from, to, status: 'future', complete: false, ended: false, confirmedDays: 0, days: span(from, to), gap: 0n, reason: 'Periodo futuro' }
    const until = to < today ? to : today
    const days = span(from, until)
    const confirmed = confirmedDays(from, until)
    let gap = 0n
    for (let m = from.slice(0, 7); m <= until.slice(0, 7); m = nextMonth(m)) gap += BigInt(incomplete.get(m) ?? 0)
    const ended = to < today
    const observed = firstData !== null && until >= firstData
    const all = confirmed === days
    const status = gap > 0n ? 'incomplete' : all ? (ended ? 'confirmed' : 'partial') : confirmed > 0 ? 'partial' : observed ? 'unknown' : 'none'
    const complete = all && gap === 0n
    const reason = status === 'incomplete' ? 'Differenze da classificare nel periodo'
      : status === 'confirmed' ? 'Copertura confermata'
      : status === 'partial' ? (all ? 'Periodo in corso: copertura confermata fino a oggi' : `Copertura confermata per ${confirmed} giorni su ${days}`)
      : status === 'unknown' ? 'Copertura non confermata: movimenti osservati, ma l’assenza di movimenti non prova l’assenza di spese'
      : 'Nessun dato nel periodo'
    return { from, to, status, complete, ended, confirmedDays: confirmed, days, gap, reason }
  }
  return {
    today, firstData, declaration, range,
    day: d => d > today ? 'future' : confirmedDay(d) ? 'confirmed' : firstData !== null && d >= firstData ? 'unknown' : 'none',
    month: m => range(m + '-01', lastDay(m)),
    // The confirmed days of a range, as a list of intervals (for analyses restricted to covered days).
    isConfirmed: confirmedDay
  }
}

// Validation of the declaration record (engine, kind «coverage», key «book»).
export const DATE = /^\d{4}-\d{2}-\d{2}$/
export function validDeclaration(v, today) {
  if (!v || typeof v !== 'object' || Object.keys(v).sort().join() !== 'gaps,since,until') return false
  if (!DATE.test(v.since) || v.since > today) return false
  if (v.until !== null && (!DATE.test(v.until) || v.until < v.since)) return false
  if (!Array.isArray(v.gaps) || v.gaps.length > 50) return false
  return v.gaps.every(g => g && Object.keys(g).sort().join() === 'from,to' && DATE.test(g.from) && DATE.test(g.to) && g.from <= g.to && g.from >= v.since &&
    (v.until === null || g.to <= v.until))
}
export { shift as shiftDay }
