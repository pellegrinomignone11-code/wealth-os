// Phase 03 · consolidated functional gate (FG-02, FG-03, FG-04) in the Phase 03 QA build (Chromium, iPhone viewport,
// native IndexedDB). Synthetic demo data only. Chromium is not Safari/iPhone: physical certification NOT RUN.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { clearOfNavigation, harness, open, shot, tap, text } from './p03-helpers.mjs'

let h
before(async () => { h = await harness('fg-p03-') })
after(async () => { await h?.close() })

test('FG-02/03/04: forecast from the initial availability, explicit difference, partial payment, payment date kept apart', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await tap(page, '[data-action=radar]')
  // FG-03 (D78): the forecast states what the data support: here no deficit in the horizon, never a generic reassurance.
  assert.match(await text(page), /Saldo previsto Stima .* rispetto a oggi · nessun deficit rilevato nei prossimi 30 giorni/)
  // A bill expected at 120,00 € from 2 Dec; the Enel movement of 78,40 € is linked to it.
  await tap(page, '[data-action=m34-go][data-id=suggestions]')
  await tap(page, '[data-action=radar-analyze]')
  await tap(page, '.ed-row', { hasText: 'Enel Energia' })
  await tap(page, '[data-action=radar-accept]')
  await page.fill('[data-field=radar-amount]', '120,00')
  await page.fill('[data-field=radar-anchor]', '02/12/2026')
  await tap(page, '[data-action=radar-save]')
  await tap(page, '[data-action=m34-back]')
  await tap(page, '[data-action=m34-go][data-id=calendar]')
  await tap(page, '.ed-row[data-action=m34-open]', { hasText: 'Enel Energia' })
  assert.match(await text(page), /Scadenza prevista\s*2 dic 2026/)
  await tap(page, '[data-action=radar-mode][data-id=link]')
  await tap(page, '[data-action=radar-link-pick]', { hasText: 'Enel' })
  // FG-02 (D77): a different amount is never accepted silently; the person chooses what it means.
  assert.ok(await page.locator('[data-action=radar-link]').isDisabled() === false)
  assert.match(await text(page), /Importo diverso dal previsto \(120,00 €\) .*Importo reale della scadenza .*Pagamento parziale/)
  await tap(page, '[data-action=radar-link]')
  assert.match(await text(page), /Importo diverso dal previsto: scegli se è l’importo reale della scadenza o un pagamento parziale/)
  await tap(page, '[data-action=radar-difference][data-id=partial]')
  assert.equal((await page.locator('.ed-error').first().innerText()).trim(), '', 'no stale error once the choice is made')
  await shot(page, 'p03-fg-difference')
  await tap(page, '[data-action=radar-link]')
  const cal = await text(page)
  // The partial payment does not suppress the obligation: 41,60 € still due; the payment date is shown apart (D79).
  assert.match(cal, /Enel Energia Pagato in parte 2 dic 2026 · pagato il \d+ (nov|dic) 2026 · restano 41,60 €/)
  await tap(page, '.ed-row[data-action=m34-open]', { hasText: 'Enel Energia' })
  const detail = await text(page)
  assert.match(detail, /Pagato il \(data del movimento\)/)
  assert.match(detail, /Importo previsto \/ coperto\s*120,00 € \/ 78,40 €/)
  assert.match(detail, /Pagamento parziale: restano 41,60 € da pagare/)
  assert.ok(await clearOfNavigation(page))
  await shot(page, 'p03-fg-partial')
  assert.deepEqual(errors, [])
  await ctx.close()
})
