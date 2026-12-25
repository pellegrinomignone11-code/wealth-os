// D36 — durable identity of an atomic plan (Codex certification 002, finding F002-1).
// The first command of a plan written by dispatchPlan carries `plan: { size }` on its audit row, written in the same
// transaction as the commands. The marker proves that the `size` consecutive commands starting there were committed
// as ONE unit, in that order. Commands without a marker (dispatch, books before this change) prove nothing about plans.
import { requireThat } from '../domain/money.js'

export const PLAN_LIMIT = 16
// Phase 03 steps (gate C1/D70): a typed substitution and its metadata steps in one plan. A release without the Phase 03
// planner refuses them anyway (INVALID_COMMAND), so the wider set changes nothing for Foundation books.
export const PLAN_ACTIONS = new Set(['money.record', 'money.reverse', 'reconcile.record', 'reconcile.reverse',
  'money.correct', 'meta.put', 'meta.retire', 'money.reclassify', 'plan.occurrence'])
// Backup envelope version for an accounts book whose log carries plan markers. A book without markers keeps
// backupVersion 2, byte for byte; a release that does not know version 3 refuses it (INCOMPATIBLE_BACKUP) instead of
// dropping the identities.
export const PLAN_BACKUP_VERSION = 3

export const planMarker = size => ({ size })

// Structural validation of the markers of a command log or audit trail (entries with `command` and optional `plan`).
export function verifyPlanMarkers(entries) {
  let inside = 0
  for (const entry of entries) {
    if (entry.plan !== undefined) {
      const plan = entry.plan
      requireThat(inside === 0 && plan && typeof plan === 'object' && !Array.isArray(plan) &&
        Object.keys(plan).length === 1 && Number.isInteger(plan.size) && plan.size >= 1 && plan.size <= PLAN_LIMIT, 'INVALID_PLAN_MARKER')
      inside = plan.size
    }
    if (inside > 0) {
      requireThat(PLAN_ACTIONS.has(entry.command?.action), 'INVALID_PLAN_MARKER')
      inside--
    }
  }
  requireThat(inside === 0, 'INVALID_PLAN_MARKER')
  return entries.some(entry => entry.plan !== undefined)
}

// A plan is a proven retry only if its steps are exactly one committed unit: consecutive audit rows in the same order,
// the first carrying a marker of the same size, none of the others carrying one.
export function provesPlan(rows) {
  return rows[0].plan?.size === rows.length &&
    rows.every((row, i) => row.sequence === rows[0].sequence + i && (i === 0 || row.plan === undefined))
}
