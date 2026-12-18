// The Phase 03 extension of the engine. Passed as `phase03` to createEngine, compileSnapshot and decodeBackup only by
// Phase 03 builds, so that Foundation builds carry none of this code (D64) and keep refusing dataset 3 / envelope 4.
import { planPhase03 } from './commands.js'
import { guardBook } from './guard.js'
import { dateReconstructions } from './reconstruction.js'
import { CAPABILITIES, P03_CAPABILITIES, P03_STORE_NAMES, P03_STORES, P03_VERSIONS, canonicalCapabilities, union } from './schema.js'

export const PHASE03 = /* @__PURE__ */ Object.freeze({
  versions: P03_VERSIONS, stores: P03_STORES, storeNames: P03_STORE_NAMES, capabilities: CAPABILITIES,
  p03Capabilities: P03_CAPABILITIES, planner: planPhase03, canonicalCapabilities, union,
  guard: guardBook, // D83: the app's check of the active book before any write (guard.js)
  reconstructions: dateReconstructions // FC-06: derived dates rebuilt differently, shown in the restore preview
})
