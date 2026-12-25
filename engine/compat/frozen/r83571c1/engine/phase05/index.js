// The Phase 05 extension of the engine (PHASE05-DECISIONS.md D120). Passed as `phase03` to createEngine, compileSnapshot
// and decodeBackup only by Phase 05 QA builds: the planner adds the wealth commands to the Phase 04 planner; the registry
// appends the Phase 05 capability. Foundation, Phase 03 and Phase 04 builds carry none of this code (D64).
import { guardBook } from '../phase03/guard.js'
import { dateReconstructions } from '../phase03/reconstruction.js'
import { planPhase05 } from './commands.js'
import { CAPABILITIES, DATASET_CAPABILITIES, P05_NEW, P05_STORE_NAMES, P05_STORES, P05_VERSIONS, canonicalCapabilities, union } from './schema.js'

// D83: a book that no longer replays under the contracts it declares is protected, never rewritten (Phase 04 rule + wealth).
const guardP05 = (engine, port) => guardBook(engine, port, { verify: ['d77-association', 'p04-planning', ...P05_NEW] })

export const PHASE05 = /* @__PURE__ */ Object.freeze({
  versions: P05_VERSIONS, stores: P05_STORES, storeNames: P05_STORE_NAMES, capabilities: CAPABILITIES,
  p03Capabilities: DATASET_CAPABILITIES, planner: planPhase05, canonicalCapabilities, union,
  guard: guardP05, reconstructions: dateReconstructions, phase: 5
})
