import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { serveQA } from './server.mjs'

let site
let browser
before(async () => { site = await serveQA(); browser = await chromium.launch() })
after(async () => { await browser?.close(); await site?.close() })

async function open(page) {
  await page.goto(site.url)
  await page.getByText('Motore QA pronto', { exact: false }).waitFor()
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  await page.evaluate(async () => {
    window.qa = {
      ...await import('../engine/qa/fixtures.js'),
      ...await import('../engine/persistence/indexed-db.js'),
      ...await import('../engine/application/engine.js'),
      ...await import('../engine/application/migration.js')
    }
  })
}

test('T01/T16/T25/T26 native: due schede, retry, abort IDB a metà batch e replay', async () => {
  const context = await browser.newContext()
  try {
    const a = await context.newPage()
    const b = await context.newPage()
    await Promise.all([open(a), open(b)])
    const expected = await a.evaluate(async () => {
      const qa = window.qa
      window.port = await qa.openIndexedDB({ name: 'concurrent' })
      window.engine = await qa.freshEngine(window.port)
      return window.engine.context()
    })
    await b.evaluate(async () => {
      const qa = window.qa
      window.port = await qa.openIndexedDB({ name: 'concurrent' })
      window.engine = qa.createEngine(window.port, { clock: qa.fixed })
    })
    const post = (page, id) => page.evaluate(async ({ id, expected }) => {
      try { return await window.engine.dispatch(window.qa.expense(id), expected) }
      catch (error) { return { code: error.code } }
    }, { id, expected })
    const results = await Promise.all([post(a, 'A'), post(b, 'B')])
    assert.equal(results.filter(x => x.code === 'STALE_CONTEXT').length, 1)
    const winner = results[0].code ? 'B' : 'A'
    assert.equal((await post(b, winner)).retry, true)
    const native = await a.evaluate(async () => {
      const { engine, port, qa } = window
      const old = await engine.query()
      const fault = {
        transaction: (names, mode, action) => port.transaction(names, mode, tx => action({
          ...tx, add: async (name, value) => {
            await tx.add(name, value)
            if (name === 'postings') await tx.add(name, value)
          }
        }))
      }
      const broken = qa.createEngine(fault, { clock: qa.fixed })
      let rejected
      try { await qa.send(broken, qa.expense('native-abort')) }
      catch (error) { rejected = error.code }
      let unbalanced
      try { await qa.send(engine, qa.post('off-cent', 'expense', [qa.line('cash', -2), qa.line('expense', 3)])) }
      catch (error) { unbalanced = error.code }
      return { rejected, unbalanced, unchanged: JSON.stringify(old) === JSON.stringify(await engine.query()), replay: await engine.verify() }
    })
    assert.deepEqual(native, { rejected: 'DUPLICATE_KEY', unbalanced: 'UNBALANCED', unchanged: true,
      replay: { totals: { cash: '9750', assets: '9750', liabilities: '2000', netWorth: '7750', expenses: '250', income: '0' }, events: 3 } })
  } finally { await context.close() }
})

test('T15/T17/T20/T27/T28 native: migrazione riapribile, divergenza post-cutover, restore e purge', async () => {
  const context = await browser.newContext()
  try {
    let a = await context.newPage()
    await open(a)
    const pending = await a.evaluate(async () => {
      const qa = window.qa
      const fixture = qa.migrationFixture()
      for (const [key, value] of fixture.records) localStorage.setItem(key, value)
      const port = await qa.openIndexedDB({ name: 'migration' })
      const engine = qa.createEngine(port, { clock: qa.fixed, legacyReader: qa.legacyReader(localStorage) })
      const expected = await engine.context()
      const { snapshot, checksum, preview } = await qa.previewMigration(fixture.readLegacy(), fixture.plan)
      await engine.stageMigration({ bookId: 'native-candidate', snapshot, expected, confirmedChecksum: checksum })
      const active = (await engine.context()).activeBookId
      port.close()
      return { expected, checksum, active, preview }
    })
    assert.equal(pending.active, null)
    assert.equal(pending.preview.after.netWorth, '47500')
    assert.equal(pending.preview.counts.legacyPosted, 0)
    await a.close()
    a = await context.newPage()
    await open(a)
    const result = await a.evaluate(async pending => {
      const { qa } = window
      const port = await qa.openIndexedDB({ name: 'migration' })
      const legacy = qa.legacyReader(localStorage)
      const switchPort = {
        transaction: (...args) => port.transaction(...args).then(result => {
          if (result?.activeBookId === 'native-candidate') localStorage.setItem('wealth-os-v1', '{ }')
          return result
        })
      }
      const engine = qa.createEngine(switchPort, { clock: qa.fixed, legacyReader: legacy })
      const activated = await engine.activate('native-candidate', pending.expected, pending.checksum)
      const actual = qa.createEngine(port, { clock: qa.fixed, legacyReader: legacy })
      const totals = (await actual.query()).totals
      const backup = await actual.exportBackup()
      let write
      try { await qa.send(actual, qa.account('stale-new', 'asset')) } catch (error) { write = error.code }
      const restorePort = await qa.openIndexedDB({ name: 'migration-restore' })
      const restore = qa.createEngine(restorePort, { clock: qa.fixed })
      const c = await restore.context()
      const preview = await restore.previewRestore(backup)
      await restore.stageRestore({ raw: backup, bookId: 'restored-book', expected: c, confirmation: preview.confirmation })
      await restore.activate('restored-book', c, preview.checksum)
      const roundTrip = (await restore.verify()).totals
      restorePort.close()
      const tombstone = await actual.beginPurge(await actual.context(), 'PURGE', 'purge-native')
      port.close()
      return { compatible: activated.compatible, totals, write, roundTrip, tombstone }
    }, pending)
    assert.equal(result.compatible, false)
    assert.equal(result.write, 'LEGACY_DIVERGED')
    assert.equal(result.totals.cash, '10000')
    assert.deepEqual(result.roundTrip, result.totals)
    await a.reload()
    await open(a)
    const recovered = await a.evaluate(async tombstone => {
      const { qa } = window
      const port = await qa.openIndexedDB({ name: 'migration' })
      const engine = qa.createEngine(port, { clock: qa.fixed })
      const before = await engine.catalog()
      await engine.continuePurge('purge-native', tombstone.generation)
      const done = await engine.continuePurge('purge-native', tombstone.generation)
      const after = await engine.catalog()
      port.close()
      return { before, after, done }
    }, result.tombstone)
    assert.equal(recovered.before.control.activeBookId, null)
    assert.equal(recovered.before.books.length, 1)
    assert.equal(recovered.done.complete, true)
    assert.deepEqual(recovered.after.books, [])
  } finally { await context.close() }
})

test('T32 native: versionchange chiude il client, upgrade blocked e binario V1 rifiuta schema V2', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const observed = await page.evaluate(async () => {
      const qa = window.qa
      const names = []
      const opened = await qa.openIndexedDB({ name: 'upgrade', onVersionChange: () => names.push('versionchange') })
      const blocker = await new Promise((resolve, reject) => {
        const request = indexedDB.open('upgrade', 1)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const upgraded = indexedDB.open('upgrade', 2)
      upgraded.onblocked = () => { names.push('blocked'); blocker.close() }
      await new Promise((ok, fail) => {
        upgraded.onsuccess = () => { upgraded.result.close(); ok() }
        upgraded.onerror = () => fail(upgraded.error)
      })
      try { await opened.transaction(['control'], 'readonly', tx => tx.get('control', 'active')) }
      catch (error) { names.push(error.code) }
      try { await qa.openIndexedDB({ name: 'upgrade' }) }
      catch (error) { names.push(error.code) }
      return names
    })
    assert.deepEqual(observed, ['versionchange', 'blocked', 'CONNECTION_CLOSED', 'INCOMPATIBLE_DATABASE'])
  } finally { await context.close() }
})

test('T23/T24 parziale: /wealth-os/ e riapertura di profilo Chromium offline', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wealth-phase01-profile-'))
  let context
  try {
    context = await chromium.launchPersistentContext(directory)
    const first = context.pages()[0]
    await open(first)
    await first.evaluate(async () => {
      const d = await window.qa.openIndexedDB({ name: 'reopen' })
      const e = await window.qa.freshEngine(d)
      await window.qa.send(e, window.qa.expense('durable'))
      d.close()
    })
    await context.close()
    context = await chromium.launchPersistentContext(directory)
    await context.setOffline(true)
    const reopened = context.pages()[0]
    await open(reopened)
    const totals = await reopened.evaluate(async () => {
      const { openIndexedDB, createEngine, fixed } = window.qa
      const p = await openIndexedDB({ name: 'reopen' })
      const result = await createEngine(p, { clock: fixed }).verify()
      p.close()
      return result
    })
    assert.equal(totals.totals.cash, '9750')
    assert.equal(totals.events, 3)
  } finally {
    await context?.close()
    await rm(directory, { force: true, recursive: true })
  }
})

test('T31 saturazione fisica: override quota Chromium e verifica del rifiuto', {
  skip: process.env.WEALTH_REAL_QUOTA !== '1' ? 'Override CDP non applicato in questo runtime; prova opt-in' : false
}, async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    await page.evaluate(async () => {
      const qa = window.qa
      const port = await qa.openIndexedDB({ name: 'quota' })
      window.quotaPort = port
      window.quotaEngine = await qa.freshEngine(port)
    })
    const session = await context.newCDPSession(page)
    await session.send('Storage.overrideQuotaForOrigin', { origin: site.origin, quotaSize: 1 })
    const result = await page.evaluate(async () => {
      const { qa, quotaEngine: engine } = window
      const old = await engine.context()
      const module = await import('../engine/application/snapshot.js')
      const data = qa.generatedSnapshot(20_000)
      const raw = await module.encodeBackup(data)
      const { confirmation } = await engine.previewRestore(raw)
      let errorCode
      try {
        await engine.stageRestore({ raw, bookId: 'denied', expected: old, confirmation })
      } catch (error) { errorCode = error.code }
      const next = await engine.catalog()
      return { errorCode, expected: old, next, quotaStatus: await navigator.storage.estimate() }
    })
    assert.equal(result.errorCode, 'QUOTA', JSON.stringify(result.quotaStatus))
    assert.deepEqual(result.next.control, result.expected)
    assert.equal(result.next.books.length, 1)
    await session.send('Storage.overrideQuotaForOrigin', { origin: site.origin })
    assert.equal(await page.evaluate(async () => (await window.quotaEngine.verify()).totals.cash), '10000')
  } finally { await context.close() }
})

test('T31: errore quota iniettato durante la transazione IDB reale, nessun candidato parziale', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async () => {
      const qa = window.qa
      const port = await qa.openIndexedDB({ name: 'quota-injected' })
      const engine = await qa.freshEngine(port)
      const raw = await engine.exportBackup()
      const preview = await engine.previewRestore(raw)
      const fault = { transaction: (names, mode, action) => port.transaction(names, mode, tx => action({
        ...tx, add: async (name, value) => {
          await tx.add(name, value)
          if (name === 'journal') throw new DOMException('Synthetic quota injection', 'QuotaExceededError')
        }
      })) }
      const failing = qa.createEngine(fault, { clock: qa.fixed })
      let errorCode
      try {
        await failing.stageRestore({ raw, bookId: 'refused', expected: preview.expected, confirmation: preview.confirmation })
      } catch (error) { errorCode = error.code }
      return { errorCode, expected: preview.expected, actual: await engine.catalog(), verify: await engine.verify() }
    })
    assert.equal(result.errorCode, 'QUOTA')
    assert.deepEqual(result.actual.control, result.expected)
    assert.equal(result.actual.books.length, 1)
    assert.equal(result.verify.events, 2)
  } finally { await context.close() }
})

test('ADV09 native: abort dopo scrittura del puntatore e retry da connessione indipendente', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async () => {
      const qa = window.qa
      const first = await qa.openIndexedDB({ name: 'activation-fault' })
      const second = await qa.openIndexedDB({ name: 'activation-fault' })
      try {
        const writer = await qa.freshEngine(first)
        const observer = qa.createEngine(second, { clock: qa.fixed })
        const raw = await writer.exportBackup()
        const preview = await writer.previewRestore(raw)
        const staged = await writer.stageRestore({ raw, bookId: 'staged', expected: preview.expected,
          confirmation: preview.confirmation })
        const before = await observer.catalog()
        const failure = qa.createEngine({
          transaction: (names, mode, action) => first.transaction(names, mode, tx => action({
            ...tx, put: async (name, value) => {
              await tx.put(name, value)
              if (name === 'control') throw new DOMException('interruzione simulata al commit', 'AbortError')
            }
          }))
        }, { clock: qa.fixed })
        let errorCode
        try { await failure.activate(staged.bookId, preview.expected, staged.checksum) }
        catch (error) { errorCode = error.code }
        const unchanged = JSON.stringify(await observer.catalog()) === JSON.stringify(before)
        const attempt = await observer.activate(staged.bookId, preview.expected, staged.checksum)
        let stale
        try { await writer.dispatch(qa.expense('after-switch'), preview.expected) }
        catch (error) { stale = error.code }
        return { errorCode, unchanged, active: attempt.control.activeBookId, stale,
          events: (await observer.verify()).events }
      } finally { first.close(); second.close() }
    })
    assert.deepEqual(result, { errorCode: 'ABORTED', unchanged: true, active: 'staged',
      stale: 'STALE_CONTEXT', events: 2 })
  } finally { await context.close() }
})
