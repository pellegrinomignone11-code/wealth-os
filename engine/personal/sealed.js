// No imports: the app reads this check too, and a build without the later phases must not carry their code because of it.
// R5 — the form of the sealed data in BYTES, not in characters (18 bytes and 16 take the same 24 characters): 16 of salt, 12
// of IV, a 32-byte key wrapped with its 16-byte tag, an entry longer than the tag alone. Base64 in its one canonical form.
const SEALED = { 'iban-key': { salt: [16, 16], iv: [12, 12], data: [48, 48] }, iban: { iv: [12, 12], data: [17, 2250] } }
const decoded = value => { try { const raw = atob(value); return btoa(raw) === value ? raw.length : -1 } catch { return -1 } }
export const sealed = (kind, value) => Object.entries(SEALED[kind] ?? {}).every(([name, [min, max]]) => { const n = typeof value?.[name] === 'string' ? decoded(value[name]) : -1; return n >= min && n <= max })
