// The app's single book (D46): one IndexedDB database for every screen. Earlier QA archives keep their own names and
// are never migrated (wealth-os-experience, wealth-os-v5-accounts-qa, …).
// D64: Phase 03 builds use a database of their own, never the Foundation's nor production's.
export const DATABASE = typeof __PHASE03__ !== 'undefined' && __PHASE03__ === true ? 'wealth-os-p03-qa' : 'wealth-os-v5'
