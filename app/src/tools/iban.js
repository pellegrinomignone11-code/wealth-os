// M5 · protected address book of IBANs (B7). Formal validation (ISO 13616: length per country, mod 97) and encryption on
// the device: a random data key, wrapped by a key derived from the passphrase (PBKDF2-SHA-256, 600.000 rounds), seals each
// entry with AES-GCM 256 and a fresh IV. The book stores sealed text only. The passphrase is never stored: without it
// there is no recovery. The open key lives in this page's memory and is dropped on lock. No payment order exists here.
const LENGTH = { AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28, EE: 20, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27,
  GT: 28, HR: 21, HU: 28, IE: 22, IL: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19, MR: 27, MT: 31, MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29,
  RO: 24, RS: 22, SA: 24, SE: 24, SI: 19, SK: 24, SM: 27, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20 }
export const clean = text => String(text ?? '').replace(/\s/g, '').toUpperCase()
export const grouped = iban => iban.replace(/(.{4})(?=.)/g, '$1 ')
export const masked = iban => `${iban.slice(0, 4)} •••• ${iban.slice(-4)}`
// → null when formally valid, else the reason. It never says that the account exists or whose it is.
export function ibanProblem(text) {
  const iban = clean(text)
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return 'Un IBAN inizia con due lettere e due cifre, senza simboli.'
  const length = LENGTH[iban.slice(0, 2)]
  if (!length) return 'Paese non riconosciuto.'
  if (iban.length !== length) return `Per ${iban.slice(0, 2)} servono ${length} caratteri: ne hai scritti ${iban.length}.`
  let rest = 0
  for (const c of iban.slice(4) + iban.slice(0, 4)) for (const d of String(parseInt(c, 36))) rest = (rest * 10 + Number(d)) % 97
  return rest === 1 ? null : 'Le cifre di controllo non tornano: ricontrolla l’IBAN.'
}

export const MIN_PASSPHRASE = 12, ITERATIONS = 600000
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))), un64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0))
const fail = code => { throw Object.assign(new Error(code), { code }) }
const aad = text => new TextEncoder().encode('wealth-os.iban|' + text)
async function wrapping(passphrase, salt, iterations, usage) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, { name: 'AES-GCM', length: 256 }, false, [usage])
}
const header = iterations => aad(`key|AES-GCM-256|PBKDF2-SHA-256|${iterations}`)
const usable = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
// → { record, key }: the record to store and the open key.
export async function createKey(passphrase) {
  if ([...passphrase.normalize('NFC')].length < MIN_PASSPHRASE) fail('PASSPHRASE_TOO_SHORT')
  const raw = crypto.getRandomValues(new Uint8Array(32)), salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header(ITERATIONS) }, await wrapping(passphrase, salt, ITERATIONS, 'encrypt'), raw)
  const key = await usable(raw); raw.fill(0)
  return { key, record: { cipher: 'AES-GCM-256', kdf: 'PBKDF2-SHA-256', iterations: ITERATIONS, salt: b64(salt), iv: b64(iv), data: b64(data) } }
}
export async function openKey(record, passphrase) {
  let raw
  try { raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(record.iv), additionalData: header(record.iterations) }, await wrapping(passphrase, un64(record.salt), record.iterations, 'decrypt'), un64(record.data)) } catch { fail('VAULT_OPEN_FAILED') }
  return usable(raw)
}
// The id of the entry is authenticated: a sealed row moved under another id does not open.
export async function sealEntry(key, id, entry) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  return { iv: b64(iv), data: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad('entry|' + id) }, key, new TextEncoder().encode(JSON.stringify(entry)))) }
}
export async function openEntry(key, id, value) {
  try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(value.iv), additionalData: aad('entry|' + id) }, key, un64(value.data)))) } catch { fail('VAULT_OPEN_FAILED') }
}
