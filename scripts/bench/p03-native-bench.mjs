// Phase 03 benchmarks on native IndexedDB (Chromium, PC): restore (preview + staging + activation), full verification,
// export, commits (refund bound to its preview, metadata) on books of 1.000 / 10.000 / 50.000 movements built by
// p03-bench.mjs' generator. PC Chromium figures do not attest iPhone/Safari. Usage: node scripts/bench/p03-native-bench.mjs [sizes] [out.json]
import { writeFileSync } from 'node:fs'
import os from 'node:os'
import { chromium } from 'playwright'
import { serveQA } from '../../engine/qa/server.mjs'
import { createEngine } from '../../engine/application/engine.js'
import { encodeBackup } from '../../engine/application/snapshot.js'
import { memoryStore } from '../../engine/persistence/memory.js'
import { command, seed, send } from '../../engine/accounts/fixtures.js'
import { PHASE03 } from '../../engine/phase03/index.js'

const sizes = (process.argv[2] ?? '1000,10000,50000').split(',').map(Number)
const clock = () => ({ today: '2026-06-02', timestamp: '2026-06-02T10:00:00.000Z' })
const e = createEngine(memoryStore({ extraStores: PHASE03.stores }), { accountsEnabled: true, clock, phase03: PHASE03 })
await seed(e, 'bench', '100000000000')
for (const id of ['food', 'home', 'fun']) await send(e, command('cat-' + id, 'account', { account: { id, class: 'expense', label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
await send(e, command('m0', 'meta.put', { kind: 'merchant', key: 'shop', expectedVersion: 0, value: { name: 'Shop', aliases: [] } }))
const base = JSON.parse(await e.exportBackup()).payload
const c = clock()
async function raw(n) {
  const log = [...base.log]
  for (let i = 0; i < n; i++) {
    const r = i % 10
    if (r < 6) log.push({ command: command('x' + i, 'money.record', { movement: { type: 'expense', date: '2026-06-01', minor: String(1000 + i % 500), accountId: 'bank', categoryId: 'food', reason: 'Spesa ' + i } }), clock: c })
    else if (r < 8) log.push({ command: command('x' + i, 'money.record', { movement: { type: 'expense', date: '2026-06-01', minor: '3000', accountId: 'bank', reason: 'Divisa ' + i,
      split: [{ categoryId: 'food', minor: '2000' }, { categoryId: 'home', minor: '1000' }] } }), clock: c })
    else if (r === 8) log.push({ command: command('r' + i, 'money.record', { movement: { type: 'refund', date: '2026-06-01', minor: '300', reason: 'Reso', originalId: 'x' + (i - 2),
      confirmed: { version: 0, residuals: [{ categoryId: 'food', minor: '2000' }, { categoryId: 'home', minor: '1000' }], parts: [{ categoryId: 'food', minor: '200' }, { categoryId: 'home', minor: '100' }] } } }), clock: c })
    else log.push({ command: command('m' + (i + 1), 'meta.put', { kind: 'movement', key: 'x' + (i - 3), expectedVersion: 0, value: { note: 'nota ' + i, tags: ['casa', 'mese'], merchantId: 'shop' } }), clock: c })
  }
  return encodeBackup({ ...base, log, capabilities: ['c1-metadata', 'c2-split'] }, undefined, PHASE03)
}

const site = await serveQA()
const browser = await chromium.launch()
const report = { environment: { browser: 'Chromium ' + browser.version(), node: process.version, platform: `${os.platform()} ${os.arch()}`, cpus: os.cpus().length,
  memoryGB: +(os.totalmem() / 2 ** 30).toFixed(1), adapter: 'IndexedDB (Chromium, headless)', note: 'PC Chromium: not iPhone/Safari, not strict durability.' }, results: [] }
try {
  for (const n of sizes) {
    const backup = await raw(n)
    const page = await (await browser.newContext()).newPage()
    page.setDefaultTimeout(0)
    await page.goto(site.url)
    await page.getByText('Motore QA pronto', { exact: false }).waitFor()
    const samples = n >= 50000 ? 2 : 3
    const result = await page.evaluate(async ({ backup, samples }) => {
      const qa = { ...await import('../engine/accounts/fixtures.js'), ...await import('../engine/application/engine.js'),
        ...await import('../engine/persistence/indexed-db.js'), ...await import('../engine/phase03/index.js') }
      const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return +s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))].toFixed(1) }
      const stat = xs => ({ samples: xs.length, p50: q(xs, 0.5), p95: q(xs, 0.95) })
      const t = async fn => { const s = performance.now(); await fn(); return performance.now() - s }
      const out = { restore: [], verify: [], exportBackup: [], commitRefund: [], commitMeta: [] }
      let engine
      for (let i = 0; i < samples; i++) {
        const name = 'bench-' + i
        await new Promise(r => { const d = indexedDB.deleteDatabase(name); d.onsuccess = d.onerror = r })
        const port = await qa.openPhase03IndexedDB({ name }, qa.PHASE03)
        engine = qa.createEngine(port, { accountsEnabled: true, clock: qa.clock, phase03: qa.PHASE03 })
        out.restore.push(await t(async () => {
          const p = await engine.previewRestore(backup)
          const staged = await engine.stageRestore({ raw: backup, bookId: 'b', expected: p.expected, confirmation: p.confirmation })
          await engine.activate('b', p.expected, staged.checksum)
        }))
        out.verify.push(await t(() => engine.verify()))
        out.exportBackup.push(await t(() => engine.exportBackup()))
      }
      for (let k = 1; k <= 20; k++) {
        out.commitRefund.push(await t(() => qa.send(engine, qa.command('bench-r' + k, 'money.record', { movement: { type: 'refund', date: '2026-06-02', minor: '1', reason: 'r',
          originalId: 'x' + (k * 10 + 7), confirmed: { version: 0, residuals: [{ categoryId: 'food', minor: '2000' }, { categoryId: 'home', minor: '1000' }], parts: [{ categoryId: 'food', minor: '1' }] } } }))))
        out.commitMeta.push(await t(() => qa.send(engine, qa.command('bench-m' + k, 'meta.put', { kind: 'movement', key: 'x' + (k * 10), expectedVersion: 0, value: { note: 'b', tags: [], merchantId: null } }))))
      }
      let usage = null
      try { usage = (await navigator.storage.estimate()).usage } catch {}
      return { ms: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, stat(v)])), storageUsageBytes: usage }
    }, { backup, samples })
    report.results.push({ movements: n, backupBytes: Buffer.byteLength(backup), ...result })
    console.log(JSON.stringify(report.results.at(-1)))
    await page.context().close()
  }
} finally { await browser.close(); await site.close() }
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(report, null, 2))
