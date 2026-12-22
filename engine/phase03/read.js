// Phase 03 · Structural Hardening — the read side of the Radar, shared by the app (app/src/m34/source.js), the QA tests
// and the probes: plans, their lifecycle versions, decisions and the settlement of every decided due, read in ONE
// readonly transaction with the same functions the engine uses when it records a decision (settlement.js, dues.js).
import { conditionsOf, paymentFact, paymentsOf, settlement } from './settlement.js'
import { dueInstruments, minorAt, termsAt, versionsOf } from './dues.js'

const splitKey = key => { const i = key.lastIndexOf(':'); return [key.slice(0, i), key.slice(i + 1)] }

// One snapshot of the Radar state of book `bookId` (port: the IndexedDB or memory port of the engine).
export async function readRadar(port, bookId) {
  return port.transaction(RADAR_STORES, 'readonly', tx => radarIn(tx, bookId))
}
export const RADAR_STORES = Object.freeze(['records', 'claims', 'journal', 'accounts', 'balances'])
// Overlays registered by a later phase on its own code path (Phase 05: the representation of a recurrence bound to a
// financing, engine/phase05/obligations.js). A Phase 03 or 04 build registers none: the read is unchanged.
const OVERLAYS = []
export const addRadarOverlay = overlay => { if (!OVERLAYS.includes(overlay)) OVERLAYS.push(overlay) }
// The same snapshot inside a readonly transaction the caller already holds on RADAR_STORES (F05-01: the Phase 05 read
// model reads the Radar coverage of bound financing dues with its own rows, in one transaction).
export async function radarIn(tx, bookId) {
  {
    const [records, occurrences, sources] = [await tx.list('records', [bookId]), await tx.list('claims', [bookId, 'occurrence']), await tx.list('claims', [bookId, 'import-source'])]
    const plan = r => ({ id: r.key, version: r.version, ...r.value })
    const recurrences = records.filter(r => r.kind === 'recurrence' && r.state === 'active').map(plan)
    // FC-01 (D86): a deleted plan keeps its dues matured up to the day it was deleted and still owed (dues.js).
    const retired = records.filter(r => r.kind === 'recurrence' && r.state !== 'active').map(r => ({ ...plan(r), retired: true, retiredOn: r.updatedAt.slice(0, 10) }))
    const versions = {}, changedOn = {}
    for (const r of records) {
      if (r.kind === 'recurrence-version') (versions[r.target] ??= []).push(r)
      if (r.kind === 'recurrence') changedOn[r.key] = r.updatedAt.slice(0, 10)
    }
    const decisions = {}
    for (const c of occurrences) { const [rid, due] = splitKey(c.key); (decisions[rid] ??= {})[due] = c.value }
    const classes = new Map((await tx.list('accounts', [bookId])).map(a => [a.id, a.class]))
    const raw = new Map()
    const rawOf = async id => {
      if (raw.has(id)) return raw.get(id)
      const event = await tx.get('journal', [bookId, id], 'eventId')
      const [reversal, refunded, card] = event ? await Promise.all(['reversal', 'refund-total', 'card-event'].map(type => tx.get('claims', [bookId, type, id]))) : []
      const value = event && { event, reversed: Boolean(reversal), refunded: Object.values(refunded?.value ?? {}).reduce((t, v) => t + BigInt(v), 0n),
        cardId: card?.value?.cardId ?? null, classOf: accountId => classes.get(accountId) }
      raw.set(id, value)
      return value
    }
    for (const r of [...recurrences, ...retired]) {
      const vs = versionsOf(r, versions[r.id] ?? [], changedOn[r.id] ?? null)
      for (const [due, d] of Object.entries(decisions[r.id] ?? {})) {
        if (!d || !['confirmed', 'linked', 'partial'].includes(d.state)) continue
        // D86: the due is read on the terms of the version in force on its date (direction, amount, instrument); a later
        // edit never reopens a due already paid, nor lets another instrument pay it.
        const terms = termsAt(r, vs, due)
        const instruments = date => dueInstruments(vs, due, date)
        const facts = new Map()
        for (const p of paymentsOf(d)) { const x = await rawOf(p.eventId); if (x) facts.set(p.eventId, paymentFact(x, terms, instruments)) }
        decisions[r.id][due] = { ...d, integrity: settlement(terms, d, facts, minorAt(vs, due)) }
      }
    }
    let state = { records, recurrences, retired, versions, changedOn, decisions,
      sources: sources.filter(c => c.value?.state === 'active').map(c => c.key) }
    for (const overlay of OVERLAYS) state = await overlay(tx, bookId, state)
    return state
  }
}
// The conditions of a due as the Radar shows them now (D68): its obligation, what its payments cover, the plan version.
export function conditionsIn(state, recurrenceId, due) {
  const r = [...state.recurrences, ...state.retired].find(x => x.id === recurrenceId)
  if (!r) return null
  const d = state.decisions[recurrenceId]?.[due] ?? null
  const s = d?.integrity ?? null
  const base = minorAt(versionsOf(r, state.versions[r.id] ?? [], state.changedOn[r.id] ?? null), due)
  return conditionsOf({ obligation: s ? s.obligation : base, covered: s ? s.covered : 0n, version: r.version })
}
export async function conditionsFor(port, bookId, recurrenceId, due) {
  return conditionsIn(await readRadar(port, bookId), recurrenceId, due)
}
