// The Phase 04 extension of the engine (PHASE04-DECISIONS.md D89). Passed as `phase03` to createEngine, compileSnapshot
// and decodeBackup only by Phase 04 QA builds: the planner adds the planning commands to the Phase 03 planner; the
// registry appends the Phase 04 capabilities. Phase 03 and Foundation builds carry none of this code (D64).
import { guardBook } from '../phase03/guard.js'
import { dateReconstructions } from '../phase03/reconstruction.js'
import { planPhase04 } from './commands.js'
import { CAPABILITIES, DATASET_CAPABILITIES, P04_STORE_NAMES, P04_STORES, P04_VERSIONS, canonicalCapabilities, union } from './schema.js'

// D99 · D83: a Phase 04 QA book written before the cumulative coverage rule (two reserves covering together more than an
// expense) no longer replays under it: such a book is protected, never rewritten. Books with planning are replayed too.
const guardP04 = (engine, port) => guardBook(engine, port, { verify: ['d77-association', 'p04-planning'] })

export const PHASE04 = /* @__PURE__ */ Object.freeze({
  versions: P04_VERSIONS, stores: P04_STORES, storeNames: P04_STORE_NAMES, capabilities: CAPABILITIES,
  p03Capabilities: DATASET_CAPABILITIES, planner: planPhase04, canonicalCapabilities, union,
  guard: guardP04, reconstructions: dateReconstructions, phase: 4
})
