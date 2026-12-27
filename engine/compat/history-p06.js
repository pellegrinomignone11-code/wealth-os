// Phase 07 V1-02 — the rules of the accepted baseline 83571c1 (M0), frozen byte for byte (frozen/r83571c1, SHA-256 per
// file in FROZEN.json): datasets 1–3 and every capability up to Phase 06. Registered only by builds with Phase 06 (D64).
import { compileSnapshot, decodeBackup } from './frozen/r83571c1/engine/application/snapshot.js'
import { validateRestoredMigration } from './frozen/r83571c1/engine/application/migration.js'
import { PHASE06 } from './frozen/r83571c1/engine/phase06/index.js'
import { registerRuleset } from './rulesets.js'

registerRuleset({
  id: 'r83571c1', datasets: [1, 2, PHASE06.versions.dataset], capabilities: PHASE06.capabilities,
  // The log of a Ledger Archive (integrity and kernel already checked by archive2.js).
  async compile(snapshot, digest) {
    if (snapshot.archive?.type === 'v4.2') await validateRestoredMigration(snapshot, digest)
    return compileSnapshot(snapshot, PHASE06)
  },
  // A command-log envelope (backup 1–4), integrity included.
  decode: (raw, digest) => decodeBackup(raw, digest, PHASE06)
})
