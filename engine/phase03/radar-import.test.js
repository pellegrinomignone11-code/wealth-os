// M3 Financial Radar and M4 Smart Import — pure functions and engine commands (Node, memoryStore). Synthetic data.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { canonical, sha256 } from '../application/canonical.js'
import { memoryStore } from '../persistence/memory.js'
import { command, credit, seed, send } from '../accounts/fixtures.js'
import { addMonthsAnchored, calendar, detect, forecast, nth, occurrences, subscriptionView } from './radar.js'
import { classify, decode, detectDateFormat, detectDecimal, parseAmount, parseCSV, proposeMapping, readRows, sourceKey, summary } from './import.js'
import { normalizeMerchant } from './metadata.js'
import { PHASE03 } from './index.js'
import { bound } from './qa/bound.js'

const day = today => ({ today, timestamp: today + 'T10:00:00.000Z' })
async function book() {
  const time = { now: day('2026-07-10') }
  const port = memoryStore({ extraStores: PHASE03.stores })
  const e = bound(createEngine(port, { accountsEnabled: true, clock: () => time.now, phase03: PHASE03 }), port)
  await seed(e, 'radar', '500000')
  for (const id of ['food', 'home', 'subs', 'salary']) await send(e, command('cat-' + id, 'account', {
    account: { id, class: id === 'salary' ? 'income' : 'expense', label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  return { e, port, time }
}
const claim = (port, type, key) => port.transaction(['control', 'claims'], 'readonly', async tx =>
  (await tx.get('claims', [(await tx.get('control', 'active')).activeBookId, type, key]))?.value)
const recurrence = (key, value, v = 0) => command('rec-' + key + '-' + v, 'meta.put', { kind: 'recurrence', key, expectedVersion: v, value: {
  label: 'Netflix', kind: 'subscription', minor: '1299', estimate: false, schedule: { anchor: '2026-01-31', frequency: 'monthly', interval: 1 },
  accountId: 'bank', cardId: null, categoryId: 'subs', until: null, state: 'active', endedOn: null, ...value } })

test('M3 · ricorrenze: ancoraggio a fine mese, anni bisestili, frequenze, fine e limite', () => {
  const s = { anchor: '2024-01-31', frequency: 'monthly', interval: 1 }
  assert.deepEqual([0, 1, 2, 3, 13].map(n => nth(s, n)), ['2024-01-31', '2024-02-29', '2024-03-31', '2024-04-30', '2025-02-28'])
  assert.equal(addMonthsAnchored('2025-08-31', 6), '2026-02-28')
  assert.deepEqual(occurrences({ anchor: '2026-01-15', frequency: 'quarterly', interval: 1 }, '2026-01-01', '2026-12-31').map(o => o.due), ['2026-01-15', '2026-04-15', '2026-07-15', '2026-10-15'])
  assert.deepEqual(occurrences({ anchor: '2026-03-02', frequency: 'weekly', interval: 2 }, '2026-03-01', '2026-04-01').map(o => o.due), ['2026-03-02', '2026-03-16', '2026-03-30'])
  assert.deepEqual(occurrences({ anchor: '2024-02-29', frequency: 'annual', interval: 1 }, '2024-01-01', '2028-12-31').map(o => o.due), ['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29'])
  assert.deepEqual(occurrences({ anchor: '2026-01-10', frequency: 'custom-days', interval: 10 }, '2026-01-01', '2026-02-01', { until: '2026-01-25' }).map(o => o.due), ['2026-01-10', '2026-01-20'])
  const v = subscriptionView({ id: 'x', label: 'Streaming', minor: '1299', schedule: { anchor: '2026-01-01', frequency: 'monthly', interval: 1 }, state: 'active', estimate: false },
    [{ date: '2026-01-01', minor: '1199' }, { date: '2026-02-01', minor: '1199' }, { date: '2026-03-01', minor: '1299' }])
  assert.equal(v.monthly, 1299n); assert.equal(v.annual, 15588n)
  assert.deepEqual(v.increases.map(c => [c.from, c.to, c.observed]), [[1199n, 1299n, true]])
  assert.equal(subscriptionView({ id: 'y', label: 'Assicurazione', minor: '60000', schedule: { anchor: '2026-01-01', frequency: 'annual', interval: 1 }, state: 'active' }).monthly, 5000n)
})

test('M3 · rilevamento deterministico ed esplicabile; nessun suggerimento coperto o rifiutato; previsione senza doppi conteggi', () => {
  const mk = (id, date, reason, effect) => ({ id, kind: effect < 0n ? 'expense' : 'income', date, reason, effect, money: [{ id: 'bank', minor: effect }], categories: [{ id: 'c', minor: effect }], cardId: null })
  const history = [mk('a', '2026-01-03', 'NETFLIX.COM 123', -1299n), mk('b', '2026-02-03', 'NETFLIX.COM 456', -1299n), mk('c', '2026-03-03', 'NETFLIX.COM 789', -1299n),
    mk('d', '2026-01-27', 'STIPENDIO ACME', 210000n), mk('e', '2026-02-27', 'STIPENDIO ACME', 212000n), mk('f', '2026-03-27', 'STIPENDIO ACME', 210000n),
    mk('g', '2026-01-10', 'BAR', -150n), mk('h', '2026-01-20', 'BAR', -170n), mk('i', '2026-03-05', 'BAR', -150n)]
  const found = detect(history, { normalize: normalizeMerchant, today: '2026-03-30' })
  assert.deepEqual(found.map(f => [f.key, f.kind, f.schedule.frequency, f.estimate]), [['in:STIPENDIO ACME', 'income', 'monthly', true], ['out:NETFLIX COM', 'subscription', 'monthly', false]])
  assert.match(found[1].reason, /3 movimenti .* intervalli di 31, 28 giorni; importo costante/)
  assert.equal(detect(history, { normalize: normalizeMerchant, covered: new Set(['out:NETFLIX COM']), dismissed: new Set(['in:STIPENDIO ACME']) }).length, 0)
  // Forecast: confirmed occurrences are in the effective balance already; planned ones count once.
  const recs = [{ id: 'salary', label: 'Stipendio', kind: 'salary', minor: '200000', schedule: { anchor: '2026-04-27', frequency: 'monthly', interval: 1 }, state: 'active' },
    { id: 'rent', label: 'Affitto', kind: 'expense', minor: '90000', schedule: { anchor: '2026-04-05', frequency: 'monthly', interval: 1 }, state: 'active' },
    { id: 'tv', label: 'TV', kind: 'subscription', minor: '1299', schedule: { anchor: '2026-04-03', frequency: 'monthly', interval: 1 }, state: 'active' }]
  const items = calendar(recs, '2026-04-01', 30, { tv: { '2026-04-03': { state: 'confirmed', eventId: 'x' } } })
  assert.deepEqual(items.map(i => [i.recurrenceId, i.date, i.status]), [['tv', '2026-04-03', 'confirmed'], ['rent', '2026-04-05', 'due'], ['salary', '2026-04-27', 'due']])
  const f = forecast(50000n, items, '2026-04-01', 30)
  assert.equal(f.balance, 50000n - 90000n + 200000n, 'TV confirmed: not counted again')
  assert.deepEqual([f.deficit.date, f.deficit.amount, f.deficit.causes[0].label], ['2026-04-05', 40000n, 'Affitto'])
  assert.equal(f.nextIncome.date, '2026-04-27'); assert.equal(f.untilIncome, -40000n)
  assert.deepEqual(forecast(null, items, '2026-04-01', 30), { available: false, status: 'unknown' }, 'N/D without effective liquidity')
})

test('M3 · conferma intelligente: movimento atomico, idempotenza, nessuna doppia registrazione, associazione, salto, rinvio', async () => {
  const { e, port } = await book()
  await send(e, recurrence('netflix', {}))
  const confirm = (id, due, minor = '1299', extra = {}) => command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: 'netflix', due, decision: 'confirm', ...extra,
    movement: { type: 'expense', date: due > '2026-07-10' ? '2026-07-10' : due, minor, accountId: 'bank', categoryId: 'subs', reason: 'Netflix' } })
  await assert.rejects(send(e, confirm('o0', '2026-06-29')), { code: 'OCCURRENCE_INVALID' }, 'not a due date of the schedule')
  await assert.rejects(send(e, confirm('o1', '2026-06-30', '1399')), { code: 'OCCURRENCE_AMOUNT_DIFFERS' }, 'D77: a different amount needs an explicit choice')
  const first = await send(e, confirm('o1', '2026-06-30', '1399', { difference: 'final' }))
  assert.equal(first.retry, false)
  assert.equal((await send(e, confirm('o1', '2026-06-30', '1399', { difference: 'final' }))).retry, true, 'same command: the stored receipt')
  await assert.rejects(send(e, confirm('o2', '2026-06-30')), { code: 'OCCURRENCE_ALREADY_DECIDED' }, 'never twice')
  assert.deepEqual(await claim(port, 'occurrence', 'netflix:2026-06-30'), { state: 'confirmed', eventId: 'o1', minor: '1399', expected: '1299', difference: 'final', payments: [{ eventId: 'o1', minor: '1399', date: '2026-06-30' }], paidOn: '2026-06-30', contract: 'd77' })
  // Link an existing movement; the same movement cannot serve two occurrences.
  await send(e, command('manual', 'money.record', { movement: { type: 'expense', date: '2026-06-15', minor: '1299', accountId: 'bank', categoryId: 'subs', reason: 'NETFLIX' } }))
  await send(e, command('l1', 'plan.occurrence', { contract: 'd77', recurrenceId: 'netflix', due: '2026-05-31', decision: 'link', eventId: 'manual', minor: '1299' }))
  await assert.rejects(send(e, command('l2', 'plan.occurrence', { contract: 'd77', recurrenceId: 'netflix', due: '2026-04-30', decision: 'link', eventId: 'manual', minor: '1299' })), { code: 'OCCURRENCE_ALREADY_DECIDED' })
  await send(e, command('s1', 'plan.occurrence', { contract: 'd77', recurrenceId: 'netflix', due: '2026-04-30', decision: 'skip' }))
  await send(e, command('p1', 'plan.occurrence', { contract: 'd77', recurrenceId: 'netflix', due: '2026-07-31', decision: 'postpone', date: '2026-08-03' }))
  await send(e, confirm('o3', '2026-07-31'))
  // Suspension and end change the plan, never the history.
  await send(e, recurrence('netflix', { state: 'ended', endedOn: '2026-07-31' }, 1))
  assert.deepEqual(await claim(port, 'occurrence', 'netflix:2026-06-30'), { state: 'confirmed', eventId: 'o1', minor: '1399', expected: '1299', difference: 'final', payments: [{ eventId: 'o1', minor: '1399', date: '2026-06-30' }], paidOn: '2026-06-30', contract: 'd77' })
  await assert.rejects(send(e, confirm('o4', '2026-08-31')), { code: 'OCCURRENCE_INVALID' }, 'after the end date')
  await e.verify()
})

async function file(rows) {
  const text = 'Data;Descrizione;Importo;Id\n' + rows.map(r => r.join(';')).join('\n')
  const table = parseCSV(decode(new TextEncoder().encode(text)).text).rows
  const mapping = proposeMapping(table[0])
  const parsed = readRows(table, mapping, { dateFormat: detectDateFormat(table.slice(1).map(r => r[0])).format, decimal: detectDecimal(table.slice(1).map(r => r[2])) })
  for (const [i, row] of parsed.entries()) row.source = await sourceKey(row, i, sha256)
  return parsed
}
const toCommand = (id, rows, target = { accountId: 'bank' }) => command(id, 'import.batch', { contract: 'd77',
  batch: { target, profileId: null, label: 'Estratto sintetico', namespace: 'csv', counts: { rows: rows.length, duplicates: 0, errors: 0, skipped: 0 } },
  rows: rows.map((r, ref) => r.link ? { ref, op: 'link', eventId: r.link, source: { key: r.source.key } } : { ref, op: 'create', source: { key: r.source.key },
    movement: r.minor < 0n ? { type: 'expense', date: r.date, minor: String(-r.minor), accountId: 'bank', categoryId: 'food', reason: r.description }
      : { type: 'income', date: r.date, minor: String(r.minor), accountId: 'bank', categoryId: 'salary', reason: r.description } }) })

test('M4 · CSV: separatori, decimali, date ambigue, dare/avere, encoding; mai interpretazioni silenziose', () => {
  assert.equal(parseCSV('a,b\n"1,5",2').separator, ',')
  assert.deepEqual(parseCSV('a\tb\n1\t2').rows, [['a', 'b'], ['1', '2']])
  assert.equal(detectDecimal(['1.234,56', '-12,00']), 'comma'); assert.equal(detectDecimal(['1,234.56']), 'dot')
  assert.deepEqual(parseAmount('1.234', null), { minor: null, ambiguous: true })
  assert.deepEqual(detectDateFormat(['01/02/2026', '03/04/2026']).candidates, ['DD/MM/YYYY', 'MM/DD/YYYY'])
  const table = parseCSV('Data contabile;Causale;Addebiti;Accrediti\n01/06/2026;Bar;1,50;\n02/06/2026;Stipendio;;2.100,00\n03/06/2026;Errore;1,00;2,00').rows
  const mapping = proposeMapping(table[0])
  assert.deepEqual(mapping, { date: 0, description: 1, debit: 2, credit: 3 })
  const rows = readRows(table, mapping, { dateFormat: 'DD/MM/YYYY', decimal: 'comma' })
  assert.deepEqual(rows.map(r => [r.date, r.minor, r.problems]), [['2026-06-01', -150n, []], ['2026-06-02', 210000n, []], ['2026-06-03', 100n, ['Dare e avere entrambi valorizzati']]])
  assert.equal(decode(new Uint8Array([0xEF, 0xBB, 0xBF, 0x43, 0xC3, 0xA0])).text, 'Cà')
  assert.equal(decode(new Uint8Array([0x43, 0xE0])).encoding, 'Windows-1252')
})

test('M4 · C3: importazione atomica di 1.000 righe, ricevuta, duplicati certi alla reimportazione, annullamento controllato', async () => {
  const { e, port } = await book()
  const rows = await file(Array.from({ length: 1000 }, (_, i) => [`${String(1 + i % 28).padStart(2, '0')}/06/2026`, `Spesa ${i}`, `-${1 + i % 50},${String(i % 100).padStart(2, '0')}`, `TX${i}`]))
  const before = await e.query()
  const cmd = toCommand('imp-1', rows)
  const result = await send(e, cmd)
  assert.equal(result.created, 1000)
  const after = await e.query()
  assert.equal(BigInt(after.totals.expenses) - BigInt(before.totals.expenses), rows.reduce((s, r) => s - r.minor, 0n))
  assert.equal((await send(e, cmd)).retry, true, 'lost outcome: same receipt, nothing written twice')
  assert.equal(canonical((await e.query()).totals), canonical(after.totals))
  // A second import of the same file: every row is a certain duplicate (external id), refused if forced.
  const sources = new Set((await port.transaction(['control', 'claims'], 'readonly', async tx => tx.list('claims', [(await tx.get('control', 'active')).activeBookId, 'import-source'])))
    .filter(c => c.value.state === 'active').map(c => c.key.split(':').slice(2).join(':')))
  const again = classify(rows.slice(0, 3), { existing: [], target: { accountId: 'bank' }, sources, ownAccounts: ['bank'] })
  assert.deepEqual(again.map(r => r.status), ['duplicate', 'duplicate', 'duplicate'])
  await assert.rejects(send(e, toCommand('imp-2', rows.slice(0, 2))), { code: 'IMPORT_DUPLICATE_SOURCE' })
  await assert.rejects(send(e, toCommand('imp-3', [...rows.slice(0, 1), { ...rows[0], source: { key: 'id:' + 'f'.repeat(40) } }].map((r, i) => ({ ...r, source: { key: i ? r.source.key : 'id:' + 'e'.repeat(40) } })).concat([{ ...rows[1] }]))),
    { code: 'IMPORT_DUPLICATE_SOURCE' }, 'all or nothing: one duplicate row refuses the whole batch')
  assert.equal(canonical((await e.query()).totals), canonical(after.totals), 'nothing partial')
  await assert.rejects(send(e, toCommand('imp-big', Array.from({ length: 1001 }, (_, i) => ({ ...rows[0], source: { key: 'row:' + String(i).padStart(10, '0') } })))), { code: 'IMPORT_TOO_LARGE' })
  // Controlled undo: every created movement reversed (append-only), sources released, then the file imports again.
  await send(e, command('undo-1', 'import.undo', { batchId: 'imp-1', reason: 'File sbagliato' }))
  assert.equal(canonical((await e.query()).totals), canonical(before.totals))
  await assert.rejects(send(e, command('undo-2', 'import.undo', { batchId: 'imp-1', reason: 'Di nuovo' })), { code: 'IMPORT_NOT_FOUND' })
  await send(e, toCommand('imp-4', rows.slice(0, 10)))
  await e.verify()
  const raw = await e.exportBackup()
  assert.deepEqual(JSON.parse(raw).payload.capabilities, ['c3-import'])
})

test('M4 · classificazione: manuale già registrato, ricorrenza prevista, giroconto, categoria appresa; anteprima senza scritture', async () => {
  const { e, port } = await book()
  await send(e, command('manual', 'money.record', { movement: { type: 'expense', date: '2026-06-10', minor: '4500', accountId: 'bank', categoryId: 'food', reason: 'ESSELUNGA' } }))
  await send(e, command('tr', 'money.record', { movement: { type: 'expense', date: '2026-06-12', minor: '30000', accountId: 'saving', categoryId: 'home', reason: 'x' } })).catch(() => {})
  await send(e, command('rule', 'meta.put', { kind: 'rule', key: 'r1', expectedVersion: 0, value: { pattern: 'BAR CENTRALE', direction: 'out', categoryId: 'food' } }))
  const rules = await port.transaction(['control', 'records'], 'readonly', async tx => tx.list('records', [(await tx.get('control', 'active')).activeBookId]))
  const rows = await file([['11/06/2026', 'ESSELUNGA MILANO', '-45,00', ''], ['20/06/2026', 'BAR CENTRALE 12', '-2,00', ''], ['27/06/2026', 'Abbonamento', '-12,99', '']])
  const existing = [{ id: 'manual', date: '2026-06-10', reason: 'ESSELUNGA', money: [{ id: 'bank', minor: -4500n }], effect: -4500n, type: 'expense', cardId: null }]
  const planned = [{ recurrenceId: 'tv', label: 'TV', date: '2026-06-28', amount: 1299n, sign: -1n, confirmed: false, accountId: 'bank' }]
  const before = await e.context()
  const out = classify(rows, { existing, target: { accountId: 'bank' }, sources: new Set(), planned, ownAccounts: ['bank', 'saving'], rules, merchants: [], historyCategory: () => null })
  assert.deepEqual(out.map(r => [r.status, r.categoryId]), [['manual', null], ['new', 'food'], ['recurrence', null]])
  assert.match(out[0].reasons[0], /già registrato a mano/); assert.equal(out[1].categoryReason, 'Regola appresa')
  assert.deepEqual((await e.context()), before, 'the preview writes nothing')
  const s = summary(out.map(r => ({ ...r, decision: r.status === 'manual' ? 'link' : 'create' })))
  assert.deepEqual([s.rows, s.created, s.linked, s.expenses], [3, 2, 1, 1499n])
})

test('M4 · importazione su carta e associazione a una ricorrenza: nessuna seconda registrazione', async () => {
  const { e, port } = await book()
  await credit(e)
  await send(e, recurrence('tv', { label: 'TV', minor: '999', accountId: null, cardId: 'credit-card', schedule: { anchor: '2026-06-20', frequency: 'monthly', interval: 1 } }))
  const rows = await file([['20/06/2026', 'TV STREAMING', '-9,99', 'C1'], ['22/06/2026', 'LIBRERIA', '-25,00', 'C2']])
  const cmd = command('imp-card', 'import.batch', { contract: 'd77', batch: { target: { cardId: 'credit-card' }, profileId: null, label: 'Carta', namespace: 'csv', counts: { rows: 2, duplicates: 0, errors: 0, skipped: 0 } },
    rows: rows.map((r, ref) => ({ ref, op: 'create', source: { key: r.source.key }, ...(ref === 0 ? { occurrence: { recurrenceId: 'tv', due: '2026-06-20' } } : {}),
      movement: { type: 'expense', date: r.date, minor: String(-r.minor), cardId: 'credit-card', categoryId: 'subs', reason: r.description } })) })
  await send(e, cmd)
  assert.equal((await claim(port, 'occurrence', 'tv:2026-06-20')).state, 'confirmed')
  await assert.rejects(send(e, command('o-again', 'plan.occurrence', { contract: 'd77', recurrenceId: 'tv', due: '2026-06-20', decision: 'confirm',
    movement: { type: 'expense', date: '2026-06-20', minor: '999', cardId: 'credit-card', categoryId: 'subs', reason: 'TV' } })), { code: 'OCCURRENCE_ALREADY_DECIDED' })
  assert.ok(await claim(port, 'card-event', 'imp-card.0'), 'a card purchase, with its card claim')
  await e.verify()
})

// Seeded generative scenarios (deterministic PRNG): schedules keep their anchor and never repeat or go back; a random mix
// of occurrence decisions and imports (with planted duplicates and recurrence links) never registers an occurrence twice,
// never leaves a partial batch, and always replays to the stored state; undo returns the figures exactly.
const prng = seed => () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 2 ** 32 }
test('M3/M4 · generativo (seed 11, 29, 47): invarianti di calendario, conferme, importazioni e annullamenti', async () => {
  const FREQ = ['weekly', 'monthly', 'quarterly', 'semiannual', 'annual', 'custom-days', 'custom-months']
  for (const seedValue of [11, 29, 47]) {
    const r = prng(seedValue)
    for (let k = 0; k < 200; k++) {
      const day = 1 + Math.floor(r() * 31), month = 1 + Math.floor(r() * 12)
      const anchor = `2026-${String(month).padStart(2, '0')}-${String(Math.min(day, new Date(Date.UTC(2026, month, 0)).getUTCDate())).padStart(2, '0')}`
      const s = { anchor, frequency: FREQ[Math.floor(r() * FREQ.length)], interval: 1 + Math.floor(r() * 4) }
      const list = occurrences(s, '2026-01-01', '2029-12-31', { limit: 400 }).map(o => o.due)
      assert.equal(list[0] >= anchor, true)
      assert.equal(new Set(list).size, list.length, 'no repeated due date')
      assert.ok(list.every((d, i) => i === 0 || d > list[i - 1]), 'strictly increasing')
      if (['monthly', 'quarterly', 'semiannual', 'annual', 'custom-months'].includes(s.frequency)) {
        const anchorDay = Number(anchor.slice(8))
        for (const d of list) { const last = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate(); assert.equal(Number(d.slice(8)), Math.min(anchorDay, last), `${anchor} ${s.frequency}: ${d}`) }
      }
    }
    const { e, port } = await book()
    await send(e, recurrence('gym', { label: 'Palestra', minor: '3900', schedule: { anchor: '2026-06-05', frequency: 'monthly', interval: 1 } }))
    const start = await e.query()
    const confirmed = new Set()
    let imports = 0, undone = 0
    for (let step = 0; step < 40; step++) {
      const choice = r()
      if (choice < 0.35) {
        const due = ['2026-06-05', '2026-07-05'][Math.floor(r() * 2)]
        const decision = r() < 0.7 ? 'confirm' : 'skip'
        const input = decision === 'confirm' ? { movement: { type: 'expense', date: '2026-07-05' > due ? due : '2026-07-05', minor: '3900', accountId: 'bank', categoryId: 'subs', reason: 'Palestra' } } : {}
        try { await send(e, command(`occ-${seedValue}-${step}`, 'plan.occurrence', { contract: 'd77', recurrenceId: 'gym', due, decision, ...input })); assert.ok(!confirmed.has(due), 'second decision accepted'); confirmed.add(due) }
        catch (error) { assert.ok(['OCCURRENCE_ALREADY_DECIDED', 'OCCURRENCE_INVALID'].includes(error.code), error.code); if (error.code === 'OCCURRENCE_ALREADY_DECIDED') assert.ok(confirmed.has(due)) }
      } else if (choice < 0.85) {
        const count = 1 + Math.floor(r() * 30)
        const rows = Array.from({ length: count }, (_, i) => ({ date: `2026-06-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`, minor: -BigInt(100 + Math.floor(r() * 9000)),
          description: 'Spesa ' + step + '-' + i, source: { key: 'id:' + (seedValue * 100000 + (r() < 0.1 ? Math.floor(r() * 50) : step * 100 + i)).toString(16).padStart(40, '0') } }))
        const before = canonical((await e.query()).totals)
        try { await send(e, toCommand(`imp-${seedValue}-${step}`, rows)); imports++ }
        catch (error) { assert.ok(['IMPORT_DUPLICATE_SOURCE'].includes(error.code), error.code); assert.equal(canonical((await e.query()).totals), before, 'nothing partial') }
      } else {
        const records = await port.transaction(['control', 'records'], 'readonly', async tx => tx.list('records', [(await tx.get('control', 'active')).activeBookId]))
        const active = records.filter(x => x.kind === 'import' && x.state === 'active')
        if (!active.length) continue
        const target = active[Math.floor(r() * active.length)]
        const before = await e.query()
        const created = target.value.created.length
        await send(e, command(`undo-${seedValue}-${step}`, 'import.undo', { batchId: target.key.replace(/^import:/, ''), reason: 'Generativo' }))
        undone++
        assert.ok(BigInt((await e.query()).totals.expenses) < BigInt(before.totals.expenses) || created === 0)
      }
    }
    await e.verify()
    assert.ok(imports > 0 && undone >= 0)
    assert.ok(BigInt((await e.query()).totals.expenses) >= BigInt(start.totals.expenses))
  }
})

test('M4 · giroconto importato che sostituisce il movimento già registrato sull’altro conto: nessun doppio conteggio, annullamento che lo ripristina', async () => {
  const { e, port } = await book()
  await send(e, command('in1', 'money.record', { movement: { type: 'income', date: '2026-07-05', minor: '20000', accountId: 'saving', categoryId: 'salary', reason: 'Accredito da conto' } }))
  const before = canonical((await e.query()).totals)
  const row = { ref: 0, op: 'create', replaces: 'in1', source: { key: 'id:' + 'c'.repeat(40) },
    movement: { type: 'transfer', date: '2026-07-05', minor: '20000', accountId: 'bank', to: 'saving', reason: 'Giroconto' } }
  const batch = id => command(id, 'import.batch', { contract: 'd77', batch: { target: { accountId: 'bank' }, profileId: null, label: 'Giroconto', namespace: 'csv', counts: { rows: 1, duplicates: 0, errors: 0, skipped: 0 } }, rows: [row] })
  await assert.rejects(send(e, command('bad', 'import.batch', { contract: 'd77', batch: { target: { accountId: 'bank' }, profileId: null, label: 'x', namespace: 'csv', counts: { rows: 1, duplicates: 0, errors: 0, skipped: 0 } },
    rows: [{ ...row, movement: { ...row.movement, minor: '19999' } }] })), { code: 'IMPORT_TRANSFER_MIRROR_INVALID' })
  await send(e, batch('tr1'))
  const after = (await e.query()).totals
  const t0 = JSON.parse(before)
  // The bank's 200 € went to saving: the income recorded on saving was that same money. After the batch the money is
  // counted once (net worth = the 5.000 € the book really holds), and the false income is gone.
  assert.equal(after.netWorth, String(BigInt(t0.netWorth) - 20000n)); assert.equal(after.cash, '500000')
  assert.equal(BigInt(after.income ?? '0'), BigInt(t0.income ?? '0') - 20000n)
  assert.equal((await claim(port, 'reversal', 'in1')) !== undefined, true)
  await e.verify()
  await send(e, command('undo-tr', 'import.undo', { batchId: 'tr1', reason: 'Prova' }))
  assert.equal(canonical((await e.query()).totals), before, 'undo restores the replaced movement exactly')
  await e.verify()
})
