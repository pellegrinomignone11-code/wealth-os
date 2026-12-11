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
    window.qa = {
      ...await import('../engine/accounts/fixtures.js'),
      ...await import('../engine/accounts/commands.js'),
      ...await import('../engine/application/engine.js'),
      ...await import('../engine/persistence/indexed-db.js'),
      ...await import('../engine/application/snapshot.js')
    }
  })
}

test('DB01/02: upgrade additivo con blocco reale, writer V1 chiuso, parità e riapertura', async () => {
  const page = await browser.newPage()
  try {
    await open(page)
    const result = await page.evaluate(async () => {
      const qa = window.qa
      const { freshEngine } = await import('../engine/qa/fixtures.js')
      const observed = []
      const name = 'accounts-upgrade'
      const v1 = await qa.openIndexedDB({ name, onVersionChange: () => observed.push('versionchange') })
      const before = await freshEngine(v1)
      const old = await before.exportBackup()
      const raw = await new Promise(resolve => {
        const request = indexedDB.open(name, 1)
        request.onsuccess = () => resolve(request.result)
      })
      const v2 = await qa.openAccountsIndexedDB({ name, onBlocked: () => { observed.push('blocked'); raw.close() } })
      const engine = qa.createEngine(v2, { accountsEnabled: true, clock: qa.clock })
      const expected = await engine.context()
      if (old !== await engine.exportBackup()) throw new Error('V1 backup changed')
      const staged = await engine.stagePromotion('v2-candidate', expected)
      await engine.activate(staged.bookId, expected, staged.checksum)
      await qa.send(engine, qa.openAccount('first-v2', 'cash'))
      const after = await engine.verify()
      let incompatible
      try { await qa.openIndexedDB({ name }) } catch (error) { incompatible = error.code }
      v2.close()
      return { observed, incompatible, after, expected }
    })
    assert.deepEqual(result.observed, ['versionchange', 'blocked'])
    assert.equal(result.incompatible, 'INCOMPATIBLE_DATABASE')
    assert.equal(result.after.totals.cash, '10000')
    assert.equal(result.expected.datasetVersion, 1)
  } finally { await page.context().close() }
})

test('AC02/RC03/RC08/DB06: due schede, T14, abort nella scrittura e quota iniettata', async () => {
  const context = await browser.newContext()
  try {
    const a = await context.newPage()
    const b = await context.newPage()
    await Promise.all([open(a), open(b)])
    const expected = await a.evaluate(async () => {
      const qa = window.qa
      window.port = await qa.openAccountsIndexedDB({ name: 'accounts-race' })
      window.engine = qa.createEngine(window.port, { accountsEnabled: true, clock: qa.clock })
      await qa.seed(window.engine)
      return window.engine.context()
    })
    await b.evaluate(async () => {
      const qa = window.qa
      window.port = await qa.openAccountsIndexedDB({ name: 'accounts-race' })
      window.engine = qa.createEngine(window.port, { accountsEnabled: true, clock: qa.clock })
    })
    const openAccount = (page, id) => page.evaluate(async ({ id, expected }) => {
      try { await window.engine.dispatch(window.qa.openAccount(id), expected); return 'OK' }
      catch (error) { return error.code }
    }, { id, expected })
    assert.deepEqual((await Promise.all([openAccount(a, 'A'), openAccount(b, 'B')])).sort(), ['OK', 'STALE_CONTEXT'])
    const preview = await a.evaluate(() => window.engine.previewReconciliation({
      accountId: 'bank', date: window.qa.date, minor: '5000', source: 'Estratto sintetico', kind: 'statement-eod'
    }))
    const after = await b.evaluate(async preview => {
      const { engine, port, qa } = window
      const fault = { transaction: (names, mode, action) => port.transaction(names, mode, tx => action({
        ...tx, put: async (name, value) => {
          await tx.put(name, value)
          if (name === 'reconciliations') throw new DOMException('Synthetic quota after put', 'QuotaExceededError')
        }
      })) }
      const broken = qa.createEngine(fault, { accountsEnabled: true, clock: qa.clock })
      const first = qa.command('failed', 'reconcile.record', { observation: preview.observation, evidence: preview.evidence,
        decision: 'adjusted', effectiveDate: qa.date, equityId: 'equity', reason: 'Evidenza sintetica' })
      let errorCode
      try { await broken.dispatch(first, preview.expected, qa.reconciliationToken(preview.expected, first)) }
      catch (error) { errorCode = error.code }
      const afterAbort = await engine.accountsView()
      const successful = await engine.dispatch({ ...first, id: 'succeeded' }, preview.expected, qa.reconciliationToken(preview.expected, first))
      return { errorCode, afterAbort, successful }
    }, preview)
    assert.equal(after.errorCode, 'QUOTA')
    assert.deepEqual(after.afterAbort.control, preview.expected)
    assert.equal(after.afterAbort.reconciliations.length, 0)
    const stale = await a.evaluate(async preview => {
      const { engine, qa } = window
      let code
      try { await engine.dispatch(qa.openAccount('late'), preview.expected) }
      catch (error) { code = error.code }
      return { code, totals: (await engine.verify()).totals }
    }, preview)
    assert.equal(stale.code, 'STALE_CONTEXT')
    assert.equal(stale.totals.cash, '5000')
    assert.equal(stale.totals.expenses, '0')
  } finally { await context.close() }
})

test('DB03/04/07: candidato V2 offline, verifica ripristino, purge dopo la riapertura', async () => {
  const context = await browser.newContext()
  try {
    let a = await context.newPage()
    await open(a)
    await a.waitForFunction(() => navigator.serviceWorker.controller)
    const staged = await a.evaluate(async () => {
      const qa = window.qa
      const port = await qa.openAccountsIndexedDB({ name: 'accounts-recovery' })
      const engine = qa.createEngine(port, { accountsEnabled: true, clock: qa.clock })
      await qa.seed(engine)
      await qa.credit(engine)
      const raw = await engine.exportBackup()
      const preview = await engine.previewRestore(raw)
      const result = await engine.stageRestore({ raw, bookId: 'account-copy', expected: preview.expected, confirmation: preview.confirmation })
      port.close()
      return { preview, result }
    })
    await a.close()
    await context.setOffline(true)
    a = await context.newPage()
    await open(a)
    const recovered = await a.evaluate(async ({ preview, result }) => {
      const qa = window.qa
      let port = await qa.openAccountsIndexedDB({ name: 'accounts-recovery' })
      let engine = qa.createEngine(port, { accountsEnabled: true, clock: qa.clock })
      const before = await engine.catalog()
      await engine.activate(result.bookId, preview.expected, result.checksum)
      const view = await engine.accountsView()
      const purge = await engine.beginPurge(await engine.context(), 'PURGE', 'qa-purge')
      port.close()
      port = await qa.openAccountsIndexedDB({ name: 'accounts-recovery' })
      engine = qa.createEngine(port, { accountsEnabled: true, clock: qa.clock })
      while (!(await engine.continuePurge('qa-purge', purge.generation)).complete) { /* resume */ }
      const final = await engine.catalog()
      port.close()
      return { before, cards: view.cards.length, final }
    }, staged)
    assert.equal(recovered.before.control.activeBookId, 'sample-accounts')
    assert.equal(recovered.cards, 1)
    assert.equal(recovered.final.control.activeBookId, null)
    assert.deepEqual(recovered.final.books, [])
  } finally { await context.close() }
})

test('CC05: cattura e rilascio concorrenti condividono la stessa revisione', async () => {
  const page = await browser.newPage()
  try {
    await open(page)
    const race = await page.evaluate(async () => {
      const qa = window.qa
      const one = await qa.openAccountsIndexedDB({ name: 'hold-race' })
      const two = await qa.openAccountsIndexedDB({ name: 'hold-race' })
      const a = qa.createEngine(one, { accountsEnabled: true, clock: qa.clock })
      const b = qa.createEngine(two, { accountsEnabled: true, clock: qa.clock })
      await qa.seed(a)
      await qa.credit(a)
      await qa.send(a, qa.command('hold', 'hold.create', { cardId: 'credit-card', minor: '1000', expiresAt: '2026-06-03T11:00:00.000Z' }))
      const expected = await a.context()
      const settled = await Promise.allSettled([
        a.dispatch(qa.movement('capture', 'expense', { cardId: 'credit-card', holdId: 'hold', minor: '600', categoryId: 'expense' }), expected),
        b.dispatch(qa.command('release', 'hold.release', { holdId: 'hold' }), expected)
      ])
      const view = await b.accountsView()
      const result = await a.verify()
      one.close()
      two.close()
      return { codes: settled.map(x => x.status === 'fulfilled' ? 'OK' : x.reason.code).sort(),
        remaining: view.holds[0].remaining, expenses: result.totals.expenses }
    })
    assert.deepEqual(race.codes, ['OK', 'STALE_CONTEXT'])
    assert.ok(race.remaining === '400' && race.expenses === '600' || race.remaining === '0' && race.expenses === '0')
  } finally { await page.context().close() }
})

test('DH native: pagamento residuo concorrente, reload e ripresa riconciliazione', async () => {
  const context = await browser.newContext()
  try {
    const a = await context.newPage()
    const b = await context.newPage()
    await Promise.all([open(a), open(b)])
    const connect = page => page.evaluate(async () => {
      const qa = window.qa
      const port = await qa.openAccountsIndexedDB({ name: 'hardening-native' })
      window.engine = qa.createEngine(port, { accountsEnabled: true, clock: qa.clock })
    })
    await Promise.all([connect(a), connect(b)])
    const expected = await a.evaluate(async () => {
      const { engine, qa } = window
      await qa.seed(engine)
      await qa.credit(engine)
      await qa.send(engine, qa.movement('purchase', 'expense', { cardId: 'credit-card', categoryId: 'expense', minor: '2000' }))
      await qa.send(engine, qa.movement('pay', 'settlement', { contractId: 'credit', minor: '2000' }))
      await qa.send(engine, qa.command('close', 'card.contractState', { contractId: 'credit', state: 'closed' }))
      await qa.send(engine, qa.command('reverse', 'money.reverse', { originalId: 'pay', date: qa.date, reason: 'Storno sintetico' }))
      return engine.context()
    })
    const pay = (page, id) => page.evaluate(async ({ id, expected }) => {
      const { qa, engine } = window
      try {
        await engine.dispatch(qa.movement(id, 'settlement', { contractId:'credit', minor:'2000' }), expected)
        return 'OK'
      } catch (error) { return error.code }
    }, { id, expected })
    assert.deepEqual((await Promise.all([pay(a,'pay-a'), pay(b,'pay-b')])).sort(), ['OK','STALE_CONTEXT'])
    await open(b)
    await connect(b)
    const result = await b.evaluate(async () => {
      const { qa, engine } = window
      const card = (await engine.accountsView()).contracts[0]
      const observation = { accountId:'bank', date:qa.date, minor:'7500', source:'Estratto sintetico', kind:'statement-eod' }
      const reconcile = async id => {
        const p = await engine.previewReconciliation(observation)
        const cmd = qa.command(id, 'reconcile.record', { observation:p.observation, evidence:p.evidence, decision:'adjusted',
          effectiveDate:qa.date, equityId:'equity', reason:'Verifica sintetica' })
        return engine.dispatch(cmd,p.expected,qa.reconciliationToken(p.expected,cmd))
      }
      await reconcile('reconcile-first')
      await qa.send(engine, qa.command('reconcile-undo', 'reconcile.reverse', {
        reconciliationId:'reconcile-first', date:qa.date, reason:'Nuova verifica'
      }))
      const second = await reconcile('reconcile-next')
      return { due:card.due, state:card.operationalState, version:second.observationVersion, ...(await engine.verify()).totals }
    })
    assert.equal(result.due,'0')
    assert.equal(result.state,'closed')
    assert.equal(result.version,2)
    assert.equal(result.cash,'7500')
    assert.equal(result.expenses,'2000')
  } finally { await context.close() }
})
