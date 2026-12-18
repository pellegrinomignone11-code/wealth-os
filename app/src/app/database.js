// The app's single book (D46): one IndexedDB database for every screen. Earlier QA archives keep their own names and
// are never migrated (wealth-os-experience, wealth-os-v5-accounts-qa, …).
// D64: Phase 03 builds use a database of their own, never the Foundation's nor production's.
// D66: a Phase 03 build opens it at version 4 (FC-04 barrier; 3 before it) with the Phase 03 engine extension; a Foundation build keeps version 2 and
// no extension. The define folds, so Foundation builds contain none of the Phase 03 modules (D64).
import { openAccountsIndexedDB, openPhase03IndexedDB } from '../../../engine/persistence/indexed-db.js'
import { ACCOUNT_VERSIONS } from '../../../engine/accounts/schema.js'
import { PHASE03 } from '../../../engine/phase03/index.js'

export const DATABASE = typeof __PHASE03__ !== 'undefined' && __PHASE03__ === true ? 'wealth-os-p03-qa' : 'wealth-os-v5'
export const ENGINE_EXTENSION = typeof __PHASE03__ !== 'undefined' && __PHASE03__ === true ? PHASE03 : null
export const DATABASE_VERSION = typeof __PHASE03__ !== 'undefined' && __PHASE03__ === true ? PHASE03.versions.database : ACCOUNT_VERSIONS.database
export const openBookDatabase = options => typeof __PHASE03__ !== 'undefined' && __PHASE03__ === true
  ? openPhase03IndexedDB(options, PHASE03) : openAccountsIndexedDB(options)
