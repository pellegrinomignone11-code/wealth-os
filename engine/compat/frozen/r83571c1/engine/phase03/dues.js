// Phase 03 · Structural Hardening — the authoritative lifecycle of the dues of a recurrence.
// Pure functions: no storage, no clock. A due is identified by its recurrence and its due date (the claim key).
//
// Two kinds of dues, never mixed:
//   matured — date ≤ today. An obligation that came due while the recurrence was in force (active; ended only up to
//             its end date). It stays detectable until it is settled, whatever the calendar window and whatever
//             happens to the recurrence afterwards (suspension, end, reactivation, change of schedule or amount);
//   planned — date > today, a forecast from the recurrence as it is now, within the horizon. Never a debt.
// A due decided once (claim) is tracked by its key forever: it is never generated again and never lost.
// No retroactive generation: a version of the recurrence matures dues only in the interval it was in force (from the
// day it was recorded to the day the next version was recorded); a suspended interval matures nothing, so a later
// reactivation does not invent the dues of the pause, and a new schedule does not invent dues before it was recorded.
// The first version is in force from its anchor: the person declares when the plan started.
import { addDays, floorIndex, nth, occurrences } from './radar.js'
export { floorIndex }
import { obligationOf } from './settlement.js'

export const MATURED_LIMIT = 400 // undecided matured dues listed one by one per recurrence; the rest are aggregated


// Versions of a recurrence, oldest first: [{ version, recordedOn, value }].
// rows: the `recurrence-version` records of this recurrence (engine/phase03/commands.js). Without rows (a plan written by
// a build before the lifecycle contract) the current value is the only version known; if it is suspended or ended, it
// matures nothing after `changedOn` (the date of its last change, the latest the pause or end could have started).
export function versionsOf(recurrence, rows = [], changedOn = null) {
  const own = rows.filter(r => r.state === 'active').map(r => r.value).sort((a, b) => a.version - b.version)
  if (own.length) return own
  const { id: _, version, label: __, ...value } = recurrence
  return [{ version: version ?? 1, recordedOn: null, value: { ...value, label: recurrence.label }, legacy: true, changedOn }]
}
// The version in force on `date` (the last one recorded on or before it; the first one before that).
export function versionAt(versions, date) {
  let at = versions[0]
  for (const v of versions.slice(1)) if (v.recordedOn !== null && v.recordedOn <= date) at = v
  return at
}
// Last day a version matures dues on, inside [start, end): ended → its end date; suspended → none; legacy pause → its change.
function maturesUntil(v) {
  const s = v.value.state
  if (s === 'suspended') return v.legacy && v.changedOn ? v.changedOn : null
  if (s === 'ended') return v.legacy && v.changedOn && v.changedOn < v.value.endedOn ? v.changedOn : v.value.endedOn
  return '9999-12-31'
}
// FC-05 (D85, D88): the matured dues of a plan are counted, not enumerated. Each version contributes one segment of its
// schedule — the indexes n of nth(schedule, n) inside the interval it was in force and maturing — so that counts and
// amounts are exact whatever the number of dues (no silent cap), in time bounded by the number of versions.
const ceilIndex = (schedule, date) => floorIndex(schedule, addDays(date, -1)) + 1
// Segments of matured dues: [{ schedule, lo, hi, minor }] with lo ≤ hi, oldest first.
export function maturedSegments(versions, today) {
  const out = []
  versions.forEach((v, i) => {
    const start = i === 0 ? null : v.recordedOn
    const next = versions[i + 1]?.recordedOn ?? null
    const lastOwn = next ? addDays(next, -1) : today
    const limit = maturesUntil(v)
    if (limit === null) return
    const until = v.value.until ?? '9999-12-31'
    const to = [lastOwn, today, limit, until].sort()[0]
    const from = start ?? v.value.schedule.anchor
    if (to < from) return
    const lo = Math.max(0, ceilIndex(v.value.schedule, from)), hi = floorIndex(v.value.schedule, to)
    if (hi >= lo) out.push({ schedule: v.value.schedule, lo, hi, minor: BigInt(v.value.minor) })
  })
  return out
}
// The segment a matured due belongs to, or null (not a due of the lifecycle on that date).
export function segmentOf(segments, due) {
  for (const s of segments) { const n = floorIndex(s.schedule, due); if (n >= s.lo && n <= s.hi && nth(s.schedule, n) === due) return s }
  return null
}
// Phase 05 (F05 unified obligations, engine/phase05/obligations.js): a plan bound to a financing carries `represented`
// { from, keep } — from `from` on, its undecided dues are the financing's dues on the dates kept, and none other (an
// occurrence on another day, cadence or after the financing is extinguished is withheld, reported by the financing).
// Without `represented` (every plan of a Phase 03 or 04 book) nothing changes.
const withheldBy = recurrence => {
  const r = recurrence?.represented
  if (!r) return () => false
  const keep = new Set(r.keep)
  return due => due >= r.from && !keep.has(due)
}
// The matured segments cut the day before `represented.from`, plus the kept dates as their own one-due segments.
function representedSegments(recurrence, segments) {
  const r = recurrence?.represented
  if (!r) return segments
  const cut = []
  for (const g of segments) {
    const hi = Math.min(g.hi, floorIndex(g.schedule, addDays(r.from, -1)))
    if (hi >= g.lo) cut.push({ ...g, hi })
  }
  for (const due of [...r.keep].sort()) {
    const g = segmentOf(segments, due)
    if (g) { const n = floorIndex(g.schedule, due); cut.push({ ...g, lo: n, hi: n }) }
  }
  return cut
}

// Undecided matured dues generated by the lifecycle, dates ≤ today, ascending: [{ due, minor }]. Enumerates them all:
// for tests and small plans only; the Radar uses the segments (dueBook).
export function maturedDates(versions, today) {
  const out = []
  for (const s of maturedSegments(versions, today)) for (let n = s.lo; n <= s.hi; n++) out.push({ due: nth(s.schedule, n), minor: s.minor })
  return out
}
// Planned dues of the recurrence as it is now, in (today, to].
export function plannedDates(versions, today, to) {
  const v = versions.at(-1)
  if (v.value.state === 'suspended') return []
  const end = v.value.state === 'ended' ? v.value.endedOn : null
  // Bounded by the window, not by a count (D88: no silent cap on the forecast).
  return occurrences(v.value.schedule, addDays(today, 1), end && end < to ? end : to, { until: v.value.until ?? null, limit: Infinity })
    .map(({ due }) => ({ due, minor: BigInt(v.value.minor) }))
}
// Is `due` a due of this recurrence the engine may decide? On the schedule of the version in force on that date and
// matured by it, or a planned due of the current version.
// retiredOn (FC-01): the day the plan was deleted — its dues up to that day stay obligations, nothing matures after it.
export function isLifecycleDue(versions, due, today, retiredOn = null) {
  if (retiredOn !== null) return due <= today && due <= retiredOn && segmentOf(maturedSegments(versions, retiredOn < today ? retiredOn : today), due) !== null
  if (due > today) return plannedDates(versions, today, due).some(x => x.due === due)
  return segmentOf(maturedSegments(versions, today), due) !== null
}
// D86 (FC-02): the instruments a payment of `due` may use. The due keeps the account or card of the version in force on
// its date: an edit of the plan never moves it to the new instrument. A payment made before the due's date (an advance)
// was made on the plan's terms of that day, so the instrument in force on the payment's date pays it too.
// Versions are recorded by day: on a day the plan was edited, every version in force during that day counts (the one
// before the edit included), so a payment recorded that day before the edit stays valid after it.
function inForceDuring(versions, day) {
  const edited = versions.some(v => v.recordedOn === day)
  return [versionAt(versions, day), ...(edited ? [versionAt(versions, addDays(day, -1)), ...versions.filter(v => v.recordedOn === day)] : [])]
}
export function dueInstruments(versions, due, date = null) {
  const list = [...inForceDuring(versions, due), ...(date !== null && date < due ? inForceDuring(versions, date) : [])]
  const out = new Map()
  for (const v of list) out.set(`${v.value.accountId ?? ''}|${v.value.cardId ?? ''}`, { accountId: v.value.accountId ?? null, cardId: v.value.cardId ?? null })
  return [...out.values()]
}
// The amount a due is owed for before any decision: the version in force on its date (never a later edit).
export const minorAt = (versions, due) => BigInt(versionAt(versions, due).value.minor)
// D86 (FC-02): the terms of a due — direction, account or card, amount — are those of the version in force on its date;
// identity and name stay the plan's.
export const termsAt = (recurrence, versions, due) => ({ ...recurrence, ...versionAt(versions, due).value, id: recurrence.id, label: recurrence.label,
  version: recurrence.version, retired: recurrence.retired })

// The view of one due. d: its claim (with `integrity`, the settlement of now, when it has payments) or null.
export function dueView(recurrence, due, today, d, base) {
  const date = d?.state === 'postponed' ? d.date : due
  const s = d?.integrity ?? null
  const decided = d && !['postponed', 'reopened'].includes(d.state)
  const obligation = s?.obligation ?? (decided && d.minor !== undefined ? obligationOf(d, base) : base)
  const open = decided && s ? s.residue > 0n || !s.ok : false
  const status = decided ? (s && !s.ok ? 'verify' : d.state === 'partial' ? 'partial' : open ? 'verify' : d.state)
    : date < today ? 'overdue' : date === today ? 'today' : 'due'
  const covered = s ? s.covered : decided && d.minor !== undefined ? BigInt(d.minor) : 0n
  const settled = decided && !open && d.state !== 'partial'
  const amount = settled ? (d.state === 'skipped' ? 0n : covered) : obligation > covered ? obligation - covered : 0n
  return { recurrenceId: recurrence.id, due, date, phase: date <= today ? 'matured' : 'planned', status,
    confirmed: settled && ['confirmed', 'linked'].includes(d.state), settled, estimated: !settled && recurrence.estimate === true,
    amount, expected: obligation, paid: decided ? covered : 0n, sign: recurrence.kind && ['income', 'salary', 'pension'].includes(recurrence.kind) ? 1n : -1n,
    // «Pagato più del dovuto»: what the payments cover beyond the obligation (shown, never used for anything else).
    surplus: decided && s && s.covered > obligation ? s.covered - obligation : 0n,
    eventId: d?.eventId ?? null, paidOn: decided ? (s?.paidOn ?? d.paidOn ?? null) : null, difference: d?.difference ?? null,
    reason: status === 'verify' ? (s?.reason ?? 'Pagamenti successivi: residuo da regolarizzare') : null,
    payments: s ? s.worths : [], label: recurrence.label, kind: recurrence.kind, accountId: recurrence.accountId ?? null, cardId: recurrence.cardId ?? null }
}

// The oldest matured due not decided (bounded by the number of decisions).
function firstUndecided(segments, decided) {
  for (const g of segments) for (let n = g.lo; n <= g.hi; n++) { const due = nth(g.schedule, n); if (!decided.has(due)) return due }
  return null
}
// The undecided matured dues summarized by an aggregated row, oldest first, one page at a time (D85: each one stays
// reachable, consultable and decidable). offset counts from the oldest; at most `size` dues, never all of them at once.
export function aggregatedPage(recurrence, { decisions = {}, today, versions = versionsOf(recurrence), retiredOn = null, offset = 0, size = 50 }) {
  const segments = representedSegments(recurrence, maturedSegments(versions, retiredOn !== null && retiredOn < today ? retiredOn : today))
  const decided = new Set(Object.keys(decisions).filter(d => decisions[d]))
  const out = []
  let skipped = 0
  for (const g of segments) {
    // Whole segments before the page are skipped arithmetically (minus their decided dues).
    const inSegment = g.hi - g.lo + 1 - [...decided].filter(d => segmentOf([g], d)).length
    if (skipped + inSegment <= offset) { skipped += inSegment; continue }
    for (let n = g.lo; n <= g.hi && out.length < size; n++) {
      const due = nth(g.schedule, n)
      if (decided.has(due)) continue
      if (skipped < offset) { skipped++; continue }
      out.push(dueView(termsAt(recurrence, versions, due), due, today, null, g.minor))
    }
    if (out.length === size) break
  }
  return out
}
// The view of any one due of the plan (FC-05: a due summarized by an aggregated row too): its decision if it has one,
// else an undecided matured due of the lifecycle; null when the date is not a matured due.
export function dueAt(recurrence, { decisions = {}, today, versions = versionsOf(recurrence), retiredOn = null }, due) {
  const terms = termsAt(recurrence, versions, due)
  if (decisions[due]) return dueView(terms, due, today, decisions[due], minorAt(versions, due))
  const g = segmentOf(maturedSegments(versions, retiredOn !== null && retiredOn < today ? retiredOn : today), due)
  return g ? dueView(terms, due, today, null, g.minor) : null
}
// Every due of one recurrence that matters today: matured and still owed (all of them), planned within `to`.
// decisions: due → claim (with integrity). Options: versions (versionsOf), retired + retiredOn (FC-01, D86: the plan was
// deleted on retiredOn — the dues matured up to that day and never decided stay owed, as the decided ones still open;
// nothing is planned or matures after it), limit.
// Returns { matured, planned, aggregated } — aggregated: undecided matured dues beyond `limit` (oldest first), as one
// figure { count, amount, from, to } so that the forecast still counts them; null when none.
export function dueBook(recurrence, { decisions = {}, today, to, versions = versionsOf(recurrence), retired = false, retiredOn = null, limit = MATURED_LIMIT }) {
  const matured = [], planned = [], seen = new Set()
  const withheld = withheldBy(recurrence)
  const put = view => { if (view.phase === 'matured') matured.push(view); else if (view.date <= to) planned.push(view) }
  for (const due of Object.keys(decisions).sort()) {
    const d = decisions[due]
    if (!d) continue
    seen.add(due)
    const view = dueView(termsAt(recurrence, versions, due), due, today, d, minorAt(versions, due))
    // Settled dues are history; a settled due ahead (paid early) is still shown in its window, as confirmed.
    if (view.settled && (view.date <= today || view.date > to)) continue
    // An open decided due withheld by the representation is the financing's (its residue is the financing's own due).
    if (!view.settled && withheld(due)) continue
    put(view)
  }
  let aggregated = null
  // FC-01 / D88: a deleted plan keeps the dues matured up to its deletion; without a known day of deletion, those
  // matured up to today — never none (an omission would be silent). Its versions already end it on the day it was deleted.
  {
    const until = retired && retiredOn !== null && retiredOn < today ? retiredOn : today
    const segments = representedSegments(recurrence, maturedSegments(versions, until))
    // The most recent `limit` undecided dues one by one (newest first while collecting), the older ones as one figure:
    // exact count and amount (all dues minus the decided ones minus the listed ones), never a truncated sum (D85, D88).
    const decided = new Set(seen)
    const listed = []
    let stop = null
    walk: for (let i = segments.length - 1; i >= 0; i--) for (let n = segments[i].hi; n >= segments[i].lo; n--) {
      const due = nth(segments[i].schedule, n)
      if (decided.has(due)) continue
      if (listed.length === limit) { stop = { i, n, due }; break walk }
      listed.push({ due, minor: segments[i].minor })
    }
    if (stop) {
      let count = 0n, amount = 0n
      for (const g of segments) { const k = BigInt(g.hi - g.lo + 1); count += k; amount += k * g.minor }
      for (const due of decided) { const g = segmentOf(segments, due); if (g) { count--; amount -= g.minor } }
      for (const x of listed) { count--; amount -= x.minor }
      aggregated = { count: Number(count), amount, from: firstUndecided(segments, decided), to: stop.due }
    }
    for (const x of listed.reverse()) { seen.add(x.due); put(dueView(termsAt(recurrence, versions, x.due), x.due, today, null, x.minor)) }
    if (!retired) for (const x of plannedDates(versions, today, to)) if (!seen.has(x.due) && !withheld(x.due)) put(dueView(recurrence, x.due, today, null, x.minor))
  }
  const byDate = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.due < b.due ? -1 : 1
  return { matured: matured.sort(byDate), planned: planned.sort(byDate), aggregated }
}
