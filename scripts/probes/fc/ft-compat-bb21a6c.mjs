// Final Targeted Fix · compatibility: a book written by bb21a6c with the FC-02 defect (a July due of account A paid from B
// after the plan moved to B) is replayed by the candidate: refused as an economic incompatibility, protected (D83), kept.
//   node scripts/probes/fc/ft-compat-bb21a6c.mjs <checkout-bb21a6c> <candidate>   Synthetic data only.
import { pathToFileURL } from 'node:url'
const [base, cand] = process.argv.slice(2)
const L = (root, p) => import(pathToFileURL(root + '/engine/' + p))
const { createEngine } = await L(base, 'application/engine.js')
const { memoryStore } = await L(base, 'persistence/memory.js')
const { PHASE03 } = await L(base, 'phase03/index.js')
const { seed, command, openAccount } = await L(base, 'accounts/fixtures.js')
const { conditionsFor } = await L(base, 'phase03/read.js')
const time = { today: '2026-07-10' }
const port = memoryStore({ extraStores: PHASE03.stores })
const e = createEngine(port, { accountsEnabled: true, clock: () => ({ today: time.today, timestamp: time.today + 'T10:00:00.000Z' }), phase03: PHASE03 })
const send = async cmd => { const c = await e.context(); return e.dispatch({ ...cmd, scope: { activeBookId: c.activeBookId, generation: c.generation } }, c) }
await seed(e, 'cx', '9000000')
await send(command('cat', 'account', { account: { id: 'food', class: 'expense', label: 'Food', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
await send(openAccount('bank2', 'current', '9000000'))
const bill = { label: 'B', kind: 'bill', minor: '10000', estimate: false, schedule: { anchor: '2026-07-01', frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'food', until: null, state: 'active', endedOn: null }
await send(command('setup', 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: 0, value: bill }))
time.today = '2026-08-05'
await send(command('to-b', 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: 1, value: { ...bill, accountId: 'bank2' } }))
const id = (await e.context()).activeBookId
await send(command('from-b', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: '2026-07-01', decision: 'confirm', confirmed: await conditionsFor(port, id, 'bill', '2026-07-01'),
  movement: { type: 'expense', date: time.today, minor: '10000', accountId: 'bank2', categoryId: 'food', reason: 'x' } }))
console.log('bb21a6c wrote the defect; its verify:', await e.verify().then(() => 'OK'))
const C = await L(cand, 'application/engine.js'), CP = await L(cand, 'phase03/index.js'), G = await L(cand, 'phase03/guard.js')
const ce = C.createEngine(port, { accountsEnabled: true, clock: () => ({ today: time.today, timestamp: time.today + 'T10:00:00.000Z' }), phase03: CP.PHASE03 })
try { await ce.verify(); console.log('candidate verify OK') } catch (x) { console.log('candidate verify:', x.code) }
const g = await G.guardBook(ce, port)
console.log('guard:', g.state, g.kind, '|', g.reason)
try { await ce.dispatch({ ...command('w', 'money.record', { movement: { type: 'expense', date: time.today, minor: '1', accountId: 'bank', categoryId: 'food', reason: 'y' } }) }, await ce.context()); console.log('write OK?!') } catch (x) { console.log('write after guard:', x.code) }
