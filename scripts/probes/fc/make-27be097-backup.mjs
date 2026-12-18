// Generates engine/phase03/fixtures/prev-27be097-out-of-order.backup.json (FC-06): the 27be097 out-of-order backup of Codex's compat-27be-browser.mjs, made by the REAL earlier engine (memory port).
// node scripts/probes/fc/make-27be097-backup.mjs <absolute path of a 27be097 checkout> > <fixture>
const old = process.argv[2]
const { createEngine } = await import(old + '/engine/application/engine.js')
const { memoryStore } = await import(old + '/engine/persistence/memory.js')
const { PHASE03 } = await import(old + '/engine/phase03/index.js')
const { seed, send, command } = await import(old + '/engine/accounts/fixtures.js')
const clock = () => ({ today: '2026-07-10', timestamp: '2026-07-10T10:00:00.000Z' })
const port = memoryStore({ extraStores: PHASE03.stores })
const e = createEngine(port, { accountsEnabled: true, phase03: PHASE03, clock })
await seed(e, 'legacy', '50000')
await send(e, command('food', 'account', { account: { id: 'food', class: 'expense', currency: 'EUR', label: 'Food', openingDate: '2000-01-01', monetary: false } }))
await send(e, command('rec', 'meta.put', { kind: 'recurrence', key: 'bill', expectedVersion: 0, value: { label: 'Bill', kind: 'bill', minor: '1299', estimate: false, schedule: { anchor: '2026-07-01', frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'food', until: null, state: 'active', endedOn: null } }))
const pay = (id, n, part, date = '2026-07-10') => command(id, 'plan.occurrence', { recurrenceId: 'bill', due: '2026-07-01', contract: 'd77', decision: 'confirm', ...(part ? { difference: 'partial' } : {}), movement: { type: 'expense', date, minor: n, accountId: 'bank', categoryId: 'food', reason: 'Synthetic' } })
await send(e, pay('p1', '500', true)); await send(e, pay('p2', '300', true)); await send(e, pay('p3', '499', false, '2026-07-06'))
await e.verify()
process.stdout.write(await e.exportBackup())
