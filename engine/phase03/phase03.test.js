// Phase 03 engine — C1, C2, D65, D70, D71, D72 and D66 compatibility on the integrated engine (Node, memoryStore).
// Synthetic data only. The native IndexedDB part (barrier, two connections, abort, quota) is in qa/native.test.mjs.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { canonical, sha256 } from '../application/canonical.js'
import { decodeBackup, encodeBackup } from '../application/snapshot.js'
import { memoryStore } from '../persistence/memory.js'
import { command, credit, instrument, seed, send } from '../accounts/fixtures.js'
import { allocateRefund, explicitRefund, text } from './allocation.js'
import { PHASE03 } from './index.js'

// A clock that can move: June 2026, then July (June can be closed), then August.
const day = today => ({ today, timestamp: today + 'T10:00:00.000Z' })
function engines(port = memoryStore({ extraStores: PHASE03.stores })) {
  const time = { now: day('2026-06-02') }
  const clock = () => time.now
  return { time, port, p03: createEngine(port, { accountsEnabled: true, clock, phase03: PHASE03 }),
    foundation: createEngine(port, { accountsEnabled: true, clock }) }
}
const expense = (id, minor, fields = {}) => command(id, 'money.record', { movement: { type: 'expense', date: '2026-06-01', minor,
  accountId: 'bank', ...fields } })
async function categories(e) {
  for (const id of ['food', 'home', 'fun']) await send(e, command('cat-' + id, 'account', {
    account: { id, class: 'expense', label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
}
async function book(port) {
  const x = engines(port)
  await seed(x.p03, 'p03-book', '100000') // bank 1.000,00 €
  await categories(x.p03)
  return x
}
const claim = async (port, type, key) => port.transaction(['control', 'claims'], 'readonly', async tx =>
  (await tx.get('claims', [(await tx.get('control', 'active')).activeBookId, type, key]))?.value)
const bookRow = async port => port.transaction(['control', 'books'], 'readonly', async tx => tx.get('books', (await tx.get('control', 'active')).activeBookId))
// What a preview shows for a refund (the app computes it with the same pure helpers).
async function refundPreview(port, originalId, amount, explicit) {
  const totals = await claim(port, 'refund-total', originalId) ?? {}
  const reclass = await claim(port, 'reclassification', originalId)
  const event = await port.transaction(['control', 'journal'], 'readonly', async tx =>
    tx.get('journal', [(await tx.get('control', 'active')).activeBookId, originalId], 'eventId'))
  const parts = reclass ? reclass.effective.map(p => ({ categoryId: p.categoryId, minor: BigInt(p.minor) }))
    : event.postings.filter(l => BigInt(l.minor) > 0n && l.accountId !== 'bank').map(l => ({ categoryId: l.accountId, minor: BigInt(l.minor) }))
  const list = parts.map(p => ({ categoryId: p.categoryId, minor: p.minor - BigInt(totals[p.categoryId] ?? '0') }))
  const alloc = (explicit ? explicitRefund(BigInt(amount), list, explicit) : allocateRefund(BigInt(amount), list)).filter(p => p.minor > 0n)
  return { version: reclass?.version ?? 0, residuals: text(list), parts: text(alloc) }
}
const refund = (id, originalId, minor, confirmed, allocation) => command(id, 'money.record', { movement: { type: 'refund',
  date: '2026-06-02', minor, reason: 'Reso', originalId, ...(allocation ? { allocation } : {}), confirmed } })

test('D66: un libro senza capacità Phase 03 resta byte per byte nel formato legacy', async () => {
  const a = await book()
  const b = engines()
  await seed(b.foundation, 'p03-book', '100000')
  await categories(b.foundation)
  for (const e of [a.p03, b.foundation]) {
    await send(e, expense('x1', '3000', { categoryId: 'food' }))
    await send(e, command('r1', 'money.reverse', { originalId: 'x1', date: '2026-06-02', reason: 'Errore' }))
  }
  const raw = await a.p03.exportBackup()
  assert.equal(raw, await b.foundation.exportBackup(), 'same bytes as the Foundation engine')
  assert.equal(JSON.parse(raw).backupVersion, 2)
  assert.equal((await bookRow(a.port)).datasetVersion, 2)
  assert.equal((await bookRow(a.port)).capabilities, undefined)
})

test('C1: metadati tipizzati e versionati, conflitti, alias, ritiro; promozione al dataset 3 nello stesso commit', async () => {
  const { p03, port } = await book()
  await send(p03, expense('x1', '3000', { categoryId: 'food', reason: 'ESSELUNGA 123' }))
  const merchant = { name: 'Esselunga', aliases: [{ pattern: 'ESSELUNGA', match: 'prefix', origin: 'user' }] }
  await send(p03, command('m1', 'meta.put', { kind: 'merchant', key: 'esselunga', expectedVersion: 0, value: merchant }))
  const row = await bookRow(port)
  assert.equal(row.datasetVersion, 3)
  assert.deepEqual(row.capabilities, ['c1-metadata'])
  await send(p03, command('m2', 'meta.put', { kind: 'movement', key: 'x1', expectedVersion: 0,
    value: { note: 'Spesa settimanale', tags: ['Casa', 'Cibo'], merchantId: 'esselunga' } }))
  await assert.rejects(send(p03, command('m3', 'meta.put', { kind: 'movement', key: 'x1', expectedVersion: 0,
    value: { note: '', tags: [], merchantId: null } })), { code: 'META_VERSION_CONFLICT' })
  await assert.rejects(send(p03, command('m4', 'meta.put', { kind: 'movement', key: 'x1', expectedVersion: 1,
    value: { note: '', tags: ['casa', 'Casa'], merchantId: null } })), { code: 'META_INVALID' }, 'duplicate tag (case)')
  await assert.rejects(send(p03, command('m5', 'meta.put', { kind: 'movement', key: 'nope', expectedVersion: 0,
    value: { note: '', tags: [], merchantId: null } })), { code: 'META_TARGET_NOT_FOUND' })
  await assert.rejects(send(p03, command('m6', 'meta.put', { kind: 'merchant', key: 'altro', expectedVersion: 0,
    value: { name: 'Altro', aliases: [{ pattern: 'ESSELUNGA', match: 'prefix', origin: 'learned' }] } })), { code: 'META_ALIAS_COLLISION' })
  await assert.rejects(send(p03, command('m7', 'meta.put', { kind: 'movement', key: 'x1', expectedVersion: 1,
    value: { note: 'IBAN ' + ['IT60', 'X054', '2811', '1010', '0000', '0123', '456'].join(''), tags: [], merchantId: null } // built at run time: no IBAN-shaped literal in the repository })), { code: 'SENSITIVE_TEXT' })
  await send(p03, command('m8', 'meta.retire', { kind: 'merchant', key: 'esselunga', expectedVersion: 1 }))
  await assert.rejects(send(p03, command('m9', 'meta.put', { kind: 'movement', key: 'x1', expectedVersion: 1,
    value: { note: '', tags: [], merchantId: 'esselunga' } })), { code: 'META_TARGET_NOT_FOUND' }, 'a retired merchant takes no new movement')
  const v = await p03.verify()
  assert.ok(v.events > 0, 'full verification replays the fold of the audit')
  const raw = await p03.exportBackup()
  assert.equal(JSON.parse(raw).backupVersion, 4)
  assert.deepEqual(JSON.parse(raw).payload.capabilities, ['c1-metadata'])
})

test('D66: busta 4 — lettori precedenti rifiutano, capacità dichiarate = dedotte, capacità ignote rifiutate', async () => {
  const { p03 } = await book()
  await send(p03, expense('x1', '3000', { categoryId: 'food' }))
  await send(p03, command('m1', 'meta.put', { kind: 'movement', key: 'x1', expectedVersion: 0, value: { note: 'n', tags: [], merchantId: null } }))
  const raw = await p03.exportBackup()
  await assert.rejects(decodeBackup(raw), { code: 'INCOMPATIBLE_BACKUP' }, 'a reader without Phase 03 refuses envelope 4')
  const fresh = engines()
  await assert.rejects(fresh.foundation.previewRestore(raw), { code: 'INCOMPATIBLE_BACKUP' })
  const ok = await fresh.p03.previewRestore(raw)
  assert.ok(ok.confirmation)
  const resign = async payload => { const body = canonical(payload); return canonical({ algorithm: 'SHA-256', backupVersion: 4, checksum: await sha256(body), payload }) }
  const payload = JSON.parse(raw).payload
  await assert.rejects(decodeBackup(await resign({ ...payload, capabilities: [] }), sha256, PHASE03), { code: 'INVALID_CAPABILITY' }, 'omitted marker')
  await assert.rejects(decodeBackup(await resign({ ...payload, capabilities: ['c1-metadata', 'c2-split'] }), sha256, PHASE03), { code: 'INVALID_CAPABILITY' }, 'false marker')
  await assert.rejects(decodeBackup(await resign({ ...payload, capabilities: ['c1-metadata', 'z9-future'] }), sha256, PHASE03), { code: 'BACKUP_FROM_NEWER_RELEASE' })
  await assert.rejects(decodeBackup(await resign({ ...payload, datasetVersion: 2 }), sha256, PHASE03), { code: 'INCOMPATIBLE_BACKUP' })
  // A semantically corrupted record with a recomputed checksum: the fold of the audit refuses it.
  const log = payload.log.map(entry => entry.command.id === 'm1' ? { ...entry, command: { ...entry.command, key: 'ghost' } } : entry)
  await assert.rejects(decodeBackup(await resign({ ...payload, log }), sha256, PHASE03), { code: 'META_TARGET_NOT_FOUND' })
  const { capabilities, ...legacy } = payload
  assert.equal(JSON.parse(await encodeBackup({ ...legacy, datasetVersion: 2, log: [] })).backupVersion, 2, 'no capability: legacy envelope')
})

test('C2: split in centesimi; rimborso proporzionale e esplicito vincolato all’anteprima; residui e tetti', async () => {
  const { p03, port } = await book()
  await assert.rejects(send(p03, expense('s0', '10000', { split: [{ categoryId: 'food', minor: '7000' }, { categoryId: 'home', minor: '2999' }] })), { code: 'SPLIT_INVALID' })
  await assert.rejects(send(p03, expense('s0', '10000', { split: [{ categoryId: 'food', minor: '10000' }] })), { code: 'SPLIT_INVALID' })
  await assert.rejects(send(p03, expense('s0', '10000', { categoryId: 'food', split: [{ categoryId: 'food', minor: '7000' }, { categoryId: 'home', minor: '3000' }] })), { code: 'SPLIT_INVALID' })
  await send(p03, expense('s1', '10000', { split: [{ categoryId: 'food', minor: '7000' }, { categoryId: 'home', minor: '3000' }] }))
  assert.deepEqual((await bookRow(port)).capabilities, ['c2-split'])
  // § 6.1 sequence.
  const p1 = await refundPreview(port, 's1', '1001')
  assert.deepEqual(p1.parts, [{ categoryId: 'food', minor: '701' }, { categoryId: 'home', minor: '300' }])
  await send(p03, refund('r1', 's1', '1001', p1))
  const p2 = await refundPreview(port, 's1', '2700', [{ categoryId: 'home', minor: '2700' }])
  await send(p03, refund('r2', 's1', '2700', p2, { mode: 'explicit', parts: [{ categoryId: 'home', minor: '2700' }] }))
  const p3 = await refundPreview(port, 's1', '5000')
  assert.deepEqual(p3.parts, [{ categoryId: 'food', minor: '5000' }], 'a category at zero gets nothing and no line')
  // Stale preview: the confirmation of p3 after another refund is refused; nothing written.
  const stale = p3
  await send(p03, refund('r3', 's1', '100', await refundPreview(port, 's1', '100')))
  const before = await p03.context()
  await assert.rejects(send(p03, refund('r4', 's1', '5000', stale)), { code: 'REFUND_RESIDUALS_CHANGED' })
  assert.equal((await p03.context()).revision, before.revision)
  const residualsNow = (await refundPreview(port, 's1', '1')).residuals
  assert.equal(residualsNow.find(r => r.categoryId === 'home').minor, '0')
  await assert.rejects(send(p03, refund('r5', 's1', '1', { version: 0, residuals: residualsNow, parts: [{ categoryId: 'home', minor: '1' }] },
    { mode: 'explicit', parts: [{ categoryId: 'home', minor: '1' }] })), { code: 'REFUND_EXCEEDS_CATEGORY' })
  await assert.rejects(send(p03, refund('r6', 's1', '999999', { version: 0, residuals: [], parts: [] })), { code: 'REFUND_EXCEEDS_RESIDUAL' })
  assert.deepEqual(await claim(port, 'refund-total', 's1'), { food: '801', home: '3000' })
  await p03.verify()
})

test('C2 · allocazione: esempi del contratto, resti nulli, parità, e proprietà su vettori esaustivi', () => {
  const r = (...xs) => xs.map((minor, i) => ({ categoryId: 'c' + i, minor: BigInt(minor) }))
  const v = list => list.map(p => Number(p.minor))
  assert.deepEqual(v(allocateRefund(1001n, r(7000, 3000))), [701, 300])
  assert.deepEqual(v(allocateRefund(4000n, r(5000, 3000))), [2500, 1500], 'k = 0 when every remainder is zero')
  assert.deepEqual(v(allocateRefund(100n, r(3000, 3000, 3000))), [34, 33, 33])
  assert.deepEqual(v(allocateRefund(10n, r(3333, 3333, 3334))), [3, 3, 4])
  assert.deepEqual(v(allocateRefund(5000n, r(6299, 0))), [5000, 0])
  assert.deepEqual(v(allocateRefund(1n, r(5000, 5000))), [1, 0])
  for (let a = 0; a <= 12; a++) for (let b = 0; b <= 12; b++) for (let c = 0; c <= 6; c++) {
    const list = r(a, b, c), R = a + b + c
    for (let A = 1; A <= R; A++) {
      const parts = v(allocateRefund(BigInt(A), list))
      assert.equal(parts.reduce((x, y) => x + y, 0), A)
      parts.forEach((p, i) => { assert.ok(p <= [a, b, c][i]); assert.ok(Math.abs(p - A * [a, b, c][i] / R) < 1) })
    }
  }
})

test('D70: sostituzione tipizzata money.correct — validatore, atomicità, claim e record di correzione', async () => {
  const { p03, port } = await book()
  await send(p03, expense('x1', '5000', { categoryId: 'food' }))
  const correct = (id, fields = {}) => command(id, 'money.correct', { originalId: 'x1', reason: 'Ripartizione corretta',
    movement: { type: 'expense', date: '2026-06-01', minor: '5000', accountId: 'bank',
      split: [{ categoryId: 'food', minor: '3000' }, { categoryId: 'home', minor: '2000' }], ...fields } })
  await assert.rejects(send(p03, correct('c0', { minor: '4000', split: [{ categoryId: 'food', minor: '2000' }, { categoryId: 'home', minor: '2000' }] })), { code: 'SPLIT_CORRECTION_INVALID' })
  await assert.rejects(send(p03, correct('c0', { date: '2026-06-02' })), { code: 'SPLIT_CORRECTION_INVALID' })
  await assert.rejects(send(p03, correct('c0', { accountId: 'saving' })), { code: 'SPLIT_CORRECTION_INVALID' })
  await send(p03, correct('c1'))
  assert.equal(await claim(port, 'replacement', 'x1'), 'c1.n')
  assert.deepEqual((await claim(port, 'reversal', 'x1')), 'c1')
  await assert.rejects(send(p03, correct('c2')), { code: 'ALREADY_REVERSED' }, 'one substitution per original')
  const records = await port.transaction(['control', 'records'], 'readonly', async tx => tx.list('records', [(await tx.get('control', 'active')).activeBookId]))
  assert.deepEqual(records.map(r => r.id), ['correction:x1'])
  // With a net refund: refused.
  await send(p03, expense('x2', '5000', { categoryId: 'food' }))
  await send(p03, refund('rx', 'x2', '100', await refundPreview(port, 'x2', '100')))
  await assert.rejects(send(p03, command('c3', 'money.correct', { originalId: 'x2', reason: 'r', movement: { type: 'expense',
    date: '2026-06-01', minor: '5000', accountId: 'bank', categoryId: 'home' } })), { code: 'ORIGINAL_HAS_REFUNDS' })
  await p03.verify()
})

test('D65: storno esatto del rimborso — residui ripristinati, nessun duplicato, originale di nuovo stornabile', async () => {
  const { p03, port } = await book()
  await send(p03, expense('s1', '10000', { split: [{ categoryId: 'food', minor: '7000' }, { categoryId: 'home', minor: '3000' }] }))
  await send(p03, refund('r1', 's1', '1001', await refundPreview(port, 's1', '1001')))
  await send(p03, refund('r2', 's1', '500', await refundPreview(port, 's1', '500')))
  const afterR2 = await claim(port, 'refund-total', 's1')
  await send(p03, command('v1', 'money.reverse', { originalId: 'r1', date: '2026-06-02', reason: 'Rimborso registrato per errore' }))
  // Exactly r1's lines come back, whatever the residuals are now (no proportional recomputation).
  assert.deepEqual(await claim(port, 'refund-total', 's1'),
    { food: String(BigInt(afterR2.food) - 701n), home: String(BigInt(afterR2.home) - 300n) })
  await assert.rejects(send(p03, command('v2', 'money.reverse', { originalId: 'r1', date: '2026-06-02', reason: 'Di nuovo' })), { code: 'ALREADY_REVERSED' })
  await assert.rejects(send(p03, command('v3', 'money.reverse', { originalId: 'v1', date: '2026-06-02', reason: 'Storno dello storno' })), { code: 'CORRECTION_REQUIRES_DOMAIN_WORKFLOW' })
  await assert.rejects(send(p03, command('v4', 'money.reverse', { originalId: 's1', date: '2026-06-02', reason: 'r' })), { code: 'ORIGINAL_HAS_REFUNDS' })
  await send(p03, command('v5', 'money.reverse', { originalId: 'r2', date: '2026-06-02', reason: 'r' }))
  assert.deepEqual(await claim(port, 'refund-total', 's1'), {}, 'one canonical empty form')
  await send(p03, command('v6', 'money.reverse', { originalId: 's1', date: '2026-06-02', reason: 'Ora sì' }))
  assert.deepEqual((await bookRow(port)).capabilities, ['c2-split', 'd65-refund-reversal'])
  await p03.verify()
})

test('D65: carta chiusa — lo storno di un rimborso accreditato alla carta è rifiutato; rimborso legittimo ammesso', async () => {
  const { p03, port } = await book()
  await credit(p03)
  await send(p03, command('buy', 'money.record', { movement: { type: 'expense', date: '2026-06-01', minor: '2000', cardId: 'credit-card', categoryId: 'food' } }))
  await send(p03, command('pay', 'money.record', { movement: { type: 'settlement', date: '2026-06-02', minor: '2000', contractId: 'credit' } }))
  await send(p03, command('close', 'card.contractState', { contractId: 'credit', state: 'closed' }))
  // A legitimate refund after the closure still reaches the card: a positive credit (D16 recovers it by settlement rules).
  await send(p03, refund('rc', 'buy', '2000', await refundPreview(port, 'buy', '2000')))
  const debt = await port.transaction(['control', 'balances'], 'readonly', async tx => tx.get('balances', [(await tx.get('control', 'active')).activeBookId, 'credit-debt']))
  assert.equal(debt.minor, '2000', 'positive credit on the closed card')
  await assert.rejects(send(p03, command('v1', 'money.reverse', { originalId: 'rc', date: '2026-06-02', reason: 'Errore' })), { code: 'CARD_NOT_AVAILABLE' })
  await p03.verify()
})

test('D71: storno di un periodo chiuso — conferma esplicita, data corrente, classificazione fissata e riprodotta', async () => {
  const { p03, port, time } = await book()
  await send(p03, expense('x1', '3000', { categoryId: 'food' }))
  time.now = day('2026-07-02')
  await send(p03, command('close-06', 'close', { month: '2026-06', anomalies: [], reason: '' }))
  assert.deepEqual((await bookRow(port)).meta.closed, ['2026-06'])
  await assert.rejects(send(p03, command('v1', 'money.reverse', { originalId: 'x1', date: '2026-07-02', reason: 'Errore' })), { code: 'ADJUSTMENT_CONFIRMATION_REQUIRED' })
  await assert.rejects(send(p03, command('v1', 'money.reverse', { originalId: 'x1', date: '2026-07-02', reason: 'Errore', adjustment: { period: '2026-05' } })), { code: 'INVALID_ADJUSTMENT' })
  await send(p03, command('v1', 'money.reverse', { originalId: 'x1', date: '2026-07-02', reason: 'Errore', adjustment: { period: '2026-06' } }))
  assert.deepEqual(await claim(port, 'historical-adjustment', 'v1'), { period: '2026-06', originalId: 'x1' })
  await p03.verify()
})

test('D72: riclassificazione a somma zero — capienza effettiva, riconferma, rimborsi successivi, storno tipizzato, neutralità', async () => {
  const { p03, port, time } = await book()
  await send(p03, expense('x1', '5000', { categoryId: 'food' }))
  await send(p03, refund('r1', 'x1', '1000', await refundPreview(port, 'x1', '1000')))
  time.now = day('2026-07-02')
  await send(p03, expense('x2', '1000', { categoryId: 'food', date: '2026-07-01' }))
  await assert.rejects(send(p03, command('e0', 'money.reclassify', { originalId: 'x1', reason: 'Era per la casa', moves: [{ from: 'food', to: 'home', minor: '3000' }],
    confirmed: { version: 0, available: [{ categoryId: 'food', minor: '4000' }] } })), { code: 'RECLASSIFICATION_PERIOD_OPEN' })
  await send(p03, command('close-06', 'close', { month: '2026-06', anomalies: [], reason: '' }))
  const totals = async () => canonical((await p03.query()).totals)
  const before = await totals()
  const reclassify = (id, moves, confirmed) => command(id, 'money.reclassify', { originalId: 'x1', reason: 'Era per la casa', moves, confirmed })
  await assert.rejects(send(p03, reclassify('e1', [{ from: 'food', to: 'home', minor: '4001' }], { version: 0, available: [{ categoryId: 'food', minor: '4000' }] })),
    { code: 'RECLASSIFICATION_EXCEEDS_AVAILABLE' }, 'the refunded 10 € stay in food')
  await assert.rejects(send(p03, reclassify('e1', [{ from: 'food', to: 'home', minor: '3000' }], { version: 0, available: [{ categoryId: 'food', minor: '5000' }] })),
    { code: 'RECLASSIFICATION_CONDITIONS_CHANGED' })
  await send(p03, reclassify('e1', [{ from: 'food', to: 'home', minor: '3000' }], { version: 0, available: [{ categoryId: 'food', minor: '4000' }] }))
  assert.equal(await totals(), before, 'net worth, liquidity, liabilities, income and total expenses unchanged')
  assert.deepEqual(await claim(port, 'reclassification', 'x1'), { version: 1, effective: [{ categoryId: 'food', minor: '2000' }, { categoryId: 'home', minor: '3000' }] })
  assert.deepEqual(await claim(port, 'historical-adjustment', 'e1'), { period: '2026-06', originalId: 'x1' })
  await assert.rejects(send(p03, reclassify('e2', [{ from: 'home', to: 'fun', minor: '1000' }], { version: 0, available: [] })), { code: 'RECLASSIFICATION_VERSION_CONFLICT' })
  // From a category introduced by the previous reclassification.
  await send(p03, reclassify('e2', [{ from: 'home', to: 'fun', minor: '1000' }],
    { version: 1, available: [{ categoryId: 'food', minor: '1000' }, { categoryId: 'home', minor: '3000' }] }))
  // A later refund uses the effective parts (food 2000−1000, home 2000, fun 1000), proportional on the residuals.
  const p = await refundPreview(port, 'x1', '2000')
  assert.deepEqual(p.parts, [{ categoryId: 'food', minor: '500' }, { categoryId: 'home', minor: '1000' }, { categoryId: 'fun', minor: '500' }])
  await send(p03, command('r2', 'money.record', { movement: { type: 'refund', date: '2026-07-02', minor: '2000', reason: 'Reso', originalId: 'x1', confirmed: p } }))
  // Reversing e1 would take 3000 back from home, which has 2000 effective with 1000 refunded: refused, nothing negative.
  await assert.rejects(send(p03, command('u1', 'money.reverse', { originalId: 'e1', date: '2026-07-02', reason: 'Annulla' })), { code: 'RECLASSIFICATION_REVERSAL_BLOCKED' })
  // e2 can be reversed: fun has 1000 effective, 500 refunded → blocked too; reverse the refund first (D65), then e2.
  await assert.rejects(send(p03, command('u2', 'money.reverse', { originalId: 'e2', date: '2026-07-02', reason: 'Annulla' })), { code: 'RECLASSIFICATION_REVERSAL_BLOCKED' })
  await send(p03, command('u3', 'money.reverse', { originalId: 'r2', date: '2026-07-02', reason: 'Rimborso errato' }))
  await send(p03, command('u2', 'money.reverse', { originalId: 'e2', date: '2026-07-02', reason: 'Annulla' }))
  assert.deepEqual(await claim(port, 'reclassification', 'x1'), { version: 3, effective: [{ categoryId: 'food', minor: '2000' }, { categoryId: 'home', minor: '3000' }] })
  assert.equal(await totals(), canonical((await p03.query()).totals))
  assert.deepEqual((await bookRow(port)).capabilities, ['c2-split', 'd65-refund-reversal', 'd72-reclassification'])
  await p03.verify()
  // Replay through a backup: same claims, same capabilities, same totals.
  const raw = await p03.exportBackup()
  const other = engines()
  const preview = await other.p03.previewRestore(raw)
  const staged = await other.p03.stageRestore({ raw, bookId: 'copy', expected: preview.expected, confirmation: preview.confirmation })
  await other.p03.activate('copy', preview.expected, staged.checksum)
  assert.deepEqual(await claim(other.port, 'reclassification', 'x1'), await claim(port, 'reclassification', 'x1'))
  assert.equal(await other.p03.exportBackup(), raw, 'the restored book exports the same bytes')
})
