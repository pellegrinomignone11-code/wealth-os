import { chromium } from 'playwright'
import { mkdtemp, rm } from 'node:fs/promises'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import { serveQA } from './server.mjs'

const site = await serveQA()
let browser
try {
  browser = await chromium.launch()
  console.log(JSON.stringify({ node: process.version, browser: browser.version(), cpu: cpus()[0]?.model, platform: process.platform,
    repetitions: 1, bytes: 'estimate for origin; JS heap sampled in renderer' }))
  for (const events of [1000, 10000, 50000]) {
    const context = await browser.newContext()
    try {
      const page = await context.newPage()
      await page.goto(site.url)
      await page.getByText('Motore QA pronto', { exact: false }).waitFor()
      console.log(JSON.stringify(await page.evaluate(async events => {
        const qa = await import('../engine/qa/fixtures.js')
        const { openIndexedDB } = await import('../engine/persistence/indexed-db.js')
        const { createEngine } = await import('../engine/application/engine.js')
        const { encodeBackup } = await import('../engine/application/snapshot.js')
        const values = {}
        const usage = async () => (await navigator.storage.estimate()).usage ?? 0
        let peakUsage = await usage()
        let peakHeap = performance.memory?.usedJSHeapSize ?? null
        const sampler = setInterval(() => {
          usage().then(value => { peakUsage = Math.max(peakUsage, value) }).catch(() => {})
          if (peakHeap !== null) peakHeap = Math.max(peakHeap, performance.memory.usedJSHeapSize)
        }, 200)
        const measure = async (label, action) => {
          const start = performance.now()
          const value = await action()
          values[label] = Math.round(performance.now() - start)
          peakUsage = Math.max(peakUsage, await usage())
          return value
        }
        let port = await openIndexedDB({ name: 'stress' })
        let engine = createEngine(port, { clock: qa.fixed })
        const initial = await usage()
        try {
          const raw = await encodeBackup(qa.generatedSnapshot(events))
          for (let i = 1; i <= 3; i++) {
            const preview = await measure('preview' + i, () => engine.previewRestore(raw))
            const stage = await measure('stage' + i, () => engine.stageRestore({
              raw, bookId: 'book-' + i, expected: preview.expected, confirmation: preview.confirmation
            }))
            values['storageStaged' + i] = (await usage()) - initial
            await measure('activate' + i, () => engine.activate(stage.bookId, preview.expected, stage.checksum))
            values['storageActive' + i] = (await usage()) - initial
          }
          await measure('replay', () => engine.verify())
          const before = await engine.catalog()
          const preview = await engine.previewRestore(raw)
          let count = 0
          const failingPort = { transaction: (names, mode, action) => port.transaction(names, mode, tx => action({
            ...tx, add: async (name, value) => {
              await tx.add(name, value)
              if (name === 'journal' && ++count === 500) throw new DOMException('QA fault injection', 'QuotaExceededError')
            }
          })) }
          const failing = createEngine(failingPort, { clock: qa.fixed })
          try {
            await failing.stageRestore({ raw, bookId: 'faulted', expected: preview.expected, confirmation: preview.confirmation })
            throw new Error('Abort was expected')
          } catch (error) {
            if (error.code !== 'QUOTA') throw error
          }
          port.close()
          port = await openIndexedDB({ name: 'stress' })
          engine = createEngine(port, { clock: qa.fixed })
          const recovered = await engine.catalog()
          if (JSON.stringify(before) !== JSON.stringify(recovered) || recovered.books.length !== 3 ||
              (await engine.query()).eventCount !== events) throw new Error('Active or retained book changed during abort')
          const tombstone = await engine.beginPurge(await engine.context(), 'PURGE', 'stress-purge')
          port.close()
          port = await openIndexedDB({ name: 'stress' })
          engine = createEngine(port, { clock: qa.fixed })
          await measure('purge', async () => {
            while (!(await engine.continuePurge('stress-purge', tombstone.generation)).complete) { /* resumable */ }
          })
          const finish = await engine.catalog()
          if (finish.books.length || finish.control.activeBookId !== null || finish.control.purge !== null) throw new Error('Purge incomplete')
          return { events, postings: events * 3 - 1, backupBytes: new TextEncoder().encode(raw).length,
            ...values, peakUsageDelta: peakUsage - initial, peakRendererHeapSample: peakHeap,
            finalUsageDelta: (await usage()) - initial, retainedBeforePurge: 2, nativeFault: 'injected quota; 3 books preserved' }
        } finally { clearInterval(sampler); port.close() }
      }, events)))
    } finally { await context.close() }
  }
  const profile = await mkdtemp(join(tmpdir(), 'wealth-quota-'))
  let persistent
  try {
    persistent = await chromium.launchPersistentContext(profile)
    const page = persistent.pages()[0]
    await page.goto(site.url)
    await page.getByText('Motore QA pronto', { exact: false }).waitFor()
    const cdp = await persistent.newCDPSession(page)
    const before = await page.evaluate(() => navigator.storage.estimate())
    try {
      await cdp.send('Storage.overrideQuotaForOrigin', { origin: site.origin, quotaSize: 64 * 1024 })
      const after = await page.evaluate(() => navigator.storage.estimate())
      if ((after.quota ?? Infinity) > 1024 * 1024) {
        console.log(JSON.stringify({ actualQuota: 'BLOCKED', before, after, capRequested: 65536,
          reason: 'DevTools did not apply the requested cap to this persistent origin' }))
      } else {
        const result = await page.evaluate(async () => {
          const { openIndexedDB } = await import('../engine/persistence/indexed-db.js')
          const port = await openIndexedDB({ name: 'quota-bounded' })
          try {
            await port.transaction(['archives'], 'readwrite', tx => tx.add('archives', {
              bookId: 'synthetic', id: 'bounded', value: Array.from(
                crypto.getRandomValues(new Uint8Array(65536)), n => n.toString(16).padStart(2, '0')).join('')
            }))
            return 'NO_ERROR'
          } catch (error) { return error.code }
          finally { port.close() }
        })
        console.log(JSON.stringify({ actualQuota: result === 'QUOTA' ? 'PASS' : 'BLOCKED', before, after, result, capRequested: 65536 }))
      }
    } catch (error) { console.log(JSON.stringify({ actualQuota: 'BLOCKED', reason: error.message })) }
  } finally { await persistent?.close(); await rm(profile, { recursive: true, force: true }) }
} finally { await browser?.close(); await site.close() }
