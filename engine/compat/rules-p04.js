// Phase 07 M1 (D143) — kernel rules of the Phase 04 capabilities, registered only by builds that include Phase 04.
import { registerCapabilityRules } from './kernel.js'

registerCapabilityRules({
  rules: {
    'p04-planning': 'budget, reserve, reserve-move, reserve-use records owned',
    'p04-card-cycle': 'card-cycle records owned'
  },
  records: { budget: ['p04-planning'], reserve: ['p04-planning'], 'reserve-move': ['p04-planning'], 'reserve-use': ['p04-planning'],
    'card-cycle': ['p04-card-cycle', 'p04-planning'], 'card-cycle-version': ['p04-card-cycle', 'p04-planning'] }
})
