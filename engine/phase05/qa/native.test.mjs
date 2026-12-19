// Phase 05 on native IndexedDB (Chromium) · P05-Q02: two real connections selling the same quantity at the same context,
// durability after reopening, verification by replay, backup/restore, and a wealth write bound to an earlier book
// generation (D87). Synthetic data only. Chromium is not Safari/iPhone: physical certification stays NOT RUN.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { serveQA } from '../../qa/server.mjs'

let site, browser
before(async () => { site = await serveQA(); browser = await chromium.launch() })
after(async () => { await browser?.close(); await site?.close() })

test('P05-N1: concurrent sales from two connections never sell more than held; durable, replayable, restorable, D87', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(site.url)
    await page.getByText('Motore QA pronto', { exact: false }).waitFor()
    const result = await page.evaluate(async () => {
      const qa = { ...await import('../engine/accounts/fixtures.js'), ...await import('../engine/application/engine.js'),
        ...await import('../engine/persistence/indexed-db.js'), ...await import('../engine/phase05/index.js'), ...await import('../engine/phase05/read.js') }
      const make = port => qa.createEngine(port, { accountsEnabled: true, clock: qa.clock, phase03: qa.PHASE05 })
      const scoped = async (e, cmd, ctx) => { ctx ??= await e.context(); return e.dispatch({ ...cmd, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx) }
      const name = 'p05-native-' + Date.now()
      const port = await qa.openPhase03IndexedDB({ name }, qa.PHASE05)
      const e = make(port)
      await qa.seed(e, 'p05-book', '500000')
      const today = (await e.context()) && qa.clock('Europe/Rome').today
      await scoped(e, { id: 'acc-eq', action: 'account', account: { id: 'eq', class: 'equity', label: 'eq', currency: 'EUR', openingDate: '2000-01-01', monetary: false } })
      for (const role of ['gains', 'losses', 'taxes']) await scoped(e, { id: 's-' + role, action: 'wealth.setup', role, accountId: 'p5-' + role, label: role, openingDate: '2000-01-01' })
      const cash = (await e.accountsView()).cash[0].id
      await scoped(e, { id: 'b1', action: 'wealth.trade', positionId: 'etf', expectedVersion: 0, create: { class: 'instrument', type: 'etf', label: 'ETF', currency: 'EUR' },
        op: { type: 'buy', date: today, quantity: '10', price: '100', currency: 'EUR', amount: '100000', fee: '0', settlementId: cash } })
      const other = make(await qa.openPhase03IndexedDB({ name }, qa.PHASE05))
      const ctx = await e.context()
      const sell = id => ({ id, action: 'wealth.trade', positionId: 'etf', expectedVersion: 1, equityId: 'eq',
        op: { type: 'sell', date: today, quantity: '10', price: '100', currency: 'EUR', amount: '100000', fee: '0', settlementId: cash }, confirmed: { cost: '100000', overlay: '0' } })
      const race = await Promise.allSettled([scoped(e, sell('x1'), ctx), scoped(other, sell('x2'), ctx)])
      const outcome = race.map(s => s.status === 'fulfilled' ? 'OK' : s.reason.code).sort().join('+')
      const loser = race[0].status === 'fulfilled' ? 'x2' : 'x1'
      let resend
      try { await scoped(other, sell(loser)) } catch (error) { resend = error.code }
      port.close()
      const again = await qa.openPhase03IndexedDB({ name }, qa.PHASE05)
      const e2 = make(again)
      const m = qa.wealthModel(await qa.readRows(again), today)
      const p = m.positions.find(x => x.id === 'etf')
      await e2.verify()
      const raw = await e2.exportBackup()
      const pr = await e2.previewRestore(raw)
      const staged = await e2.stageRestore({ raw, bookId: 'p05-restored', expected: pr.expected, confirmation: pr.confirmation })
      await e2.activate('p05-restored', pr.expected, staged.checksum)
      const restoredSame = await e2.exportBackup() === raw
      const before = await e2.exportBackup()
      let stale
      try { await e2.dispatch({ ...sell('late'), scope: { activeBookId: 'p05-book', generation: ctx.generation } }, await e2.context()) } catch (error) { stale = error.code }
      return { outcome, resend, qty: p.s.qty.toString(), carrying: p.carrying.toString(), restoredSame, stale, unchanged: await e2.exportBackup() === before }
    })
    assert.deepEqual(result, { outcome: 'OK+STALE_CONTEXT', resend: 'WEALTH_VERSION_CONFLICT', qty: '0', carrying: '0', restoredSame: true, stale: 'BOOK_CHANGED', unchanged: true })
  } finally { await context.close() }
})
