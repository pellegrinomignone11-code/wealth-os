// Phase 07 M3 (D146) — web hygiene of the built page: policy active, no request outside the origin, no synthetic
// financial data outside IndexedDB and the exported files, honest texts. Chromium.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { policy } from './csp.mjs'
import { context, harness, more, openApp, root, rows, shot } from './p07.helpers.mjs'

let h
before(async () => { h = await harness() })
after(() => h?.close())

test('P07-IG1 · CSP attiva: script iniettati, eval, richieste e immagini esterne bloccati; nessuna richiesta esterna dell’app', { timeout: 120000 }, async () => {
  const html = readFileSync(join(h.dir, 'index.html'), 'utf8')
  const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)[1]
  assert.equal(meta, policy(html), 'the hashes are those of this very page')
  assert.doesNotMatch(/script-src ([^;]+)/.exec(meta)[1], /unsafe|https?:|\*/)
  assert.match(meta, /default-src 'none'/)
  const { ctx, page } = await context(h)
  await openApp(h, page)
  const blocked = await page.evaluate(async () => {
    const seen = []
    document.addEventListener('securitypolicyviolation', e => seen.push(e.effectiveDirective))
    const script = document.createElement('script'); script.textContent = 'window.injected = 1'; document.body.append(script)
    await new Promise(ok => setTimeout(ok, 0)) // out of the debugger's own evaluation, which is exempt from the policy
    let evaluated = 'ran'; try { new Function('return 1')() } catch { evaluated = 'blocked' }
    const fetched = await fetch('https://example.com/').then(() => 'sent', () => 'blocked')
    const image = new Image(); image.src = 'https://example.com/x.png'; await new Promise(ok => { image.onerror = image.onload = ok })
    await new Promise(ok => setTimeout(ok, 50))
    return { injected: window.injected ?? null, evaluated, fetched, seen: [...new Set(seen)].sort() }
  })
  assert.deepEqual(blocked, { injected: null, evaluated: 'blocked', fetched: 'blocked', seen: ['connect-src', 'img-src', 'script-src', 'script-src-elem'] })
  await ctx.close()
})

test('P07-IG2 · nessun dato finanziario in localStorage, sessionStorage, cookie, cache, URL, titolo o console', { timeout: 120000 }, async () => {
  const { ctx, page } = await context(h)
  await openApp(h, page)
  for (const tab of ['accounts', 'wealth', 'more', 'home']) { const t = page.locator(`nav [data-tab=${tab}]`); if (await t.count()) { await t.click(); await page.waitForTimeout(200) } }
  await more(page, 'Sicurezza dei dati'); await page.waitForSelector('[data-backup-status]')
  const audit = await rows(page, 'audit'), accounts = await rows(page, 'accounts')
  const labels = new Set(accounts.map(a => a.label).filter(l => l && l.length > 6)), amounts = new Set()
  for (const { command } of audit) { const m = command.movement; if (m?.minor?.length >= 5) amounts.add(m.minor); for (const k of ['merchant', 'reason', 'note']) if (typeof m?.[k] === 'string' && m[k].length > 4) labels.add(m[k]) }
  assert.ok(labels.size > 5 && amounts.size > 5, 'synthetic data to look for')
  const outside = await page.evaluate(async () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, document.title, history.state, await caches.keys()]))
  const text = outside + page.logs.join('\n')
  assert.deepEqual([...labels].filter(l => text.includes(l)), [])
  assert.deepEqual([...amounts].filter(a => new RegExp(`(^|\\D)${a}(\\D|$)`).test(text)), [])
  assert.deepEqual([page.outside, page.errors], [[], []])
  await ctx.close()
})

test('P07-IG3 · Safari non installato: avviso e invito; installato o altro browser: nessun avviso', { timeout: 120000 }, async () => {
  const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
  for (const [options, expected] of [[{ userAgent: safari }, 1], [{ userAgent: safari, script: `Object.defineProperty(navigator, 'standalone', { value: true })` }, 0], [{}, 0]]) {
    const { ctx, page } = await context(h, options)
    await openApp(h, page)
    await more(page, 'Sicurezza dei dati')
    await page.waitForSelector('[data-limits]')
    assert.equal(await page.locator('[data-limits] [role=note]').count(), expected)
    if (expected) await shot(page, 'p07-safari')
    await ctx.close()
  }
})

test('P07-IG4 · nessun testo promette l’impossibilità di perdere dati; copie cifrate spente fuori dalla build QA; nessun log con dati', () => {
  const files = ['app/src', 'app/src/security'].flatMap(dir => readdirSync(join(root, dir), { recursive: true }).map(name => join(root, dir, name))).filter(name => /\.js$/.test(name) && !/\/qa\//.test(name))
  for (const name of files) {
    const text = readFileSync(name, 'utf8')
    assert.doesNotMatch(text, /impossibile perdere|mai perdere|non perderai|non perdi mai|sempre al sicuro|al sicuro per sempre|garantit[oaie] al 100|zero rischi/i, name)
    for (const [line] of text.matchAll(/console\.\w+\([^\n]*/g)) assert.match(line, /console\.error\(error\?\.code \?\? error\?\.name/, name)
  }
  const normal = readFileSync(join(root, 'app/dist/index.html'), 'utf8')
  assert.equal(normal.includes('Proteggi con passphrase'), false, 'the action does not exist in the normal build')
  assert.ok(normal.includes('ENCRYPTION_NOT_ENABLED'))
})
