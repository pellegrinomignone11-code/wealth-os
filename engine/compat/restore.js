// Phase 07 M1 / V1 (D142, E1) — the single reader of restore files. Used by previewRestore, stageRestore and, on the bytes
// about to be delivered, by prepareBackup: what is called a backup is exactly what a restore accepts.
//   Ledger Archive 1–2  → archive2.js: integrity, kernel, frozen rules with parity on every stored part;
//   envelope 1–4        → frozen decoder of the ruleset, and the current planner.
// → { snapshot, checksum, compiled, rules, ruleset, refusal }. rules 'current': this build's planner accepts the book too.
//   'historical': valid under its frozen rules only; it can be restored and read, writing is not authorized (D83).
import { requireThat } from '../domain/money.js'
import { MAX_BACKUP_BYTES } from '../application/canonical.js'
import { decodeBackup } from '../application/snapshot.js'
import { decodeArchive2, isArchive } from './archive2.js'
import { rulesetFor } from './rulesets.js'

export const decodeRestore = (raw, digest, phase03) =>
  isArchive(raw) ? decodeArchive2(raw, digest, phase03) : decodeEnvelope(raw, digest, phase03)

async function decodeEnvelope(raw, digest, phase03) {
  let current = null, refusal = null
  try { current = await decodeBackup(raw, digest, phase03) } catch (error) {
    if (!error?.code || error.code === 'BOOK_CONTRACT_INCOMPATIBLE') throw error
    refusal = error
  }
  if (current) {
    const ruleset = rulesetFor(current.snapshot.datasetVersion, current.snapshot.capabilities ?? [])
    if (ruleset) await ruleset.compile(current.snapshot, digest)
    // An envelope holds commands, not projections: the current planner rebuilds them, as before (FC-06 shows the dates).
    return { ...current, rules: 'current', ruleset: ruleset?.id ?? null, refusal: null }
  }
  // The current build refuses: a changed rule, or a file that is damaged, foreign or newer? Only what this build supports
  // goes to the frozen decoder, which repeats every integrity check. In every other case the original refusal stands.
  const header = peek(raw)
  const p03 = phase03 !== null && header?.datasetVersion === phase03.versions.dataset
  const known = header && (p03 ? header.capabilities.every(name => phase03.capabilities.includes(name))
    : [1, 2].includes(header.datasetVersion) && header.capabilities.length === 0)
  const ruleset = known ? rulesetFor(header.datasetVersion, header.capabilities) : null
  if (!ruleset) throw refusal
  let historical
  try { historical = await ruleset.decode(raw, digest) } catch { throw refusal }
  return { ...historical, rules: 'historical', ruleset: ruleset.id, refusal: refusal.code }
}

function peek(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_BACKUP_BYTES) return null
  try {
    const { datasetVersion, capabilities = [] } = JSON.parse(raw).payload
    requireThat(Array.isArray(capabilities), 'INVALID_CAPABILITY')
    return { datasetVersion, capabilities }
  } catch { return null }
}
