// FC-04 retest (Codex compat-browser.mjs / compat-27be-browser.mjs, strict): a REAL earlier build (85927fd or 27be097,
// checked out at <old>) writes a book its D77 rules accept and this build cannot replay, and keeps its connection open
// while this build (<candidate>) opens the same database. Synthetic data only.
//   node scripts/probes/fc/d83-cross-build.mjs <candidate> <old> <85927fd|27be097>
// PASS on the candidate: the barrier closes the earlier connection (CONNECTION_CLOSED), it can never reopen the database
// (INCOMPATIBLE_DATABASE), a tab of it that does not answer versionchange keeps the upgrade pending (onBlocked, never
// reported as done), no write reaches the book before the guard (BOOK_UNVERIFIED), the book is protected, kept, and
// the explicit reset works. FAIL on 0c44ada (no barrier: the earlier connection writes after the guard).
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
const [candidate, old, build] = process.argv.slice(2)
assert.ok(candidate && old && ['85927fd', '27be097'].includes(build), 'usage: <candidate> <old> <85927fd|27be097>')
const { chromium } = await import(pathToFileURL(join(candidate, 'node_modules/playwright/index.mjs')))
const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1').pathname
  if (u === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>FC-04</title>')
  const [, key, ...parts] = u.split('/')
  const base = key === 'old' ? old : key === 'new' ? candidate : null
  if (!base) return res.writeHead(404).end()
  const file = resolve(base, ...parts)
  if (!file.startsWith(resolve(base) + sep) || !file.endsWith('.js')) return res.writeHead(404).end()
  let body
  try { body = await readFile(file) } catch { return res.writeHead(404).end() }
  res.writeHead(200, { 'content-type': 'text/javascript' }).end(body)
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
let browser
try {
  browser = await chromium.launch()
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:' + server.address().port)
  const result = await page.evaluate(async build => {
    const load = async key => ({ ...await import(`/${key}/engine/application/engine.js`), ...await import(`/${key}/engine/persistence/indexed-db.js`),
      ...await import(`/${key}/engine/phase03/index.js`), ...await import(`/${key}/engine/accounts/fixtures.js`), ...(key === 'new' ? await import('/new/engine/phase03/guard.js') : {}) })
    const a = await load('old'), b = await load('new')
    const clock = () => ({ today: '2026-07-10', timestamp: '2026-07-10T10:00:00.000Z' })
    const mk = async (tool, name, onBlocked) => {
      const port = await tool.openPhase03IndexedDB({ name, ...(onBlocked ? { onBlocked } : {}) }, tool.PHASE03)
      return { port, e: tool.createEngine(port, { accountsEnabled: true, phase03: tool.PHASE03, clock }) }
    }
    const ask = async f => { try { await f(); return 'OK' } catch (e) { return e.code ?? e.name ?? e.message } }
    const income = (tool, id) => tool.command(id, 'money.record', { movement: { type: 'income', date: '2026-07-10', minor: '100', accountId: 'bank', categoryId: 'income', reason: 'Synthetic' } })
    const name = 'fc04-' + build
    await new Promise(r => { const d = indexedDB.deleteDatabase(name); d.onsuccess = d.onerror = r })
    // The earlier build writes its book (the incompatible sequence Codex used for that build).
    const { e: legacy, port: lp } = await mk(a, name)
    await a.seed(legacy, 'legacy', '50000')
    await a.send(legacy, a.command('food', 'account', { account: { id: 'food', class: 'expense', currency: 'EUR', label: 'Food', openingDate: '2000-01-01', monetary: false } }))
    await a.send(legacy, a.command('rec', 'meta.put', { kind: 'recurrence', key: 'bill', expectedVersion: 0, value: { label: 'Bill', kind: 'bill', minor: '1299', estimate: false,
      schedule: { anchor: '2026-07-01', frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'food', until: null, state: 'active', endedOn: null } }))
    const pay = (id, n, part, date = '2026-07-10') => a.command(id, 'plan.occurrence', { recurrenceId: 'bill', due: '2026-07-01', contract: 'd77', decision: 'confirm',
      ...(part ? { difference: 'partial' } : {}), movement: { type: 'expense', date, minor: n, accountId: 'bank', categoryId: 'food', reason: 'Synthetic' } })
    await a.send(legacy, pay('p1', '500', true))
    await a.send(legacy, pay('p2', '300', true))
    if (build === '85927fd') { await a.send(legacy, a.command('reverse', 'money.reverse', { originalId: 'p1', date: '2026-07-10', reason: 'Synthetic reversal' })); await a.send(legacy, pay('p3', '499', false)) }
    else await a.send(legacy, pay('p3', '499', false, '2026-07-06'))
    const oldReplay = await ask(() => legacy.verify())
    // A second tab of the earlier build that never answers versionchange (raw connection at its version).
    const stubborn = await new Promise((res, rej) => { const r = indexedDB.open(name, 3); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
    const blocked = []
    let done = false
    const opening = mk(b, name, info => blocked.push(info.version)).then(x => { done = true; return x })
    await new Promise(r => setTimeout(r, 500))
    const pendingWhileBlocked = !done
    const oldClosedMeanwhile = await ask(() => a.send(legacy, income(a, 'old-while-blocked'))) // the polite tab closed on versionchange
    stubborn.close()
    const { e: fresh, port: fp } = await opening
    const unguarded = await ask(() => b.send(fresh, income(b, 'new-before-guard')))
    const guard = await b.guardBook(fresh, fp)
    const protectedContext = await fresh.context()
    const oldWrite = await ask(() => a.send(legacy, income(a, 'old-after-guard')))
    const oldReopen = await ask(() => a.openPhase03IndexedDB({ name }, a.PHASE03))
    const oldAdvanced = (await fresh.context()).revision > protectedContext.revision
    const writeExisting = await ask(() => b.send(fresh, income(b, 'new-after-guard')))
    const replacement = await fresh.stageEmpty('explicit-reset', 'Europe/Rome', await fresh.context())
    await fresh.activate('explicit-reset', await fresh.context(), replacement.checksum)
    const priorRetained = (await fresh.catalog()).books.some(x => x.id === 'legacy' && x.status === 'retained')
    const resetWrite = await ask(() => b.send(fresh, b.command('reset-food', 'account', { account: { id: 'food', class: 'expense', currency: 'EUR', label: 'Food', openingDate: '2000-01-01', monetary: false } })))
    fp.close(); lp.close()
    return { oldReplay, blocked, pendingWhileBlocked, oldClosedMeanwhile, unguarded, guard: guard.state, reason: guard.reason, oldWrite, oldReopen, oldAdvanced, writeExisting, priorRetained, resetWrite }
  }, build)
  console.log(JSON.stringify({ build, ...result }, null, 2))
  assert.equal(result.oldReplay, 'OK', 'the earlier build accepts its own book')
  assert.deepEqual(result.blocked, [4], 'the upgrade is blocked by the tab that keeps the connection')
  assert.equal(result.pendingWhileBlocked, true, 'a blocked upgrade is never reported as done')
  assert.equal(result.unguarded, 'BOOK_UNVERIFIED', 'no write before the first verification, this engine included')
  assert.equal(result.guard, 'protected')
  assert.equal(result.oldWrite, 'CONNECTION_CLOSED', 'the earlier connection writes nothing after the barrier')
  assert.equal(result.oldReopen, 'INCOMPATIBLE_DATABASE', 'the earlier build never reopens the database')
  assert.equal(result.oldAdvanced, false)
  assert.equal(result.writeExisting, 'BOOK_PROTECTED')
  assert.equal(result.priorRetained, true)
  assert.equal(result.resetWrite, 'OK')
  console.log('PASS FC-04 cross-build', build)
} finally { await browser?.close(); server.closeAllConnections(); await new Promise(r => server.close(r)) }
