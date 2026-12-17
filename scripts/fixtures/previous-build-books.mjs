// Generates the synthetic books written by an EARLIER build, as raw store rows (engine/phase03/fixtures/*.json), for the
// D83 upgrade tests. Run with the checkout of that build: node scripts/fixtures/previous-build-books.mjs <root> <name>
// <root> is a checkout of the earlier build (its own engine code writes the book); nothing of this build is used.
// Synthetic data only (fixed amounts, fictional plan). The output is committed and never edited by hand.
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const [root, name, out] = process.argv.slice(2)
const mod = file => import(pathToFileURL(root + '/engine/' + file))
const { createEngine } = await mod('application/engine.js')
const { memoryStore } = await mod('persistence/memory.js')
const { command, seed, send } = await mod('accounts/fixtures.js')
const { PHASE03 } = await mod('phase03/index.js')
const { STORES } = await mod('persistence/schema.js')
const { ACCOUNT_STORES } = await mod('accounts/schema.js')
let today = '2026-06-01'
const port = memoryStore({ extraStores: PHASE03.stores })
const e = createEngine(port, { accountsEnabled: true, clock: () => ({ today, timestamp: today + 'T10:00:00.000Z' }), phase03: PHASE03 })
await seed(e, 'prev', '500000')
await send(e, command('cat-subs', 'account', { account: { id: 'subs', class: 'expense', label: 'subs', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
await send(e, command('rec', 'meta.put', { kind: 'recurrence', key: 'gym', expectedVersion: 0, value: { label: 'Palestra', kind: 'subscription', minor: '3900', estimate: false,
  schedule: { anchor: '2026-06-03', frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'subs', until: null, state: 'active', endedOn: null } }))
today = '2026-07-01'
const occ = (id, due, fields) => send(e, command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: 'gym', due, ...fields }))
const pay = (id, due, date, minor, extra = {}) => occ(id, due, { decision: 'confirm', ...extra, movement: { type: 'expense', date, minor, accountId: 'bank', categoryId: 'subs', reason: 'Palestra' } })
// Common to every book: an exact payment.
await pay('jun', '2026-06-03', '2026-06-03', '3900')
if (name === 'reversed-partial') {
  // The earlier rule summed the stored partials (gross): after reversing one, 9,00 € was accepted as completing 39,00 €.
  today = '2026-07-10'
  await pay('p1', '2026-07-03', '2026-07-04', '2000', { difference: 'partial' })
  await pay('p2', '2026-07-03', '2026-07-05', '1000', { difference: 'partial' })
  await send(e, command('r1', 'money.reverse', { originalId: 'p1', date: '2026-07-10', reason: 'Storno sintetico' }))
  await pay('p3', '2026-07-03', '2026-07-10', '900')
} else if (name === 'out-of-order') {
  // Two parts recorded out of chronological order: the earlier rule dated the due with the last one recorded.
  today = '2026-07-10'
  await pay('p1', '2026-07-03', '2026-07-09', '2000', { difference: 'partial' })
  await pay('p2', '2026-07-03', '2026-07-05', '1900')
} else if (name === 'compatible') {
  today = '2026-07-10'
  await pay('p1', '2026-07-03', '2026-07-04', '2000', { difference: 'partial' })
  await pay('p2', '2026-07-03', '2026-07-05', '1900')
} else throw new Error('unknown book ' + name)
await e.verify()
const all = { ...STORES, ...ACCOUNT_STORES, ...PHASE03.stores }
const rows = await port.transaction(Object.keys(all), 'readonly', async tx => Object.fromEntries(await Promise.all(Object.keys(all).map(async s => [s, await tx.list(s)]))))
writeFileSync(out, JSON.stringify({ build: process.env.BUILD ?? null, name, today, rows }, null, 1) + '\n')
console.log('wrote', out, Object.values(rows).reduce((t, r) => t + r.length, 0), 'rows')
