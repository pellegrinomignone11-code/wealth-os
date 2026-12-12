import { createDefaultState } from '../schema/fields.js'
import { migrateRaw } from '../migrate/migrate.js'
import { validateState } from '../validate/validate.js'
import { KEY_LEGACY, KEY_PREMIGRATION, KEY_RECOVERY, KEY_SAFETY, KEY_V1, MANAGED_KEYS } from './keys.js'
import { createMemoryStorage, safeSet } from './storage.js'

export const SESSION_KEY = 'wealth-os-v4.2-session'
const LOCK = 'wealth-os-financial-state'

function legacySnapshot(storage) {
  return MANAGED_KEYS.map(key => ({ key, raw: storage.getItem(key) }))
}

function legacyToken(snapshot) {
  return JSON.stringify(snapshot.map(entry => entry.raw))
}

async function legacyDigest(token) {
  if (!globalThis.crypto?.subtle) return null
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

function read(storage) {
  const raw = storage.getItem(SESSION_KEY)
  const legacy = legacySnapshot(storage)
  if (raw != null) {
    let current
    try {
      current = JSON.parse(raw)
      if (current?.version !== 1 || typeof current.revision !== 'string'
        || (current.state !== null && typeof current.state !== 'string')
        || !Array.isArray(current.safety) || !current.safety.every(copy => typeof copy?.raw === 'string')
        || (current.reset !== null && (typeof current.reset?.raw !== 'string' || typeof current.reset?.revision !== 'string'))) {
        throw new Error('Archivio o copie di recupero non validi')
      }
    } catch (error) {
      return { token: raw, legacy, state: null, broken: raw, corruptKey: SESSION_KEY, detail: error.message, safety: [], reset: null }
    }

    try {
      const state = current.state == null ? createDefaultState() : migrateRaw(current.state).state
      return { ...current, token: raw, legacy, state }
    } catch (error) {
      return { ...current, token: raw, legacy, state: null, broken: raw, corruptKey: SESSION_KEY, detail: error.message }
    }
  }

  const records = new Map(legacy.map(({ key, raw: value }) => [key, value]))
  const v1 = records.get(KEY_V1)
  const legacyState = records.get(KEY_LEGACY)
  const safety = [KEY_SAFETY, KEY_RECOVERY, KEY_PREMIGRATION].flatMap(key => {
    const value = records.get(key)
    if (value == null) return []
    try {
      const copy = JSON.parse(value)
      if (typeof copy.raw !== 'string') throw new Error('raw')
      return [{ ...copy, kind: key }]
    } catch {
      return [{ raw: value, kind: key }]
    }
  })
  const seed = v1 ?? legacyState
  const base = { token: legacyToken(legacy), legacy, safety, reset: null }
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

  function observe(latest) {
    current.legacy = latest.legacy
    if (latest.token === current.token) return purged ? 'purged' : undefined
    stale = true
    if (latest.epoch !== current.epoch && latest.epoch) {
      current = { ...latest, state: createDefaultState(), safety: [], reset: null, broken: undefined }
      purged = true
      return 'purged'
    }
  }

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
    async inspectLegacy() {
      const latest = read(storage)
      const records = latest.legacy.filter(({ raw }) => raw !== null)
      const deletion = Object.freeze({ token: latest.token, legacy: legacyToken(latest.legacy) })
      if (latest.epoch) return { status: records.length ? 'residue' : 'clear', records, deletion }
      if (!latest.revision || !latest.legacyDigest) return { status: latest.revision && records.length ? 'unknown' : 'clear', records, deletion }
      const digest = await legacyDigest(deletion.legacy)
      const verified = read(storage)
      if (verified.token !== deletion.token || legacyToken(verified.legacy) !== deletion.legacy) {
        throw new Error('Copie V4.1 cambiate durante la verifica')
      }
      if (digest === null) return { status: 'unknown', records, deletion }
      return { status: digest === latest.legacyDigest ? 'clear' : 'diverged', records, deletion }
    },
    subscribe(fn) { listeners.add(fn) },
    check() {
      try {
        return observe(read(storage))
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
    get revisionToken() { return current.token },
    deletionContext() { return Object.freeze({ token: current.token, legacy: legacyToken(current.legacy) }) },
    save(next) { return write('save', next) },
    replace(next, source, expected) {
      if (expected !== undefined && expected !== current.token) return Promise.resolve({ ok: false, reason: 'stale' })
      return write('replace', next, source)
    },
    resetState() { return write('reset', createDefaultState()) },
    undo() { return write('undo') },
    purge(expected) { return write('purge', undefined, undefined, expected) },
    cleanLegacy(expected) { return write('cleanup', undefined, undefined, expected) }
  }

  function removeLegacy(snapshot) {
    let failed = false
    for (const { key, raw } of snapshot) {
      if (raw === null) continue
      try {
        if (storage.getItem(key) === raw) storage.removeItem(key)
      } catch {
        failed = true
      }
    }
    const remaining = legacySnapshot(storage)
    return { remaining, failed: failed || remaining.some(({ raw }) => raw !== null) }
  }

  async function write(kind, candidate, source, expected) {
    if (pending) return { ok: false, reason: 'busy' }
    if (mode === 'readonly') return { ok: false, reason: 'readonly' }
    if (stale || (expected && expected.token !== current.token)) return { ok: false, reason: 'stale' }
    if (expected && expected.legacy !== legacyToken(current.legacy)) return { ok: false, reason: 'legacy-changed' }

    // Only primitives enter the operation context. Reload can replace the view while the lock is pending.
    let payload
    try {
      if (kind === 'undo') payload = current.reset?.raw
      else if (candidate !== undefined) payload = JSON.stringify(candidate)
    } catch {
      return { ok: false, reason: 'invalid' }
    }
    const operation = Object.freeze({
      id: crypto.randomUUID(),
      kind,
      token: current.token,
      revision: current.revision,
      generation: current.epoch,
      legacy: legacyToken(current.legacy),
      payload,
      source: typeof source === 'string' ? source : undefined
    })
    pending = true
    try {
      const update = async () => {
        const { kind } = operation
        // Hash captured legacy bytes while holding the lock, then read storage before any commit.
        const fingerprint = !operation.revision && kind !== 'purge' && kind !== 'cleanup'
          ? await legacyDigest(operation.legacy) : null
        const latest = read(storage)
        if (operation.token !== latest.token || operation.revision !== latest.revision || operation.generation !== latest.epoch) {
          observe(latest)
          return { ok: false, reason: 'stale' }
        }
        if (mode === 'readonly') return { ok: false, reason: 'readonly' }
        if ((kind === 'purge' || kind === 'cleanup') && operation.legacy !== legacyToken(latest.legacy)) {
          observe(latest)
          return { ok: false, reason: 'legacy-changed' }
        }
        if (kind === 'cleanup') {
          if (!latest.epoch) return { ok: false, reason: 'purge' }
          const cleaned = removeLegacy(latest.legacy)
          current = { ...latest, legacy: cleaned.remaining }
          emit()
          return cleaned.failed ? { ok: false, reason: 'purge' } : { ok: true }
        }
        const { revision, reset, state, broken } = latest
        if (kind === 'reset' && reset) return { ok: false, reason: 'reset' }
        if (kind === 'undo' && (!reset || reset.revision !== revision)) return { ok: false, reason: 'undo' }
        if (kind === 'save' && !state) return { ok: false, reason: 'invalid' }

        const previous = broken ?? JSON.stringify(state)
        let safety = latest.safety
        if (kind === 'replace') {
          const savedAt = new Date().toISOString()
          safety = [{ raw: previous, kind: 'Sostituzione', savedAt }, ...safety]
          if (operation.source && operation.source !== reset?.raw) {
            safety.unshift({ raw: operation.source, kind: 'Origine importata', savedAt })
          }
          const raws = new Set()
          safety = safety.filter(copy => {
            if (raws.has(copy.raw)) return false
            raws.add(copy.raw)
            return true
          })
        }
        let nextState = null
        if (kind !== 'purge') {
          const checked = validateState(JSON.parse(operation.payload ?? 'null'))
          if (!checked.ok) return { ok: false, reason: 'invalid', errors: checked.errors }
          nextState = JSON.stringify(checked.state)
        }
        const next = {
          version: 1,
          revision: operation.id,
          epoch: kind === 'purge' ? operation.id : latest.epoch,
          legacyDigest: kind === 'purge' ? undefined : latest.legacyDigest ?? fingerprint ?? undefined,
          state: nextState,
          safety: kind === 'purge' ? [] : safety,
          reset: kind === 'reset' ? { raw: previous, revision: operation.id }
            : ['undo', 'purge'].includes(kind) || (kind === 'replace' && reset && operation.source === reset.raw) ? null : reset
        }
        const token = JSON.stringify(next)
        const written = safeSet(storage, SESSION_KEY, token)
        if (!written.ok) return { ok: false, reason: written.quota ? 'quota' : 'readonly' }
        current = { ...next, token, legacy: latest.legacy, state: nextState === null ? createDefaultState() : JSON.parse(nextState) }
        if (kind === 'purge') {
          const cleaned = removeLegacy(latest.legacy)
          current.legacy = cleaned.remaining
          emit()
          return cleaned.failed ? { ok: false, reason: 'purge' } : { ok: true }
        }
        emit()
        return { ok: true }
      }
      return await (mode === 'memory' ? update() : locks.request(LOCK, update))
    } catch {
      return { ok: false, reason: kind === 'purge' || kind === 'cleanup' ? 'purge' : 'readonly' }
    } finally {
      pending = false
    }
  }
  return session
}
