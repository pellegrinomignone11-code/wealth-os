import { generatedSnapshot } from '../qa/fixtures.js'

export const FIXED = '2026-06-02T10:00:00.000Z'
export const date = '2026-06-01'
export const clock = () => ({ today: '2026-06-02', timestamp: FIXED })

export const command = (id, action, payload) => ({ id, action, ...payload })
export const openAccount = (id, type = 'current', openingMinor = '0', terms = { access: 'available' }) =>
  command('open-' + id, 'account.open', { account: { id, label: id, class: 'asset', monetary: true,
    currency: 'EUR', openingDate: date }, type, terms, openingMinor, equityId: 'equity' })
export const movement = (id, type, fields) => command(id, 'money.record', { movement: { type, date, ...fields } })
export const instrument = (id, contractId, medium = 'virtual') => ({ id, contractId, medium, label: id, expiresMonth: '2028-03', lastFour: '1234' })

export async function send(engine, cmd) { return engine.dispatch(cmd, await engine.context()) }

export async function seed(engine, bookId = 'sample-accounts', openingMinor = '10000') {
  const expected = await engine.context()
  const candidate = await engine.stageEmpty(bookId, 'Europe/Rome', expected)
  await engine.activate(candidate.bookId, expected, candidate.checksum)
  for (const [id, type] of [['equity', 'equity'], ['expense', 'expense'], ['income', 'income']]) {
    await send(engine, command('technical-' + id, 'account', {
      account: { id, class: type, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false }
    }))
  }
  await send(engine, openAccount('bank', 'current', openingMinor))
  await send(engine, openAccount('saving', 'savings'))
  await send(engine, openAccount('prepaid', 'prepaid'))
}

export async function credit(engine, id = 'credit') {
  await send(engine, command('contract-' + id, 'card.contract', {
    contract: { id, type: 'credit', label: id, funding: 'bank', liability: { id: id + '-debt', openingDate: date },
      limitMinor: '100000' }, openingMinor: '0', equityId: 'equity'
  }))
  await send(engine, command('instrument-' + id, 'card.add', { instrument: instrument(id + '-card', id) }))
}

export function accountsDataset(eventCount) {
  const snapshot = generatedSnapshot(eventCount)
  snapshot.datasetVersion = 2
  for (let i = 0; i < 18; i++) snapshot.log.push({ command: {
    id: 'profilo-' + i, action: 'account.profile', accountId: 'bank-' + i, type: 'current',
    terms: { access: 'available' }
  }, clock: { today: '2037-01-02', timestamp: '2037-01-02T10:00:00.000Z' } })
  return snapshot
}
