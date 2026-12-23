// D101 · Final Targeted Fix — the end-of-month estimate on the demo book of the Phase 04 QA build (Chromium, native
// IndexedDB), as Codex reproduced it (Phase-04-Targeted-Closure, budget-probe.mjs): at 18 December the estimate is read,
// one synthetic change is written with the real engine through a second IndexedDB connection, the page is reloaded and
// the estimate read again. Each case on a fresh browser context (a fresh demo book).
//   P = S + O + ⌊max(0, S − Rc) · (G − g) / g⌋   (planning.js): only the observed variable spending is extended; what dues
//   still owe is added once; a payment of a due is recorded spending, never extended.
// g = 18, G = 31: an unlinked variable expense of 100 € adds 100 € + 72,22 €; a due adds exactly 100 € however it is paid.
// Synthetic data only. Chromium is not Safari: physical iPhone certification NOT RUN.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import { harness, open, tap, text } from './p03-helpers.mjs'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
let h
before(async () => { h = await harness('p04d101-', '--phase04') })
after(async () => { await h?.close() })
// Independent fixture ledger in cents, derived from the synthetic commands.
function oracle(actual, S = 87299, O = 1099, Rc = 0, g = 18, G = 31) {
  const P = S + O + Math.floor(Math.max(0, S - Rc) * (G - g) / g)
  console.log({ S, O, Rc, P, actual: Number(actual.minor) })
  assert.deepEqual(actual, { spent: BigInt(S), minor: BigInt(P) })
}
const DAY = '2026-12-18T10:30:00+01:00'
const estimate = async page => {
  await tap(page, '[data-action=p04-open]'); await tap(page, '[data-action=p04-go][data-id=budget]')
  const body = await text(page)
  const hit = /Stima di fine mese: ([\d.]+),(\d{2}) €/.exec(body)
  assert.ok(hit, body)
  const spent = /([\d.]+),(\d{2}) € spesi su/.exec(body)
  const cents = m => BigInt(m[1].replace(/\./g, '') + m[2])
  return { minor: cents(hit), spent: cents(spent) }
}
// Writes with the engine of this checkout on the QA database (a second connection), then reloads the app.
async function change(page, steps) {
  await page.route('**/engine/**/*.js', async route => {
    const file = resolve(root, '.' + new URL(route.request().url()).pathname)
    if (!file.startsWith(root + sep + 'engine' + sep) || !file.endsWith('.js')) return route.abort()
    await route.fulfill({ contentType: 'text/javascript', body: await readFile(file) })
  })
  await page.evaluate(async steps => {
    const { openPhase03IndexedDB } = await import('/engine/persistence/indexed-db.js')
    const { createEngine } = await import('/engine/application/engine.js')
    const { PHASE04 } = await import('/engine/phase04/index.js')
    const { conditionsOf } = await import('/engine/phase03/settlement.js')
    const port = await openPhase03IndexedDB({ name: 'wealth-os-p04-qa' }, PHASE04)
    try {
      const e = createEngine(port, { accountsEnabled: true, phase03: PHASE04, clock: () => ({ today: '2026-12-18', timestamp: '2026-12-18T10:30:00.000Z' }) })
      const bank = (await e.accountsView()).cash[0].id
      const send = async cmd => { const ctx = await e.context(); return e.dispatch({ ...cmd, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx) }
      const fill = v => JSON.parse(JSON.stringify(v).replaceAll('"$bank"', JSON.stringify(bank)))
      for (const s of steps) {
        if (s.op === 'due') await send({ id: 'd101-' + s.key, action: 'meta.put', kind: 'recurrence', key: s.key, contract: 'lifecycle', expectedVersion: 0,
          value: { label: 'Impegno sintetico ' + s.key, kind: s.kind ?? 'bill', minor: s.minor, estimate: false, schedule: { anchor: s.date, frequency: 'monthly', interval: 1 },
            accountId: bank, cardId: null, categoryId: s.categoryId === undefined ? 'home' : s.categoryId, state: 'active', until: s.date, endedOn: null } })
        else if (s.op === 'record') await send({ id: s.id, action: 'money.record', movement: fill(s.movement) })
        else if (s.op === 'link') await send({ id: 'd101-link-' + s.key, action: 'plan.occurrence', contract: 'd77', recurrenceId: s.key, due: s.due, decision: 'link',
          eventId: s.eventId, ...(s.difference ? { difference: s.difference } : {}), confirmed: conditionsOf({ obligation: BigInt(s.obligation), covered: 0n, version: 1 }) })
        else if (s.op === 'reverse') await send({ id: s.id, action: 'money.reverse', originalId: s.originalId, date: '2026-12-18', reason: 'Storno sintetico' })
      }
    } finally { port.close() }
  }, steps)
  await page.unroute('**/engine/**/*.js')
  await page.reload(); await page.waitForSelector('.home-links')
}
const expense = (id, date, minor = '10000') => ({ op: 'record', id, movement: { type: 'expense', date, minor, accountId: '$bank', categoryId: 'home', reason: 'Pagamento sintetico' } })
async function run(steps) {
  const { ctx, page, errors } = await open(h, DAY)
  try {
    const before = await estimate(page)
    oracle(before)
    await change(page, steps)
    const after = await estimate(page)
    assert.deepEqual(errors, [])
    return { before, after, delta: after.minor - before.minor, spent: after.spent - before.spent }
  } finally { await ctx.close() }
}

// The demo at 18 December: S = 872,99 € of variable spending (no payment linked to a due), Spotify (10,99 €, due today)
// still to pay. P = 872,99 + 10,99 + ⌊872,99 · 13 / 18⌋ = 1.514,47 €. The baseline showed 1.495,54 €: it treated the
// unpaid Spotify due as already in the spent (the same defect as Codex's case), so its estimate rose by 18,93 € when
// Spotify was then paid. Here paying it leaves the estimate unchanged: a due counts once, paid or not.
test('D101-0 · the demo estimate is 1.514,47 € and paying the due of today (Spotify) does not change it', { timeout: 600000 }, async () => {
  const { ctx, page } = await open(h, DAY)
  assert.equal((await estimate(page)).minor, 151447n)
  await ctx.close()
  const r = await run([{ op: 'record', id: 'spotify-pay', movement: { type: 'expense', date: '2026-12-18', minor: '1099', cardId: 'credit-card', categoryId: 'subscriptions', reason: 'Spotify' } },
    { op: 'link', key: 'spotify', due: '2026-12-18', eventId: 'spotify-pay', obligation: '1099' }])
  oracle(r.after, 88398, 0, 1099)
  assert.deepEqual([r.spent, r.delta, r.after.minor], [1099n, 0n, 151447n])
})
const CASES = [
  // Codex: one due of 100 € matured on 5 December, not paid, nothing recorded: + 100 € exactly (Codex expected
  // 1.495,54 + 100 = 1.595,54 €; on the corrected start, 1.514,47 + 100 = 1.614,47 €). The baseline gave − 72,22 €.
  ['D101-1 impegno scaduto insoluto (caso Codex)', [{ op: 'due', key: 'overdue', date: '2026-12-05', minor: '10000' }], 10000n, 0n, 161447n],
  ['D101-2 impegno futuro del mese', [{ op: 'due', key: 'future', date: '2026-12-28', minor: '10000' }], 10000n, 0n],
  ['D101-3 impegno interamente pagato (consuntivo + 100, mai estrapolato)', [{ op: 'due', key: 'paid', date: '2026-12-05', minor: '10000' }, expense('pay-1', '2026-12-05'),
    { op: 'link', key: 'paid', due: '2026-12-05', eventId: 'pay-1', obligation: '10000' }], 10000n, 10000n],
  ['D101-4 pagamento parziale 40 € su 100 €', [{ op: 'due', key: 'part', date: '2026-12-05', minor: '10000' }, expense('pay-2', '2026-12-05', '4000'),
    { op: 'link', key: 'part', due: '2026-12-05', eventId: 'pay-2', obligation: '10000', difference: 'partial' }], 10000n, 4000n],
  ['D101-5 rimborso di 30 € del pagamento (residuo riaperto)', [{ op: 'due', key: 'ref', date: '2026-12-05', minor: '10000' }, expense('pay-3', '2026-12-05'),
    { op: 'link', key: 'ref', due: '2026-12-05', eventId: 'pay-3', obligation: '10000' },
    { op: 'record', id: 'ref-3', movement: { type: 'refund', date: '2026-12-10', originalId: 'pay-3', minor: '3000', accountId: '$bank', categoryId: 'home', reason: 'Rimborso sintetico' } }], 10000n, 7000n],
  ['D101-6 storno del pagamento (impegno di nuovo da pagare)', [{ op: 'due', key: 'rev', date: '2026-12-05', minor: '10000' }, expense('pay-4', '2026-12-05'),
    { op: 'link', key: 'rev', due: '2026-12-05', eventId: 'pay-4', obligation: '10000' }, { op: 'reverse', id: 'rev-4', originalId: 'pay-4' }], 10000n, 0n],
  ['D101-7 pagamento anticipato a dicembre di una scadenza di gennaio', [{ op: 'due', key: 'adv', date: '2027-01-05', minor: '10000' }, expense('pay-5', '2026-12-15'),
    { op: 'link', key: 'adv', due: '2027-01-05', eventId: 'pay-5', obligation: '10000' }], 10000n, 10000n],
  ['D101-8 pagamento tardivo a dicembre di una scadenza di novembre', [{ op: 'due', key: 'late', date: '2026-11-25', minor: '10000' }, expense('pay-6', '2026-12-10'),
    { op: 'link', key: 'late', due: '2026-11-25', eventId: 'pay-6', obligation: '10000' }], 10000n, 10000n],
  ['D101-9 rata di finanziamento insoluta (quota capitale, non spesa)', [{ op: 'due', key: 'loan', date: '2026-12-05', minor: '10000', kind: 'loan', categoryId: null }], 0n, 0n],
  ['D101-10 giroconto (non spesa)', [{ op: 'record', id: 'tr-7', movement: { type: 'transfer', date: '2026-12-10', minor: '10000', accountId: '$bank', to: 'cash', reason: 'Giroconto sintetico' } }], 0n, 0n]
]
for (const [name, steps, delta, spent, absolute] of CASES) {
  test(name, { timeout: 600000 }, async () => {
    const r = await run(steps)
    const paid = Number(spent)
    const outstanding = [10000, 10000, 0, 6000, 3000, 10000, 0, 0, 0, 0][CASES.findIndex(c => c[0] === name)]
    oracle(r.after, 87299 + paid, 1099 + outstanding, paid)
    assert.equal(r.spent, spent, 'consuntivo: lo speso cambia solo di ciò che è contabilizzato')
    assert.equal(r.delta, delta, `stima ${r.before.minor} → ${r.after.minor}`)
    if (absolute !== undefined) assert.equal(r.after.minor, absolute)
  })
}
test('D101-11 · a variable expense of 100 € (no due) is extended: + 100 € + 72,22 €', { timeout: 600000 }, async () => {
  const r = await run([expense('var-8', '2026-12-10')])
  oracle(r.after, 97299)
  assert.equal(r.spent, 10000n)
  assert.ok(r.delta === 17222n || r.delta === 17223n, String(r.delta))
})
// The spending on the card is the expense; settling the card from the bank only moves money: it adds nothing to the
// spent nor to the estimate, whatever the estimate was after the card expense.
test('D101-12 · settling the credit card (not spending) changes neither the spent nor the estimate', { timeout: 600000 }, async () => {
  const { ctx, page, errors } = await open(h, DAY)
  try {
    await change(page, [{ op: 'record', id: 'card-9', movement: { type: 'expense', date: '2026-12-10', minor: '5000', cardId: 'credit-card', categoryId: 'home', reason: 'Spesa sintetica con carta' } }])
    const before = await estimate(page)
    await change(page, [{ op: 'record', id: 'settle-9', movement: { type: 'settlement', date: '2026-12-18', minor: '5000', contractId: 'credit' } }])
    const after = await estimate(page)
    assert.deepEqual(errors, [])
    oracle(before, 92299)
    oracle(after, 92299)
    assert.deepEqual([after.spent - before.spent, after.minor - before.minor], [0n, 0n])
  } finally { await ctx.close() }
})
