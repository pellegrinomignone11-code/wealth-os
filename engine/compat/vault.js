// Phase 07 M3 (D145) — optional encrypted backup. An envelope AROUND the canonical text of a verified backup: the inner
// bytes are never changed, and a restore of the opened text goes through the same reader as any other copy.
//   AES-GCM 256 · key from PBKDF2-SHA-256 · fresh random salt (128 bit) and IV (96 bit) per file · every parameter is
//   declared in the file and authenticated (AAD): changing one of them makes the opening fail.
// The passphrase is never stored, logged or returned. Without it there is no recovery: the screens say so BEFORE.
// Not for real data until the independent technical verification of D145 (gate P2): the app offers it in QA builds only.
import { requireThat } from '../domain/money.js'
import { MAX_BACKUP_BYTES, canonical } from '../application/canonical.js'

const FORMAT = 'wealth-os.encrypted-backup'
const VERSION = 1
const ITERATIONS = 600_000
const MAX_ITERATIONS = 5_000_000 // a hostile file cannot ask for hours of derivation
export const MIN_PASSPHRASE = 12
export const MAX_VAULT_BYTES = Math.ceil(MAX_BACKUP_BYTES / 3) * 4 + 4096
const FIELDS = ['cipher', 'data', 'format', 'formatVersion', 'iterations', 'iv', 'kdf', 'salt']
// Canonical base64. One search for a character that does not belong: a pattern that repeats groups runs out of stack on
// the copy of a large book (Phase 07 M5, 50,000 movements).
const isBase64 = text => text.length % 4 === 0 && !/[^A-Za-z0-9+/]/.test(text.endsWith('==') ? text.slice(0, -2) : text.endsWith('=') ? text.slice(0, -1) : text)

function toBase64(bytes) {
  const parts = []
  for (let i = 0; i < bytes.length; i += 0x6000) parts.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x6000))))
  return parts.join('')
}
function fromBase64(text) {
  requireThat(typeof text === 'string' && isBase64(text), 'INVALID_VAULT')
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

// Routing only, never a proof: the canonical text of a vault starts with its first key.
export const isVault = raw => typeof raw === 'string' && raw.startsWith('{"cipher":"') && raw.slice(-400).includes(`"format":"${FORMAT}"`)

// The same words typed on another keyboard give the same key (composed and decomposed accents).
async function keyOf(passphrase, salt, iterations, usage, crypto) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, { name: 'AES-GCM', length: 256 }, false, [usage])
}
const authenticated = header => new TextEncoder().encode(canonical(header))

export async function sealBackup(raw, passphrase, { crypto = globalThis.crypto } = {}) {
  requireThat(typeof passphrase === 'string' && [...passphrase.normalize('NFC')].length >= MIN_PASSPHRASE, 'PASSPHRASE_TOO_SHORT')
  const plain = new TextEncoder().encode(raw)
  requireThat(plain.length <= MAX_BACKUP_BYTES, 'BACKUP_SIZE')
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
  const header = { cipher: 'AES-GCM-256', format: FORMAT, formatVersion: VERSION, iterations: ITERATIONS, iv: toBase64(iv), kdf: 'PBKDF2-SHA-256', salt: toBase64(salt) }
  const key = await keyOf(passphrase, salt, ITERATIONS, 'encrypt', crypto)
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: authenticated(header), tagLength: 128 }, key, plain)
  const { cipher, ...rest } = header
  return JSON.stringify({ cipher, data: toBase64(new Uint8Array(data)), ...rest })
}

// → the exact text that was sealed. A wrong passphrase and an altered file are the same refusal: AES-GCM cannot tell
// them apart, and neither does the message.
export async function openVault(raw, passphrase, { crypto = globalThis.crypto } = {}) {
  requireThat(typeof raw === 'string' && raw.length <= MAX_VAULT_BYTES, 'BACKUP_SIZE')
  let file
  try { file = JSON.parse(raw) } catch { requireThat(false, 'INVALID_JSON') }
  requireThat(file && typeof file === 'object' && !Array.isArray(file) && file.format === FORMAT, 'INVALID_VAULT')
  requireThat(Number.isSafeInteger(file.formatVersion) && file.formatVersion >= 1, 'INVALID_VAULT')
  requireThat(file.formatVersion <= VERSION, 'BACKUP_FROM_NEWER_RELEASE')
  requireThat(Object.keys(file).join() === FIELDS.join() && JSON.stringify(file) === raw.trim(), 'INVALID_VAULT')
  const { data, ...header } = file
  requireThat(header.cipher === 'AES-GCM-256' && header.kdf === 'PBKDF2-SHA-256' && Number.isSafeInteger(header.iterations) &&
    header.iterations >= ITERATIONS && header.iterations <= MAX_ITERATIONS, 'INVALID_VAULT')
  const salt = fromBase64(header.salt), iv = fromBase64(header.iv), bytes = fromBase64(data)
  requireThat(salt.length === 16 && iv.length === 12 && bytes.length > 16, 'INVALID_VAULT')
  requireThat(typeof passphrase === 'string' && passphrase.length > 0, 'PASSPHRASE_REQUIRED')
  const key = await keyOf(passphrase, salt, header.iterations, 'decrypt', crypto)
  let plain
  try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: authenticated(header), tagLength: 128 }, key, bytes) }
  catch { requireThat(false, 'VAULT_OPEN_FAILED') }
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(plain) } catch { requireThat(false, 'INVALID_VAULT') }
}
