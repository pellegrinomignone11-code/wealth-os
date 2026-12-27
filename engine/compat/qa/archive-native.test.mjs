// Phase 07 M1–M2 on native IndexedDB (Chromium). Synthetic data only. Chromium is not Safari/iPhone: physical
// certification (interruption, quota, WebKit durability) stays NOT RUN until M7.
//   N1 · strict durability requested on EVERY write transaction of a full engine workflow, observed as reported by the
//        browser; data intact after reopening.
//   N2 · the full Phase 03–06 demo book (corpus) restored from Ledger Archive 2 into IndexedDB: identical re-export,
//        same book as the envelope path, a refused archive writes nothing.
//   N3 · V1-01/V1-02: a diverging claim gives a diagnostic copy only, without a write; the mark of a book valid under its
//        frozen rules only is durable across a reopening, and D83 protects it; the previous build refuses Archive 2.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { serveQA } from '../../qa/server.mjs'

const corpus = name => readFileSync(new URL('../corpus/p07/' + name, import.meta.url), 'utf8')
let site, browser
before(async () => { site = await serveQA(); browser = await chromium.launch() })
after(async () => { await browser?.close(); await site?.close() })

async function inPage(fn, arg) {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(site.url)
    await page.getByText('Motore QA pronto', { exact: false }).waitFor()
    return await page.evaluate(fn, arg)
  } finally { await context.close() }
}

test('P07-N1: strict durability on every write transaction (dispatch, restore, activate, purge), observed, durable', async () => {
  const result = await inPage(async () => {
    // Every IDBDatabase.transaction call of the page is recorded with its mode and options.
    const calls = []
    const original = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (stores, mode, options) {
      const tx = original.call(this, stores, mode, options)
      calls.push({ mode: mode ?? 'readonly', requested: options?.durability ?? null, observed: tx.durability ?? null })
      return tx
    }
    const qa = { ...await import('../engine/accounts/fixtures.js'), ...await import('../engine/application/engine.js'),
      ...await import('../engine/persistence/indexed-db.js'), ...await import('../engine/phase06/index.js') }
    await import('../engine/compat/rules-p06.js')
    const make = port => qa.createEngine(port, { accountsEnabled: true, clock: qa.clock, phase03: qa.PHASE06 })
    const name = 'p07-durability-' + Date.now()
    const port = await qa.openPhase03IndexedDB({ name }, qa.PHASE06)
    const e = make(port)
    await qa.seed(e, 'p07-book', '500000')
    const ctx = await e.context()
    await e.dispatch({ ...qa.movement('m1', 'expense', { accountId: 'bank', categoryId: 'expense', minor: '1250' }), scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx)
    const raw = await e.exportArchive()
    const pr = await e.previewRestore(raw)
    const staged = await e.stageRestore({ raw, bookId: 'p07-restored', expected: pr.expected, confirmation: pr.confirmation })
    await e.activate('p07-restored', pr.expected, staged.checksum)
    const diagnostics = await port.diagnostics()
    port.close()
    const again = await qa.openPhase03IndexedDB({ name }, qa.PHASE06)
    const e2 = make(again)
    const reopened = await e2.exportArchive() === raw
    const verified = await e2.verify()
    const c2 = await e2.context()
    await e2.beginPurge(c2, 'PURGE', 'purge-1')
    const purged = (await e2.context()).activeBookId === null
    again.close()
    IDBDatabase.prototype.transaction = original
    const writes = calls.filter(c => c.mode === 'readwrite')
    return { writes: writes.length, requested: [...new Set(writes.map(c => c.requested))], observed: [...new Set(writes.map(c => c.observed))],
      readonlyRequested: [...new Set(calls.filter(c => c.mode === 'readonly').map(c => c.requested))], diagnostics: diagnostics.durability,
      reopened, events: verified.events, purged }
  })
  assert.ok(result.writes >= 8, 'a full workflow: ' + result.writes + ' write transactions')
  assert.deepEqual(result.requested, ['strict'], 'every write transaction asks for strict')
  assert.deepEqual(result.observed, ['strict'], 'Chromium reports strict on every write transaction')
  assert.deepEqual(result.readonlyRequested, [null])
  assert.deepEqual(result.diagnostics, { requested: 'strict', observed: 'strict' })
  assert.equal(result.reopened, true, 'the book read after closing and reopening the database is the archived one')
  assert.ok(result.events >= 2)
  assert.equal(result.purged, true)
})

test('P07-N2: the Phase 03–06 demo book through Ledger Archive 2 on IndexedDB — identical, same as the envelope path; refusals write nothing', async () => {
  const result = await inPage(async ({ archive, envelope, refused }) => {
    const qa = { ...await import('../engine/application/engine.js'), ...await import('../engine/persistence/indexed-db.js'), ...await import('../engine/phase06/index.js') }
    await import('../engine/compat/rules-p06.js')
    const clock = () => ({ today: '2026-12-24', timestamp: '2026-12-24T10:00:00.000Z' })
    const make = port => qa.createEngine(port, { accountsEnabled: true, clock, phase03: qa.PHASE06 })
    const restore = async (e, raw, bookId) => {
      const p = await e.previewRestore(raw)
      const s = await e.stageRestore({ bookId, raw, expected: p.expected, confirmation: p.confirmation })
      await e.activate(bookId, p.expected, s.checksum)
      return p
    }
    const a = make(await qa.openPhase03IndexedDB({ name: 'p07-a-' + Date.now() }, qa.PHASE06))
    const b = make(await qa.openPhase03IndexedDB({ name: 'p07-b-' + Date.now() }, qa.PHASE06))
    const t0 = performance.now()
    const pa = await restore(a, archive, 'demo')
    const restoreMs = Math.round(performance.now() - t0)
    const pb = await restore(b, envelope, 'demo')
    const same = JSON.stringify([pa.totals, pa.counts, await a.accountsView(), (await a.query()).totals]) ===
      JSON.stringify([pb.totals, pb.counts, await b.accountsView(), (await b.query()).totals])
    const before = await a.exportArchive()
    let code = null
    try { await a.previewRestore(refused) } catch (error) { code = error.code }
    const unchanged = await a.exportArchive() === before && (await a.catalog()).books.length === 1
    return { identical: before === archive, envelope: await a.exportBackup() === envelope, same, code, unchanged, restoreMs }
  }, { archive: corpus('demo-phase06.archive.json'), envelope: corpus('demo-phase06.envelope.json'), refused: corpus('refused-book_contract_incompatible.archive.json') })
  assert.equal(result.identical, true)
  assert.equal(result.envelope, true)
  assert.equal(result.same, true)
  assert.equal(result.code, 'BOOK_CONTRACT_INCOMPATIBLE')
  assert.equal(result.unchanged, true)
  console.log('# P07-N2 restore of the demo book (298 events) from Archive 2 on Chromium IndexedDB: ' + result.restoreMs + ' ms')
})

test('P07-N3: V1-01 and V1-02 on IndexedDB — diagnostic copy without writes, durable barrier, D83, refusal by the previous build', async () => {
  const result = await inPage(async ({ archive }) => {
    const qa = { ...await import('../engine/application/engine.js'), ...await import('../engine/persistence/indexed-db.js'), ...await import('../engine/phase06/index.js') }
    await import('../engine/compat/rules-p06.js')
    const clock = () => ({ today: '2026-12-24', timestamp: '2026-12-24T10:00:00.000Z' })
    // A later planner: the dividend rule of the demo book is stricter (the frozen rules are untouched).
    const later = { ...qa.PHASE06, planner: async (meta, command, ...rest) => {
      const change = await qa.PHASE06.planner(meta, command, ...rest)
      if (change.events.some(e => e.kind === 'dividend')) throw Object.assign(new Error('INVALID_DIVIDEND'), { code: 'INVALID_DIVIDEND' })
      return change
    } }
    const make = (port, phase03 = qa.PHASE06) => qa.createEngine(port, { accountsEnabled: true, clock, phase03 })
    const code = async f => { try { await f(); return 'OK' } catch (error) { return error.code ?? error.message } }
    const restore = async (e, raw, bookId) => {
      const p = await e.previewRestore(raw)
      const s = await e.stageRestore({ bookId, raw, expected: p.expected, confirmation: p.confirmation })
      await e.activate(bookId, p.expected, s.checksum)
      return p
    }
    const out = {}
    // V1-01
    const portA = await qa.openPhase03IndexedDB({ name: 'p07-n3-a-' + Date.now() }, qa.PHASE06)
    const a = make(portA)
    await restore(a, archive, 'demo')
    await portA.transaction(['claims'], 'readwrite', async tx => {
      const row = (await tx.list('claims', ['demo'])).find(c => c.type === 'occurrence')
      await tx.put('claims', { ...row, value: { ...row.value, minor: '1' } })
    })
    const modes = []
    const original = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (stores, mode, options) { modes.push(mode ?? 'readonly'); return original.call(this, stores, mode, options) }
    const copy = await a.prepareBackup()
    out.exported = await code(() => a.exportArchive())
    IDBDatabase.prototype.transaction = original
    out.copy = [copy.kind, copy.reason]
    out.modes = [...new Set(modes)]
    // V1-02
    const name = 'p07-n3-b-' + Date.now()
    const portB = await qa.openPhase03IndexedDB({ name }, later)
    const b = make(portB, later)
    out.refused = await code(() => b.previewRestore(copy.raw))
    out.booksAfterRefusal = (await b.catalog()).books.length
    out.rules = (await restore(b, archive, 'old')).rules
    portB.close()
    const again = await qa.openPhase03IndexedDB({ name }, later)
    const e = make(again, later)
    const ctx = await e.context()
    out.mark = ctx.unverified
    const write = c => ({ id: 'w', action: 'plan.budget', month: '2027-01', expectedVersion: 0, value: { total: '1000', lines: [], origin: 'manual' }, scope: { activeBookId: c.activeBookId, generation: c.generation } })
    out.write = await code(() => e.dispatch(write(ctx), ctx))
    out.identical = await e.exportArchive() === archive
    out.guard = (await later.guard(e, again)).state
    const after = await e.context()
    out.writeAfter = await code(() => e.dispatch(write(after), after))
    out.backup = await e.prepareBackup().then(c => [c.kind, c.rules])
    // The previous build (frozen r83571c1) reads restore files with decodeBackup, its first step: explicit refusal.
    const old = await import('../engine/compat/frozen/r83571c1/engine/application/snapshot.js')
    const { PHASE06: OLD } = await import('../engine/compat/frozen/r83571c1/engine/phase06/index.js')
    out.previous = await code(() => old.decodeBackup(archive, undefined, OLD))
    return out
  }, { archive: corpus('demo-phase06.archive.json') })
  assert.deepEqual(result, { exported: 'BACKUP_NOT_RECOVERABLE', copy: ['diagnostic', 'ARCHIVE_PARITY_MISMATCH'], modes: ['readonly'],
    refused: 'ARCHIVE_PARITY_MISMATCH', booksAfterRefusal: 0, rules: 'historical', mark: ['old'], write: 'BOOK_UNVERIFIED', identical: true,
    guard: 'protected', writeAfter: 'BOOK_PROTECTED', backup: ['backup', 'historical'], previous: 'INVALID_RECORD' })
})
