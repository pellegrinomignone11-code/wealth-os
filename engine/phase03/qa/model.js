// Independent economic model of recurring dues (Structural Hardening § 6). It restates the rules of the mandate in plain
// terms, WITHOUT importing anything from the engine: no date helper, no settlement, no lifecycle, no Radar function.
// sh-generative.test.js checks statically that this file has no import at all.
//   · a plan has versions {from, state, minor, endedOn}; a due date D (monthly, anchor day ≤ 28) is matured when
//     D ≤ today and the version in force on D is active, or ended with D ≤ endedOn;
//   · a due's obligation is the amount of the version in force on its date, fixed by its first payment decision;
//     closing it at the covered amount (settle) makes the covered amount the obligation;
//   · a payment counts for its amount minus its refunds; a reversed payment counts zero;
//   · residue = obligation − Σ counts (never below zero); paidOn = latest economic date among payments that count.
//   · FC-01 (D86): deleting a plan is a version ended on that day (a suspended plan stays suspended): the dues matured up
//     to it stay owed, nothing matures while it is deleted, a reactivation is a new version from its day;
//   · FC-02 (D86): a payment accepted once keeps counting whatever later edits change (account, card, amount). A due is
//     paid with the instrument of the version in force on its date — never the plan's current one if it changed later;
//     a payment made before the due's date (an advance) may also use the instrument in force on the payment's day.

const pad = n => String(n).padStart(2, '0')
const parse = date => date.split('-').map(Number)
export const plusDays = (date, days) => {
  const [y, m, d] = parse(date)
  const t = new Date(Date.UTC(y, m - 1, d + days))
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}
const plusMonths = (date, months) => {
  const [y, m, d] = parse(date)
  const index = y * 12 + (m - 1) + months
  return `${Math.floor(index / 12)}-${pad(index % 12 + 1)}-${pad(d)}`
}

export function createModel(anchor, minor, today) {
  return { anchor, versions: [{ from: null, state: 'active', minor, endedOn: null, recordedOn: today, accountId: 'bank', cardId: null }], version: 1, dues: new Map(), retired: false }
}
// The version in force on a date: the last one recorded on or before it; the first one also covers the past.
const inForce = (plan, date) => {
  let current = plan.versions[0]
  for (const v of plan.versions) if (v.from !== null && v.from <= date) current = v
  return current
}
export function change(plan, today, patch) {
  const last = plan.versions.at(-1)
  plan.versions.push({ ...last, ...patch, from: today, recordedOn: today })
  plan.version++
}
export function matured(plan, today) {
  const list = []
  for (let n = 0; ; n++) {
    const date = plusMonths(plan.anchor, n)
    if (date > today) break
    const v = inForce(plan, date)
    if (v.state === 'active' || (v.state === 'ended' && date <= v.endedOn)) list.push(date)
  }
  return list
}
export const amountAt = (plan, date) => BigInt(inForce(plan, date).minor)
export const instrumentAt = (plan, date) => { const v = inForce(plan, date); return { accountId: v.accountId, cardId: v.cardId } }
export const acceptedInstruments = (plan, due, day) => day < due ? [instrumentAt(plan, due), instrumentAt(plan, day)] : [instrumentAt(plan, due)]
export const currentInstrument = plan => { const v = plan.versions.at(-1); return { accountId: v.accountId, cardId: v.cardId } }
// Deletion and reactivation (FC-01): versions of the plan like any edit.
export function retire(plan, today) {
  const last = plan.versions.at(-1)
  const patch = last.state === 'suspended' ? {} : { state: 'ended', endedOn: last.state === 'ended' && last.endedOn < today ? last.endedOn : today }
  change(plan, today, patch)
  plan.retired = true
}
export function reactivate(plan, today, patch) {
  change(plan, today, patch)
  plan.retired = false
}

// A due's ledger in the model: { obligation, payments: [{ id, date, amount, refunded, reversed }], skipped }.
export const counts = p => p.reversed ? 0n : p.amount - p.refunded
export function state(plan, date) {
  const due = plan.dues.get(date)
  if (!due) return { decided: false, obligation: amountAt(plan, date), covered: 0n, residue: amountAt(plan, date), paidOn: null }
  if (due.skipped) return { decided: true, skipped: true, obligation: 0n, covered: 0n, residue: 0n, paidOn: null }
  const covered = due.payments.reduce((t, p) => t + (counts(p) > 0n ? counts(p) : 0n), 0n)
  const paidOn = due.payments.filter(p => counts(p) > 0n).map(p => p.date).sort().at(-1) ?? null
  return { decided: true, obligation: due.obligation, covered, residue: due.obligation > covered ? due.obligation - covered : 0n, paidOn }
}
// What the Radar must show as still owed today: every matured due (decided ones too, whatever the plan is now).
export function owed(plan, today) {
  const dates = new Set(matured(plan, today))
  for (const [date, due] of plan.dues) if (!due.skipped && date <= today) dates.add(date)
  const list = []
  for (const date of [...dates].sort()) {
    const s = state(plan, date)
    if (s.residue > 0n) list.push([date, s.residue])
  }
  return list
}
