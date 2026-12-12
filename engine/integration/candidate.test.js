// CANDIDATE scope (Codex review of 45933f5): one path through the modules actually integrated in this branch.
// native Ledger Archive restore (#9) → hold, capture and liquidity (#10) → classification with interruption and retry
// (#11) → Signature data layer and views (#6). The gate fails if a candidate module is missing or not the pinned one.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { clock, command, instrument, seed, send } from '../accounts/fixtures.js'
import { MODULES, hashOf, readPinned } from './candidate-manifest.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const TODAY = '2026-06-02' // fixture clock day

test('CAND00 gate: every candidate module exists and is the pinned one', () => {
  const pinned = readPinned()
  for (const [name, path] of Object.entries(MODULES)) {
    assert.ok(existsSync(root + path), `${name}: ${path} is missing from the candidate`)
    assert.equal(hashOf(path), pinned[path], `${name}: ${path} differs from candidate-manifest.json`)
  }
})

test('CAND01 archive restore → hold and liquidity → reconciliation retry, on the integrated modules', async () => {
  const { exportArchive, previewArchive, stageArchive } = await import('../compat/ledger-archive.js')
  const { holdEvidence, liquidityBreakdown, probableDuplicates } = await import('../experimental/card-matching.js')
  const { classifyUnexplained, ensureSuspense, explainDifference, resolveDifference, suspenseDifferences } = await import('../experimental/reconciliation2.js')

  // Source device: bank 100 €, a debit card, a 20 € fuel hold, the 20 € charge recorded without link, an unexplained difference.
  const portA = memoryStore()
  const a = createEngine(portA, { accountsEnabled: true, clock })
  await seed(a)
  await send(a, command('terms', 'account.terms', { accountId: 'bank', terms: { access: 'available', overdraftMinor: '0' } }))
  await send(a, command('c-debit', 'card.contract', { contract: { id: 'debit', label: 'Debito', type: 'debit', funding: 'bank', liability: null, limitMinor: null }, openingMinor: '0' }))
  await send(a, command('add', 'card.add', { instrument: instrument('debit-a', 'debit') }))
  await send(a, command('fuel', 'hold.create', { cardId: 'debit-a', minor: '2000', expiresAt: '2026-06-09T10:00:00.000Z' }))
  await send(a, command('paid', 'money.record', { movement: { type: 'expense', date: TODAY, cardId: 'debit-a', categoryId: 'expense', minor: '2000' } }))
  await ensureSuspense(a)
  const ctxA = { engine: a, port: portA }
  const shown = await explainDifference(ctxA, { accountId: 'bank', date: TODAY, minor: '7000', source: 'Estratto', kind: 'statement-eod' })
  const open = await resolveDifference(ctxA, { key: 'diff', preview: shown, choice: 'unexplained' })

  // #9: native archive (no V4.2 provenance), previewed, staged and activated on a new device.
  const book = (await a.context()).activeBookId
  const raw = await exportArchive(portA, { bookId: book })
  const portB = memoryStore()
  const b = createEngine(portB, { accountsEnabled: true, clock })
  const expected = await b.context()
  const { confirmation } = await previewArchive(portB, raw, expected)
  const staged = await stageArchive(portB, { bookId: 'restored', raw, expected, confirmation, legacyReader: () => [] })
  await b.activate('restored', expected, staged.checksum)
  assert.deepEqual((await b.query()).totals, (await a.query()).totals, 'same totals after restore')

  // #10 on the restored book: evidence from the restored audit, unique pairing, estimate apart from the confirmed figure.
  const evidence = await holdEvidence(portB, await b.accountsView())
  const flagged = probableDuplicates(evidence, [{ id: 'paid', cardId: 'debit-a', minor: '2000', date: TODAY, holdId: null, sequence: evidence.sequenceOf('paid') }], '2026-06-02T10:00:00.000Z')
  assert.deepEqual(flagged.map(f => [f.holdId, f.ambiguous]), [['fuel', false]])
  const liquidity = liquidityBreakdown(evidence, flagged)
  assert.equal(BigInt(liquidity.availableEstimated) - BigInt(liquidity.availablePrudential), 2000n)

  // #11 on the restored book: interrupted after the first write, the identical call resumes; another payload is refused.
  const ctxB = { engine: b, port: portB }
  assert.deepEqual((await suspenseDifferences(ctxB)).map(d => d.reconciliationId), [open.reconciliationId])
  const args = { key: 'classify', reconciliationId: open.reconciliationId, choice: 'missing-expense', date: TODAY, categoryId: 'expense' }
  // D36: the plan is one transaction; a failure inside it (second journal row of the committing transaction, after
  // the rolled-back preview) leaves no partial state.
  const before = await b.exportBackup()
  let transactions = 0
  const faultyPort = { ...portB, transaction: (stores, mode, action) => {
    if (mode !== 'readwrite') return portB.transaction(stores, mode, action)
    const commit = ++transactions === 2
    let rows = 0
    return portB.transaction(stores, mode, tx => action({ ...tx, add: async (...x) => {
      if (commit && x[0] === 'journal' && ++rows === 2) throw Object.assign(new Error('INTERRUPTED'), { code: 'INTERRUPTED' })
      return tx.add(...x)
    } }))
  } }
  await assert.rejects(classifyUnexplained({ engine: createEngine(faultyPort, { accountsEnabled: true, clock }), port: faultyPort }, args), { code: 'INTERRUPTED' })
  assert.equal(await b.exportBackup(), before, 'nothing of the interrupted plan was written')
  const done = await classifyUnexplained(ctxB, args)
  assert.equal(done.decision, 'matched')
  await assert.rejects(classifyUnexplained(ctxB, { ...args, amount: '500' }), { code: 'RECONCILIATION_KEY_REUSED' }) // the difference is 10 €
  assert.deepEqual(await suspenseDifferences(ctxB), [])
  const t = (await b.query()).totals
  assert.equal(t.cash, (await a.query()).totals.cash, 'cash moved once: the balance was already aligned')
})

test('CAND02 Signature on the integrated modules (D35): durable commands, ledger-derived index, no confirmation on storage errors', async () => {
  globalThis.__QA_BUILD__ = true // QA variant: the synthetic demo book (the normal build starts empty)
  const data = await import('../../app/src/app/data.js')
  const { homeView } = await import('../../app/src/ui/home.js')
  const { quickView } = await import('../../app/src/ui/quick.js')
  // The engine port is injectable: memoryStore stands for IndexedDB here; the browser suite uses the real one.
  let failWrites = false
  const port = memoryStore()
  const failing = { ...port, transaction: (stores, mode, run) => failWrites && mode === 'readwrite'
    ? Promise.reject(Object.assign(new Error('QUOTA'), { code: 'QUOTA' })) : port.transaction(stores, mode, run) }
  await data.boot(() => {}, { open: async () => failing })
  const home = await data.homeData()
  assert.ok(home.prudent !== undefined && home.differences.length === 1)
  const html = homeView(home, { privacy: false, open: { prudent: true, tasks: true, why: true }, holdLabel: data.holdLabel })
  assert.match(html, /Disponibilità prudenziale/)
  assert.match(html, /Differenza da classificare/)
  const ctx = data.quickContext('income')
  const methods = { ids: ['bank', 'cash'], label: id => id, detail: () => '', icon: () => 'bank', categoryIds: ['salary', 'refund', 'sale', 'other-income'], categoryLabel: id => id }
  assert.match(quickView({ mode: 'income', suggestions: ctx.suggestions, last: ctx.last, merchant: '', categoryId: null, method: 'bank', text: '', minor: '0', date: ctx.t.date, picker: null }, { categories: ctx.categories, methods, today: ctx.t.date }), /Entrata/)

  const income = async () => (await data.homeData()).month.income
  const before = await income()
  const entry = { id: 'qe-node', merchant: 'Node', minor: '100', categoryId: 'refund', method: 'cash', date: ctx.t.date, kind: 'income', openedAt: 0 }
  const first = await data.recordMovement(entry)
  assert.equal(first.item.merchant, 'Node', 'the Quick Entry index is derived from the command log')
  await data.recordMovement(entry) // same id again: the stored result, not a second movement
  assert.equal(BigInt(await income()) - BigInt(before), 100n)
  assert.equal(data.store.index.filter(i => i.id === 'qe-node').length, 1)
  await data.undoExpense(first.item)
  assert.equal(await income(), before)
  assert.equal(data.store.index.find(i => i.id === 'qe-node').reversed, true)
  // A storage failure rejects before any confirmation and changes nothing.
  failWrites = true
  await assert.rejects(data.recordMovement({ ...entry, id: 'qe-node-2' }), { code: 'QUOTA' })
  failWrites = false
  assert.equal(await income(), before)
  assert.equal(data.store.index.some(i => i.id === 'qe-node-2'), false)
})
