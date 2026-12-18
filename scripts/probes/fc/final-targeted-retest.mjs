// Final Targeted Fix retest — the three findings Codex reported on bb21a6c, restated on any checkout of this repository.
//   node scripts/probes/fc/final-targeted-retest.mjs <checkout>
// Each line is PASS or FAIL; FAIL on bb21a6c, PASS on the candidate. Synthetic data only.
//   FC-02 a July due of account A, the plan moved to B in August: a payment from B is refused, nothing written;
//   FC-05 4.999, 5.000, 5.001 matured weekly dues: the 4 planned dues of the next 28 days are all forecast;
//   FC-04 clearVerification without a passed replay leaves BOOK_UNVERIFIED in place.
import { pathToFileURL } from 'node:url'
const load = p => import(pathToFileURL(process.argv[2] + '/engine/' + p))
const { createEngine } = await load('application/engine.js')
const { memoryStore } = await load('persistence/memory.js')
const { PHASE03 } = await load('phase03/index.js')
const { seed, command, openAccount } = await load('accounts/fixtures.js')
const { readRadar, conditionsFor } = await load('phase03/read.js')
const { calendar, addDays, nth } = await load('phase03/radar.js')

let failed = 0
const report = (ok, line) => { if (!ok) failed++; console.log((ok ? 'PASS ' : 'FAIL ') + line) }
function engineAt(time) {
  const port = memoryStore({ extraStores: PHASE03.stores })
  const e = createEngine(port, { accountsEnabled: true, clock: () => ({ today: time.today, timestamp: time.today + 'T10:00:00.000Z' }), phase03: PHASE03 })
  // The scope as the app sends it (D87); a build without it is sent the command alone.
  const send = async cmd => { const c = await e.context(); try { return await e.dispatch({ ...cmd, scope: { activeBookId: c.activeBookId, generation: c.generation } }, c) }
    catch (error) { if (error.code === 'INVALID_COMMAND' || error.code === 'UNKNOWN_FIELD') return e.dispatch(cmd, c); throw error } }
  return { port, e, send }
}
const bill = extra => ({ label: 'Bolletta sintetica', kind: 'bill', minor: '10000', estimate: false, schedule: { anchor: '2026-07-01', frequency: 'monthly', interval: 1 },
  accountId: 'bank', cardId: null, categoryId: 'food', until: null, state: 'active', endedOn: null, ...extra })
async function setup(time, schedule) {
  const w = engineAt(time)
  await seed(w.e, 'ftr', '900000000')
  await w.send(command('cat', 'account', { account: { id: 'food', class: 'expense', label: 'Food', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await w.send(openAccount('bank2', 'current', '9000000'))
  await w.send(command('setup', 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: 0, value: bill(schedule ? { schedule } : {}) }))
  return w
}
const bookOf = async w => (await w.e.context()).activeBookId

// ---------- FC-02 ----------
{
  const time = { today: '2026-07-10' }
  const w = await setup(time)
  time.today = '2026-08-05'
  const book = await bookOf(w)
  const rec = await w.port.transaction(['records'], 'readonly', tx => tx.get('records', [book, 'recurrence:bill']))
  await w.send(command('to-b', 'meta.put', { kind: 'recurrence', key: 'bill', contract: 'lifecycle', expectedVersion: rec.version, value: { ...rec.value, accountId: 'bank2' } }))
  const before = await w.e.exportBackup()
  let code = 'ACCEPTED'
  try {
    await w.send(command('from-b', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: '2026-07-01', decision: 'confirm',
      confirmed: await conditionsFor(w.port, await bookOf(w), 'bill', '2026-07-01'),
      movement: { type: 'expense', date: time.today, minor: '10000', accountId: 'bank2', categoryId: 'food', reason: 'Pagamento da B' } }))
  } catch (error) { code = error.code }
  const unchanged = (await w.e.exportBackup()) === before
  report(code === 'OCCURRENCE_LINK_ACCOUNT' && unchanged, `FC-02 July due of A paid from B after the move: ${code}, book ${unchanged ? 'unchanged' : 'CHANGED'}`)
}

// ---------- FC-05 ----------
for (const N of [4999, 5000, 5001]) {
  const today = '2026-12-10'
  const schedule = { anchor: addDays(today, -7 * (N - 1)), frequency: 'weekly', interval: 1 }
  const w = await setup({ today }, schedule)
  const p = await readRadar(w.port, await bookOf(w))
  const planned = calendar([...p.recurrences, ...p.retired], today, 28, p.decisions, { versions: p.versions, changedOn: p.changedOn }).filter(i => i.phase === 'planned').map(i => i.due)
  const expected = [N, N + 1, N + 2, N + 3].map(n => nth(schedule, n))
  report(JSON.stringify(planned) === JSON.stringify(expected), `FC-05 ${N} matured: ${planned.length}/4 planned dues in the next 28 days`)
}

// ---------- FC-04 ----------
{
  const time = { today: '2026-07-10' }
  const w = await setup(time)
  await w.send(command('paid', 'plan.occurrence', { contract: 'd77', recurrenceId: 'bill', due: '2026-07-01', decision: 'confirm',
    confirmed: await conditionsFor(w.port, await bookOf(w), 'bill', '2026-07-01'),
    movement: { type: 'expense', date: time.today, minor: '10000', accountId: 'bank', categoryId: 'food', reason: 'Pagamento' } }))
  const id = await bookOf(w)
  await w.port.transaction(['control'], 'readwrite', async tx => { const c = await tx.get('control', 'active'); await tx.put('control', { ...c, unverified: [id] }) })
  let code = 'LIFTED'
  try { await w.e.clearVerification(await w.e.context()) } catch (error) { code = error.code }
  const still = ((await w.e.context()).unverified ?? []).includes(id)
  report(code === 'BOOK_VERIFICATION_REQUIRED' && still, `FC-04 clearVerification without a passed replay: ${code}, mark ${still ? 'kept' : 'REMOVED'}`)
  if (still) {
    await w.e.verify()
    let lifted = false
    try { lifted = await w.e.clearVerification(await w.e.context()) } catch { /* reported below */ }
    report(lifted === true, 'FC-04 after a passed replay on the same context the mark is lifted')
  }
}
process.exitCode = failed ? 1 : 0
