import { chromium } from 'playwright'
import { cpus, totalmem, platform, release, arch } from 'node:os'
import { readFile } from 'node:fs/promises'
import { serveQA } from './server.mjs'

const repeat = Number(process.env.WEALTH_BENCH_REPEATS ?? 3)
const sizes = (process.env.WEALTH_BENCH_SIZES ?? '500,5000,50000').split(',').map(Number)
if (!Number.isInteger(repeat) || repeat < 1 || repeat > 20 ||
  sizes.some(value => !Number.isInteger(value) || value < 2 || value > 50_000)) throw new Error('Invalid benchmark sizes')
const stats = values => {
  const sorted = [...values].sort((a, b) => a - b)
  const percentile = p => Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(2))
  return { n: sorted.length, p50: percentile(.5), p95: percentile(.95) }
}
const site = await serveQA()
let browser
try {
  browser = await chromium.launch()
  const details = {
    host: { os: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model, logicalCPUs: cpus().length,
      memoryBytes: totalmem(), cgroupCpu: (await readFile('/sys/fs/cgroup/cpu.max', 'utf8').catch(() => '')).trim() || null,
      cgroupMemoryBytes: (await readFile('/sys/fs/cgroup/memory.max', 'utf8').catch(() => '')).trim() || null,
      runtime: process.version },
    browser: browser.version(), units: { timings: 'milliseconds', storage: 'bytes' }, repeat, sizes
  }
  console.log(JSON.stringify(details))
  for (const events of sizes) {
    const samples = []
    for (let run = 0; run < repeat; run++) {
      const context = await browser.newContext()
      try {
        const page = await context.newPage()
        await page.goto(site.url)
        await page.getByText('Motore QA pronto', { exact: false }).waitFor()
        await page.waitForFunction(() => navigator.serviceWorker.controller)
        const sample = await page.evaluate(async ({ events, run }) => {
          const qa = await import('../engine/qa/fixtures.js')
          const { openIndexedDB } = await import('../engine/persistence/indexed-db.js')
          const { createEngine } = await import('../engine/application/engine.js')
          const { encodeBackup } = await import('../engine/application/snapshot.js')
          const now = () => performance.now()
          const times = {}
          const measuring = async (label, action) => {
            const start = now()
            const result = await action()
            ;(times[label] ??= []).push(now() - start)
            return result
          }
          const snapshot = qa.generatedSnapshot(events)
          const raw = await encodeBackup(snapshot)
          const bytes = new TextEncoder().encode(raw).length
          const initialUsage = (await navigator.storage.estimate()).usage ?? 0
          const { port, engine, expected } = await measuring('start', async () => {
            const port = await openIndexedDB({ name: 'bench-' + events + '-' + run })
            const engine = createEngine(port, { clock: () => ({ today: '2037-01-01', timestamp: '2037-01-01T10:00:00.000Z' }) })
            return { port, engine, expected: await engine.context() }
          })
          const preview = await measuring('restorePreview', () => engine.previewRestore(raw))
          const staged = await measuring('restoreStage', () => engine.stageRestore({
            raw, bookId: 'target', expected, confirmation: preview.confirmation
          }))
          await measuring('activate', () => engine.activate(staged.bookId, expected, staged.checksum))
          const used = (await navigator.storage.estimate()).usage ?? 0
          for (let i = 0; i < 10; i++) {
            await measuring('warmRead', () => engine.query())
            const context = await engine.context()
            await measuring('singleCommit', () => engine.dispatch(
              qa.post('measured-' + i, 'expense', [qa.line('bank-0', -1), qa.line('expense', 1)], { date: '2036-12-01' }), context))
          }
          const check = await measuring('replayAndVerify', () => engine.verify())
          if (check.events !== events + 10) throw new Error('Unexpected event count')
          await measuring('datedQuery', () => engine.query({ through: '2032-01-01' }))
          await measuring('export', () => engine.exportBackup())
          port.close()
          return { times, storage: Math.max(0, used - initialUsage), bytes }
        }, { events, run })
        await context.setOffline(true)
        const before = performance.now()
        await page.reload()
        await page.getByText('Motore QA pronto', { exact: false }).waitFor()
        sample.times.offlineRender = [performance.now() - before]
        samples.push(sample)
      } finally { await context.close() }
    }
    const timings = Object.fromEntries(Object.keys(samples[0].times).map(key =>
      [key, stats(samples.flatMap(sample => sample.times[key]))]))
    console.log(JSON.stringify({ events, postings: events * 3 - 1, accounts: 20, calendarMonths: 120,
      backupBytes: stats(samples.map(sample => sample.bytes)), storageEstimateDeltaBytes: stats(samples.map(sample => sample.storage)),
      timings }))
  }
} finally {
  await browser?.close()
  await site.close()
}
