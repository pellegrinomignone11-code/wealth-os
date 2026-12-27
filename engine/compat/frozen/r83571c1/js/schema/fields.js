export const SCHEMA_VERSION = 1

export const MONEY_FIELDS = [
  'income', 'cash', 'invest', 'house', 'mortgage', 'loan', 'lease',
  'mortgagePay', 'loanPay', 'leasePay', 'insurance', 'subscriptions',
  'living', 'extra', 'repay', 'carSave', 'carFund', 'carGoal',
  'emergency', 'emergencyGoal', 'pac', 'rent', 'propertyCost', 'newHousing'
]

export const RATE_FIELDS = ['mortgageRate', 'loanRate', 'leaseRate', 'tax']

export const FIELD_LABELS = {
  income: 'Reddito mensile',
  cash: 'Liquidità totale (include fondi)',
  invest: 'Investimenti',
  house: 'Valore immobile',
  mortgage: 'Mutuo residuo',
  loan: 'Prestito residuo',
  lease: 'Capitale leasing indicativo',
  mortgageRate: 'Tasso mutuo attuale',
  loanRate: 'TAN prestito',
  leaseRate: 'Tasso leasing',
  mortgagePay: 'Rata mutuo',
  loanPay: 'Rata prestito',
  leasePay: 'Rata leasing',
  insurance: 'Assicurazione',
  subscriptions: 'Abbonamenti',
  living: 'Vita quotidiana prevista',
  extra: 'Extra previsti',
  repay: 'Rimborso anticipato mensile',
  carSave: 'Accantonamento auto mensile',
  carFund: 'Fondo auto accumulato (incluso liquidità)',
  carGoal: 'Obiettivo riscatto',
  emergency: 'Fondo emergenza accantonato (incluso liquidità)',
  emergencyGoal: 'Obiettivo emergenza',
  pac: 'PAC mensile',
  rent: 'Canone mensile',
  tax: 'Aliquota fiscale',
  vacancy: 'Mesi sfitti annui',
  propertyCost: 'Costi immobile annui',
  newHousing: 'Nuovo costo abitativo mensile'
}

const TEMPLATE = {
  schemaVersion: SCHEMA_VERSION,
  meta: {
    lastExportAt: null,
    migratedFrom: null,
    migrationWarnings: [],
    runwayModel: 'total-liquidity-v1'
  },
  light: false,
  income: 0,
  cash: 0,
  invest: 0,
  house: 0,
  mortgage: 0,
  loan: 0,
  lease: 0,
  mortgageRate: 0,
  loanRate: 0,
  leaseRate: 0,
  mortgagePay: 0,
  loanPay: 0,
  leasePay: 0,
  insurance: 0,
  subscriptions: 0,
  living: 0,
  extra: 0,
  repay: 0,
  carSave: 0,
  carFund: 0,
  carGoal: 0,
  emergency: 0,
  emergencyGoal: 1200000,
  pac: 0,
  rent: 0,
  tax: 2100,
  vacancy: 1,
  propertyCost: 120000,
  newHousing: 0,
  transactions: [],
  history: [],
  customGoals: [],
  categoryLimits: {},
  signature: {
    goal: 365,
    unit: 'giorni',
    letter: '',
    journal: [],
    reports: [],
    mirror: true
  }
}

export function createDefaultState() {
  return structuredClone(TEMPLATE)
}

export function fieldKind(key) {
  if (MONEY_FIELDS.includes(key)) return 'money'
  if (RATE_FIELDS.includes(key)) return 'rate'
  if (key === 'vacancy') return 'months'
  return null
}

export function rateLimit(key) {
  return key === 'tax' ? 10000 : 100000
}
