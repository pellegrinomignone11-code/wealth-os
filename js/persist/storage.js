export function safeSet(storage, key, value) {
  try {
    storage.setItem(key, value)
    return { ok: true }
  } catch (error) {
    const quota = error?.name === 'QuotaExceededError' || error?.code === 22 || error?.code === 'QUOTA'
    return { ok: false, quota, error }
  }
}

export function createMemoryStorage(limit = Infinity) {
  const map = new Map()
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      const next = new Map(map)
      next.set(key, String(value))
      let bytes = 0
      for (const [k, v] of next) bytes += k.length + v.length
      if (bytes > limit) {
        const error = new Error('quota')
        error.name = 'QuotaExceededError'
        error.code = 'QUOTA'
        throw error
      }
      map.set(key, String(value))
    },
    removeItem(key) {
      map.delete(key)
    },
    key(index) {
      return [...map.keys()][index] ?? null
    },
    get length() {
      return map.size
    }
  }
}
