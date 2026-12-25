// Phase 05 — capability registry and versions (D66 rules, PHASE05-DECISIONS.md D120). Append-only on the Phase 04
// registry: a Phase 04 (or earlier) build reading a book that holds a Phase 05 capability refuses it unchanged
// (BACKUP_FROM_NEWER_RELEASE, before any staging). Stores and version numbers are those of Phase 03/04: Phase 05 writes
// ledger events through the canonical planner and its own rows to the records store; its QA build has its own database.
import { requireThat } from '../domain/money.js'
import { CAPABILITIES as P04_ALL, DATASET_CAPABILITIES as P04_DATASET, P04_STORE_NAMES, P04_STORES, P04_VERSIONS } from '../phase04/schema.js'

// Core mandate C1–C5: one capability per operation, appended (D66). A build without them (the Phase 05 candidate before the
// mandate, or earlier) refuses a book that uses them, unchanged, before any staging (BACKUP_FROM_NEWER_RELEASE).
export const P05_NEW = /* @__PURE__ */ Object.freeze(['p05-wealth', 'p05-disbursement', 'p05-align', 'p05-correct', 'p05-bind', 'p05-split', 'p05-obligations'])
export const CAPABILITIES = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ P04_ALL.concat(P05_NEW))
export const DATASET_CAPABILITIES = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ P04_DATASET.concat(P05_NEW))
export const P05_VERSIONS = P04_VERSIONS
export const P05_STORES = P04_STORES
export const P05_STORE_NAMES = P04_STORE_NAMES

export function canonicalCapabilities(list) {
  requireThat(Array.isArray(list) && list.length <= CAPABILITIES.length, 'INVALID_CAPABILITY')
  for (const name of list) requireThat(typeof name === 'string', 'INVALID_CAPABILITY')
  for (const name of list) requireThat(CAPABILITIES.includes(name), 'BACKUP_FROM_NEWER_RELEASE')
  const sorted = CAPABILITIES.filter(name => list.includes(name))
  requireThat(sorted.length === list.length && sorted.every((name, i) => list[i] === name), 'INVALID_CAPABILITY')
  return sorted
}
export const union = (a, b) => CAPABILITIES.filter(name => a.includes(name) || b.includes(name))
