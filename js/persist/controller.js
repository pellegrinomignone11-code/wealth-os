import { KEY_V1 } from './keys.js'
import { safeSet } from './storage.js'
import { validateState } from '../validate/validate.js'

export function createController(storage, booted) {
  let status = booted.status
  let state = booted.state
  let corruptRaw = booted.corruptRaw ?? null
  let corruptKey = booted.corruptKey ?? null
  const listeners = new Set()
  function emit() {
    for (const fn of listeners) fn()
  }
  function persist(next) {
    const checked = validateState(next)
    if (!checked.ok) return { ok: false, reason: 'invalid', errors: checked.errors }
    const written = safeSet(storage, KEY_V1, JSON.stringify(checked.state))
    if (!written.ok) return { ...written, reason: 'quota' }
    state = checked.state
    status = 'ready'
    corruptRaw = null
    corruptKey = null
    emit()
    return { ok: true }
  }
  return {
    storage,
    get status() { return status },
    get state() { return state },
    get corruptRaw() { return corruptRaw },
    get corruptKey() { return corruptKey },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    save(next) { return persist(next) },
    adoptEphemeral(next) {
      state = next
      status = 'ready'
      corruptRaw = null
      corruptKey = null
      emit()
    },
    holdCorrupt(raw, key) {
      status = 'corrupt'
      state = null
      corruptRaw = raw
      corruptKey = key
      emit()
    }
  }
}