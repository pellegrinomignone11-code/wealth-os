// Phase 07 · M0-01 — the end-of-month estimate (D101) with financings NOT linked to the Radar, on the Phase 06/07 build:
// the interest, costs and fees of a payment already made are spent once and never projected on the remaining days.
//   P = S + O + ⌊max(0, S − Rc) · 13 / 18⌋ at 18 December. S and Rc are read here from the raw stores of IndexedDB and P is
// integer arithmetic of this file; the engine is used only to write. Synthetic data only.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { context, harness, openApp, root } from './p07.helpers.mjs'

let h
before(async () => { h = await harness() })
after(() => h?.close())
const cents = m => Number(m[1].replace(/\./g, '') + m[2])
async function estimate(page) {
  for (const s of ['nav [data-tab=home]', '[data-action=p04-open]', '[data-action=p04-go][data-id=budget]']) await page.locator(s).first().click()
  await page.getByRole('heading', { name: 'Budget', exact: true }).waitFor()
  const body = (await page.locator('main').innerText()).replace(/\s+/g, ' ')
  const P = /Stima di fine mese: ([\d.]+),(\d{2}) €/.exec(body), S = /([\d.]+),(\d{2}) € spesi su/.exec(body)
  assert.ok(P && S, body)
  return { P: cents(P), S: cents(S), body }
}
// December from the raw journal: S, what is on expense accounts; Rc, the part of the payments of financings.
const raw = page => page.evaluate(() => new Promise((ok, no) => { const r = indexedDB.open('wealth-os-p06-qa'); r.onerror = () => no(r.error)
  r.onsuccess = () => { const db = r.result, out = {}, tx = db.transaction(['journal', 'accounts', 'records'])
    for (const name of ['journal', 'accounts', 'records']) { const q = tx.objectStore(name).getAll(); q.onsuccess = () => { out[name] = q.result } }
    tx.oncomplete = () => { db.close()
      const expense = new Set(out.accounts.filter(a => a.class === 'expense').map(a => a.id))
      const paid = new Set(out.records.flatMap(x => x.kind === 'p5-installment' ? [x.value.eventId] : x.kind === 'p5-financing' && x.value.disbursement ? [x.value.disbursement.eventId] : []))
      let S = 0, Rc = 0
      for (const e of out.journal) if (e.date.startsWith('2026-12')) {
        const x = e.postings.filter(p => expense.has(p.accountId)).reduce((t, p) => t + Number(p.minor), 0)
        S += x; if (paid.has(e.id) || (paid.has(e.originalId) && ['reversal', 'refund'].includes(e.kind))) Rc += x
      }
      ok({ S, Rc }) } } }))
async function write(page, steps) {
  await page.route('**/engine/**/*.js', async route => {
    const file = resolve(root, '.' + new URL(route.request().url()).pathname)
    if (!file.startsWith(resolve(root) + sep + 'engine' + sep)) return route.abort()
    await route.fulfill({ contentType: 'text/javascript', body: await readFile(file) }) })
  await page.evaluate(async steps => {
    const { openPhase03IndexedDB } = await import('/engine/persistence/indexed-db.js'), { createEngine } = await import('/engine/application/engine.js')
    const { PHASE06 } = await import('/engine/phase06/index.js'), { readRows, wealthModel } = await import('/engine/phase05/read.js')
    const port = await openPhase03IndexedDB({ name: 'wealth-os-p06-qa' }, PHASE06)
    try {
      const e = createEngine(port, { accountsEnabled: true, phase03: PHASE06, clock: () => ({ today: '2026-12-18', timestamp: '2026-12-18T10:30:00.000Z' }) })
      for (const step of steps) {
        const command = { ...step }, c = await e.context()
        if (command.expectedVersion === null) command.expectedVersion = wealthModel(await readRows(port), '2026-12-18').financings.find(f => f.id === command.financingId).version
        await e.dispatch({ ...command, scope: { activeBookId: c.activeBookId, generation: c.generation } }, c)
      }
      await e.verify()
    } finally { port.close() }
  }, steps)
  await page.unroute('**/engine/**/*.js'); await page.reload(); await page.waitForSelector('.home-links')
}
const O = 1099 // the only due of the demo still to pay in December
const projected = ({ S, Rc }) => S + O + Math.floor(Math.max(0, S - Rc) * 13 / 18)
async function scenario(steps, { spent, estimate: delta }) {
  const { ctx, page } = await context(h, { date: '2026-12-18T10:30:00+01:00', deviceScaleFactor: 1 })
  await openApp(h, page)
  const a = await estimate(page), before = await raw(page)
  assert.deepEqual([a.S, a.P], [before.S, projected(before)], 'the demo book')
  assert.ok(before.Rc > 0, 'the demo has payments of financings not linked to the Radar')
  if (steps) await write(page, steps)
  const b = await estimate(page), now = await raw(page)
  assert.deepEqual([b.S, b.P], [now.S, projected(now)])
  assert.deepEqual([b.S - a.S, b.P - a.P], [spent, delta])
  assert.deepEqual(page.errors, [])
  await ctx.close()
  return b
}
const terms = { from: '2026-12-01', rate: '0', rateType: 'fixed', m: 12, n: 6, firstDue: '2026-12-10', payment: '10000', cost: '0', buyout: '0' }
const financing = (nature, extra = {}) => ({ id: 'fin', action: 'wealth.financing', financingId: 'probe', expectedVersion: 0, value: { nature, label: 'Finanziamento di prova', assets: [] }, terms, ...extra })
const loan = financing('loan', { open: { date: '2026-12-01', balance: '60000', equityId: 'equity' } })
const pay = (principal, interest, cost) => ({ id: 'pay', action: 'wealth.installment', financingId: 'probe', expectedVersion: null, dueKey: '2026-12-10', date: '2026-12-10', principal, interest, cost, settlementId: 'bank' })
const T = (name, ...args) => test('M0-01 · ' + name, { timeout: 180000 }, () => scenario(...args))

describe('stima di fine mese con finanziamenti non collegati al Radar', { concurrency: 3 }, () => {
  T('canone di leasing pagato: +100,00 €, non +172,22 €', [financing('leasing'), pay('0', '0', '10000')], { spent: 10000, estimate: 10000 })
  T('interessi e costi di una rata: solo la spesa, una volta', [loan, pay('7000', '2000', '1000')], { spent: 3000, estimate: 3000 })
  T('costo di un rimborso anticipato: una volta', [loan, { id: 'pre', action: 'wealth.prepay', financingId: 'probe', expectedVersion: null, date: '2026-12-12', amount: '20000', cost: '1800', settlementId: 'bank' }], { spent: 1800, estimate: 1800 })
  T('costi di una nuova erogazione: una volta', [financing('loan', { terms: { ...terms, firstDue: '2027-01-10' }, disburse: { date: '2026-12-05', debt: '60000', costs: '3600', received: '56400', settlementId: 'bank', costAccountId: null, reason: '' } })], { spent: 3600, estimate: 3600 })
  T('canone annullato: la stima torna quella di prima', [financing('leasing'), pay('0', '0', '10000'), { id: 'back', action: 'money.reverse', originalId: 'pay', date: '2026-12-18', reason: 'Prova' }], { spent: 0, estimate: 0 })
  T('una spesa variabile continua a dare il ritmo: +172,22 €', [{ id: 'x', action: 'money.record', movement: { type: 'expense', date: '2026-12-10', minor: '10000', accountId: 'bank', categoryId: 'home', reason: 'Prova' } }], { spent: 10000, estimate: 17222 })
  test('M0-01 · una rata ancora da pagare nel mese è dichiarata, non stimata', { timeout: 180000 }, async () => {
    const due = 'Le rate dei finanziamenti ancora da pagare questo mese non sono incluse.'
    const open = await scenario([financing('leasing', { terms: { ...terms, firstDue: '2026-12-28' } })], { spent: 0, estimate: 0 })
    assert.ok(open.body.includes(due), open.body)
  })
})
