// Phase 03 — versions, stores and capability registry (D66, P03-COMPATIBILITY.md, gate «Compatibilità»).
// Numbers are assigned here once and never reused. A book with no Phase 03 capability keeps the legacy formats byte for
// byte (dataset 2, backup 2 or 3); the first command that needs a capability promotes the book to dataset 3 in the same
// transaction, and every later backup of it is envelope 4. Readers that predate this file refuse both (fail-fast).
import { requireThat } from '../domain/money.js'

// database 4 (FC-04, D83 barrier): same stores as 3. Opening it closes the connections of builds that know only 3, which
// can then never open it again (VersionError); the upgrade marks the books those builds wrote as unverified.
export const P03_VERSIONS = /* @__PURE__ */ Object.freeze({ database: 4, dataset: 3, backup: 4, archive: 2 })

// IndexedDB stores added by database version 3 (additive: no existing store changes).
export const P03_STORES = /* @__PURE__ */ Object.freeze({
  records: { key: ['bookId', 'id'], indexes: [['target', ['bookId', 'target'], false]] }
})
export const P03_STORE_NAMES = /* @__PURE__ */ Object.freeze(['records'])

// Monotonic registry: order is the order of assignment. A capability is never renamed, removed or given a new meaning.
export const CAPABILITIES = /* @__PURE__ */ Object.freeze(['d36-plans', 'c1-metadata', 'c2-split', 'd65-refund-reversal',
  'd71-period-adjustment', 'd72-reclassification', 'm3-radar', 'c3-import', 'm5-intelligence', 'd76-coverage', 'd77-association', 'd83-protection'])
// Capabilities that require dataset 3 / envelope 4. D36 plans alone keep the legacy envelope 3.
export const P03_CAPABILITIES = /* @__PURE__ */ Object.freeze(['c1-metadata', 'c2-split', 'd65-refund-reversal',
  'd71-period-adjustment', 'd72-reclassification', 'm3-radar', 'c3-import', 'm5-intelligence', 'd76-coverage', 'd77-association', 'd83-protection'])

export function canonicalCapabilities(list) {
  requireThat(Array.isArray(list) && list.length <= CAPABILITIES.length, 'INVALID_CAPABILITY')
  for (const name of list) requireThat(typeof name === 'string', 'INVALID_CAPABILITY')
  for (const name of list) requireThat(CAPABILITIES.includes(name), 'BACKUP_FROM_NEWER_RELEASE')
  const sorted = CAPABILITIES.filter(name => list.includes(name))
  requireThat(sorted.length === list.length && sorted.every((name, i) => list[i] === name), 'INVALID_CAPABILITY')
  return sorted
}

export const union = (a, b) => CAPABILITIES.filter(name => a.includes(name) || b.includes(name))
