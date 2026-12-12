import { requireThat, compareText } from '../domain/money.js'

export const MAX_BACKUP_BYTES = 192 * 1024 * 1024

export function canonical(value, depth = 0) {
  requireThat(depth < 100, 'DOCUMENT_TOO_DEEP')
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value)
  if (typeof value === 'number') {
    requireThat(Number.isSafeInteger(value) && !Object.is(value, -0), 'NON_CANONICAL_NUMBER')
    return String(value)
  }
  if (Array.isArray(value)) return '[' + Array.from(value, item => canonical(item, depth + 1)).join(',') + ']'
  requireThat(value && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null),
    'NON_CANONICAL_VALUE')
  return '{' + Object.keys(value).sort(compareText).map(key =>
    JSON.stringify(key) + ':' + canonical(value[key], depth + 1)).join(',') + '}'
}

export function copyJSON(value) {
  return JSON.parse(canonical(value))
}

export async function sha256(text, subtle = globalThis.crypto?.subtle) {
  requireThat(subtle, 'CHECKSUM_UNAVAILABLE')
  requireThat(typeof text === 'string' && text.length <= MAX_BACKUP_BYTES, 'BACKUP_SIZE')
  const bytes = new TextEncoder().encode(text)
  requireThat(bytes.length <= MAX_BACKUP_BYTES, 'BACKUP_SIZE')
  const hash = new Uint8Array(await subtle.digest('SHA-256', bytes))
  return Array.from(hash, value => value.toString(16).padStart(2, '0')).join('')
}
