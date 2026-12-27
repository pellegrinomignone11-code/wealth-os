// Phase 07 M6 — explores the app from every root screen by pressing each kind of control once, and audits every state
// with axe-core (WCAG 2.0–2.2 A/AA + best practices). Discovery tool: the permanent checks are in app/p07.a11y.test.mjs.
// node scripts/probes/p07/a11y-crawl.mjs OUT.json [--depth 3] [--pages 3]
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { context, harness, openApp } from '../../../app/p07.helpers.mjs'

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const option = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : Number(process.argv[i + 1]) }
const DEPTH = option('depth', 3), PAGES = option('pages', 3)
const h = await harness()
const CONTROLS = 'button:not([disabled]), summary, [role=button]'
const list = page => page.evaluate(sel => { const out = [], walk = root => { for (const el of root.querySelectorAll('*')) { if (el.shadowRoot) walk(el.shadowRoot)
  if (el.matches(sel) && !el.closest('nav') && el.getBoundingClientRect().width) { const a = el.dataset.action ?? '', id = el.dataset.id ?? '', text = (el.getAttribute('aria-label') ?? el.innerText ?? '').trim().replace(/\s+/g, ' ')
    out.push({ i: out.length, key: a ? a + (/go$|mode|open|new|horizon|tab|move|reserve/.test(a) && !/\d{3}/.test(id) ? ':' + id : '') : 'txt:' + text.replace(/[\d.,€•]+/g, '#').slice(0, 40), text }) } } }
  walk(document); return out }, CONTROLS)
const press = (page, i) => page.evaluate(([sel, i]) => { let n = 0, hit = null; const walk = root => { for (const el of root.querySelectorAll('*')) { if (el.shadowRoot) walk(el.shadowRoot)
  if (el.matches(sel) && !el.closest('nav') && el.getBoundingClientRect().width) { if (n++ === i) hit = el } } }; walk(document); hit?.click(); return Boolean(hit) }, [CONTROLS, i])
const settle = async page => { await page.waitForTimeout(220) }
const roots = ['home', 'accounts', 'wealth', 'more']
const seen = new Set(), queue = roots.map(r => ({ root: r, path: [] })), states = []
const audit = page => page.evaluate(async () => { const r = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'], resultTypes: ['violations'] })
  return r.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.map(n => ({ target: n.target.flat().join(' '), html: n.html.slice(0, 160), why: n.any.concat(n.all, n.none).map(c => c.message).join('; ').slice(0, 220) })) })) })
async function worker() {
  const { ctx, page } = await context(h); await openApp(h, page); await page.evaluate(axe)
  while (queue.length) {
    const { root, path } = queue.shift()
    try {
      if (await page.locator('nav [data-tab=home]').count() === 0) { await page.reload(); await page.waitForSelector('.home-links'); await page.evaluate(axe) }
      await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links'); await page.locator(`nav [data-tab=${root}]`).click(); await settle(page)
      let ok = true
      for (const key of path) { const c = (await list(page)).find(c => c.key === key); if (!c || !await press(page, c.i)) { ok = false; break } await settle(page) }
      if (!ok) continue
      if (!await page.evaluate(() => Boolean(globalThis.axe))) await page.evaluate(axe)
      states.push({ state: root + ' › ' + path.join(' › '), title: await page.evaluate(() => (document.querySelector('main h1, main h2') ?? document.querySelector('.phase02-host')?.shadowRoot?.querySelector('h1,h2'))?.innerText ?? ''), violations: await audit(page) })
      if (path.length < DEPTH) for (const c of await list(page)) { if (seen.has(c.key) || /Scarica|download|p04-home|-back$|^privacy/.test(c.key)) continue; seen.add(c.key); queue.push({ root, path: [...path, c.key] }) }
    } catch (error) { states.push({ state: root + ' › ' + path.join(' › '), failed: error.message.slice(0, 120), violations: [] }); await page.reload().catch(() => {}); await page.waitForSelector('.home-links, nav').catch(() => {}); await page.evaluate(axe).catch(() => {}) }
  }
  await ctx.close()
}
await Promise.all(Array.from({ length: PAGES }, async (_, i) => { await new Promise(ok => setTimeout(ok, i * 2500)); return worker() }))
await h.close()
writeFileSync(process.argv[2], JSON.stringify(states, null, 1))
const rules = new Map(); for (const s of states) for (const v of s.violations) { const r = rules.get(v.id) ?? { impact: v.impact, states: 0, nodes: 0 }; r.states++; r.nodes += v.nodes.length; rules.set(v.id, r) }
console.log(states.length, 'states', states.filter(s => s.failed).length, 'failed'); console.table(Object.fromEntries(rules))
