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

// P05-N2 · core mandate C1 and C5 on native IndexedDB: a Foundation book with a legacy aggregate promoted to accounts, a
// disbursement and a split racing from two connections at the same context (one wins, the other gets STALE_CONTEXT
// and nothing of it is written), a refused split leaves no account in the database (accounts created by the command
// share its transaction), durability after reopening, idempotent retry, verification and backup → restore identity.
test('P05-N2: C1 disbursement and C5 split on IndexedDB — atomic, concurrent, durable, idempotent, replayable', async () => {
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
      const code = async f => { try { await f(); return 'OK' } catch (error) { return error.code ?? error.message } }
      const name = 'p05-core-native-' + Date.now()
      const port = await qa.openPhase03IndexedDB({ name }, qa.PHASE05)
      // Legacy: a Foundation book holding «Investimenti» 5.000 €, promoted to the accounts dataset.
      const foundation = qa.createEngine(port, { clock: qa.clock })
      const f0 = await foundation.context()
      const c0 = await foundation.stageEmpty('legacy', 'Europe/Rome', f0)
      await foundation.activate(c0.bookId, f0, c0.checksum)
      await qa.send(foundation, qa.command('acc-equity', 'account', { account: { id: 'equity', class: 'equity', label: 'equity', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
      await qa.send(foundation, qa.command('legacy', 'account', { account: { id: 'inv-legacy', class: 'asset', label: 'Investimenti', currency: 'EUR', openingDate: '2026-01-01', monetary: false } }))
      await qa.send(foundation, qa.command('legacy-open', 'post', { event: { id: 'legacy-open', kind: 'opening', date: '2026-01-01', reason: 'Saldo legacy',
        postings: [{ accountId: 'inv-legacy', minor: '500000' }, { accountId: 'equity', minor: '-500000' }] } }))
      const e = make(port)
      const p0 = await e.context()
      const promoted = await e.stagePromotion('p05-book', p0)
      await e.activate(promoted.bookId, p0, promoted.checksum)
      await qa.send(e, qa.openAccount('bank', 'current', '300000'))
      for (const role of ['gains', 'losses', 'taxes', 'costs', 'interest', 'income'])
        await scoped(e, { id: 's-' + role, action: 'wealth.setup', role, accountId: 'p5-' + role, label: role, openingDate: '2026-01-01' })
      const bank = (await e.accountsView()).cash[0].id
      const pn0 = BigInt((await e.query()).totals.netWorth)
      const loan = { id: 'd1', action: 'wealth.financing', financingId: 'nuovo', expectedVersion: 0, value: { nature: 'loan', label: 'Prestito', assets: [] },
        disburse: { date: '2026-06-01', debt: '100000', costs: '1000', received: '99000', settlementId: bank },
        terms: { from: '2026-06-01', rate: '0', rateType: 'fixed', m: 12, n: 4, firstDue: '2026-07-01', payment: '25000', cost: '0' } }
      const part = (positionId, type, amount, quantity) => ({ positionId, create: { class: 'instrument', type, label: positionId, currency: 'EUR' }, amount, quantity, cost: null })
      const parts = [part('etf-l', 'etf', '300000', '30'), part('stk-l', 'stock', '100000', '50'), part('btc-l', 'crypto', '100000', '0.02')]
      const split = (id, list = parts) => ({ id, action: 'wealth.split', sourceAccountId: 'inv-legacy', parts: list, confirmed: { balance: '500000' }, reason: 'Scomposizione' })
      // Atomic: a refused split creates no position account in the database.
      const refused = await code(() => scoped(e, split('s0', [...parts, part('x', 'bond', '1', '1')])))
      const leftover = (await qa.readRows(port)).accounts.filter(a => a.id.startsWith('p5.')).map(a => a.id)
      // Race: two connections, same context.
      const other = make(await qa.openPhase03IndexedDB({ name }, qa.PHASE05))
      const ctx = await e.context()
      const race = await Promise.allSettled([scoped(e, loan, ctx), scoped(other, split('s1'), ctx)])
      const outcome = race.map(s => s.status === 'fulfilled' ? 'OK' : s.reason.code).sort().join('+')
      // The loser is sent again on the current context and succeeds.
      if (race[0].status !== 'fulfilled') await scoped(other, loan)
      if (race[1].status !== 'fulfilled') await scoped(e, split('s1'))
      port.close()
      const again = await qa.openPhase03IndexedDB({ name }, qa.PHASE05)
      const e2 = make(again)
      const rows = await qa.readRows(again)
      const m = qa.wealthModel(rows, '2026-06-02')
      const bal = id => (rows.balances.get(id) ?? 0n).toString()
      const retry = (await scoped(e2, loan)).retry === true && (await scoped(e2, split('s1'))).retry === true
      await e2.verify()
      const raw = await e2.exportBackup()
      const pr = await e2.previewRestore(raw)
      const staged = await e2.stageRestore({ raw, bookId: 'p05-restored', expected: pr.expected, confirmation: pr.confirmation })
      await e2.activate('p05-restored', pr.expected, staged.checksum)
      return { refused, leftover, outcome, retry, bank: bal(bank), costs: bal('p5-costs'), legacy: bal('inv-legacy'),
        owed: m.financings.find(f => f.id === 'nuovo').owed.toString(), positions: ['etf-l', 'stk-l', 'btc-l'].map(id => m.positions.find(p => p.id === id).carrying.toString()),
        pnDelta: (BigInt((await e2.query()).totals.netWorth) - pn0).toString(), restoredSame: await e2.exportBackup() === raw }
    })
    assert.deepEqual(result, { refused: 'SPLIT_EXCEEDS_SOURCE', leftover: [], outcome: 'OK+STALE_CONTEXT', retry: true, bank: '399000', costs: '1000', legacy: '0',
      owed: '100000', positions: ['300000', '100000', '100000'], pnDelta: '-1000', restoredSame: true })
  } finally { await context.close() }
})
