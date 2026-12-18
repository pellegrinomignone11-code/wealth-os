// Phase 03 on native IndexedDB (Chromium): D66 barrier and non-downgrade, upgrade with a verified pre-upgrade copy and
// rollback by explicit restore, two real connections on the same confirmed preview, abort and quota injected at every
// write of each Phase 03 command. Synthetic data only. Chromium is not Safari/iPhone: physical certification stays NOT RUN.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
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
      ...await import('../engine/phase03/allocation.js'), ...await import('../engine/phase03/qa/bound.js'),
      ...await import('../engine/phase03/read.js'), ...await import('../engine/phase03/guard.js') }
    // Live Phase 03 commands carry the lifecycle contract and the D68 conditions the app adds (qa/bound.js).
    qa.p03 = port => qa.bound(qa.createEngine(port, { accountsEnabled: true, clock: qa.clock, phase03: qa.PHASE03 }), port)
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

// M4 · C3 on native IndexedDB: 1.000 rows in ONE transaction; abort and quota injected at sampled writes across the whole
// batch (first, early, middle, last); two connections importing the same file at once; controlled undo of 1.000 rows.
test('P03-N4: importazione C3 di 1.000 righe — atomica sotto abort/quota, concorrenza tra due connessioni, annullamento', { timeout: 600000 }, async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async () => {
      const { qa } = window
      const hex = i => i.toString(16).padStart(40, '0')
      const batch = (id, from, count) => qa.command(id, 'import.batch', { contract: 'd77',
        batch: { target: { accountId: 'bank' }, profileId: null, label: 'Estratto sintetico', namespace: 'csv', counts: { rows: count, duplicates: 0, errors: 0, skipped: 0 } },
        rows: Array.from({ length: count }, (_, ref) => ({ ref, op: 'create', source: { key: 'id:' + hex(from + ref) },
          movement: { type: 'expense', date: qa.date, minor: String(100 + ((from + ref) % 900)), accountId: 'bank', categoryId: 'food', reason: 'Spesa sintetica ' + (from + ref) } })) })
      const prepare = async name => { await qa.drop(name); const port = await qa.openPhase03IndexedDB({ name }, qa.PHASE03); const e = qa.p03(port); await qa.seed(e); await qa.categories(e); return { port, e } }
      // Count the writes of one 1.000-row import.
      const probe = await prepare('p03-c3-probe')
      let total = 0
      const counting = { ...probe.port, transaction: (s, m, a) => probe.port.transaction(s, m, tx => a({ ...tx, put: (...x) => { total++; return tx.put(...x) }, add: (...x) => { total++; return tx.add(...x) } })) }
      const t0 = performance.now()
      await qa.p03(counting).dispatch(batch('probe', 0, 1000), await probe.e.context())
      const commitMs = performance.now() - t0
      probe.port.close()
      // Faults at sampled writes: nothing partial, the right error, then the same command commits once.
      const { port, e } = await prepare('p03-c3-faults')
      const command = batch('imp-1', 0, 1000)
      const points = [1, 2, 3, 50, Math.floor(total / 2), total - 1, total]
      const faults = []
      for (const [i, n] of points.entries()) {
        const kind = i % 2 ? 'AbortError' : 'QuotaExceededError'
        const before = { context: await e.context(), backup: await e.exportBackup() }
        let writes = 0, fired = false
        const faulty = { ...port, transaction: (stores, mode, action) => port.transaction(stores, mode, tx => action({ ...tx,
          put: async (...x) => { await tx.put(...x); if (++writes === n) { fired = true; throw new DOMException('Synthetic ' + kind, kind) } },
          add: async (...x) => { await tx.add(...x); if (++writes === n) { fired = true; throw new DOMException('Synthetic ' + kind, kind) } } })) }
        let code = 'OK'
        try { await qa.p03(faulty).dispatch(command, await e.context()) } catch (error) { code = error.code }
        const now = { context: await e.context(), backup: await e.exportBackup() }
        faults.push({ n, kind, fired, code, unchanged: now.backup === before.backup && JSON.stringify(now.context) === JSON.stringify(before.context) })
      }
      const committed = await e.dispatch(command, await e.context())
      const revision = (await e.context()).revision
      const retry = await e.dispatch(command, await e.context())
      const retried = retry.retry === true && (await e.context()).revision === revision
      // Two connections, same file (same source keys), different command ids, same confirmed context: exactly one wins.
      const other = qa.p03(await qa.openPhase03IndexedDB({ name: 'p03-c3-faults' }, qa.PHASE03))
      const ctx = await e.context()
      const race = await Promise.allSettled([e.dispatch(batch('race-a', 5000, 1000), ctx), other.dispatch(batch('race-b', 5000, 1000), ctx)])
      const raceOutcome = race.map(s => s.status === 'fulfilled' ? 'OK' : s.reason.code).sort().join('+')
      // Undo of 1.000 rows: reversal entries in one command, figures back, replay verified.
      const beforeUndo = await e.query()
      const u0 = performance.now()
      await e.dispatch(qa.command('undo-1', 'import.undo', { batchId: 'imp-1', reason: 'File sbagliato' }), await e.context())
      const undoMs = performance.now() - u0
      const afterUndo = await e.query()
      const verified = await qa.p03(await qa.openPhase03IndexedDB({ name: 'p03-c3-faults' }, qa.PHASE03)).verify()
      return { total, commitMs, undoMs, faults, created: committed.created, retry: retried,
        raceOutcome, undone: BigInt(beforeUndo.totals.expenses) - BigInt(afterUndo.totals.expenses), events: verified.events }
    })
    assert.ok(result.total > 3000, 'one import writes every row in the same transaction: ' + result.total)
    for (const f of result.faults) {
      assert.ok(f.fired, JSON.stringify(f))
      assert.ok(f.unchanged, 'partial state after ' + JSON.stringify(f))
      assert.equal(f.code, f.kind === 'QuotaExceededError' ? 'QUOTA' : 'ABORTED', JSON.stringify(f))
    }
    assert.equal(result.created, 1000)
    assert.equal(result.retry, true, 'lost outcome: stored receipt, no second write')
    assert.equal(result.raceOutcome, 'OK+STALE_CONTEXT')
    assert.equal(result.undone, BigInt(Array.from({ length: 1000 }, (_, i) => 100 + (i % 900)).reduce((s, x) => s + x, 0)))
    console.log(JSON.stringify({ c3: { writes: result.total, commitMs: Math.round(result.commitMs), undoMs: Math.round(result.undoMs), events: result.events } }))
  } finally { await context.close() }
})

test('P03-N5: D76/D77 su IndexedDB nativo — copertura e associazione parziale durevoli, concorrenza tra connessioni, backup e restore', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async () => {
      const { qa } = window
      const name = 'p03-fg-native'
      await qa.drop(name)
      const port = await qa.openPhase03IndexedDB({ name }, qa.PHASE03)
      const e = qa.p03(port); await qa.seed(e); await qa.categories(e)
      const rec = key => qa.command('rec-' + key, 'meta.put', { kind: 'recurrence', key, expectedVersion: 0, value: { label: key, kind: 'bill', minor: '8000', estimate: true,
        schedule: { anchor: qa.date, frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'home', until: null, state: 'active', endedOn: null } })
      const link = (id, key, eventId, extra = {}) => qa.command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: key, due: qa.date, decision: 'link', eventId, ...extra })
      for (const k of ['a', 'b']) await qa.send(e, rec(k))
      await qa.send(e, qa.command('pay', 'money.record', { movement: { type: 'expense', date: qa.date, minor: '3000', accountId: 'bank', categoryId: 'home', reason: 'Bolletta' } }))
      await qa.send(e, qa.command('cov', 'meta.put', { kind: 'coverage', key: 'book', expectedVersion: 0, value: { since: '2026-01-01', until: null, gaps: [] } }))
      // Without an explicit choice a different amount is refused; nothing written.
      const before = await e.exportBackup()
      let refused
      try { await qa.send(e, link('l0', 'a', 'pay')) } catch (error) { refused = error.code }
      const unchanged = await e.exportBackup() === before
      // Two real connections link the same movement to two dues at the same context: exactly one wins.
      const other = qa.p03(await qa.openPhase03IndexedDB({ name }, qa.PHASE03))
      const ctx = await e.context()
      const race = await Promise.allSettled([e.dispatch(link('la', 'a', 'pay', { difference: 'partial' }), ctx), other.dispatch(link('lb', 'b', 'pay', { difference: 'partial' }), ctx)])
      const raceOutcome = race.map(s => s.status === 'fulfilled' ? 'OK' : s.reason.code).sort().join('+')
      // Reopened storage: the partial association and the coverage declaration are durable.
      port.close()
      const again = await qa.openPhase03IndexedDB({ name }, qa.PHASE03)
      const a = await qa.claim(again, 'occurrence', 'a:' + qa.date), b = await qa.claim(again, 'occurrence', 'b:' + qa.date)
      const won = a ?? b
      const cov = await again.transaction(['control', 'records'], 'readonly', async tx => (await tx.get('records', [(await tx.get('control', 'active')).activeBookId, 'coverage:book']))?.value)
      // Backup and restore into a new book: the same claims and records.
      const e2 = qa.p03(again)
      const raw = await e2.exportBackup()
      const expected = await e2.context()
      const p = await e2.previewRestore(raw)
      const staged = await e2.stageRestore({ raw, bookId: 'fg-restored', expected: p.expected, confirmation: p.confirmation })
      await e2.activate('fg-restored', p.expected, staged.checksum)
      const restoredSame = await e2.exportBackup() === raw && (await e2.context()).activeBookId === 'fg-restored'
      const after = await qa.claim(again, 'occurrence', (a ? 'a:' : 'b:') + qa.date)
      await e2.verify()
      return { refused, unchanged, raceOutcome, state: won.state, minor: won.minor, expected: won.expected, difference: won.difference, contract: won.contract, onlyOne: !(a && b),
        coverage: cov, restoredSame, afterRestore: after?.state, expectedVersion: expected.revision >= 0 }
    })
    assert.deepEqual(result, { refused: 'OCCURRENCE_AMOUNT_DIFFERS', unchanged: true, raceOutcome: result.raceOutcome, state: 'partial', minor: '3000', expected: '8000', difference: 'partial',
      contract: 'd77', onlyOne: true, coverage: { since: '2026-01-01', until: null, gaps: [] }, restoredSame: true, afterRestore: 'partial', expectedVersion: true })
    assert.ok(['OCCURRENCE_ALREADY_DECIDED+OK', 'OK+STALE_CONTEXT'].includes(result.raceOutcome), result.raceOutcome)
  } finally { await context.close() }
})

test('P03-N6: D83 su IndexedDB nativo — un libro QA con la regola D77 precedente non entra: nessuna copia preparata, libro attivo invariato', async () => {
  const raw = readFileSync(new URL('../fixtures/d83-gross-rule-85927fd.json', import.meta.url), 'utf8')
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async raw => {
      const { qa } = window
      const name = 'p03-d83-native'
      await qa.drop(name)
      const port = await qa.openPhase03IndexedDB({ name }, qa.PHASE03)
      const e = qa.p03(port); await qa.seed(e)
      const before = await e.exportBackup(), ctx = await e.context()
      const codes = []
      try { await e.previewRestore(raw) } catch (error) { codes.push(error.code) }
      try { await e.stageRestore({ raw, bookId: 'forced', expected: ctx, confirmation: '0'.repeat(64) }) } catch (error) { codes.push(error.code) }
      port.close()
      const again = qa.p03(await qa.openPhase03IndexedDB({ name }, qa.PHASE03))
      return { codes, unchanged: await again.exportBackup() === before, books: (await again.catalog()).books.map(b => b.status) }
    }, raw)
    assert.deepEqual(result, { codes: ['BOOK_CONTRACT_INCOMPATIBLE', 'BOOK_CONTRACT_INCOMPATIBLE'], unchanged: true, books: ['active'] })
  } finally { await context.close() }
})

// Structural Hardening § 3 (D68 on dues) and § 4 (D83) with two real IndexedDB connections on the same database.
test('P03-N7: due connessioni — condizioni mostrate superate da uno storno dell’altra connessione, conferme concorrenti sulla stessa scadenza', async () => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async () => {
      const { qa } = window
      const name = 'p03-sh-native'
      await qa.drop(name)
      const a = await qa.openPhase03IndexedDB({ name }, qa.PHASE03), b = await qa.openPhase03IndexedDB({ name }, qa.PHASE03)
      const ea = qa.p03(a), eb = qa.p03(b)
      await qa.seed(ea); await qa.categories(ea)
      await qa.send(ea, qa.command('rec', 'meta.put', { kind: 'recurrence', key: 'gym', expectedVersion: 0, value: { label: 'gym', kind: 'subscription', minor: '4000', estimate: false,
        schedule: { anchor: qa.date, frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'home', until: null, state: 'active', endedOn: null } }))
      const pay = (id, minor, extra = {}) => qa.command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: 'gym', due: qa.date, decision: 'confirm', ...extra,
        movement: { type: 'expense', date: qa.date, minor, accountId: 'bank', categoryId: 'home', reason: 'Palestra' } })
      await qa.send(ea, pay('p1', '1000', { difference: 'partial' }))
      const book = (await ea.context()).activeBookId
      // Connection A shows the due (3000 still owed); connection B reverses the partial payment meanwhile.
      const shown = await qa.conditionsFor(a, book, 'gym', qa.date)
      await qa.send(eb, qa.command('r1', 'money.reverse', { originalId: 'p1', date: qa.date, reason: 'Storno' }))
      const before = await ea.exportBackup()
      let stale
      try { await qa.send(ea, pay('p2', '3000', { confirmed: shown })) } catch (error) { stale = error.code }
      const unchanged = await ea.exportBackup() === before
      // Both connections confirm the full amount on the same conditions and context: exactly one payment is recorded.
      const now = await qa.conditionsFor(b, book, 'gym', qa.date)
      const ctx = await ea.context()
      const race = await Promise.allSettled([ea.dispatch(pay('pa', '4000', { confirmed: now }), ctx), eb.dispatch(pay('pb', '4000', { confirmed: now }), ctx)])
      const outcome = race.map(s => s.status === 'fulfilled' ? 'OK' : s.reason.code).sort().join('+')
      const c = await qa.claim(a, 'occurrence', 'gym:' + qa.date)
      const radar = await qa.readRadar(b, book)
      await ea.verify()
      return { shown, stale, unchanged, outcome, state: c.state, minor: c.minor, payments: c.payments.length, integrity: radar.decisions.gym[qa.date].integrity.residue.toString() }
    })
    assert.deepEqual({ ...result, outcome: undefined }, { shown: { obligation: '4000', covered: '1000', version: 1 }, stale: 'OCCURRENCE_CONDITIONS_CHANGED', unchanged: true,
      outcome: undefined, state: 'confirmed', minor: '4000', payments: 1, integrity: '0' })
    assert.ok(['OCCURRENCE_ALREADY_DECIDED+OK', 'OK+STALE_CONTEXT', 'OCCURRENCE_CONDITIONS_CHANGED+OK'].includes(result.outcome), result.outcome)
  } finally { await context.close() }
})

test('P03-N8: D83 con due connessioni — libro incompatibile della build precedente protetto da guardie concorrenti; nessuna scrittura dopo, recupero esplicito', async () => {
  const dump = JSON.parse(readFileSync(new URL('../fixtures/prev-27be097-out-of-order.json', import.meta.url)))
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async dump => {
      const { qa } = window
      const name = 'p03-d83-guard-native'
      await qa.drop(name)
      const a = await qa.openPhase03IndexedDB({ name }, qa.PHASE03)
      await a.transaction(Object.keys(dump.rows), 'readwrite', async tx => { for (const [s, rows] of Object.entries(dump.rows)) for (const r of rows) await tx.put(s, r) })
      const b = await qa.openPhase03IndexedDB({ name }, qa.PHASE03)
      const clock = () => ({ today: dump.today, timestamp: dump.today + 'T11:00:00.000Z' })
      const ra = qa.createEngine(a, { accountsEnabled: true, clock, phase03: qa.PHASE03 }), rb = qa.createEngine(b, { accountsEnabled: true, clock, phase03: qa.PHASE03 })
      const journal = async () => (await a.transaction(['journal'], 'readonly', tx => tx.list('journal', []))).length
      const events = await journal()
      // Two tabs of this build open together: both guard before writing; the book is protected once.
      const guards = await Promise.all([qa.guardBook(ra, a), qa.guardBook(rb, b)])
      const writes = []
      for (const [engine, id] of [[ra, 'wa'], [rb, 'wb']]) {
        try { await qa.send(engine, qa.command(id, 'money.record', { movement: { type: 'expense', date: dump.today, minor: '100', accountId: 'bank', categoryId: 'subs', reason: 'x' } })); writes.push('OK') }
        catch (error) { writes.push(error.code) }
      }
      const protections = (await a.transaction(['claims'], 'readonly', tx => tx.list('claims', []))).filter(c => c.type === 'command' && c.key === 'd83-protect').length
      const sameEvents = await journal() === events
      // Recovery from connection B: a new book; the protected one stays, retained.
      const expected = await rb.context()
      const oldBook = expected.activeBookId
      const fresh = await rb.stageEmpty('book-new', 'Europe/Rome', expected)
      await rb.activate(fresh.bookId, expected, fresh.checksum)
      const retained = (await a.transaction(['books'], 'readonly', tx => tx.get('books', oldBook))).status
      const afterRecovery = (await qa.guardBook(ra, a)).state
      return { guards: guards.map(g => g.state), writes, protections, sameEvents, retained, afterRecovery }
    }, dump)
    assert.deepEqual(result, { guards: ['protected', 'protected'], writes: ['BOOK_PROTECTED', 'BOOK_PROTECTED'], protections: 1, sameEvents: true, retained: 'retained', afterRecovery: 'compatible' })
  } finally { await context.close() }
})

// FC-04 (D83 across builds) — the database barrier. A connection of the protocol of earlier builds (IndexedDB version 3,
// as 85927fd, 27be097 and 0c44ada open it) on the same database as this build (version 4). The real earlier builds are
// exercised by scripts/probes/fc/d83-cross-build.mjs; here the protocol, with the books those builds wrote (fixtures).
test('P03-N9: FC-04 barriera D83 tra build — upgrade bloccato non concluso, connessione precedente chiusa e mai riaperta, nessuna scrittura prima della verifica', { timeout: 120000 }, async () => {
  const fixtures = Object.fromEntries(['prev-27be097-out-of-order', 'prev-85927fd-reversed-partial', 'prev-27be097-compatible']
    .map(name => [name, JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url)))]))
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await open(page)
    const result = await page.evaluate(async fixtures => {
      const { qa } = window
      const [{ STORES }, { ACCOUNT_STORES }, { P03_STORES }] = await Promise.all([import('../engine/persistence/schema.js'),
        import('../engine/accounts/schema.js'), import('../engine/phase03/schema.js')])
      const all = { ...STORES, ...ACCOUNT_STORES, ...P03_STORES }
      const req = r => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
      // The earlier protocol: version 3, same stores; `polite` closes on versionchange as the earlier adapter does.
      const openOld = (name, polite) => new Promise((resolve, reject) => {
        const r = indexedDB.open(name, 3)
        r.onupgradeneeded = () => { for (const [s, { key, indexes = [] }] of Object.entries(all)) { const o = r.result.createObjectStore(s, { keyPath: key }); for (const [i, p, u] of indexes) o.createIndex(i, p, { unique: u }) } }
        r.onsuccess = () => { if (polite) r.result.onversionchange = () => r.result.close(); resolve(r.result) }
        r.onerror = () => reject(r.error)
      })
      const load = (db, dump) => new Promise((resolve, reject) => {
        const tx = db.transaction(Object.keys(dump.rows), 'readwrite')
        for (const [s, rows] of Object.entries(dump.rows)) for (const row of rows) tx.objectStore(s).put(row)
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error)
      })
      const oldWrite = async db => { try { const tx = db.transaction(['retired'], 'readwrite'); tx.objectStore('retired').put({ id: 'old-write' }); await new Promise((res, rej) => { tx.oncomplete = res; tx.onabort = tx.onerror = () => rej(tx.error) }); return 'OK' } catch (error) { return error.name } }
      const code = async f => { try { await f(); return 'OK' } catch (error) { return error instanceof DOMException ? error.name : error.code ?? error.name } }
      const engineOf = (port, dump) => qa.createEngine(port, { accountsEnabled: true, phase03: qa.PHASE03, clock: () => ({ today: dump.today, timestamp: dump.today + 'T11:00:00.000Z' }) })
      const income = id => qa.command(id, 'money.record', { movement: { type: 'income', date: '2026-07-10', minor: '100', accountId: 'bank', categoryId: 'income', reason: 'Synthetic' } })
      const journal = port => port.transaction(['journal'], 'readonly', tx => tx.list('journal', [])).then(rows => rows.length)
      const out = {}
      for (const [name, dump] of Object.entries(fixtures)) {
        await qa.drop(name)
        // A tab of the earlier build that keeps its connection and never answers versionchange.
        const stubborn = await openOld(name, false)
        await load(stubborn, dump)
        const blocked = []
        let opened = false
        const opening = qa.openPhase03IndexedDB({ name, onBlocked: info => blocked.push(info.version) }, qa.PHASE03).then(port => { opened = true; return port })
        await new Promise(resolve => setTimeout(resolve, 400))
        const pendingWhileBlocked = !opened
        const writeWhileBlocked = await oldWrite(stubborn) // before the upgrade: it is part of what is verified next
        stubborn.close()
        const port = await opening
        // Another tab of the earlier build, opened before and polite: closed by the barrier, never reopened.
        const unverified = (await port.transaction(['control'], 'readonly', tx => tx.get('control', 'active'))).unverified
        const reopenOld = await code(() => openOld(name, true))
        const raw = engineOf(port, dump)
        const events = await journal(port)
        const beforeGuard = await code(() => qa.send(raw, income('before-guard')))
        const guard = await qa.guardBook(raw, port)
        const afterGuardMark = (await raw.context()).unverified ?? []
        const afterGuard = await code(() => qa.send(raw, income('after-guard')))
        const written = await journal(port) - events
        // Explicit way out: a new book; the previous one stays, retained, untouched.
        let reset = null
        if (guard.state === 'protected') {
          const expected = await raw.context()
          const fresh = await raw.stageEmpty('fc04-new', 'Europe/Rome', expected)
          await raw.activate(fresh.bookId, expected, fresh.checksum)
          reset = { retained: (await raw.catalog()).books.find(b => b.id === expected.activeBookId)?.status, write: await code(() => qa.send(raw, qa.command('fc04-acct', 'account', { account: { id: 'food', class: 'expense', label: 'food', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))) }
        }
        port.close()
        out[name] = { blocked, pendingWhileBlocked, writeWhileBlocked, unverified, reopenOld, beforeGuard, guard: guard.state, afterGuardMark, afterGuard, written, reset }
      }
      // A polite earlier tab open during the upgrade: closed by versionchange; its next write fails, nothing reaches the book.
      const name = 'fc04-polite'
      await qa.drop(name)
      const polite = await openOld(name, true)
      await load(polite, fixtures['prev-27be097-out-of-order'])
      const port = await qa.openPhase03IndexedDB({ name }, qa.PHASE03)
      const politeAfter = await oldWrite(polite)
      const retiredRows = await port.transaction(['retired'], 'readonly', tx => tx.list('retired'))
      port.close()
      out.polite = { politeAfter, oldRows: retiredRows.filter(r => r.id === 'old-write').length }
      return out
    }, fixtures)
    for (const name of ['prev-27be097-out-of-order', 'prev-85927fd-reversed-partial']) {
      const r = result[name]
      assert.deepEqual(r.blocked, [4], name)
      assert.equal(r.pendingWhileBlocked, true, name + ': a blocked upgrade is not reported as done')
      assert.equal(r.writeWhileBlocked, 'OK')
      assert.equal(r.unverified.length, 1)
      assert.equal(r.reopenOld, 'VersionError', name + ': the earlier protocol never reopens it')
      assert.equal(r.beforeGuard, 'BOOK_UNVERIFIED', name + ': no write before the first verification, this build included')
      assert.equal(r.guard, 'protected')
      assert.deepEqual(r.afterGuardMark, [])
      assert.equal(r.afterGuard, 'BOOK_PROTECTED')
      assert.equal(r.written, 0, 'no movement: the protection is an audit command, not a journal event')
      assert.equal(r.reset.retained, 'retained')
      assert.equal(r.reset.write, 'OK')
    }
    const ok = result['prev-27be097-compatible']
    assert.deepEqual({ ...ok, blocked: ok.blocked.length }, { blocked: 1, pendingWhileBlocked: true, writeWhileBlocked: 'OK', unverified: ok.unverified, reopenOld: 'VersionError',
      beforeGuard: ok.unverified?.length ? 'BOOK_UNVERIFIED' : 'OK', guard: 'compatible', afterGuardMark: [], afterGuard: 'OK', written: ok.unverified?.length ? 1 : 2, reset: null })
    assert.deepEqual(result.polite, { politeAfter: 'InvalidStateError', oldRows: 0 })
  } finally { await context.close() }
})
