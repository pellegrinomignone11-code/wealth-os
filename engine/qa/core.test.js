import test from 'node:test'
import assert from 'node:assert/strict'
import { decimal, integer, roundRatio, splitMinor, tradeMinor } from '../domain/money.js'
import { civilDate, clockIn, monthlyDate } from '../domain/calendar.js'
import { freeCash, requireAllocationCapacity } from '../domain/reserves.js'
import { createEngine } from '../application/engine.js'
import { previewMigration, transitionSummary } from '../application/migration.js'
import { compileSnapshot, decodeBackup, emptySnapshot, encodeBackup } from '../application/snapshot.js'
import { canonical, sha256 } from '../application/canonical.js'
import { memoryStore } from '../persistence/memory.js'
import { KEY_V1 } from '../../js/persist/keys.js'
import { SESSION_KEY } from '../../js/persist/session.js'
import { account, CLOCK, expense, fixed, freshEngine, line, migrationFixture, opening, post, send } from './fixtures.js'

const code = name => ({ code: name })
const engine = options => freshEngine(memoryStore(), options)

test('T01/T19: un centesimo, righe zero e saldo oltre limite abortiscono tutto', async () => {
  const e = await engine()
  const old = await e.query()
  await assert.rejects(send(e, post('bad', 'expense', [line('expense', 100), line('cash', -99)])), code('UNBALANCED'))
  await assert.rejects(send(e, post('zero', 'expense', [line('expense', 0), line('cash', 0)])), code('ZERO_POSTING'))
  await assert.rejects(send(e, post('overflow', 'income', [line('cash', '999999999999999'), line('income', '-999999999999999')])), code('AMOUNT_LIMIT'))
  assert.deepEqual(await e.query(), old)
  assert.equal((await e.verify()).events, 2)
})

test('T02: due conti e ricarica T06 senza doppio conteggio, fee separata', async () => {
  const e = await engine()
  await send(e, post('transfer', 'transfer', [line('bank', 20_000), line('cash', -20_200), line('expense', 200)]))
  await send(e, post('prepaid-topup', 'transfer', [line('prepaid', 3_000), line('bank', -3_000)]))
  assert.deepEqual((await e.query()).totals, {
    cash: '9800', assets: '9800', liabilities: '2000', netWorth: '7800', expenses: '200', income: '0'
  })
})

test('T03/T04/T05: carta, rata, capitale/interessi e investimento', async () => {
  const e = await engine()
  await send(e, post('credit-purchase', 'cardPurchase', [line('expense', 5_000), line('credit', -5_000)]))
  await send(e, post('credit-settlement', 'cardSettlement', [line('cash', -5_000), line('credit', 5_000)]))
  assert.equal((await e.query()).totals.expenses, '5000')
  await send(e, post('debt', 'debtPayment', [line('cash', -1_200), line('loan', 1_000), line('expense', 200)]))
  await send(e, post('investment', 'investmentPurchase', [line('cash', -1_010), line('portfolio', 1_000), line('expense', 10)]))
  assert.deepEqual((await e.query()).totals, {
    cash: '2790', assets: '3790', liabilities: '1000', netWorth: '2790', expenses: '5210', income: '0'
  })
})

test('T10/T11: storno e sostituzione atomici, guardie chiusura e invalidazione a cascata', async () => {
  const e = await engine()
  await send(e, expense('original', 8000))
  const correction = { id: 'correct', action: 'correct', originalId: 'original', reversalId: 'reverse',
    replacement: expense('replacement', 6000).event, date: '2026-03-02', reason: 'Importo corretto' }
  await send(e, correction)
  assert.equal((await e.query()).totals.expenses, '6000')
  await assert.rejects(send(e, { ...correction, id: 'second', reversalId: 'reverse2' }), code('ALREADY_REVERSED'))
  await assert.rejects(send(e, { id: 'bad-close', action: 'close', month: '2026-03',
    reason: 'Non valida', anomalies: [{ severity: 'integrity', detail: 'Riga mancante' }] }), code('CLOSE_INTEGRITY_BLOCK'))
  await send(e, { id: 'close-mar', action: 'close', month: '2026-03', reason: '', anomalies: [] })
  const closing = await send(e, { id: 'close-apr', action: 'close', month: '2026-04', reason: 'Accettata',
    anomalies: [{ severity: 'informative', detail: 'Prezzo non verificato' }] })
  assert.equal(closing.incomplete, true)
  await assert.rejects(send(e, expense('closed')), code('PERIOD_CLOSED'))
  assert.deepEqual((await send(e, { id: 'reopen', action: 'reopen', month: '2026-03', reason: 'Correzione' })).invalidated,
    ['2026-03', '2026-04'])
  await send(e, expense('allowed'))
  const backup = await decodeBackup(await e.exportBackup())
  assert.equal(backup.compiled.events.find(event => event.id === 'original').postings[0].minor, '8000')
  assert.equal(backup.compiled.events.find(event => event.id === 'reverse').postings[0].minor, '-8000')
})

test('T12/T13: riserva non è spesa, copertura non raddoppia, deficit non impedisce spesa reale', async () => {
  const e = await engine()
  const previous = await e.query()
  requireAllocationCapacity('10000', '7000', '2000')
  assert.throws(() => requireAllocationCapacity('10000', '7000', '4000'), code('ALLOCATION_CAPACITY'))
  assert.equal(freeCash('10000', '9000', '3000', '2000'), 0n)
  assert.deepEqual(await e.query(), previous)
  await send(e, expense('real', 2000))
  assert.equal(freeCash((await e.query()).totals.cash, '9000', '0', '0'), -1000n)
})

test('T15: preview e prima attivazione conservano patrimonio e storico senza ripostare', async () => {
  const f = migrationFixture()
  const e = createEngine(memoryStore(), { clock: fixed, legacyReader: f.readLegacy })
  const expected = await e.context()
  const m = await previewMigration(f.readLegacy(), f.plan)
  assert.equal(m.preview.before.netWorth, '47500')
  assert.deepEqual(m.preview.before, m.preview.after)
  assert.equal(m.preview.counts.legacyPosted, 0)
  const staged = { bookId: f.plan.bookId, snapshot: m.snapshot, expected, confirmedChecksum: m.checksum }
  await e.stageMigration(staged)
  assert.equal((await e.context()).activeBookId, null)
  assert.equal((await e.stageMigration(staged)).resumed, true)
  await e.activate(staged.bookId, expected, m.checksum)
  assert.equal((await e.verify()).totals.cash, '10000')
  const { snapshot, compiled } = await decodeBackup(await e.exportBackup())
  const report = transitionSummary(snapshot.archive, compiled.events)
  assert.equal(report.legacy.movements[0].amountCents, 2000)
  assert.equal(report.ledger.events.length, 6)
  assert.equal(f.records.get(KEY_V1), JSON.stringify(f.state))
  await assert.rejects(e.stageMigration({ ...staged, bookId: 'other', expected: await e.context() }), code('MIGRATION_EXISTS'))
})

test('T16/T31: fault simulato a metà posting e quota al commit candidato', async () => {
  let failure
  const p = memoryStore({ beforeOperation: ({ name, action }) => {
    if (failure === 'posting' && name === 'postings' && action === 'add') throw Object.assign(new Error('fault'), { code: 'FAULT' })
    if (failure === 'quota' && name === 'archives' && action === 'add') throw Object.assign(new Error('quota'), { code: 'QUOTA' })
  } })
  const f = migrationFixture()
  const e = createEngine(p, { clock: fixed, legacyReader: f.readLegacy })
  const expected = await e.context()
  const m = await previewMigration(f.readLegacy(), f.plan)
  const input = { bookId: 'candidate', snapshot: m.snapshot, expected, confirmedChecksum: m.checksum }
  failure = 'quota'
  await assert.rejects(e.stageMigration(input), code('QUOTA'))
  assert.deepEqual((await e.catalog()).books, [])
  failure = null
  await e.stageMigration(input)
  await e.activate('candidate', expected, m.checksum)
  await send(e, account('expense', 'expense'))
  const before = await e.query()
  failure = 'posting'
  await assert.rejects(send(e, { ...expense('fault'), event: { ...expense('fault').event, postings: [line('expense', 250), line('cash-one', -250)] } }), code('FAULT'))
  failure = null
  assert.deepEqual(await e.query(), before)
  assert.equal((await e.verify()).events, before.eventCount)
})

test('T17/T28: tombstone, cleanup riprendibile, niente riattivazione', async () => {
  const port = memoryStore()
  const e = await freshEngine(port)
  const backup = await e.exportBackup()
  const old = await e.context()
  const tombstone = await e.beginPurge(old, 'PURGE', 'purge-sample')
  await assert.rejects(e.dispatch(expense('stale'), old), code('STALE_CONTEXT'))
  const reopened = createEngine(port, { clock: fixed })
  await assert.rejects(reopened.query(), code('NO_ACTIVE_BOOK'))
  await assert.rejects(reopened.exportBackup('sample'), code('PURGE_PENDING'))
  assert.equal((await reopened.continuePurge('purge-sample', tombstone.generation)).complete, false)
  assert.equal((await reopened.continuePurge('purge-sample', tombstone.generation)).complete, true)
  const preview = await reopened.previewRestore(backup)
  await assert.rejects(reopened.stageRestore({ bookId: 'copy', raw: backup, expected: await reopened.context(),
    confirmation: preview.confirmation }), code('RETIRED_BOOK'))
  const f = migrationFixture()
  f.records.set(SESSION_KEY, JSON.stringify({ version: 1, revision: 'r', epoch: 'marker', state: null, safety: [], reset: null }))
  await assert.rejects(previewMigration(f.readLegacy(), f.plan), code('LEGACY_TOMBSTONE'))
})

test('T18/T19: calendario gregoriano, DST, precisione, maggiori resti e parità degli storni', () => {
  assert.throws(() => civilDate('1900-02-29'))
  assert.equal(civilDate('2000-02-29'), '2000-02-29')
  assert.equal(monthlyDate('2028-02', 31), '2028-02-29')
  assert.equal(monthlyDate('2028-03', 31), '2028-03-31')
  assert.equal(clockIn('Europe/Rome', () => new Date('2026-03-29T22:30:00Z'))().today, '2026-03-30')
  assert.equal(roundRatio(-5n, 2n), -3n)
  assert.equal(roundRatio(5n, 2n), 3n)
  assert.equal(tradeMinor('0.12500000', '9.9999'), 125n)
  assert.throws(() => decimal('1.000000001', 8), code('EXCESS_PRECISION'))
  for (const bad of ['01', '-0', '1e2', '+12', ' 12']) assert.throws(() => integer(bad), code('INVALID_INTEGER'))
  assert.deepEqual(splitMinor('-5', [{ id: 'b', weight: '1' }, { id: 'a', weight: '1' }]),
    [{ id: 'a', minor: '-3' }, { id: 'b', minor: '-2' }])
})

test('T20/T30: backup, preview e restore con conferma, copia precedente indipendente', async () => {
  const e = await engine()
  const backup = await e.exportBackup()
  await assert.rejects(e.previewRestore(backup.slice(0, -1)), code('INVALID_JSON'))
  await assert.rejects(e.previewRestore(backup.replace('"backupVersion":1', '"backupVersion":2')), code('INCOMPATIBLE_BACKUP'))
  await assert.rejects(e.previewRestore(backup.replace('"algorithm":"SHA-256"', '"algorithm":"SHA-256","algorithm":"SHA-256"')),
    code('NON_CANONICAL_BACKUP'))
  await assert.rejects(e.previewRestore(backup.replace('"minor":"10000"', '"minor":"10001"')), code('CHECKSUM_MISMATCH'))
  const originalPreview = await e.previewRestore(backup)
  await send(e, expense('since-export'))
  const preview = await e.previewRestore(backup)
  const expected = await e.context()
  assert.equal(preview.changes.cash, '250')
  await assert.rejects(e.stageRestore({ bookId: 'restored', raw: backup, expected, confirmation: originalPreview.confirmation }),
    code('RESTORE_CONFIRMATION_MISMATCH'))
  const staged = await e.stageRestore({ bookId: 'restored', raw: backup, expected, confirmation: preview.confirmation })
  await e.activate(staged.bookId, expected, staged.checksum)
  assert.equal((await e.query()).totals.expenses, '0')
  assert.equal((await e.verify('sample')).totals.expenses, '250')
  assert.equal(await e.exportBackup(), backup)
  const payload = JSON.parse(backup).payload
  payload.log.find(entry => entry.command.action === 'post').command.event.postings[0].minor = '10001'
  const forged = await encodeBackup(payload, sha256)
  await assert.rejects(e.previewRestore(forged), code('UNBALANCED'))
  const before = await e.context()
  const again = await e.previewRestore(backup)
  const candidate = await e.stageRestore({ bookId: 'old-preview', raw: backup, expected: before, confirmation: again.confirmation })
  await send(e, expense('after-preview'))
  await assert.rejects(e.activate(candidate.bookId, await e.context(), candidate.checksum), code('INVALID_CANDIDATE'))
})

test('T25/T26: CAS concorrente e retry idempotente, anche da contesto superato', async () => {
  const e = await engine()
  const expected = await e.context()
  const input = expense('winner')
  const first = e.dispatch(input, expected)
  input.event.postings[0].minor = '17'
  const second = e.dispatch(expense('loser'), expected)
  assert.deepEqual((await Promise.allSettled([first, second])).map(x => x.status), ['fulfilled', 'rejected'])
  await assert.rejects(second, code('STALE_CONTEXT'))
  assert.equal((await e.dispatch(expense('winner'), expected)).retry, true)
  await assert.rejects(e.dispatch(expense('winner', 751), expected), code('COMMAND_PAYLOAD_MISMATCH'))
  assert.equal((await e.query()).totals.expenses, '250')
})

test('T27/T29: V4 divergente, fondi scoperti, data invalida e mapping senza parità', async () => {
  const f = migrationFixture()
  const e = createEngine(memoryStore(), { clock: fixed, legacyReader: f.readLegacy })
  const expected = await e.context()
  await assert.rejects(previewMigration(f.readLegacy(), { ...f.plan,
    accounts: f.plan.accounts.filter(row => row.bucket !== 'invest') }), code('PARITY_MISMATCH'))
  const coverage = f.plan.coverage.map(row => ({ ...row }))
  coverage[0].accountId = 'invest-provisional'
  await assert.rejects(previewMigration(f.readLegacy(), { ...f.plan, coverage }), code('INVALID_COVERAGE'))
  const invalid = migrationFixture({ emergency: 10001 })
  await assert.rejects(previewMigration(invalid.readLegacy(), invalid.plan), code('LEGACY_FUNDS_UNCOVERED'))
  const data = await previewMigration(f.readLegacy(), f.plan)
  await e.stageMigration({ bookId: 'original', ...{ snapshot: data.snapshot, expected, confirmedChecksum: data.checksum } })
  f.records.set(KEY_V1, JSON.stringify({ ...f.state, cash: 10_001 }))
  await assert.rejects(e.activate('original', expected, data.checksum), code('LEGACY_DIVERGED'))
  f.records.set(KEY_V1, JSON.stringify(f.state))
  assert.equal((await e.activate('original', expected, data.checksum)).compatible, true)
  f.records.set(KEY_V1, JSON.stringify({ ...f.state, cash: 10_001 }))
  await assert.rejects(e.dispatch(account('new', 'asset'), await e.context()), code('LEGACY_DIVERGED'))
  f.records.set(KEY_V1, JSON.stringify(f.state))
  assert.equal(await e.inspectLegacy(), false)
  await assert.rejects(e.dispatch(account('another', 'asset'), await e.context()), code('LEGACY_DIVERGED'))
  assert.equal((await e.verify()).totals.cash, '10000')
  const damaged = migrationFixture()
  damaged.records.set(KEY_V1, '{')
  await assert.rejects(previewMigration(damaged.readLegacy(), damaged.plan), code('LEGACY_CORRUPT'))
})

test('T39: sequenze deterministiche e snapshot riproducibili, seed 7237', async () => {
  const snapshot = emptySnapshot('property-seed', 'Europe/Rome')
  let seed = 7237
  let sum = 0
  for (const command of [account('cash', 'asset', true), account('expense', 'expense'), account('equity', 'equity'), opening('cash', 10_000)]) {
    snapshot.log.push({ command, clock: CLOCK })
  }
  for (let i = 0; i < 400; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const amount = seed % 199 + 1
    sum += amount
    const command = expense('generated-' + i, amount)
    snapshot.log.push({ command, clock: CLOCK })
    assert.equal(command.event.postings.reduce((n, row) => n + BigInt(row.minor), 0n), 0n)
  }
  const result = await compileSnapshot(snapshot)
  assert.equal(result.totals.expenses, BigInt(sum))
  assert.equal(result.totals.cash, 10_000n - BigInt(sum))
  assert.equal((await decodeBackup(await encodeBackup(snapshot))).checksum, await sha256(canonical(snapshot)))
})

test('Audit: errore di proiezione rilevato dal replay prima dell’export', async () => {
  const store = memoryStore()
  const e = await freshEngine(store)
  await store.transaction(['balances'], 'readwrite', tx => tx.put('balances', { bookId: 'sample', accountId: 'cash', minor: '1' }))
  await assert.rejects(e.exportBackup(), code('REPLAY_MISMATCH'))
})

test('Firma fonte forte, due spese uguali legittime e rimborso collegato', async () => {
  const e = await engine()
  const source = { namespace: 'bank-test', key: 'id-001' }
  await send(e, { ...expense('one', 250), source })
  await assert.rejects(send(e, { ...expense('again', 250), source }), code('DUPLICATE_SOURCE'))
  await send(e, expense('two', 250))
  await send(e, post('refund', 'refund', [line('cash', 200), line('expense', -200)], { originalId: 'one' }))
  await assert.rejects(send(e, post('overflow-refund', 'refund', [line('cash', 51), line('expense', -51)], { originalId: 'one' })),
    code('REFUND_EXCEEDS_ORIGINAL'))
  assert.equal((await e.verify()).totals.expenses, '300')
})

test('Scarto esplicito di un candidato inattivo senza cancellare la copia precedente', async () => {
  const e = await engine()
  const raw = await e.exportBackup()
  const preview = await e.previewRestore(raw)
  const staged = await e.stageRestore({ raw, bookId: 'discardable', expected: preview.expected, confirmation: preview.confirmation })
  await assert.rejects(e.discardCandidate('sample', await e.context(), staged.checksum), code('INVALID_CANDIDATE'))
  await e.discardCandidate(staged.bookId, await e.context(), staged.checksum)
  await assert.rejects(e.activate(staged.bookId, preview.expected, staged.checksum), code('STALE_CONTEXT'))
  const fresh = await e.previewRestore(raw)
  await assert.rejects(e.stageRestore({ raw, bookId: 'discardable', expected: fresh.expected, confirmation: fresh.confirmation }),
    code('RETIRED_BOOK'))
  assert.equal((await e.stageRestore({ raw, bookId: 'replacement-stage', expected: fresh.expected,
    confirmation: fresh.confirmation })).bookId, 'replacement-stage')
  assert.equal((await e.query()).control.activeBookId, 'sample')
})
