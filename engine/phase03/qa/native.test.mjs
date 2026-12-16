// Phase 03 on native IndexedDB (Chromium): D66 barrier and non-downgrade, upgrade with a verified pre-upgrade copy and
// rollback by explicit restore, two real connections on the same confirmed preview, abort and quota injected at every
// write of each Phase 03 command. Synthetic data only. Chromium is not Safari/iPhone: physical certification stays NOT RUN.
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
      ...await import('../engine/persistence/indexed-db.js'), ...await import('../engine/phase03/index.js'),
      ...await import('../engine/phase03/allocation.js') }
    qa.p03 = port => qa.createEngine(port, { accountsEnabled: true, clock: qa.clock, phase03: qa.PHASE03 })
    qa.v2 = port => qa.createEngine(port, { accountsEnabled: true, clock: qa.clock })
    qa.categories = async e => { for (const id of ['food', 'home']) await qa.send(e, qa.command('cat-' + id, 'account', {
      account: { id, class: 'expense', label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } })) }
    qa.split = id => qa.command(id, 'money.record', { movement: { type: 'expense', date: qa.date, minor: '10000', accountId: 'bank',
      split: [{ categoryId: 'food', minor: '7000' }, { categoryId: 'home', minor: '3000' }] } })
    qa.claim = (port, type, key) => port.transaction(['control', 'claims'], 'readonly', async tx =>
      (await tx.get('claims', [(await tx.get('control', 'active')).activeBookId, type, key]))?.value)
    qa.preview = async (port, originalId, amount) => {
      const totals = await qa.claim(port, 'refund-total', originalId) ?? {}
      const list = [['food', 7000n], ['home', 3000n]].map(([categoryId, minor]) => ({ categoryId, minor: minor - BigInt(totals[categoryId] ?? '0') }))
      return { version: 0, residuals: qa.text(list), parts: qa.text(qa.allocateRefund(BigInt(amount), list).filter(p => p.minor > 0n)) }
    }
    qa.refund = (id, minor, confirmed) => qa.command(id, 'money.record', { movement: { type: 'refund', date: qa.date, minor,
      reason: 'Reso', originalId: 's1', confirmed } })
    qa.drop = name => new Promise(resolve => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = resolve })
    window.qa = qa
  })
}

test('P03-N1: barriera IndexedDB v3, nessun downgrade, upgrade con copia verificata e rollback con ripristino esplicito', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async () => {
      const { qa } = window
      const name = 'p03-upgrade'
      // A Foundation (version 2) database with a book.
      const v2port = await qa.openAccountsIndexedDB({ name })
      const foundation = qa.v2(v2port)
      await qa.seed(foundation)
      await qa.categories(foundation)
      await qa.send(foundation, qa.command('x1', 'money.record', { movement: { type: 'expense', date: qa.date, minor: '2500', accountId: 'bank', categoryId: 'food' } }))
      // Pre-upgrade copy, verified before the upgrade (decode + replay), with the revision it was taken at.
      const copy = await foundation.exportBackup()
      const copyRevision = (await foundation.context()).revision
      const verified = await qa.v2(await qa.openAccountsIndexedDB({ name: 'p03-scratch' })).previewRestore(copy).then(() => true)
      v2port.close()
      // Upgrade to version 3: additive, the legacy book exports the same bytes and keeps dataset 2.
      const v3port = await qa.openPhase03IndexedDB({ name }, qa.PHASE03)
      const p03 = qa.p03(v3port)
      const sameAfterUpgrade = await p03.exportBackup() === copy
      const quiescent = (await p03.context()).revision === copyRevision
      // The first Phase 03 command promotes the book (dataset 3) and the control row in the same commit.
      await qa.send(p03, qa.command('m1', 'meta.put', { kind: 'movement', key: 'x1', expectedVersion: 0, value: { note: 'nota', tags: [], merchantId: null } }))
      const promoted = await p03.exportBackup()
      // Non-downgrade: a version 2 reader cannot open the version 3 database, and writes nothing.
      let downgrade
      try { await qa.openAccountsIndexedDB({ name }) } catch (error) { downgrade = error.code }
      const intact = await p03.exportBackup() === promoted
      // A version 2 engine refuses the version 4 backup before writing anything.
      const old = qa.v2(await qa.openAccountsIndexedDB({ name: 'p03-rollback' }))
      let refused
      try { await old.previewRestore(promoted) } catch (error) { refused = error.code }
      // Rollback: the pre-upgrade copy restored explicitly into compatible (version 2) storage gives the same book.
      const expected = await old.context()
      await old.stageEmpty('rollback-empty', 'Europe/Rome', expected).then(c => old.activate(c.bookId, expected, c.checksum))
      const p = await old.previewRestore(copy)
      const staged = await old.stageRestore({ raw: copy, bookId: 'rollback', expected: p.expected, confirmation: p.confirmation })
      await old.activate('rollback', p.expected, staged.checksum)
      const restored = await old.exportBackup() === copy
      v3port.close()
      return { verified, sameAfterUpgrade, quiescent, version: JSON.parse(promoted).backupVersion, downgrade, intact, refused, restored }
    })
    assert.deepEqual(result, { verified: true, sameAfterUpgrade: true, quiescent: true, version: 4, downgrade: 'INCOMPATIBLE_DATABASE',
      intact: true, refused: 'INCOMPATIBLE_BACKUP', restored: true })
  } finally { await context.close() }
})

test('P03-N2: due connessioni reali sulla stessa anteprima confermata — un rimborso, l’altro rifiutato, residui mai negativi', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async () => {
      const { qa } = window
      const a = await qa.openPhase03IndexedDB({ name: 'p03-race' }, qa.PHASE03)
      const b = await qa.openPhase03IndexedDB({ name: 'p03-race' }, qa.PHASE03)
      const ea = qa.p03(a), eb = qa.p03(b)
      await qa.seed(ea)
      await qa.categories(ea)
      await qa.send(ea, qa.split('s1'))
      const outcomes = []
      for (let round = 0; round < 12; round++) {
        const preview = await qa.preview(a, 's1', '1001')
        const context = await ea.context()
        const settled = await Promise.allSettled([ea.dispatch(qa.refund('ra' + round, '1001', preview), context),
          eb.dispatch(qa.refund('rb' + round, '1001', preview), context)])
        outcomes.push(settled.map(s => s.status === 'fulfilled' ? 'OK' : s.reason.code).sort().join('+'))
        const totals = await qa.claim(a, 'refund-total', 's1')
        if (BigInt(totals.food ?? '0') > 7000n || BigInt(totals.home ?? '0') > 3000n) return { failure: 'over capacity' }
        if (!(await qa.preview(a, 's1', '1')).residuals.length) break
        if ((await qa.preview(a, 's1', '1')).residuals.reduce((s, r) => s + BigInt(r.minor), 0n) < 1001n) break
      }
      const verified = await qa.p03(await qa.openPhase03IndexedDB({ name: 'p03-race' }, qa.PHASE03)).verify()
      return { outcomes, totals: await qa.claim(a, 'refund-total', 's1'), events: verified.events }
    })
    assert.equal(result.failure, undefined)
    assert.ok(result.outcomes.every(o => o === 'OK+STALE_CONTEXT' || o === 'OK+REFUND_RESIDUALS_CHANGED'), JSON.stringify(result.outcomes))
    const refunded = BigInt(result.totals.food) + BigInt(result.totals.home)
    assert.equal(refunded, BigInt(result.outcomes.length) * 1001n, 'exactly one refund per round')
  } finally { await context.close() }
})

test('P03-N3: abort e quota a ogni scrittura di ogni comando Phase 03 — nessuno stato parziale, poi un solo commit', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async () => {
      const { qa } = window
      const steps = [
        ['meta', () => qa.command('m1', 'meta.put', { kind: 'movement', key: 's1', expectedVersion: 0, value: { note: 'n', tags: ['t'], merchantId: null } })],
        ['refund', async port => qa.refund('r1', '1001', await qa.preview(port, 's1', '1001'))],
        ['reverse-refund', () => qa.command('v1', 'money.reverse', { originalId: 'r1', date: qa.date, reason: 'Errore' })],
        ['correct', () => qa.command('c1', 'money.correct', { originalId: 's1', reason: 'Ripartizione', movement: { type: 'expense', date: qa.date,
          minor: '10000', accountId: 'bank', split: [{ categoryId: 'food', minor: '5000' }, { categoryId: 'home', minor: '5000' }] } })]
      ]
      const outcomes = []
      const port = await qa.openPhase03IndexedDB({ name: 'p03-faults' }, qa.PHASE03)
      const engine = qa.p03(port)
      await qa.seed(engine)
      await qa.categories(engine)
      await qa.send(engine, qa.split('s1'))
      for (const [index, [label, make]] of steps.entries()) {
        const kind = index % 2 ? 'AbortError' : 'QuotaExceededError'
        const command = await make(port) // the confirmed command, built once: every attempt resends exactly it
        for (let n = 1; ; n++) {
          const before = { context: await engine.context(), backup: await engine.exportBackup() }
          let writes = 0, fired = false
          const faulty = { ...port, transaction: (stores, mode, action) => port.transaction(stores, mode, tx => action({ ...tx,
            put: async (...x) => { await tx.put(...x); if (++writes === n) { fired = true; throw new DOMException('Synthetic ' + kind, kind) } },
            add: async (...x) => { await tx.add(...x); if (++writes === n) { fired = true; throw new DOMException('Synthetic ' + kind, kind) } }
          })) }
          const e = qa.p03(faulty)
          let code = 'OK'
          try { await e.dispatch(command, await e.context()) } catch (error) { code = error.code }
          if (!fired) { outcomes.push({ label, kind, writes: n - 1, last: code }); break }
          const now = { context: await engine.context(), backup: await engine.exportBackup() }
          if (now.backup !== before.backup || JSON.stringify(now.context) !== JSON.stringify(before.context)) return { failure: `${label} ${kind} at write ${n} left a partial state` }
          if (code !== (kind === 'QuotaExceededError' ? 'QUOTA' : 'ABORTED')) return { failure: `${label} ${kind} at write ${n}: ${code}` }
        }
        // Outcome lost after the commit: the same command returns the stored receipt, no second write.
        const revision = (await engine.context()).revision
        const retry = await engine.dispatch(command, await engine.context())
        outcomes.push({ label, retry: retry.retry === true && (await engine.context()).revision === revision })
      }
      return { outcomes, verified: (await qa.p03(await qa.openPhase03IndexedDB({ name: 'p03-faults' }, qa.PHASE03)).verify()).events }
    })
    assert.equal(result.failure, undefined, result.failure)
    const commits = result.outcomes.filter(o => o.writes !== undefined)
    assert.ok(commits.every(o => o.writes >= 3 && o.last === 'OK'), JSON.stringify(commits))
    assert.ok(result.outcomes.filter(o => o.retry !== undefined).every(o => o.retry === true), JSON.stringify(result.outcomes))
    assert.equal(result.outcomes.filter(o => o.retry !== undefined).length, 4)
  } finally { await context.close() }
})
