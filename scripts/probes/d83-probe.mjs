// Usage: node scripts/probes/d83-probe.mjs <worktree of 85927fd> <current repo> [fixture path]. Synthetic data only.
// D83 probe: a synthetic book written by the engine of 85927fd (gross rule), read by the current engine.
const [OLD, NEW] = process.argv.slice(2)
const load = async root => ({
  createEngine: (await import(root + '/engine/application/engine.js')).createEngine,
  memoryStore: (await import(root + '/engine/persistence/memory.js')).memoryStore,
  fx: await import(root + '/engine/accounts/fixtures.js'),
  PHASE03: (await import(root + '/engine/phase03/index.js')).PHASE03 })
const o = await load(OLD), n = await load(NEW)
const day = today => () => ({ today, timestamp: today + 'T10:00:00.000Z' })
const rec = { label: 'Netflix', kind: 'subscription', minor: '1299', estimate: false, accountId: 'bank', cardId: null, categoryId: 'subs',
  schedule: { anchor: '2026-01-31', frequency: 'monthly', interval: 1 }, state: 'active', endedOn: null, until: null }
async function build(bad) {
  const port = o.memoryStore({ extraStores: o.PHASE03.stores })
  const e = o.createEngine(port, { accountsEnabled: true, clock: day('2026-07-10'), phase03: o.PHASE03 })
  await o.fx.seed(e, 'fd', '500000')
  await o.fx.send(e, o.fx.command('cat-subs', 'account', { account: { id: 'subs', class: 'expense', label: 'subs', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await o.fx.credit(e)
  await o.fx.send(e, o.fx.command('rec', 'meta.put', { kind: 'recurrence', key: 'netflix', expectedVersion: 0, value: rec }))
  const pay = (id, date, minor, extra = {}) => o.fx.send(e, o.fx.command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: 'netflix', due: '2026-07-31', decision: 'confirm', ...extra,
    movement: { type: 'expense', date, minor, accountId: 'bank', categoryId: 'subs', reason: 'Pagamento sintetico' } }))
  await pay('p1', '2026-07-07', '500', { difference: 'partial' })
  await pay('p2', '2026-07-08', '300', { difference: 'partial' })
  if (bad) {
    await o.fx.send(e, o.fx.command('rp1', 'money.reverse', { originalId: 'p1', date: '2026-07-10', reason: 'Storno sintetico' }))
    await pay('p4', '2026-07-10', '499') // accepted by the gross rule only
  } else await pay('p4', '2026-07-10', '499')
  return { port, raw: await e.exportBackup() }
}
const code = async f => { try { const r = await f(); return 'OK' + (r === undefined ? '' : '') } catch (x) { return x.code ?? x.message } }
for (const bad of [true, false]) {
  const { port, raw } = await build(bad)
  console.log(`\n== book ${bad ? 'with the gross-rule completion' : 'without it (control)'}: built and exported by 85927fd`)
  // 1. The same stored book, opened by the current engine.
  const e = n.createEngine(port, { accountsEnabled: true, clock: day('2026-07-11'), phase03: n.PHASE03 })
  console.log('verify (replay of the stored book):', await code(() => e.verify()))
  console.log('exportBackup:', await code(() => e.exportBackup()))
  // 2. Restore of its backup into a clean current-engine store.
  const port2 = n.memoryStore({ extraStores: n.PHASE03.stores })
  const e2 = n.createEngine(port2, { accountsEnabled: true, clock: day('2026-07-11'), phase03: n.PHASE03 })
  await n.fx.seed(e2, 'host', '100000')
  const before = await e2.exportBackup(), ctx = await e2.context()
  console.log('previewRestore:', await code(() => e2.previewRestore(raw)))
  const catalog = await e2.catalog()
  console.log('host unchanged:', await e2.exportBackup() === before, '· active', (await e2.context()).activeBookId === ctx.activeBookId, '· books', catalog.books.map(b => b.id + ':' + b.status).join(','))
}

// Fixture for the permanent test, and the explicit QA reset on a store holding the incompatible book.
const { port, raw } = await build(true)
const fs = await import('node:fs')
if (process.argv[4]) fs.writeFileSync(process.argv[4], raw)
const e = n.createEngine(port, { accountsEnabled: true, clock: day('2026-07-11'), phase03: n.PHASE03 })
const ctx = await e.context(), oldBook = ctx.activeBookId
const rowsBefore = JSON.stringify(await port.transaction(['journal', 'claims', 'audit'], 'readonly', async tx => [await tx.list('journal', [oldBook]), await tx.list('claims', [oldBook]), await tx.list('audit', [oldBook])]))
const good = (await build(false)).raw
const p = await e.previewRestore(good)
const staged = await e.stageRestore({ raw: good, bookId: 'qa-recreated', expected: p.expected, confirmation: p.confirmation })
await e.activate('qa-recreated', p.expected, staged.checksum)
const rowsAfter = JSON.stringify(await port.transaction(['journal', 'claims', 'audit'], 'readonly', async tx => [await tx.list('journal', [oldBook]), await tx.list('claims', [oldBook]), await tx.list('audit', [oldBook])]))
console.log('\n== explicit QA reset (new synthetic book activated)')
console.log('books:', (await e.catalog()).books.map(b => b.id + ':' + b.status).join(', '))
console.log('incompatible book retained intact:', rowsBefore === rowsAfter, '· new book verify:', await code(() => e.verify()))
