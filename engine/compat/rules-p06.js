// Phase 07 M1 (D143) — kernel rules of the Phase 06 capabilities, registered only by builds that include Phase 06.
import { registerCapabilityRules } from './kernel.js'
import './rules-p05.js'
import './history-p06.js'

registerCapabilityRules({
  rules: { 'p06-scenario': 'scenario records owned; no journal event' },
  records: { 'p06-scenario': ['p06-scenario'] }
})
