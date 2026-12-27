// Phase 07 V1-02 (D142, ADR-001) — historical rulesets: the frozen rules a stored book is validated against.
//
// Two different questions, never mixed:
//   · is this book valid?       → answered by the FROZEN rules its dataset and capabilities belong to (this module);
//   · may this build write it?  → answered by the CURRENT planner (D83): see judge() and engine.js.
// A later operating rule therefore never makes a valid copy unrecoverable, and the history never authorizes a write.
//
// Selection is a function of the dataset and of the declared capabilities only. Neither is trusted: the kernel checks
// them and the replay must deduce exactly the declared list (INVALID_CAPABILITY). `producer` or any other statement of
// the file is never read. Exactly one ruleset is tried: a refusal is final, there is no cascade.
import { requireThat } from '../domain/money.js'
import { compileSnapshot } from '../application/snapshot.js'

const RULESETS = []

// Two rulesets for the same dataset and capabilities would make the choice ambiguous: refused here. A release that
// changes the rules without a new capability needs a decision of the Product Owner on how its books are told apart.
export function registerRuleset(ruleset) {
  const same = RULESETS.find(r => r.datasets.join() === ruleset.datasets.join() && r.capabilities.join() === ruleset.capabilities.join())
  if (same) { requireThat(same.id === ruleset.id, 'RULESET_AMBIGUOUS'); return }
  RULESETS.push(Object.freeze(ruleset))
  RULESETS.sort((a, b) => a.capabilities.length - b.capabilities.length)
}

// The smallest ruleset that knows the dataset and every capability. null: this build registers none (Foundation and
// Phase 03–05 QA builds), where the current planner stays the only judge, as before.
export function rulesetFor(datasetVersion, capabilities) {
  if (RULESETS.length === 0) return null
  const found = RULESETS.find(r => r.datasets.includes(datasetVersion) && capabilities.every(name => r.capabilities.includes(name)))
  requireThat(found, 'RULESET_UNAVAILABLE')
  return found
}

export async function replayCurrent(snapshot, digest, phase03) {
  if (snapshot.archive?.type === 'v4.2') {
    const { validateRestoredMigration } = await import('../application/migration.js')
    await validateRestoredMigration(snapshot, digest)
  }
  return compileSnapshot(snapshot, phase03)
}

// → { ruleset, historical, current, refusal }
//   historical: the book rebuilt by the frozen rules. If they refuse it, the book is not valid and the error propagates.
//   current:    the book rebuilt by this build's planner, or null with the code of its `refusal`.
// D83: a command written under a corrected economic contract stays BOOK_CONTRACT_INCOMPATIBLE, whatever the history says.
export async function judge(snapshot, digest, phase03, live = () => replayCurrent(snapshot, digest, phase03)) {
  const ruleset = rulesetFor(snapshot.datasetVersion, snapshot.capabilities ?? [])
  if (!ruleset) return { ruleset: null, historical: null, current: await live(), refusal: null }
  const historical = await ruleset.compile(snapshot, digest)
  try { return { ruleset: ruleset.id, historical, current: await live(), refusal: null } } catch (error) {
    if (!error?.code || error.code === 'BOOK_CONTRACT_INCOMPATIBLE') throw error
    return { ruleset: ruleset.id, historical, current: null, refusal: error.code }
  }
}
