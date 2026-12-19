// Phase 04 Targeted Financial Integrity retest — the mandatory scenarios of the closure (D99–D102) on any checkout.
//   node scripts/probes/p04/integrity-retest.mjs <checkout>
// Each line is PASS or FAIL; the baseline 21c92f4 FAILs the integrity scenarios, the candidate PASSes all. Engine level,
// in-memory port; the UI and native IndexedDB scenarios are in app/p04.integrity.test.mjs and qa/native.test.mjs.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const root = process.argv[2]
const load = p => import(pathToFileURL(root + '/engine/' + p))
const { createEngine } = await load('application/engine.js')
const { memoryStore } = await load('persistence/memory.js')
const { PHASE04 } = await load('phase04/index.js')
const { command, openAccount, send } = await load('accounts/fixtures.js')
const { planningSnapshot, simulate, budgetStatus } = await load('phase04/planning.js')
const { coverage } = await load('phase03/coverage.js')

let failed = 0
const report = (ok, line) => { if (!ok) failed++; console.log((ok ? 'PASS ' : 'FAIL ') + line) }
const code = async f => { try { await f(); return 'OK' } catch (e) { return e.code ?? e.message } }
async function book() {
  const port = memoryStore({ extraStores: PHASE04.stores })
  const engine = createEngine(port, { accountsEnabled: true, clock: () => ({ today: '2026-06-10', timestamp: '2026-06-10T10:00:00.000Z' }), phase03: PHASE04 })
  const expected = await engine.context()
  const c = await engine.stageEmpty('probe', 'Europe/Rome', expected)
  await engine.activate(c.bookId, expected, c.checksum)
  for (const [id, cls] of [['equity', 'equity'], ['food', 'expense']])
    await send(engine, command('acc-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await send(engine, { ...openAccount('bank', 'current', '100000'), account: { id: 'bank', label: 'bank', class: 'asset', monetary: true, currency: 'EUR', openingDate: '2026-05-01' } })
  const scoped = async (cmd, ctx) => { ctx ??= await engine.context(); return engine.dispatch({ ...cmd, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx) }
  for (const k of ['a', 'b']) {
    await scoped({ id: 'r' + k, action: 'plan.reserve', key: k, op: 'put', expectedVersion: 0, value: { kind: 'reserve', label: k, target: null, months: null, date: null, recurrenceId: null, usable: false } })
    await scoped({ id: 'm' + k, action: 'plan.reserveMove', op: 'allocate', reserveId: k, minor: '5000' })
  }
  // What each reserve can still give, as the engine reads it: the largest release it accepts (binary search, no write kept).
  const available = async k => { let lo = 0n, hi = 5000n
    while (lo < hi) { const mid = (lo + hi + 1n) / 2n; const before = await engine.exportBackup()
      const r = await code(() => scoped({ id: `probe-${k}-${mid}-${Math.random()}`, action: 'plan.reserveMove', op: 'release', reserveId: k, minor: String(mid) }))
      if (r === 'OK') { lo = mid; await restore(before) } else hi = mid - 1n }
    return lo }
  const restore = async raw => { const ctx = await engine.context(); const p = await engine.previewRestore(raw)
    const s = await engine.stageRestore({ raw, bookId: 'r' + Math.random().toString(36).slice(2), expected: p.expected, confirmation: p.confirmation }); await engine.activate(s.bookId, p.expected, s.checksum); void ctx }
  return { engine, port, scoped, available }
}
const link = (id, eventId, reserveId, minor) => ({ id, action: 'plan.reserveUse', op: 'link', eventId, reserveId, minor })
const expense = (id, minor) => command(id, 'money.record', { movement: { type: 'expense', date: '2026-06-09', accountId: 'bank', categoryId: 'food', minor, reason: 'Spesa sintetica' } })

// 1 · 23,10 € expense covered twice
{
  const w = await book()
  await send(w.engine, expense('e1', '2310'))
  await w.scoped(link('u1', 'e1', 'a', '2310'))
  const before = await w.engine.exportBackup()
  const second = await code(() => w.scoped(link('u2', 'e1', 'b', '2310')))
  report(second === 'RESERVE_USE_EXCEEDS_EXPENSE' && await w.engine.exportBackup() === before, `P04-I01 23,10 € coperta due volte: seconda copertura ${second}, nessuna scrittura`)
}
// 2 · two legitimate coverages within the net
{
  const w = await book()
  await send(w.engine, expense('e1', '4000'))
  const r = [await code(() => w.scoped(link('u1', 'e1', 'a', '2000'))), await code(() => w.scoped(link('u2', 'e1', 'b', '2000')))]
  report(r.join() === 'OK,OK', `P04-I01 due coperture legittime 20 + 20 su 40 €: ${r.join(' + ')}`)
}
// 3 · 40 €, 20 + 20, refund 30; 4 · reversal of the refund
{
  const w = await book()
  await send(w.engine, expense('e1', '4000'))
  await w.scoped(link('u1', 'e1', 'a', '2000')); await w.scoped(link('u2', 'e1', 'b', '2000'))
  await send(w.engine, command('rf', 'money.record', { movement: { type: 'refund', date: '2026-06-10', originalId: 'e1', minor: '3000', reason: 'Reso', accountId: 'bank', categoryId: 'food' } }))
  const [a, b] = [await w.available('a'), await w.available('b')]
  report(a + b === 9000n, `D100 40 € coperti 20 + 20, rimborso 30: disponibile nelle riserve ${a} + ${b} centesimi (atteso 4500 + 4500: copertura totale 10 €)`)
  await w.scoped(command('rv', 'money.reverse', { originalId: 'rf', date: '2026-06-10', reason: 'Reso annullato' }))
  const [a2, b2] = [await w.available('a'), await w.available('b')]
  report(a2 + b2 === 6000n, `D100 storno del rimborso: disponibile ${a2} + ${b2} (atteso 3000 + 3000: coperture originarie ripristinate)`)
}
// 5–7 · two 50 € reserves on one 60 € due, liquidity 90 €; daily 0; M4 simulation
{
  const res = id => ({ id, state: 'active', def: { kind: 'reserve', label: id, recurrenceId: 'rent', usable: false }, accumulated: 5000n, history: [], uses: [] })
  const input = { today: '2026-12-10', horizon: 'month', salaryDate: null, L: 9000n, complete: true, monthConfirmed: true,
    items: [{ key: 'rent|2026-12-15', recurrenceId: 'rent', due: '2026-12-15', date: '2026-12-15', amount: 6000n, estimated: false, kind: 'due', essential: true }], reserves: [res('a'), res('b')] }
  const s = planningSnapshot(input).sts
  report(s.deficit?.amount === 1000n, `P04-I02 due riserve da 50 € sulla stessa scadenza da 60 €, liquidità 90 €: deficit ${s.deficit?.amount ?? 'nessuno'} (atteso 1000), riserve contate ${s.reserved} (atteso 4000)`)
  report(s.daily === 0n, `P04-I02 disponibilità giornaliera ${s.daily} (attesa 0)`)
  const m = simulate(input, { amount: 2000n, reserveId: 'a' })
  report(m.before.sts.deficit?.amount === 1000n && m.after.sts.deficit?.amount === 1000n && m.after.sts.daily === 0n,
    `M4 simulazione dello stesso scenario (acquisto 20 € dalla riserva a): deficit prima ${m.before.sts.deficit?.amount ?? 'nessuno'}, dopo ${m.after.sts.deficit?.amount ?? 'nessuno'} (attesi 1000, 1000)`)
}
// 11 · spending pace with the current month fully declared; 12 · monthly projection
{
  const c = coverage({ today: '2026-12-18', firstData: '2026-01-01', declaration: { since: '2026-01-01', until: null, gaps: [] } })
  const r = c.range('2026-12-01', '2026-12-18')
  // The app's rule, read from the checkout (app/src/p04/source.js): the baseline gives paceAvailable = (status ===
  // 'confirmed') of the month up to today; the candidate gives «every day up to today declared».
  const src = readFileSync(root + '/app/src/p04/source.js', 'utf8')
  const available = /paceAvailable: daysDeclared/.test(src) ? r.confirmedDays === r.days : r.status === 'confirmed'
  const b = budgetStatus({ month: '2026-12', today: '2026-12-18', value: { total: '170000', lines: [] }, lines: [{ class: 'expense', month: '2026-12', categoryId: 'food', minor: 54000n }],
    paceAvailable: available, recurring: () => ({ toDate: 12000n, month: 20000n, recorded: 12000n, open: 8000n }) })
  report(Boolean(b.pace), `P04-I03 ritmo di spesa con mese corrente dichiarato completo fino a oggi: ${b.pace ? b.pace.state : 'N/D'}`)
  report(b.projection?.available === true && b.projection.minor === 92333n, `P04-I03 proiezione di fine mese: ${b.projection?.available ? b.projection.minor : 'assente'} (attesa 92333, stima)`)
}
// 13 · autonomy after 30 days without double counting
{
  const a = planningSnapshot({ today: '2026-12-10', horizon: 'month', L: 30000n, complete: true, monthConfirmed: true,
    items: [{ key: 'rent|2026-12-20', recurrenceId: 'rent', due: '2026-12-20', date: '2026-12-20', amount: 10000n, estimated: false, kind: 'due', essential: true }],
    reserves: [{ id: 'a', state: 'active', def: { kind: 'reserve', label: 'a', recurrenceId: 'rent', usable: false }, accumulated: 10000n, history: [], uses: [] }],
    autonomy: { months: ['2026-09', '2026-10', '2026-11'], unclassified: 0n, expenses: 30000n, essential: [10000n, 10000n, 10000n] } }).autonomy
  report(a.freeAfter30 === 20, `D102 L 300, riserva 100 su impegno essenziale 100, E 100: autonomia libera dopo 30 giorni ${a.freeAfter30 / 10} mesi (attesi 2)`)
}
// 8 · concurrency on one context (in memory; native IndexedDB in P04-N2)
{
  const w = await book()
  await send(w.engine, expense('e1', '2310'))
  const ctx = await w.engine.context()
  const out = await Promise.allSettled([w.scoped(link('c1', 'e1', 'a', '2310'), ctx), w.scoped(link('c2', 'e1', 'b', '2310'), ctx)])
  const loser = out[0].status === 'fulfilled' ? link('c2', 'e1', 'b', '2310') : link('c1', 'e1', 'a', '2310')
  const resend = await code(() => w.scoped(loser))
  report(resend === 'RESERVE_USE_EXCEEDS_EXPENSE', `P04-I01 concorrenza: due conferme sullo stesso contesto, la seconda reinviata → ${resend}`)
}
// 9 · backup, restore, replay of a book with several coverages
{
  const w = await book()
  await send(w.engine, expense('e1', '4000'))
  await w.scoped(link('u1', 'e1', 'a', '2000')); await w.scoped(link('u2', 'e1', 'b', '2000'))
  await send(w.engine, command('rf', 'money.record', { movement: { type: 'refund', date: '2026-06-10', originalId: 'e1', minor: '3000', reason: 'Reso', accountId: 'bank', categoryId: 'food' } }))
  const verified = await code(() => w.engine.verify())
  const raw = await w.engine.exportBackup()
  const e2 = createEngine(memoryStore({ extraStores: PHASE04.stores }), { accountsEnabled: true, clock: () => ({ today: '2026-06-11', timestamp: '2026-06-11T10:00:00.000Z' }), phase03: PHASE04 })
  const p = await e2.previewRestore(raw)
  const s = await e2.stageRestore({ raw, bookId: 'restored', expected: p.expected, confirmation: p.confirmation })
  await e2.activate('restored', p.expected, s.checksum)
  report(verified === 'OK' && await e2.exportBackup() === raw, `Compatibilità backup, restore e replay con coperture multiple: verify ${verified}, restore identico`)
}
console.log(failed ? `${failed} FAIL` : 'ALL PASS')
