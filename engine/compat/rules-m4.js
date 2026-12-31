// Personal data (functional mandate M4–M5): kernel rule of the capability and the ruleset that judges the books that use it.
// The accounting rules of that ruleset are the frozen ones of 83571c1, unchanged; the personal layer adds its rows only.
import { registerCapabilityRules } from './kernel.js'
import './rules-p06.js'
import { compileSnapshot, decodeBackup } from './frozen/r83571c1/engine/application/snapshot.js'
import { validateRestoredMigration } from './frozen/r83571c1/engine/application/migration.js'
import { PHASE06 } from './frozen/r83571c1/engine/phase06/index.js'
import { registerRuleset } from './rulesets.js'
import { PERSONAL, PERSONAL_KINDS, withPersonal } from '../personal/index.js'

registerCapabilityRules({ rules: { [PERSONAL]: 'm4-* personal records owned; no journal event, balance or claim' },
  records: Object.fromEntries(PERSONAL_KINDS.map(kind => ['m4-' + kind, [PERSONAL]])) })
const HISTORY = withPersonal(PHASE06)
registerRuleset({ id: 'r83571c1+m4', datasets: [1, 2, HISTORY.versions.dataset], capabilities: HISTORY.capabilities,
  async compile(snapshot, digest) {
    if (snapshot.archive?.type === 'v4.2') await validateRestoredMigration(snapshot, digest)
    return compileSnapshot(snapshot, HISTORY)
  },
  decode: (raw, digest) => decodeBackup(raw, digest, HISTORY) })
