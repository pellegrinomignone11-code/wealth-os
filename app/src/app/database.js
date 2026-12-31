// The app's single book (D46): one IndexedDB database for every screen. Earlier QA archives keep their own names and
// are never migrated (wealth-os-experience, wealth-os-v5-accounts-qa, …).
// D64: Phase 03 builds use a database of their own, never the Foundation's nor production's.
// D66: a Phase 03 build opens it at version 4 (FC-04 barrier; 3 before it) with the Phase 03 engine extension; a Foundation build keeps version 2 and
// no extension. The define folds, so Foundation builds contain none of the Phase 03 modules (D64).
import { openAccountsIndexedDB, openPhase03IndexedDB } from '../../../engine/persistence/indexed-db.js'
import { ACCOUNT_VERSIONS } from '../../../engine/accounts/schema.js'
import { PHASE03 } from '../../../engine/phase03/index.js'
import { PHASE04 } from '../../../engine/phase04/index.js'
import { PHASE05 } from '../../../engine/phase05/index.js'

// D89: a Phase 04 QA build has a database of its own (never the Phase 03 QA one) and the Phase 04 extension.
// D120: a Phase 05 QA build has a database of its own (never the Phase 04 QA one) and the Phase 05 extension.
export const DATABASE = typeof __PHASE06__ !== 'undefined' && __PHASE06__ === true ? 'wealth-os-p06-qa' : typeof __PHASE05__ !== 'undefined' && __PHASE05__ === true ? 'wealth-os-p05-qa' : typeof __PHASE04__ !== 'undefined' && __PHASE04__ === true ? 'wealth-os-p04-qa' : typeof __PHASE03__ !== 'undefined' && __PHASE03__ === true ? 'wealth-os-p03-qa' : 'wealth-os-v5'
export const ENGINE_EXTENSION = typeof __PHASE06__ !== 'undefined' && __PHASE06__ === true ? (await import('../../../engine/personal/index.js')).PHASE06M : typeof __PHASE05__ !== 'undefined' && __PHASE05__ === true ? PHASE05 : typeof __PHASE04__ !== 'undefined' && __PHASE04__ === true ? PHASE04 : typeof __PHASE03__ !== 'undefined' && __PHASE03__ === true ? PHASE03 : null
// Phase 07 M1 (D143): the Ledger Archive kernel learns the capabilities of the phases this build includes, and only those.
if (typeof __PHASE06__ !== 'undefined' && __PHASE06__ === true) await import('../../../engine/compat/rules-m4.js')
else if (typeof __PHASE05__ !== 'undefined' && __PHASE05__ === true) await import('../../../engine/compat/rules-p05.js')
else if (typeof __PHASE04__ !== 'undefined' && __PHASE04__ === true) await import('../../../engine/compat/rules-p04.js')
// Phase 07 M4 (D22): copies for an earlier release, checked by its frozen decoder; only in the build that carries them.
export const LEGACY_EXPORT = typeof __PHASE06__ !== 'undefined' && __PHASE06__ === true ? await import('../../../engine/compat/legacy-export.js') : null
export const DATABASE_VERSION = typeof __PHASE03__ !== 'undefined' && __PHASE03__ === true ? PHASE03.versions.database : ACCOUNT_VERSIONS.database
export const openBookDatabase = options => typeof __PHASE03__ !== 'undefined' && __PHASE03__ === true
  ? openPhase03IndexedDB(options, ENGINE_EXTENSION) : openAccountsIndexedDB(options)
