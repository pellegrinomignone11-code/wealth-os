// F004-2 on Chromium's native IndexedDB: a synchronous throw while a batch is queued, with real requests pending.
// Expected: no unhandledrejection, the original cause propagated, the stored book unchanged, the retry applied once.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { serveQA } from '../../qa/server.mjs'

let site, browser
before(async () => { site = await serveQA(); browser = await chromium.launch() })
after(async () => { await browser?.close(); await site?.close() })

test('F004-2 native: synchronous throw at every add of the batches, real pending requests, nothing unhandled', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(site.url)
    await page.getByText('Motore QA pronto', { exact: false }).waitFor()
    const result = await page.evaluate(async () => {
      const qa = { ...await import('../engine/accounts/fixtures.js'), ...await import('../engine/application/engine.js'),
        ...await import('../engine/persistence/indexed-db.js') }
      const unhandled = []
      addEventListener('unhandledrejection', event => { unhandled.push(String(event.reason?.code ?? event.reason)); event.preventDefault() })
      const settle = () => new Promise(resolve => setTimeout(resolve, 50))
      const port = await qa.openAccountsIndexedDB({ name: 'f004-2-native' })
      const engine = qa.createEngine(port, { accountsEnabled: true, clock: qa.clock })
      await qa.seed(engine)
      const cmd = qa.command('batch', 'money.record', { movement: { type: 'expense', date: qa.date, minor: '1500', accountId: 'bank', categoryId: 'expense' } })
      const before = await engine.exportBackup()
      const runs = []
      for (let at = 1; ; at++) {
        let count = 0
        let fired = false
        const faulty = { ...port, transaction: (stores, mode, action) => port.transaction(stores, mode, tx => action({ ...tx,
          add: (...args) => {
            if (mode === 'readwrite' && ++count === at) { fired = true; throw Object.assign(new Error('SYNTHETIC_SYNC_THROW'), { code: 'SYNTHETIC_SYNC_THROW' }) }
            return tx.add(...args)
          } })) }
        let code = 'OK'
        try { await qa.send(qa.createEngine(faulty, { accountsEnabled: true, clock: qa.clock }), cmd) } catch (error) { code = error.code }
        await settle()
        if (!fired) break
        runs.push({ at, code, unchanged: await engine.exportBackup() === before, unhandled: unhandled.splice(0) })
      }
      const committed = await engine.exportBackup()
      const retry = await qa.send(engine, cmd)
      await settle()
      return { runs, retry: retry.retry, unchangedByRetry: await engine.exportBackup() === committed,
        expenses: (await engine.verify()).totals.expenses, lateUnhandled: unhandled }
    })
    assert.ok(result.runs.length >= 5, JSON.stringify(result.runs))
    for (const run of result.runs) {
      assert.deepEqual(run.unhandled, [], 'add ' + run.at + ': no unhandledrejection')
      assert.equal(run.code, 'SYNTHETIC_SYNC_THROW', 'add ' + run.at + ': original cause')
      assert.equal(run.unchanged, true, 'add ' + run.at + ': book unchanged')
    }
    assert.equal(result.retry, true, 'the committed command is recognised once')
    assert.equal(result.unchangedByRetry, true)
    assert.equal(result.expenses, '1500')
    assert.deepEqual(result.lateUnhandled, [])
  } finally { await context.close() }
})
