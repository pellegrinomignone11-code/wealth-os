import { createDefaultState } from '../../js/schema/fields.js'
import { KEY_V1 } from '../../js/persist/keys.js'
import { createEngine } from '../application/engine.js'
import { legacyReader } from '../application/migration.js'
import { emptySnapshot } from '../application/snapshot.js'

export const DATE = '2026-03-01'
export const CLOCK = Object.freeze({ today: '2026-06-01', timestamp: '2026-06-01T10:00:00.000Z' })
export const fixed = () => ({ ...CLOCK })
export const line = (accountId, minor) => ({ accountId, minor: String(minor) })
export const account = (id, accountClass, monetary = false, openingDate = DATE) => ({
  id: 'account-' + id, action: 'account',
  account: { id, label: id, class: accountClass, monetary, currency: 'EUR', openingDate }
})
export const post = (id, kind, postings, options = {}) => ({
  id: 'command-' + id, action: 'post',
  event: { id, kind, date: DATE, reason: '', postings, ...options }
})
export const opening = (id, minor, openingDate = DATE) =>
  post('open-' + id, 'opening', [line(id, minor), line('equity', -BigInt(minor))], { date: openingDate })
export const expense = (id, minor = 250) => post(id, 'expense', [line('expense', minor), line('cash', -minor)])

export async function freshEngine(port, options = {}) {
  const engine = createEngine(port, { clock: fixed, ...options })
  const context = await engine.context()
  const stage = await engine.stageEmpty('sample', 'Europe/Rome', context)
  await engine.activate(stage.bookId, context, stage.checksum)
  for (const command of [
    account('cash', 'asset', true), account('bank', 'asset', true), account('prepaid', 'asset', true),
    account('equity', 'equity'), account('expense', 'expense'), account('credit', 'liability'),
    account('loan', 'liability'), account('portfolio', 'asset'), account('income', 'income'),
    opening('cash', 10_000), opening('loan', -2_000)
  ]) await send(engine, command)
  return engine
}

export async function send(engine, command) {
  return engine.dispatch(command, await engine.context())
}

export function migrationFixture(changes = {}) {
  const state = {
    ...createDefaultState(), cash: 10_000, invest: 2_500, house: 100_000, mortgage: 60_000, loan: 5_000,
    lease: 9_000, emergency: 3_000, carFund: 1_000,
    transactions: [{ id: 'legacy-1', date: DATE, type: 'Spesa', cat: 'Sintetico', amountCents: 2_000, note: 'Solo fixture' }],
    ...changes
  }
  const records = new Map([[KEY_V1, JSON.stringify(state)]])
  const readLegacy = legacyReader({ getItem: key => records.get(key) ?? null })
  const rows = [
    ['cash', 'cash-one', '6.000', '6000'], ['cash', 'cash-two', '4.000', '4000'],
    ['invest', 'invest-provisional', 'Investimento provvisorio', '2500'], ['house', 'home', 'Casa sintetica', '100000'],
    ['mortgage', 'mortgage', 'Mutuo', '60000'], ['loan', 'loan', 'Prestito', '5000']
  ]
  const plan = {
    bookId: 'legacy-sample', timezone: 'Europe/Rome', openingDate: DATE, clock: fixed(),
    acknowledgeWarnings: ['valuation-provisional'],
    accounts: rows.map(([bucket, id, label, minor]) => ({ bucket, id, label, minor, provisional: bucket === 'invest' })),
    coverage: [{ fund: 'emergency', accountId: 'cash-one', minor: '3000' },
      { fund: 'carFund', accountId: 'cash-two', minor: '1000' }]
  }
  return { state, records, readLegacy, plan }
}

export function generatedSnapshot(eventCount) {
  const value = emptySnapshot('bench-origin-' + eventCount, 'Europe/Rome')
  const bookClock = { today: '2037-01-01', timestamp: '2037-01-01T10:00:00.000Z' }
  const add = command => value.log.push({ command, clock: bookClock })
  const first = '2027-01-01'
  add(account('expense', 'expense', false, first))
  add(account('equity', 'equity', false, first))
  for (let i = 0; i < 18; i++) add(account('bank-' + i, 'asset', true, first))
  add(opening('bank-0', 10_000_000, first))
  for (let i = 1; i < eventCount; i++) {
    const monthIndex = Math.floor(i * 120 / eventCount)
    const date = String(2027 + Math.floor(monthIndex / 12)) + '-' + String(monthIndex % 12 + 1).padStart(2, '0') + '-01'
    add(post('bench-' + i, 'transfer', [line('bank-0', -11), line('bank-' + (i % 17 + 1), 10), line('expense', 1)], { date }))
  }
  return value
}
