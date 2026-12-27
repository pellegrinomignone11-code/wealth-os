// Phase 07 M1 (D143) — kernel rules of the Phase 05 capabilities, registered only by builds that include Phase 05.
import { eventReference, registerCapabilityRules } from './kernel.js'
import './rules-p04.js'

registerCapabilityRules({
  rules: {
    'p05-wealth': 'p5-* records owned; p5-event claims point at journal events',
    'p05-disbursement': 'loan disbursements are p05-wealth events and records',
    'p05-align': 'aligned installments are p05-wealth records',
    'p05-correct': 'investment corrections are p05-wealth records',
    'p05-bind': 'p5-bind claims owned',
    'p05-split': 'asset splits are p05-wealth records',
    'p05-obligations': 'obligations are p05-wealth records'
  },
  recordPatterns: [['^p5-[a-z0-9-]+$', ['p05-wealth']]],
  claims: {
    occurrence: { owners: ['p05-wealth'] },
    'p5-event': { owners: ['p05-wealth'], check: eventReference('p5-event') },
    'p5-bind': { owners: ['p05-bind', 'p05-wealth'] }
  }
})
