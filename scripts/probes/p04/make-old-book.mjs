// Builds, with the engine of a given checkout, the synthetic Phase 04 book of the previous build that holds a double
// coverage (23,10 € expense linked to two reserves for 23,10 € each), and writes its raw store rows and its backup.
//   node scripts/probes/p04/make-old-book.mjs <checkout-21c92f4> <out.json>
// Run on 21c92f4 to produce engine/phase04/fixtures/p04-double-coverage-21c92f4.json. Synthetic data only.
import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
const root = process.argv[2]
const load = p => import(pathToFileURL(root + '/engine/' + p))
const { createEngine } = await load('application/engine.js')
const { memoryStore } = await load('persistence/memory.js')
const { PHASE04 } = await load('phase04/index.js')
const { command, openAccount, send } = await load('accounts/fixtures.js')
const today = '2026-06-10'
const port = memoryStore({ extraStores: PHASE04.stores })
const engine = createEngine(port, { accountsEnabled: true, clock: () => ({ today, timestamp: today + 'T10:00:00.000Z' }), phase03: PHASE04 })
const scoped = async cmd => { const c = await engine.context(); return engine.dispatch({ ...cmd, scope: { activeBookId: c.activeBookId, generation: c.generation } }, c) }
const expected = await engine.context()
const candidate = await engine.stageEmpty('p04-old', 'Europe/Rome', expected)
await engine.activate(candidate.bookId, expected, candidate.checksum)
for (const [id, cls] of [['equity', 'equity'], ['food', 'expense']])
  await send(engine, command('acc-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
await send(engine, { ...openAccount('bank', 'current', '100000'), account: { id: 'bank', label: 'bank', class: 'asset', monetary: true, currency: 'EUR', openingDate: '2026-05-01' } })
for (const k of ['a', 'b']) {
  await scoped({ id: 'r' + k, action: 'plan.reserve', key: k, op: 'put', expectedVersion: 0, value: { kind: 'reserve', label: k, target: null, months: null, date: null, recurrenceId: null, usable: false } })
  await scoped({ id: 'm' + k, action: 'plan.reserveMove', op: 'allocate', reserveId: k, minor: '5000' })
}
await send(engine, command('e1', 'money.record', { movement: { type: 'expense', date: '2026-06-09', accountId: 'bank', categoryId: 'food', minor: '2310', reason: 'Spesa sintetica' } }))
await scoped({ id: 'u1', action: 'plan.reserveUse', op: 'link', eventId: 'e1', reserveId: 'a', minor: '2310' })
await scoped({ id: 'u2', action: 'plan.reserveUse', op: 'link', eventId: 'e1', reserveId: 'b', minor: '2310' }) // accepted by 21c92f4 (P04-I01)
const stores = ['control', 'books', 'accounts', 'journal', 'postings', 'balances', 'claims', 'audit', 'archives', 'retired', 'accountProfiles', 'cardContracts', 'cardInstruments', 'holds', 'reconciliations', 'records']
const rows = {}
for (const s of stores) rows[s] = await port.transaction([s], 'readonly', tx => tx.list(s, []))
const build = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
writeFileSync(process.argv[3], JSON.stringify({ build, name: 'p04-double-coverage', today, rows, backup: await engine.exportBackup() }))
console.log('written', process.argv[3], build)
