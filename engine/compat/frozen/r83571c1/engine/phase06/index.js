import { PHASE05 } from '../phase05/index.js'
import { guardBook } from '../phase03/guard.js'
import { identifier, record } from '../domain/ledger.js'
import { requireThat } from '../domain/money.js'
import { civilDate } from '../domain/calendar.js'
import { MAX_COMMANDS } from '../application/journal.js'
import { safeText } from '../accounts/domain.js'
import { HORIZONS } from './project.js'

const CAPABILITY = 'p06-scenario'
const capabilities = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ PHASE05.capabilities.concat(CAPABILITY))
const fields = ['income', 'expense', 'investment', 'from', 'to', 'incomeEnd', 'purchase', 'purchaseDate', 'debt', 'debtDate',
  'rateShock', 'financing', 'funding', 'base-income', 'base-expense', 'base-investment', 'flat', 'essentialOnly', 'debtCost']
const amount = /^-?(?:0|[1-9]\d{0,8})(?:[,.]\d{1,2})?$/
const dates = ['from', 'to', 'incomeEnd', 'purchaseDate', 'debtDate']
const values = fields.filter(key => ![...dates, 'financing', 'funding', 'flat', 'essentialOnly', 'rateShock'].includes(key))

async function planner(meta, command, clock, reader, live) {
  if (command.action !== 'forecast.scenario') return PHASE05.planner(meta, command, clock, reader, live)
  record(command, ['id', 'action', 'key', 'expectedVersion', 'value'])
  requireThat((await reader.getExtra('records', 'protection:book'))?.state !== 'active', 'BOOK_PROTECTED')
  if (live && !reader.replaying) requireThat(reader.scoped === true, 'CONFIRMATION_SCOPE_REQUIRED')
  const id = 'p06-scenario:' + identifier(command.key)
  const old = await reader.getExtra('records', id)
  requireThat(Number.isSafeInteger(command.expectedVersion) && (old?.version ?? 0) === command.expectedVersion, 'PLAN_VERSION_CONFLICT')
  const v = command.value
  record(v, ['name', 'months', 'basis', 'inputs'])
  safeText(v.name, true)
  requireThat(HORIZONS.includes(v.months), 'INVALID_FORECAST_HORIZON')
  record(v.basis, ['bookId', 'generation', 'revision', 'date'])
  identifier(v.basis.bookId)
  civilDate(v.basis.date)
  for (const n of [v.basis.generation, v.basis.revision]) requireThat(Number.isSafeInteger(n) && n >= 0, 'INVALID_FORECAST_SCOPE')
  record(v.inputs, fields)
  requireThat(Object.values(v.inputs).every(x => typeof x === 'string'), 'INVALID_FORECAST_INPUT')
  for (const key of dates) if (v.inputs[key]) civilDate(v.inputs[key])
  if (v.inputs.rateShock) requireThat(/^-?(?:0|[1-9]\d{0,8})(?:[,.]\d{1,6})?$/.test(v.inputs.rateShock), 'INVALID_FORECAST_INPUT')
  for (const key of values) requireThat(!v.inputs[key] || amount.test(v.inputs[key]), 'INVALID_FORECAST_INPUT')
  for (const key of ['financing', 'funding']) if (v.inputs[key]) identifier(v.inputs[key])
  for (const key of ['flat', 'essentialOnly']) requireThat(v.inputs[key] === 'yes' || v.inputs[key] === 'no', 'INVALID_FORECAST_INPUT')
  const next = { ...meta, entries: meta.entries + 1 }
  requireThat(next.entries <= MAX_COMMANDS, 'JOURNAL_LIMIT')
  const version = command.expectedVersion + 1
  const row = { id, kind: CAPABILITY, key: command.key, target: command.key, version, state: 'active', value: v,
    commandId: identifier(command.id), updatedAt: clock.timestamp }
  return { next, events: [], account: null, balances: new Map(), claims: [], changes: [{ store: 'records', row }],
    capabilities: [CAPABILITY], audit: { sequence: next.entries, command, clock, result: { id: command.id, version } } }
}

function canonicalCapabilities(list) {
  if (!Array.isArray(list) || !list.includes(CAPABILITY)) return PHASE05.canonicalCapabilities(list)
  requireThat(list.at(-1) === CAPABILITY && list.indexOf(CAPABILITY) === list.length - 1, 'INVALID_CAPABILITY')
  return [...PHASE05.canonicalCapabilities(list.slice(0, -1)), CAPABILITY]
}

export const PHASE06 = /* @__PURE__ */ Object.freeze({
  ...PHASE05, phase: 6, capabilities, p03Capabilities: /* @__PURE__ */ PHASE05.p03Capabilities.concat(CAPABILITY), planner, canonicalCapabilities,
  union: (a, b) => capabilities.filter(name => a.includes(name) || b.includes(name)),
  guard: (engine, port) => guardBook(engine, port, { verify: capabilities }),
})
