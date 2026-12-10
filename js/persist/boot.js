import { createDefaultState } from '../schema/fields.js'
import { migrateRaw } from '../migrate/migrate.js'
import { KEY_LEGACY, KEY_PREMIGRATION, KEY_V1 } from './keys.js'
import { safeSet } from './storage.js'

export function boot(storage) {
  const current = storage.getItem(KEY_V1)
  if (current != null) {
    try {
      const { state } = migrateRaw(current)
      return { status: 'ready', state, corruptRaw: null, corruptKey: null }
    } catch {
      return { status: 'corrupt', state: null, corruptRaw: current, corruptKey: KEY_V1 }
    }
  }
  const legacy = storage.getItem(KEY_LEGACY)
  if (legacy != null) {
    try {
      const { state } = migrateRaw(legacy)
      if (storage.getItem(KEY_PREMIGRATION) == null) safeSet(storage, KEY_PREMIGRATION, legacy)
      const saved = safeSet(storage, KEY_V1, JSON.stringify(state))
      if (!saved.ok) return { status: 'quota', state, corruptRaw: null, corruptKey: null, quota: true }
      return { status: 'ready', state, corruptRaw: null, corruptKey: null }
    } catch {
      return { status: 'corrupt', state: null, corruptRaw: legacy, corruptKey: KEY_LEGACY }
    }
  }
  return { status: 'ready', state: createDefaultState(), corruptRaw: null, corruptKey: null }
}
