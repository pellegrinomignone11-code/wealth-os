import { createDefaultState } from '../schema/fields.js'
import { migrateRaw } from '../migrate/migrate.js'
import { validateState } from '../validate/validate.js'
import { KEY_LEGACY, KEY_PREMIGRATION, KEY_RECOVERY, KEY_SAFETY, KEY_V1, MANAGED_KEYS } from './keys.js'
import { createMemoryStorage, safeSet } from './storage.js'

export const SESSION_KEY = 'wealth-os-v4.2-session'
const LOCK = 'wealth-os-financial-state'

function read(storage) {
  const raw = storage.getItem(SESSION_KEY)
  if (raw != null) {
    try {
      const current = JSON.parse(raw)
      if (current?.version !== 1 || typeof current.revision !== 'string'
        || (current.state !== null && typeof current.state !== 'string')
        || !Array.isArray(current.safety) || !current.safety.every(copy => typeof copy?.raw === 'string')
        || (current.reset !== null && (typeof current.reset?.raw !== 'string' || typeof current.reset?.revision !== 'string'))) {
        throw new Error('Archivio o copie di recupero non validi')
      }
      const state = current.state == null ? createDefaultState() : migrateRaw(current.state).state
      return { ...current, state, token: raw }
    } catch (error) {
      return { token: raw, state: null, broken: raw, corruptKey: SESSION_KEY, detail: error.message, safety: [], reset: null }
    }
  }
  const v1 = storage.getItem(KEY_V1)
  const legacy = storage.getItem(KEY_LEGACY)
  const safety = [KEY_SAFETY, KEY_RECOVERY, KEY_PREMIGRATION].flatMap(key => {
    const value = storage.getItem(key)
    if (value == null) return []
    try {
      const copy = JSON.parse(value)
      if (typeof copy.raw !== 'string') throw new Error('raw')
      return [{ ...copy, kind: key }]
    } catch {
      return [{ raw: value, kind: key }]
    }
  })
  const seed = v1 ?? legacy
  const token = JSON.stringify([v1, legacy, safety])
  const base = { token, safety, reset: null }
  try {
    if (seed == null) return { ...base, state: createDefaultState() }
    const { state, warnings } = migrateRaw(seed, { localLegacy: v1 == null })
    if (v1 == null && warnings.length) throw new Error(warnings.join(' · '))
    return { ...base, state }
  } catch (error) {
    return { ...base, state: null, broken: seed, corruptKey: v1 == null ? KEY_LEGACY : KEY_V1, detail: error.message }
  }
}

export function openSession(getStorage, locks) {
  let storage
  let mode
  let storageIssue
  let current
  try {
    storage = getStorage()
    current = read(storage)
    mode = locks?.request ? 'persistent' : 'readonly'
    if (mode === 'readonly') storageIssue = 'lock'
    if (mode === 'persistent') {
      const probe = 'wealth-os-probe-' + crypto.randomUUID()
      const tested = safeSet(storage, probe, '1')
      if (!tested.ok) { mode = 'readonly'; storageIssue = tested.quota ? 'quota' : 'readonly' }
      else storage.removeItem(probe)
    }
  } catch {
    if (current) mode = 'readonly'
    else {
      storage = createMemoryStorage()
      current = read(storage)
      mode = 'memory'
    }
  }
  let pending = false
  let stale = false
  let purged = false
  const listeners = new Set()
  const emit = () => listeners.forEach(fn => fn())
  const session = {
    get state() { return current.state },
    get mode() { return mode },
    get storageIssue() { return storageIssue },
    get status() { return current.state ? 'ready' : 'corrupt' },
    get corruptRaw() { return current.broken },
    get corruptKey() { return current.corruptKey },
    get detail() { return current.detail },
    get stale() { return stale },
    get pending() { return pending },
    get reset() { return current.reset },
    get copies() { return current.safety },
    subscribe(fn) { listeners.add(fn) },
    check() {
      try {
        const latest = read(storage)
        if (latest.token === current.token) return purged ? 'purged' : undefined
        stale = true
        if (latest.epoch !== current.epoch && latest.epoch) {
          current = { ...latest, state: createDefaultState(), safety: [], reset: null }
          purged = true
          return 'purged'
        }
      } catch {
        mode = 'readonly'
      }
    },
    reload() {
      try {
        current = read(storage)
        stale = false
        purged = false
        emit()
        return { ok: true }
      } catch {
        return { ok: false, reason: 'readonly' }
      }
    },
    save(next) { return write('save', next) },
    replace(next, source) { return write('replace', next, source) },
    resetState() { return write('reset', createDefaultState()) },
    undo() { return write('undo') },
    purge() { return write('purge') }
  }
  async function write(kind, candidate, source) {
    if (pending) return { ok: false, reason: 'busy' }
    if (mode === 'readonly') return { ok: false, reason: 'readonly' }
    if (stale) return { ok: false, reason: 'stale' }
    pending = true
    try {
      const update = () => {
        session.check()
        if (stale) return { ok: false, reason: 'stale' }
        if (mode === 'readonly') return { ok: false, reason: 'readonly' }
        const { revision, reset, state, broken } = current
        if (kind === 'reset' && reset) return { ok: false, reason: 'reset' }
        if (kind === 'undo' && (!reset || reset.revision !== revision)) return { ok: false, reason: 'undo' }
        if (kind === 'save' && !state) return { ok: false, reason: 'invalid' }
        const nextRevision = crypto.randomUUID()
        const previous = broken ?? JSON.stringify(state)
        let safety = current.safety
        if (kind === 'replace') {
          const savedAt = new Date().toISOString()
          safety = [{ raw: previous, kind: 'Sostituzione', savedAt }, ...safety]
          if (source && source !== reset?.raw) safety.unshift({ raw: source, kind: 'Origine importata', savedAt })
          const raws = new Set()
          safety = safety.filter(copy => {
            if (raws.has(copy.raw)) return false
            raws.add(copy.raw)
            return true
          })
        }
        let nextState = null
        if (kind !== 'purge') {
          const checked = validateState(kind === 'undo' ? JSON.parse(reset.raw) : candidate)
          if (!checked.ok) return { ok: false, reason: 'invalid', errors: checked.errors }
          nextState = JSON.stringify(checked.state)
        }
        const next = {
          version: 1,
          revision: nextRevision,
          epoch: kind === 'purge' ? nextRevision : current.epoch,
          state: nextState,
          safety: kind === 'purge' ? [] : safety,
          reset: kind === 'reset' ? { raw: previous, revision: nextRevision }
            : ['undo', 'purge'].includes(kind) || (kind === 'replace' && reset && source === reset.raw) ? null : reset
        }
        const written = safeSet(storage, SESSION_KEY, JSON.stringify(next))
        if (!written.ok) return { ok: false, reason: written.quota ? 'quota' : 'readonly' }
        current = read(storage)
        if (kind === 'purge') {
          try {
            for (const key of MANAGED_KEYS) storage.removeItem(key)
            if (MANAGED_KEYS.some(key => storage.getItem(key) != null)) throw new Error('purge')
          } catch {
            emit()
            return { ok: false, reason: 'purge' }
          }
        }
        emit()
        return { ok: true }
      }
      return mode === 'memory' ? update() : await locks.request(LOCK, update)
    } catch {
      return { ok: false, reason: kind === 'purge' ? 'purge' : 'readonly' }
    } finally {
      pending = false
    }
  }
  return session
}
