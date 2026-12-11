import { percentiles } from './performance.js'
import { chromium } from 'playwright'
import { cpus, totalmem } from 'node:os'
import { serveAccountsZip } from './static-server.mjs'

const repetitions = Number(process.env.WEALTH_BENCH_REPETITIONS ?? '3')
if (!Number.isSafeInteger(repetitions) || repetitions < 2 || repetitions > 20) throw new Error('Use 2–20 repetitions.')
const site = await serveAccountsZip(process.env.WEALTH_ACCOUNTS_ZIP)
let browser
try {
  browser = await chromium.launch()
  console.log(JSON.stringify({ node: process.version, browser: browser.version(), os: process.platform, cpu: cpus()[0]?.model,
    ramBytes: totalmem(), repetitions, percentile: 'nearest rank; p95 is maximum at n=3' }))
  for (const size of [1000, 10000, 50000]) {
    const samples = []
    for (let trial = 0; trial < repetitions; trial++) {
      const session = await browser.newContext()
      try {
        const page = await session.newPage()
        await page.goto(site.url)
        await page.waitForFunction(() => navigator.serviceWorker.controller)
        const row = await page.evaluate(async size => {
          const { runTrial } = await import('../engine/accounts/qa/performance.js')
          return runTrial(size)
        }, size)
        const start = performance.now()
        await page.reload()
        await page.getByRole('heading', { name: 'Conti', exact: true }).waitFor()
        row.warmScreenMs = Math.round((performance.now() - start) * 100) / 100
        await session.setOffline(true)
        const offline = performance.now()
        await page.reload()
        await page.getByRole('heading', { name: 'Conti', exact: true }).waitFor()
        row.offlineScreenMs = Math.round((performance.now() - offline) * 100) / 100
        samples.push(row)
        console.log(JSON.stringify({ size, trial: trial + 1, ...row }))
      } finally { await session.close() }
    }
    console.log(JSON.stringify({ size, ...percentiles(samples) }))
  }
} finally { await browser?.close(); await site.close() }
