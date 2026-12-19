// Phase 04 on native IndexedDB (Chromium): two real connections allocating beyond the capacity at the same context,
// durability after reopening, backup/restore/replay, and a planning write bound to an earlier book generation (D87).
// Synthetic data only. Chromium is not Safari/iPhone: physical certification stays NOT RUN.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { serveQA } from '../../qa/server.mjs'

let site, browser
before(async () => { site = await serveQA(); browser = await chromium.launch() })
after(async () => { await browser?.close(); await site?.close() })

async function open(page) {
  await page.goto(site.url)
  await page.getByText('Motore QA pronto', { exact: false }).waitFor()
  await page.evaluate(async () => {
    const qa = { ...await import('../engine/accounts/fixtures.js'), ...await import('../engine/application/engine.js'),
      ...await import('../engine/persistence/indexed-db.js'), ...await import('../engine/phase04/index.js'), ...await import('../engine/phase04/reserves.js') }
    qa.p04 = port => qa.createEngine(port, { accountsEnabled: true, clock: qa.clock, phase03: qa.PHASE04 })
    qa.scoped = async (e, cmd, ctx) => { ctx ??= await e.context(); return e.dispatch({ ...cmd, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx) }
    qa.goal = key => ({ id: 'def-' + key, action: 'plan.reserve', key, op: 'put', expectedVersion: 0, value: { kind: 'goal', label: key, target: '500000', months: null, date: null, recurrenceId: null, usable: false } })
    qa.records = port => port.transaction(['control', 'records'], 'readonly', async tx => tx.list('records', [(await tx.get('control', 'active')).activeBookId]))
    window.qa = qa
  })
}

test('P04-N1: concurrent allocations from two connections never exceed the capacity; durable, replayable, restorable', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async () => {
      const { qa } = window
      const name = 'p04-native-' + Date.now()
      const port = await qa.openPhase03IndexedDB({ name }, qa.PHASE04)
      const e = qa.p04(port)
      await qa.seed(e, 'p04-book', '100000')
      await qa.scoped(e, qa.goal('a')); await qa.scoped(e, qa.goal('b'))
      await qa.scoped(e, { id: 'm0', action: 'plan.reserveMove', op: 'allocate', reserveId: 'a', minor: '60000' })
      const other = qa.p04(await qa.openPhase03IndexedDB({ name }, qa.PHASE04))
      const ctx = await e.context()
      const race = await Promise.allSettled([
        qa.scoped(e, { id: 'x1', action: 'plan.reserveMove', op: 'allocate', reserveId: 'a', minor: '30000' }, ctx),
        qa.scoped(other, { id: 'x2', action: 'plan.reserveMove', op: 'allocate', reserveId: 'b', minor: '30000' }, ctx)])
      const outcome = race.map(s => s.status === 'fulfilled' ? 'OK' : s.reason.code).sort().join('+')
      const loser = race[0].status === 'fulfilled' ? { id: 'x2', reserveId: 'b' } : { id: 'x1', reserveId: 'a' }
      let resend
      try { await qa.scoped(other, { id: loser.id, action: 'plan.reserveMove', op: 'allocate', reserveId: loser.reserveId, minor: '30000' }) } catch (error) { resend = error.code }
      port.close()
      const again = await qa.openPhase03IndexedDB({ name }, qa.PHASE04)
      const e2 = qa.p04(again)
      const ledger = qa.reserveLedger(await qa.records(again))
      const total = [...ledger.values()].reduce((t, x) => t + x.accumulated, 0n)
      await e2.verify()
      const raw = await e2.exportBackup()
      const p = await e2.previewRestore(raw)
      const staged = await e2.stageRestore({ raw, bookId: 'p04-restored', expected: p.expected, confirmation: p.confirmation })
      await e2.activate('p04-restored', p.expected, staged.checksum)
      const restoredSame = await e2.exportBackup() === raw
      // D87: a planning write prepared on the previous activation is refused; nothing written.
      const before = await e2.exportBackup()
      let stale
      try { await e2.dispatch({ id: 'late', action: 'plan.reserveMove', op: 'release', reserveId: 'a', minor: '1', scope: { activeBookId: 'p04-book', generation: ctx.generation } }, await e2.context()) } catch (error) { stale = error.code }
      return { outcome, resend, total: total.toString(), restoredSame, stale, unchanged: await e2.exportBackup() === before }
    })
    assert.deepEqual(result, { outcome: 'OK+STALE_CONTEXT', resend: 'RESERVE_CAPACITY', total: '90000', restoredSame: true, stale: 'BOOK_CHANGED', unchanged: true })
  } finally { await context.close() }
})

// D99 · P04-I01 on native IndexedDB: two connections link two reserves to the same 23,10 € expense on the same context.
// One passes; the other is refused by the context check and, resent, by the cumulative rule. Never 46,20 € of coverage.
test('P04-N2: concurrent reserve links from two connections never cover more than the expense (D99)', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async () => {
      const { qa } = window
      const name = 'p04-native-d99-' + Date.now()
      const port = await qa.openPhase03IndexedDB({ name }, qa.PHASE04)
      const e = qa.p04(port)
      await qa.seed(e, 'p04-d99', '100000')
      await qa.scoped(e, { ...qa.goal('a'), value: { ...qa.goal('a').value, kind: 'reserve', target: null } })
      await qa.scoped(e, { ...qa.goal('b'), value: { ...qa.goal('b').value, kind: 'reserve', target: null } })
      await qa.scoped(e, { id: 'ma', action: 'plan.reserveMove', op: 'allocate', reserveId: 'a', minor: '5000' })
      await qa.scoped(e, { id: 'mb', action: 'plan.reserveMove', op: 'allocate', reserveId: 'b', minor: '5000' })
      await qa.send(e, qa.movement('e1', 'expense', { accountId: 'bank', categoryId: 'expense', minor: '2310', reason: 'Spesa sintetica' }))
      const other = qa.p04(await qa.openPhase03IndexedDB({ name }, qa.PHASE04))
      const ctx = await e.context()
      const link = (id, reserveId) => ({ id, action: 'plan.reserveUse', op: 'link', eventId: 'e1', reserveId, minor: '2310' })
      const race = await Promise.allSettled([qa.scoped(e, link('l1', 'a'), ctx), qa.scoped(other, link('l2', 'b'), ctx)])
      const outcome = race.map(s => s.status === 'fulfilled' ? 'OK' : s.reason.code).sort().join('+')
      const loser = race[0].status === 'fulfilled' ? link('l2', 'b') : link('l1', 'a')
      let resend
      try { await qa.scoped(other, loser) } catch (error) { resend = error.code }
      port.close()
      const again = await qa.openPhase03IndexedDB({ name }, qa.PHASE04)
      const rows = await qa.records(again)
      const linked = rows.filter(r => r.kind === 'reserve-use' && r.state === 'active').reduce((t, r) => t + BigInt(r.value.minor), 0n)
      await qa.p04(again).verify()
      return { outcome, resend, linked: linked.toString() }
    })
    assert.deepEqual(result, { outcome: 'OK+STALE_CONTEXT', resend: 'RESERVE_USE_EXCEEDS_EXPENSE', linked: '2310' })
  } finally { await context.close() }
})
