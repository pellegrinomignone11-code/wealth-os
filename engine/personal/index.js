// Personal data that is not accounting (functional mandate M4–M5; limited extension of the protected engine authorised by the
// Product Owner on 31/12/2026). One capability, two commands, a closed list of kinds. Append-only on the Phase 06 registry:
// a build that does not know the capability refuses the book unchanged (BACKUP_FROM_NEWER_RELEASE).
//
// What it can never do: a personal command returns no event, no account, no balance and no claim. It writes ONE typed row
// of the records store and its line in the log. No figure of the ledger, of the liquidity or of the wealth reads it here.
// Every write is refused on a protected book (D83) and, live, without the scope the person saw (D87).
//
// These validations are part of the history of the books that use them: a later change of meaning needs a new capability.
// A stricter form for new writes (R5, `sealed`) changes no meaning: whatever it accepts was accepted before.
import { PHASE06 } from '../phase06/index.js'
import { guardBook } from '../phase03/guard.js'
import { identifier, record } from '../domain/ledger.js'
import { integer, requireThat } from '../domain/money.js'
import { civilDate, clockIn } from '../domain/calendar.js'
import { MAX_COMMANDS, validateClock } from '../application/journal.js'
import { canonical } from '../application/canonical.js'
import { safeText } from '../accounts/domain.js'

export const PERSONAL = 'm4-personal'
export const DEADLINE_TYPES = /* @__PURE__ */ Object.freeze(['road-tax', 'inspection', 'insurance', 'utility', 'tax', 'subscription', 'renewal', 'warranty', 'maintenance', 'other'])
export const COST_TYPES = /* @__PURE__ */ Object.freeze(['maintenance', 'insurance', 'condo', 'tax', 'other'])
export const TERM_MONEY = /* @__PURE__ */ Object.freeze(['annualFee', 'withdrawalFee', 'paymentFee', 'foreignFee', 'cashbackCap', 'cashbackMinimum'])
export const TERM_RATES = /* @__PURE__ */ Object.freeze(['withdrawalBps', 'paymentBps', 'foreignBps', 'fxBps', 'cashbackBps', 'creditBps', 'promoBps'])
const invalid = ok => requireThat(ok, 'PERSONAL_INVALID')
const short = (value, max, required = false) => { safeText(value, required); invalid(value.length <= max) }
const day = value => { invalid(typeof value === 'string'); civilDate(value) }
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
const bytes = (value, min, max) => invalid(typeof value === 'string' && value.length % 4 === 0 && value.length >= min && value.length <= max && BASE64.test(value))
// R5 — the form of the sealed data in BYTES, not in characters (18 bytes and 16 take the same 24 characters): 16 of salt, 12
// of IV, a 32-byte key wrapped with its 16-byte tag, an entry longer than the tag alone. Base64 in its one canonical form.
const SEALED = { 'iban-key': { salt: [16, 16], iv: [12, 12], data: [48, 48] }, iban: { iv: [12, 12], data: [17, 2250] } }
const decoded = value => { try { const raw = atob(value); return btoa(raw) === value ? raw.length : -1 } catch { return -1 } }
export const sealed = (kind, value) => Object.entries(SEALED[kind] ?? {}).every(([name, [min, max]]) => { const n = typeof value?.[name] === 'string' ? decoded(value[name]) : -1; return n >= min && n <= max })
const whole = (value, min, max) => invalid(Number.isSafeInteger(value) && value >= min && value <= max)

const KINDS = {
  // A date to remember. With an amount it is a due of the Financial Radar: here only its type and the notice are kept,
  // and the recurrence it belongs to (never a second amount).
  async deadline(value, reader) {
    record(value, ['type', 'label', 'date', 'every', 'notice', 'note', 'recurrenceId', 'doneOn'])
    invalid(DEADLINE_TYPES.includes(value.type))
    short(value.label, 60, true); short(value.note, 300); whole(value.notice, 0, 365)
    if (value.every !== null) whole(value.every, 1, 240) // months
    if (value.doneOn !== null) day(value.doneOn)
    if (value.recurrenceId === null) day(value.date)
    else {
      invalid(value.date === null && value.every === null && value.doneOn === null)
      requireThat(await reader.getExtra('records', 'recurrence:' + identifier(value.recurrenceId)), 'PERSONAL_TARGET_NOT_FOUND')
    }
  },
  // Conditions the person read on the contract of an account or card. Never an offer, never a default. The key is the
  // target, so an account or card has one set of conditions.
  async terms(value, reader, key) {
    record(value, ['target', ...TERM_MONEY, ...TERM_RATES, 'promoUntil', 'cashbackUntil', 'source', 'verifiedOn'])
    invalid(['account', 'card'].includes(value.target))
    if (value.target === 'card') requireThat(await reader.getExtra('cardInstruments', key), 'PERSONAL_TARGET_NOT_FOUND')
    else requireThat((await reader.getAccounts([key])).get(key)?.monetary, 'PERSONAL_TARGET_NOT_FOUND')
    for (const name of TERM_MONEY) if (value[name] !== null) { invalid(typeof value[name] === 'string'); const n = integer(value[name]); invalid(n >= 0n && n <= 100000000n) }
    for (const name of TERM_RATES) if (value[name] !== null) whole(value[name], 0, 10000)
    for (const name of ['promoUntil', 'cashbackUntil', 'verifiedOn']) if (value[name] !== null) day(value[name])
    short(value.source, 120)
  },
  // A choice of the person about the app: priority of a wish, check switched off, subscription marked as unused.
  async preference(value) { record(value, ['value']); short(value.value, 40, true) },
  // What a cost already linked to an asset is for. The movement and its amount stay where they are.
  async 'property-cost'(value, reader, key) {
    record(value, ['type'])
    invalid(COST_TYPES.includes(value.type))
    const link = await reader.getExtra('records', 'p5-link:' + key)
    requireThat(link?.state === 'active' && link.value.role === 'cost', 'PERSONAL_TARGET_NOT_FOUND')
  },
  // Address book of IBANs: the engine only ever sees sealed text. One key record (the data key, wrapped by the passphrase)
  // and one sealed row per entry. Nothing readable about an entry is stored outside the seal.
  async 'iban-key'(value, reader, key) {
    record(value, ['cipher', 'kdf', 'iterations', 'salt', 'iv', 'data'])
    invalid(key === 'book' && value.cipher === 'AES-GCM-256' && value.kdf === 'PBKDF2-SHA-256')
    whole(value.iterations, 600000, 5000000)
    bytes(value.salt, 24, 24); bytes(value.iv, 16, 16); bytes(value.data, 64, 64)
  },
  async iban(value, reader) {
    record(value, ['iv', 'data'])
    requireThat((await reader.getExtra('records', 'm4-iban-key:book'))?.state === 'active', 'PERSONAL_TARGET_NOT_FOUND')
    bytes(value.iv, 16, 16); bytes(value.data, 24, 3000)
  }
}
export const PERSONAL_KINDS = /* @__PURE__ */ Object.freeze(Object.keys(KINDS))

const planner = base => async (meta, command, clock, reader, live) => {
  const put = command?.action === 'personal.put'
  if (!put && command?.action !== 'personal.retire') return base.planner(meta, command, clock, reader, live)
  requireThat((await reader.getExtra('records', 'protection:book'))?.state !== 'active', 'BOOK_PROTECTED')
  if (live && !reader.replaying) requireThat(reader.scoped === true, 'CONFIRMATION_SCOPE_REQUIRED')
  validateClock(clock, reader.bookClock ?? clockIn(reader.timezone))
  record(command, ['id', 'action', 'kind', 'key', 'expectedVersion', ...(put ? ['value'] : [])])
  const commandId = identifier(command.id), key = identifier(command.key)
  requireThat(typeof command.kind === 'string' && Object.hasOwn(KINDS, command.kind), 'PERSONAL_KIND_INVALID')
  invalid(key.length <= 100)
  const kind = 'm4-' + command.kind, id = `${kind}:${key}`
  const old = await reader.getExtra('records', id)
  requireThat(Number.isSafeInteger(command.expectedVersion) && command.expectedVersion >= 0 && (old?.version ?? 0) === command.expectedVersion, 'PERSONAL_VERSION_CONFLICT')
  if (put) {
    invalid(command.value && typeof command.value === 'object' && canonical(command.value).length <= 4096)
    await KINDS[command.kind](command.value, reader, key)
    // Asked of every NEW write only: a row accepted before this check keeps replaying as it is, so that no book, copy or
    // movement becomes unreadable because of it. It cannot be opened, and the app says so; nothing is dropped by itself.
    if (live && !reader.replaying) invalid(sealed(command.kind, command.value))
  } else requireThat(old?.state === 'active', 'PERSONAL_NOT_FOUND')
  const next = { ...meta, entries: meta.entries + 1 }
  requireThat(next.entries <= MAX_COMMANDS, 'JOURNAL_LIMIT')
  const row = { id, kind, key, target: key, version: command.expectedVersion + 1, state: put ? 'active' : 'retired', value: put ? command.value : old.value, commandId, updatedAt: clock.timestamp }
  return { next, events: [], account: null, balances: new Map(), claims: [], changes: [{ store: 'records', row }], capabilities: [PERSONAL],
    audit: { sequence: next.entries, command, clock, result: { id: commandId, version: row.version } } }
}

// The layer on a Phase 06 extension: the current one, and the frozen one that judges historical books (rules-m4.js).
export function withPersonal(base) {
  const capabilities = Object.freeze(base.capabilities.concat(PERSONAL))
  return Object.freeze({ ...base, capabilities, p03Capabilities: Object.freeze(base.p03Capabilities.concat(PERSONAL)), planner: planner(base),
    canonicalCapabilities(list) {
      if (!Array.isArray(list) || !list.includes(PERSONAL)) return base.canonicalCapabilities(list)
      requireThat(list.indexOf(PERSONAL) === list.length - 1, 'INVALID_CAPABILITY')
      return [...base.canonicalCapabilities(list.slice(0, -1)), PERSONAL]
    },
    union: (a, b) => capabilities.filter(name => a.includes(name) || b.includes(name)),
    guard: (engine, port) => guardBook(engine, port, { verify: capabilities }) })
}
export const PHASE06M = /* @__PURE__ */ withPersonal(PHASE06)
