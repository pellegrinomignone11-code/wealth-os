export const ACCOUNT_VERSIONS = Object.freeze({ database: 2, dataset: 2, backup: 2, metrics: 1, release: 'phase02-accounts-1' })

export const ACCOUNT_STORES = Object.freeze({
  accountProfiles: { key: ['bookId', 'id'], indexes: [['state', ['bookId', 'state', 'type'], false]] },
  cardContracts: { key: ['bookId', 'id'], indexes: [['funding', ['bookId', 'funding'], false]] },
  cardInstruments: { key: ['bookId', 'id'], indexes: [['contract', ['bookId', 'contractId', 'state'], false]] },
  holds: { key: ['bookId', 'id'], indexes: [['contract', ['bookId', 'contractId', 'state', 'expiresAt'], false]] },
  reconciliations: { key: ['bookId', 'id'], indexes: [['cutoff', ['bookId', 'accountId', 'date'], false]] }
})

export const ACCOUNT_STORE_NAMES = Object.keys(ACCOUNT_STORES)
