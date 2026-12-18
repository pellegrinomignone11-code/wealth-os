// Phase 03 benchmarks (gate «Certificabilità»): 1.000 / 10.000 / 50.000 movements. Synthetic books (splits, refunds,
// metadata) compiled by the Phase 03 planner. Dates never go backwards in the synthetic log: a back-dated event makes
// the nucleus re-check every historical balance (journal.js, replay), a different, deliberately O(n) path. Node + memoryStore: measures the engine and the projection, NOT IndexedDB
// durability nor iPhone performance (stated in the report). Usage: node scripts/bench/p03-bench.mjs [sizes] [out.json]
import { performance } from 'node:perf_hooks'
import { writeFileSync } from 'node:fs'
import os from 'node:os'
import { createEngine } from '../../engine/application/engine.js'
import { compileSnapshot, decodeBackup, encodeBackup } from '../../engine/application/snapshot.js'
import { memoryStore } from '../../engine/persistence/memory.js'
import { command, seed, send } from '../../engine/accounts/fixtures.js'
import { PHASE03 } from '../../engine/phase03/index.js'
import { buildHistory, applyFilters, EMPTY_FILTERS, toCsv } from '../../app/src/history/model.js'
import { projectMonth } from '../../app/src/history/projection.js'

const sizes = (process.argv[2] ?? '1000,10000,50000').split(',').map(Number)
const clock = () => ({ today: '2026-06-02', timestamp: '2026-06-02T10:00:00.000Z' })
const quantile = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))] }
const stats = xs => ({ samples: xs.length, p50: +quantile(xs, 0.5).toFixed(1), p95: +quantile(xs, 0.95).toFixed(1) })
async function time(fn, samples) { const out = []; let value; for (let i = 0; i < samples; i++) { const t = performance.now(); value = await fn(); out.push(performance.now() - t) } return { ...stats(out), value } }

async function baseLog() {
  const e = createEngine(memoryStore({ extraStores: PHASE03.stores }), { accountsEnabled: true, clock, phase03: PHASE03 })
  await seed(e, 'bench', '100000000000')
  for (const id of ['food', 'home', 'fun']) await send(e, command('cat-' + id, 'account', { account: { id, class: 'expense', label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await send(e, command('m0', 'meta.put', { kind: 'merchant', key: 'shop', expectedVersion: 0, value: { name: 'Shop', aliases: [] } }))
  return JSON.parse(await e.exportBackup()).payload
}
function book(base, n) {
  const log = [...base.log]
  const c = clock()
  for (let i = 0; i < n; i++) {
    const r = i % 10
    if (r < 6) log.push({ command: command('x' + i, 'money.record', { movement: { type: 'expense', date: '2026-06-01', minor: String(1000 + i % 500), accountId: 'bank', categoryId: 'food', reason: 'Spesa ' + i } }), clock: c })
    else if (r < 8) log.push({ command: command('x' + i, 'money.record', { movement: { type: 'expense', date: '2026-06-01', minor: '3000', accountId: 'bank', reason: 'Divisa ' + i,
      split: [{ categoryId: 'food', minor: '2000' }, { categoryId: 'home', minor: '1000' }] } }), clock: c })
    else if (r === 8) log.push({ command: command('r' + i, 'money.record', { movement: { type: 'refund', date: '2026-06-01', minor: '300', reason: 'Reso', originalId: 'x' + (i - 2),
      confirmed: { version: 0, residuals: [{ categoryId: 'food', minor: '2000' }, { categoryId: 'home', minor: '1000' }], parts: [{ categoryId: 'food', minor: '200' }, { categoryId: 'home', minor: '100' }] } } }), clock: c })
    else log.push({ command: command('m' + (i + 1), 'meta.put', { kind: 'movement', key: 'x' + (i - 3), expectedVersion: 0, value: { note: 'nota ' + i, tags: ['casa', 'mese'], merchantId: 'shop' } }), clock: c })
  }
  return { ...base, log, capabilities: ['c1-metadata', 'c2-split'] }
}

const report = { environment: { node: process.version, platform: `${os.platform()} ${os.arch()}`, cpus: os.cpus().length, cpu: os.cpus()[0]?.model,
  memoryGB: +(os.totalmem() / 2 ** 30).toFixed(1), adapter: 'memoryStore (Node)', note: 'Not IndexedDB, not iPhone/Safari: PC figures do not attest device performance.' }, results: [] }
const base = await baseLog()
for (const n of sizes) {
  const snapshot = book(base, n)
  const few = n >= 50000 ? 3 : n >= 10000 ? 5 : 10
  const fold = await time(() => compileSnapshot(structuredClone(snapshot), PHASE03), few)
  const compiled = fold.value
  const encode = await time(() => encodeBackup(snapshot, undefined, PHASE03), few)
  const raw = encode.value
  const decode = await time(() => decodeBackup(raw, undefined, PHASE03), few)
  // Storage operations on the Node memory adapter only up to 10k: its unique-index check scans the store, so its
  // restore is quadratic and says nothing about IndexedDB. IndexedDB figures: scripts/bench/p03-native-bench.mjs.
  if (n > 10000) {
    const ledger = compiled.accounts
    const projection = await time(() => { const h = buildHistory({ events: compiled.events, ledger, records: compiled.extras.records })
      const classes = new Map(ledger.map(a => [a.id, a.class])); projectMonth(h.movements, '2026-06', id => classes.get(id)); return h }, few)
    const h = projection.value
    const names = { category: x => x, account: x => x, card: x => x }
    const filter = await time(() => applyFilters(h.movements, { ...EMPTY_FILTERS, query: 'spesa 1', min: '10', categories: ['food'] }, names), few)
    const csv = await time(() => toCsv(h.movements, names), few)
    report.results.push({ movements: n, events: compiled.events.length, records: compiled.extras.records.length, backupBytes: Buffer.byteLength(raw),
      recordsBytes: Buffer.byteLength(JSON.stringify(compiled.extras.records)),
      ms: { fold: stats0(fold), encode: stats0(encode), decodeAndFold: stats0(decode), projection: stats0(projection), filter: stats0(filter), csv: stats0(csv) } })
    console.log(JSON.stringify(report.results.at(-1)))
    continue
  }
  // Each restore sample on a fresh store: the memory adapter copies its maps on every write transaction, so books
  // accumulated by earlier samples would be measured too.
  let port, e
  const restore = await time(async () => {
    port = memoryStore({ extraStores: PHASE03.stores })
    e = createEngine(port, { accountsEnabled: true, clock, phase03: PHASE03 })
    const p = await e.previewRestore(raw)
    const id = 'b' + Math.random().toString(36).slice(2, 8)
    const staged = await e.stageRestore({ raw, bookId: id, expected: p.expected, confirmation: p.confirmation })
    await e.activate(id, p.expected, staged.checksum)
  }, Math.min(few, 3))
  const verify = await time(() => e.verify(), Math.min(few, 3))
  let k = 0
  const commitRefund = await time(async () => { k++
    await send(e, command('bench-r' + k, 'money.record', { movement: { type: 'refund', date: '2026-06-02', minor: '1', reason: 'r', originalId: 'x' + (k * 10 + 7),
      confirmed: { version: 0, residuals: [{ categoryId: 'food', minor: '2000' }, { categoryId: 'home', minor: '1000' }], parts: [{ categoryId: 'food', minor: '1' }] } } }))
  }, 20)
  const commitMeta = await time(async () => { k++
    await send(e, command('bench-m' + k, 'meta.put', { kind: 'movement', key: 'x' + (k * 10), expectedVersion: 0, value: { note: 'b', tags: [], merchantId: null } }))
  }, 20)
  const ledger = compiled.accounts
  const exportBackup = await time(() => e.exportBackup(), Math.min(few, 3))
  const projection = await time(() => {
    const h = buildHistory({ events: compiled.events, ledger, records: compiled.extras.records })
    const classes = new Map(ledger.map(a => [a.id, a.class]))
    projectMonth(h.movements, '2026-06', id => classes.get(id))
    return h
  }, few)
  const h = projection.value
  const filter = await time(() => applyFilters(h.movements, { ...EMPTY_FILTERS, query: 'spesa 1', min: '10', categories: ['food'] }, { category: x => x, account: x => x, card: x => x }), few)
  const csv = await time(() => toCsv(h.movements, { category: x => x, account: x => x, card: x => x }), few)
  const records = compiled.extras.records.length
  report.results.push({ movements: n, events: compiled.events.length, records, backupBytes: Buffer.byteLength(raw),
    recordsBytes: Buffer.byteLength(JSON.stringify(compiled.extras.records)),
    ms: { fold: stats0(fold), encode: stats0(encode), decodeAndFold: stats0(decode), restore: stats0(restore), verify: stats0(verify),
      exportBackup: stats0(exportBackup), commitRefund: stats0(commitRefund), commitMeta: stats0(commitMeta), projection: stats0(projection),
      filter: stats0(filter), csv: stats0(csv) } })
  console.log(JSON.stringify(report.results.at(-1)))
}
function stats0({ samples, p50, p95 }) { return { samples, p50, p95 } }
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(report, null, 2))
