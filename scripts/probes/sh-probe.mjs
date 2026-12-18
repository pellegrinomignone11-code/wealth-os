// Phase 03 · Structural Hardening — structural probe, one scenario per point of the mandate (17/12/2026).
// The Structural Closure Gate report and its probes were not available to this session: these scenarios are written
// from the mandate itself. Each asserts the CORRECTED behaviour and prints PASS or FAIL, so the same file shows the
// defects on the baseline (FAIL) and their correction on the candidate (PASS).
//   node scripts/probes/sh-probe.mjs <root>     (root: the checkout under test; fixtures are read from this file's tree)
// Only public engine commands, radar.calendar and the store are used, so the probe runs on both builds. Synthetic data.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = process.argv[2]
const fixtures = fileURLToPath(new URL('../../engine/phase03/fixtures/', import.meta.url))
const mod = file => import(pathToFileURL(root + '/engine/' + file))
const { createEngine } = await mod('application/engine.js')
const { memoryStore } = await mod('persistence/memory.js')
const { command, seed, send: send0 } = await mod('accounts/fixtures.js')
const { PHASE03 } = await mod('phase03/index.js')
const R = await mod('phase03/radar.js')
const { allocateRefund, text } = await mod('phase03/allocation.js')
const modern = existsSync(root + '/engine/phase03/read.js')
const read = modern ? await mod('phase03/read.js') : null
const bound = modern ? (await mod('phase03/qa/bound.js')).bound : (e => e)

let today = '2026-06-01'
async function book() {
  today = '2026-06-01'
  const port = memoryStore({ extraStores: PHASE03.stores })
  const e = bound(createEngine(port, { accountsEnabled: true, clock: () => ({ today, timestamp: today + 'T10:00:00.000Z' }), phase03: PHASE03 }), port)
  await seed(e, 'sh', '900000')
  await send0(e, command('cat-subs', 'account', { account: { id: 'subs', class: 'expense', label: 'subs', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  return { e, port }
}
const send = (e, cmd) => send0(e, cmd)
const value = (key, minor, anchor, extra = {}) => ({ label: key, kind: 'subscription', minor, estimate: false, schedule: { anchor, frequency: 'monthly', interval: 1 },
  accountId: 'bank', cardId: null, categoryId: 'subs', until: null, state: 'active', endedOn: null, ...extra })
async function plan(ctx, key, minor, anchor) { await send(ctx.e, command('rec-' + key, 'meta.put', { kind: 'recurrence', key, expectedVersion: 0, value: value(key, minor, anchor) })) }
async function edit(ctx, key, version, changes, id) {
  const old = await record(ctx.port, key)
  await send(ctx.e, command(id, 'meta.put', { kind: 'recurrence', key, expectedVersion: version, value: { ...old.value, ...changes } }))
}
const bookOf = async port => port.transaction(['control'], 'readonly', async tx => (await tx.get('control', 'active')).activeBookId)
const record = async (port, key) => port.transaction(['control', 'records'], 'readonly', async tx => tx.get('records', [(await tx.get('control', 'active')).activeBookId, 'recurrence:' + key]))
const occ = (ctx, id, key, due, fields) => send(ctx.e, command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: key, due, ...fields }))
const pay = (ctx, id, key, due, date, minor, extra = {}) => occ(ctx, id, key, due, { decision: 'confirm', ...extra,
  movement: { type: 'expense', date, minor, accountId: 'bank', categoryId: 'subs', reason: 'Pagamento sintetico' } })
const reverse = (ctx, id, originalId) => send(ctx.e, command(id, 'money.reverse', { originalId, date: today, reason: 'Storno sintetico' }))
const refund = (ctx, id, originalId, minor, gross) => {
  const list = [{ categoryId: 'subs', minor: BigInt(gross) }]
  return send(ctx.e, command(id, 'money.record', { movement: { type: 'refund', date: today, minor, reason: 'Rimborso sintetico', originalId,
    confirmed: { version: 0, residuals: text(list), parts: text(allocateRefund(BigInt(minor), list)) } } }))
}
// The Radar as the app of each build reads it.
async function plans(port) {
  const id = await bookOf(port)
  if (modern) return read.readRadar(port, id)
  return port.transaction(['records', 'claims', 'journal', 'accounts'], 'readonly', async tx => {
    const records = await tx.list('records', [id])
    const recurrences = records.filter(r => r.kind === 'recurrence' && r.state === 'active').map(r => ({ id: r.key, version: r.version, ...r.value }))
    const decisions = {}
    for (const c of await tx.list('claims', [id, 'occurrence'])) { const i = c.key.lastIndexOf(':'); (decisions[c.key.slice(0, i)] ??= {})[c.key.slice(i + 1)] = c.value?.state === 'reopened' ? undefined : c.value }
    const classes = new Map((await tx.list('accounts', [id])).map(a => [a.id, a.class]))
    for (const r of recurrences) for (const [due, d] of Object.entries(decisions[r.id] ?? {})) {
      if (!d || !['confirmed', 'linked', 'partial'].includes(d.state)) continue
      const facts = new Map()
      for (const p of d.payments ?? [{ eventId: d.eventId }]) {
        const ev = await tx.get('journal', [id, p.eventId], 'eventId'); if (!ev) continue
        const refunded = Object.values((await tx.get('claims', [id, 'refund-total', p.eventId]))?.value ?? {}).reduce((t, v) => t + BigInt(v), 0n)
        facts.set(p.eventId, { kind: ev.kind, date: ev.date, reversed: Boolean(await tx.get('claims', [id, 'reversal', p.eventId])),
          net: ev.postings.reduce((t, l) => classes.get(l.accountId) === 'expense' ? t + BigInt(l.minor) : t, 0n) - refunded, account: ev.postings.some(l => l.accountId === 'bank') })
      }
      decisions[r.id][due] = { ...d, integrity: R.associationState(r, d, facts) }
    }
    return { recurrences, retired: [], decisions, versions: {}, changedOn: {} }
  })
}
async function radar(port, days = 30) {
  const p = await plans(port)
  return R.calendar([...p.recurrences, ...(p.retired ?? [])], today, days, p.decisions, { versions: p.versions, changedOn: p.changedOn })
}
const dues = (items, key) => items.filter(i => i.recurrenceId === key).map(i => [i.due, i.status, i.amount])
const codeOf = promise => promise.then(() => 'OK', error => error.code ?? String(error))
const claim = (port, type, key) => port.transaction(['control', 'claims'], 'readonly', async tx => (await tx.get('claims', [(await tx.get('control', 'active')).activeBookId, type, key]))?.value)

let failures = 0
async function scenario(id, text_, run) {
  try { await run(); console.log(`PASS ${id} · ${text_}`) } catch (error) { failures++; console.log(`FAIL ${id} · ${text_} — ${process.env.FULL ? error.message : error.message.split('\n')[0]}`) }
}

await scenario('SH-01', '§1 una scadenza maturata e non decisa resta rilevabile oltre la finestra di 62 giorni', async () => {
  const ctx = await book(); await plan(ctx, 'gym', '3900', '2026-06-05')
  today = '2026-09-20'
  const got = dues(await radar(ctx.port), 'gym').filter(([due]) => due <= today)
  assert.deepEqual(got, [['2026-06-05', 'overdue', 3900n], ['2026-07-05', 'overdue', 3900n], ['2026-08-05', 'overdue', 3900n], ['2026-09-05', 'overdue', 3900n]])
})
await scenario('SH-02', '§1 sospensione successiva: le scadenze maturate prima restano, nessuna durante la pausa', async () => {
  const ctx = await book(); await plan(ctx, 'ins', '2000', '2026-06-10')
  today = '2026-07-15'; await edit(ctx, 'ins', 1, { state: 'suspended' }, 'ins-pause')
  today = '2026-10-01'
  assert.deepEqual(dues(await radar(ctx.port), 'ins'), [['2026-06-10', 'overdue', 2000n], ['2026-07-10', 'overdue', 2000n]])
})
await scenario('SH-03', '§1 riattivazione: nessuna scadenza retroattiva del periodo sospeso', async () => {
  const ctx = await book(); await plan(ctx, 'ins', '2000', '2026-06-10')
  today = '2026-07-15'; await edit(ctx, 'ins', 1, { state: 'suspended' }, 'ins-pause')
  today = '2026-10-01'; await edit(ctx, 'ins', 2, { state: 'active' }, 'ins-resume')
  today = '2026-10-20'
  assert.deepEqual(dues(await radar(ctx.port), 'ins').filter(([due]) => due <= today), [['2026-06-10', 'overdue', 2000n], ['2026-07-10', 'overdue', 2000n], ['2026-10-10', 'overdue', 2000n]])
})
await scenario('SH-04', '§1 terminazione: le scadenze maturate prima della fine restano dovute', async () => {
  const ctx = await book(); await plan(ctx, 'tv', '1500', '2026-06-15')
  today = '2026-07-20'; await edit(ctx, 'tv', 1, { state: 'ended', endedOn: '2026-07-20' }, 'tv-end')
  today = '2026-10-01'
  assert.deepEqual(dues(await radar(ctx.port), 'tv'), [['2026-06-15', 'overdue', 1500n], ['2026-07-15', 'overdue', 1500n]])
})
await scenario('SH-05', '§1 nuovo calendario: nessuna scadenza retroattiva, le maturate del vecchio restano', async () => {
  const ctx = await book(); await plan(ctx, 'net', '1299', '2026-06-30')
  today = '2026-08-10'
  const old = await record(ctx.port, 'net')
  await edit(ctx, 'net', 1, { schedule: { ...old.value.schedule, anchor: '2026-06-15' } }, 'net-move')
  assert.deepEqual(dues(await radar(ctx.port), 'net').filter(([due]) => due <= '2026-08-20'), [['2026-06-30', 'overdue', 1299n], ['2026-07-30', 'overdue', 1299n], ['2026-08-15', 'due', 1299n]])
})
await scenario('SH-06', '§1 importo modificato: le scadenze maturate e il residuo restano all’importo maturato', async () => {
  const ctx = await book(); await plan(ctx, 'ele', '5000', '2026-06-20')
  today = '2026-06-21'; await pay(ctx, 'e1', 'ele', '2026-06-20', '2026-06-21', '2000', { difference: 'partial' })
  today = '2026-07-25'; await edit(ctx, 'ele', 1, { minor: '7000' }, 'ele-up')
  assert.deepEqual(dues(await radar(ctx.port), 'ele').filter(([due]) => due <= today), [['2026-06-20', 'partial', 3000n], ['2026-07-20', 'overdue', 5000n]])
})
await scenario('SH-07', '§2 rimborso dopo il saldo: residuo dovuto regolarizzabile con un nuovo pagamento', async () => {
  const ctx = await book(); await plan(ctx, 'ph', '3000', '2026-06-25')
  today = '2026-06-26'; await pay(ctx, 'f1', 'ph', '2026-06-25', '2026-06-25', '3000')
  today = '2026-06-28'; await refund(ctx, 'rf1', 'f1', '1000', '3000')
  assert.deepEqual(dues(await radar(ctx.port), 'ph').filter(([due]) => due <= today), [['2026-06-25', 'verify', 1000n]])
  assert.equal(await codeOf(pay(ctx, 'f2', 'ph', '2026-06-25', '2026-06-28', '1000')), 'OK', 'the residue is paid, no difference to choose')
  assert.deepEqual(dues(await radar(ctx.port), 'ph').filter(([due]) => due <= today), [])
})
await scenario('SH-08', '§2 storno di uno fra più pagamenti di una scadenza saldata: residuo regolarizzabile', async () => {
  const ctx = await book(); await plan(ctx, 'gas', '3000', '2026-06-25')
  today = '2026-06-26'
  await pay(ctx, 'g1', 'gas', '2026-06-25', '2026-06-25', '1000', { difference: 'partial' })
  await pay(ctx, 'g2', 'gas', '2026-06-25', '2026-06-26', '2000')
  await reverse(ctx, 'rg1', 'g1')
  assert.deepEqual(dues(await radar(ctx.port), 'gas').filter(([due]) => due <= today), [['2026-06-25', 'verify', 1000n]])
  assert.equal(await codeOf(pay(ctx, 'g3', 'gas', '2026-06-25', '2026-06-26', '1000')), 'OK')
  assert.equal((await claim(ctx.port, 'occurrence', 'gas:2026-06-25')).minor, '3000')
})
await scenario('SH-09', '§2 chiusura esplicita al coperto dopo un rimborso (decisione della persona)', async () => {
  const ctx = await book(); await plan(ctx, 'web', '3000', '2026-06-25')
  today = '2026-06-26'; await pay(ctx, 'w1', 'web', '2026-06-25', '2026-06-25', '3000')
  await refund(ctx, 'rw1', 'w1', '500', '3000')
  assert.equal(await codeOf(occ(ctx, 'w-settle', 'web', '2026-06-25', { decision: 'settle' })), 'OK')
  assert.deepEqual(dues(await radar(ctx.port), 'web').filter(([due]) => due <= today), [])
  assert.deepEqual([(await claim(ctx.port, 'occurrence', 'web:2026-06-25')).minor, (await claim(ctx.port, 'occurrence', 'web:2026-06-25')).difference], ['2500', 'final'])
})
await scenario('SH-10', '§3 D68: una conferma preparata prima di uno storno concorrente viene rifiutata, nulla scritto', async () => {
  const ctx = await book(); await plan(ctx, 'car', '4000', '2026-06-25')
  today = '2026-06-26'; await pay(ctx, 'c1', 'car', '2026-06-25', '2026-06-25', '1000', { difference: 'partial' })
  // The person opens the due: 3000 still owed. Meanwhile another tab reverses the partial payment.
  const shown = modern ? await read.conditionsFor(ctx.port, await bookOf(ctx.port), 'car', '2026-06-25') : undefined
  await reverse(ctx, 'rc1', 'c1')
  const before = await ctx.e.exportBackup()
  const outcome = await codeOf(pay(ctx, 'c2', 'car', '2026-06-25', '2026-06-26', '3000', { ...(shown ? { confirmed: shown } : {}) }))
  assert.equal(outcome, 'OCCURRENCE_CONDITIONS_CHANGED')
  assert.equal(await ctx.e.exportBackup(), before)
})
await scenario('SH-11', '§3 D68: una riga C3 preparata prima di un pagamento concorrente rifiuta l’intero lotto', async () => {
  const ctx = await book(); await plan(ctx, 'isp', '2500', '2026-06-25')
  today = '2026-06-26'
  const shown = modern ? await read.conditionsFor(ctx.port, await bookOf(ctx.port), 'isp', '2026-06-25') : undefined
  await pay(ctx, 'i1', 'isp', '2026-06-25', '2026-06-25', '1000', { difference: 'partial' })
  const before = await ctx.e.exportBackup()
  const outcome = await codeOf(send(ctx.e, command('imp1', 'import.batch', { contract: 'd77', batch: { target: { accountId: 'bank' }, profileId: null, label: 'Estratto', namespace: 'csv',
    counts: { rows: 1, duplicates: 0, errors: 0, skipped: 0 } }, rows: [{ ref: 0, op: 'create', source: { key: 'row:0123456789abcdef' },
    movement: { type: 'expense', date: '2026-06-26', minor: '2500', accountId: 'bank', categoryId: 'subs', reason: 'ISP' },
    occurrence: { recurrenceId: 'isp', due: '2026-06-25', ...(shown ? { confirmed: shown } : {}) } }] })))
  assert.equal(outcome, 'OCCURRENCE_CONDITIONS_CHANGED')
  assert.equal(await ctx.e.exportBackup(), before)
})
await scenario('SH-12', '§3 idempotenza: lo stesso comando reinviato restituisce la ricevuta, nessuna seconda scrittura', async () => {
  const ctx = await book(); await plan(ctx, 'mob', '1000', '2026-06-25')
  today = '2026-06-26'
  const cmd = command('m1', 'plan.occurrence', { contract: 'd77', recurrenceId: 'mob', due: '2026-06-25', decision: 'confirm',
    movement: { type: 'expense', date: '2026-06-25', minor: '1000', accountId: 'bank', categoryId: 'subs', reason: 'Mobile' } })
  const first = await send(ctx.e, cmd)
  const raw = await ctx.e.exportBackup()
  const again = await send(ctx.e, cmd)
  assert.deepEqual([again.id, again.eventIds, again.retry], [first.id, first.eventIds, true])
  assert.equal(await ctx.e.exportBackup(), raw)
})
await scenario('SH-13', '§5 parziali fuori ordine: «pagato il» è l’ultima data economica, ordine di registrazione conservato', async () => {
  const ctx = await book(); await plan(ctx, 'gym2', '3900', '2026-07-03')
  today = '2026-07-10'
  await pay(ctx, 'o1', 'gym2', '2026-07-03', '2026-07-09', '2000', { difference: 'partial' })
  await pay(ctx, 'o2', 'gym2', '2026-07-03', '2026-07-05', '1900')
  const c = await claim(ctx.port, 'occurrence', 'gym2:2026-07-03')
  assert.deepEqual(c.payments.map(p => [p.eventId, p.date]), [['o1', '2026-07-09'], ['o2', '2026-07-05']])
  const p = await plans(ctx.port)
  const view = R.occurrenceView(p.recurrences.find(r => r.id === 'gym2'), '2026-07-03', today, p.decisions.gym2)
  assert.equal(view.paidOn, '2026-07-09')
})
await scenario('SH-14', '§1 piano eliminato: la scadenza pagata in parte resta dovuta', async () => {
  const ctx = await book(); await plan(ctx, 'gym3', '3000', '2026-06-25')
  today = '2026-06-26'; await pay(ctx, 'q1', 'gym3', '2026-06-25', '2026-06-25', '1000', { difference: 'partial' })
  await send(ctx.e, command('gym3-del', 'meta.retire', { kind: 'recurrence', key: 'gym3', expectedVersion: 1 }))
  assert.deepEqual(dues(await radar(ctx.port), 'gym3'), [['2026-06-25', 'partial', 2000n]])
})
await scenario('SH-15', '§4 D83: un libro di una build precedente non riproducibile viene protetto prima di ogni scrittura', async () => {
  const dump = JSON.parse(readFileSync(fixtures + 'prev-85927fd-reversed-partial.json'))
  const port = memoryStore({ extraStores: PHASE03.stores })
  await port.transaction(Object.keys(dump.rows), 'readwrite', async tx => { for (const [s, rows] of Object.entries(dump.rows)) for (const r of rows) await tx.put(s, r) })
  today = dump.today
  const e = createEngine(port, { accountsEnabled: true, clock: () => ({ today, timestamp: today + 'T11:00:00.000Z' }), phase03: PHASE03 })
  assert.ok(existsSync(root + '/engine/phase03/guard.js'), 'no guard in this build: the book takes new writes')
  const { guardBook } = await mod('phase03/guard.js')
  assert.equal((await guardBook(e, port)).state, 'protected')
  assert.equal(await codeOf(send0(e, command('after', 'money.record', { movement: { type: 'expense', date: today, minor: '100', accountId: 'bank', categoryId: 'subs', reason: 'Dopo' } }))), 'BOOK_PROTECTED')
})
await scenario('SH-16', '§1 nessuna duplicazione: una scadenza rinviata compare una sola volta', async () => {
  const ctx = await book(); await plan(ctx, 'dup', '1000', '2026-06-25')
  today = '2026-07-20'
  await occ(ctx, 'd1', 'dup', '2026-07-25', { decision: 'postpone', date: '2026-08-02' })
  const items = (await radar(ctx.port, 40)).filter(i => i.recurrenceId === 'dup')
  const list = items.map(i => i.due)
  assert.equal(new Set(list).size, list.length)
  assert.deepEqual(items.map(i => [i.due, i.date]), [['2026-06-25', '2026-06-25'], ['2026-07-25', '2026-08-02'], ['2026-08-25', '2026-08-25']])
})
console.log(failures ? `${failures} FAIL` : 'ALL PASS')
process.exitCode = failures ? 1 : 0
