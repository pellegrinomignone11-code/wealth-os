// Phase 04 — capability registry and versions (D66 rules, PHASE04-DECISIONS.md D89).
// Phase 04 extends the Phase 03 registry by appending, never renaming: a Phase 03 build reading a book that holds a
// Phase 04 capability refuses it unchanged (BACKUP_FROM_NEWER_RELEASE, non-downgrade). Stores and version numbers are the
// Phase 03 ones: Phase 04 writes only to the records store; its QA build has a database of its own (D64, D89).
import { requireThat } from '../domain/money.js'
import { CAPABILITIES as P03_ALL, P03_CAPABILITIES, P03_STORE_NAMES, P03_STORES, P03_VERSIONS } from '../phase03/schema.js'

export const P04_NEW = /* @__PURE__ */ Object.freeze(['p04-planning', 'p04-card-cycle'])
export const CAPABILITIES = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ P03_ALL.concat(P04_NEW))
export const DATASET_CAPABILITIES = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ P03_CAPABILITIES.concat(P04_NEW))
export const P04_VERSIONS = P03_VERSIONS
export const P04_STORES = P03_STORES
export const P04_STORE_NAMES = P03_STORE_NAMES

export function canonicalCapabilities(list) {
  requireThat(Array.isArray(list) && list.length <= CAPABILITIES.length, 'INVALID_CAPABILITY')
  for (const name of list) requireThat(typeof name === 'string', 'INVALID_CAPABILITY')
  for (const name of list) requireThat(CAPABILITIES.includes(name), 'BACKUP_FROM_NEWER_RELEASE')
  const sorted = CAPABILITIES.filter(name => list.includes(name))
  requireThat(sorted.length === list.length && sorted.every((name, i) => list[i] === name), 'INVALID_CAPABILITY')
  return sorted
}
export const union = (a, b) => CAPABILITIES.filter(name => a.includes(name) || b.includes(name))
