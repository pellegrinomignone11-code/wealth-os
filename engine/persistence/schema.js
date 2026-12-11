export const STORES = Object.freeze({
  control: { key: 'id' },
  books: { key: 'id' },
  accounts: { key: ['bookId', 'id'] },
  journal: { key: ['bookId', 'sequence'], indexes: [
    ['eventId', ['bookId', 'id'], true],
    ['date', ['bookId', 'date', 'sequence'], false]
  ] },
  postings: { key: ['bookId', 'sequence', 'line'], indexes: [
    ['accountDate', ['bookId', 'accountId', 'date', 'sequence', 'line'], false]
  ] },
  balances: { key: ['bookId', 'accountId'] },
  claims: { key: ['bookId', 'type', 'key'] },
  audit: { key: ['bookId', 'sequence'] },
  archives: { key: ['bookId', 'id'] },
  retired: { key: 'id' }
})

export const STORE_NAMES = Object.freeze(Object.keys(STORES))
export const BOOK_STORES = Object.freeze(STORE_NAMES.filter(name => Array.isArray(STORES[name].key)))
