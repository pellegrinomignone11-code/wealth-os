// D36 — Atomic Reconciliation on native IndexedDB (Chromium): real concurrent connections, abort and quota injected
// inside the plan's transaction. Synthetic data only.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { serveQA } from '../../qa/server.mjs'

let site, browser
before(async () => { site = await serveQA(); browser = await chromium.launch() })
after(async () => { await browser?.close(); await site?.close() })

async function open(page, name) {
  await page.goto(site.url)
  await page.getByText('Motore QA pronto', { exact: false }).waitFor()
  await page.evaluate(async name => {
    const qa = { ...await import('../engine/accounts/fixtures.js'), ...await import('../engine/application/engine.js'),
      ...await import('../engine/persistence/indexed-db.js') }
    const observation = { accountId: 'bank', date: qa.date, minor: '7000', source: 'Estratto sintetico', kind: 'statement-eod' }
    qa.plan = (key, minor = '3000') => [
      qa.command(key + ':movement', 'money.record', { movement: { type: 'expense', date: qa.date, minor, accountId: 'bank', categoryId: 'expense' } }),
      qa.command(key + ':reconcile', 'reconcile.record', { observation, decision: minor === '3000' ? 'matched' : 'adjusted',
        effectiveDate: qa.date, equityId: 'equity', reason: 'Differenza sintetica' })]
    qa.port = await qa.openAccountsIndexedDB({ name })
    qa.engine = qa.createEngine(qa.port, { accountsEnabled: true, clock: qa.clock })
    qa.state = async () => ({ context: await qa.engine.context(), backup: await qa.engine.exportBackup() })
    window.qa = qa
  }, name)
}

test('D36-N1: two real connections commit the same confirmed context: one plan wins, the other is STALE_CONTEXT or a retry', async () => {
  const context = await browser.newContext()
  try {
    const [a, b] = [await context.newPage(), await context.newPage()]
    await open(a, 'd36-race'); await open(b, 'd36-race')
    await a.evaluate(() => window.qa.seed(window.qa.engine))
    // Both tabs preview against the same book; A plans the matched 30 €, B a different 20 € plan.
    const previews = await Promise.all([a.evaluate(async () => { const { qa } = window
      window.p = await qa.engine.previewPlan(qa.plan('a'), await qa.engine.context()); return window.p.expected }),
    b.evaluate(async () => { const { qa } = window
      window.p = await qa.engine.previewPlan(qa.plan('b', '2000'), await qa.engine.context()); return window.p.expected })])
    assert.deepEqual(previews[0], previews[1])
    const commit = page => page.evaluate(async () => {
      try { const r = await window.qa.engine.dispatchPlan(window.p.commands, window.p.expected, window.p.token); return r.retry ? 'RETRY' : 'OK' }
      catch (error) { return error.code }
    })
    assert.deepEqual((await Promise.all([commit(a), commit(b)])).sort(), ['OK', 'STALE_CONTEXT'])
    // The same plan from both tabs at once: written once, the other connection reads it back.
    await b.evaluate(async () => { const { qa } = window
      window.p = await qa.engine.previewPlan([qa.command('c:movement', 'money.record', { movement: { type: 'expense', date: qa.date,
        minor: '100', accountId: 'bank', categoryId: 'expense' } })], await qa.engine.context()) })
    const shared = await b.evaluate(() => window.p)
    await a.evaluate(p => { window.p = p }, shared)
    assert.deepEqual((await Promise.all([commit(a), commit(b)])).sort(), ['OK', 'RETRY'])
    const totals = await a.evaluate(async () => (await window.qa.engine.verify()).totals)
    assert.ok(['3100', '2100'].includes(totals.expenses), 'one plan and the shared expense, each once: ' + totals.expenses)
  } finally { await context.close() }
})

test('D36-N2: abort and quota injected at every write of the plan leave the native database untouched', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page, 'd36-faults')
    const result = await page.evaluate(async () => {
      const { qa } = window
      await qa.seed(qa.engine)
      const preview = await qa.engine.previewPlan(qa.plan('k'), await qa.engine.context())
      const before = await qa.state()
      const outcomes = []
      for (const kind of ['QuotaExceededError', 'AbortError']) {
        for (let n = 1; ; n++) {
          let writes = 0
          let fired = false
          const faulty = { ...qa.port, transaction: (stores, mode, action) => qa.port.transaction(stores, mode, tx => action({ ...tx,
            put: async (...x) => { await tx.put(...x); if (++writes === n) { fired = true; throw new DOMException('Synthetic ' + kind, kind) } },
            add: async (...x) => { await tx.add(...x); if (++writes === n) { fired = true; throw new DOMException('Synthetic ' + kind, kind) } }
          })) }
          const engine = qa.createEngine(faulty, { accountsEnabled: true, clock: qa.clock })
          let code = 'OK'
          try { await engine.dispatchPlan(preview.commands, preview.expected, preview.token) } catch (error) { code = error.code }
          if (!fired) { outcomes.push({ kind, writes: n - 1, last: code }); break }
          const now = await qa.state()
          if (now.backup !== before.backup || JSON.stringify(now.context) !== JSON.stringify(before.context)) {
            return { failure: kind + ' at write ' + n + ' left a partial state' }
          }
          const wanted = kind === 'QuotaExceededError' ? 'QUOTA' : 'ABORTED'
          if (code !== wanted) return { failure: kind + ' at write ' + n + ' reported ' + code + ', not ' + wanted }
        }
        // The fault-free run above committed the plan: undo is not possible, so restart from a fresh database.
        if (kind === 'QuotaExceededError') {
          qa.port.close()
          await new Promise(resolve => { const r = indexedDB.deleteDatabase('d36-faults'); r.onsuccess = r.onerror = resolve })
          qa.port = await qa.openAccountsIndexedDB({ name: 'd36-faults' })
          qa.engine = qa.createEngine(qa.port, { accountsEnabled: true, clock: qa.clock })
          await qa.seed(qa.engine)
          Object.assign(preview, await qa.engine.previewPlan(qa.plan('k'), await qa.engine.context()))
          Object.assign(before, await qa.state())
        }
      }
      // A new connection (as after a crash and reopen) reads the committed plan exactly once.
      qa.port.close()
      const reopened = qa.createEngine(await qa.openAccountsIndexedDB({ name: 'd36-faults' }), { accountsEnabled: true, clock: qa.clock })
      return { outcomes, totals: (await reopened.verify()).totals, reconciliations: (await reopened.accountsView()).reconciliations.length}
    })
    assert.equal(result.failure, undefined, result.failure)
    assert.ok(result.outcomes.every(o => o.writes > 10 && o.last === 'OK'), JSON.stringify(result.outcomes))
    assert.equal(result.totals.expenses, '3000')
    assert.equal(result.reconciliations, 1)
  } finally { await context.close() }
})
