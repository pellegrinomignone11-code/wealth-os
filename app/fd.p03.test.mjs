// Phase 03 · Final Differential Certification — FD-4, FD-6, FD-7 in the Phase 03 QA build (Chromium, iPhone viewport,
// native IndexedDB), on the flow of Codex's browser probe (17/12/2026). Synthetic demo data only. Chromium is not
// Safari/iPhone: physical certification NOT RUN.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { harness, homeFigures, open, tap, text } from './p03-helpers.mjs'

let h
before(async () => { h = await harness('fd-p03-') })
after(async () => { await h?.close() })

test('FD-4/6/7: Revisione N/D e differenza aperta; scelte dell’importo immediate; residuo senza data proposta', { timeout: 400000 }, async () => {
  const { page, errors } = await open(h)
  // FD-4 (D76): the demo December has a reconciliation difference of 12,40 €. No negative conclusion without data,
  // and the open difference is an item to verify.
  await homeFigures(page); await tap(page, '[data-action=analysis]')
  await tap(page, '[data-action=m5-go][data-id=review]')
  const review = await text(page)
  assert.match(review, /Incompleto · 12,40 €/)
  assert.match(review, /Da verificare.*Differenze di riconciliazione.*12,40 €/)
  assert.doesNotMatch(review, /Nulla da verificare/)
  assert.doesNotMatch(review, /Nessuna variazione di almeno/)
  assert.doesNotMatch(review, /Anomalie Nessuna/)
  assert.match(review, /Anomalie N\/D · differenze da classificare nel mese: nessuna conclusione/)

  // A gym subscription of 39,00 € due on 3 December.
  await homeFigures(page); await tap(page, '[data-action=radar]')
  await tap(page, '[data-action=m34-go][data-id=suggestions]')
  await tap(page, '[data-action=radar-analyze]')
  await tap(page, '.ed-row', { hasText: 'Palestra FitLife' })
  await tap(page, '[data-action=radar-accept]')
  await page.fill('[data-field=radar-anchor]', '03/12/2026')
  await tap(page, '[data-action=radar-save]')
  await homeFigures(page); await tap(page, '[data-action=radar]')
  await tap(page, '[data-action=m34-go][data-id=calendar]')
  await tap(page, '.ed-row[data-action=m34-open]', { hasText: 'Palestra FitLife' })

  // FD-6 (D77): typing a different amount shows the choices at once; the field keeps the focus; back to the expected
  // amount, they go; a choice made for another amount is dropped.
  await page.fill('[data-field=radar-amount]', '10,00')
  assert.equal(await page.locator('[data-action=radar-difference]').count(), 2, 'final and partial, without a new render')
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.field), 'radar-amount', 'focus kept')
  assert.equal(await page.locator('[data-action=radar-confirm]').isDisabled(), true)
  await page.locator('[data-action=radar-difference][data-id=partial]').click()
  await page.fill('[data-field=radar-amount]', '39,00')
  assert.equal(await page.locator('[data-action=radar-difference]').count(), 0, 'the expected amount needs no choice')
  await page.fill('[data-field=radar-amount]', '10,00')
  assert.equal(await page.locator('[data-action=radar-difference][aria-checked=true]').count(), 0, 'the earlier choice does not survive')
  assert.equal(await page.locator('[data-action=radar-confirm]').isDisabled(), true)
  await page.locator('[data-action=radar-difference][data-id=partial]').click()
  await page.fill('[data-field=radar-date]', '05/12/2026')
  await tap(page, '[data-action=radar-confirm]')

  // FD-7 (D79): the rest of the due is a new payment: no date is proposed; the person writes the real one.
  await tap(page, '.ed-row[data-action=m34-open]', { hasText: 'Palestra FitLife' })
  assert.match(await text(page), /Pagato in parte/)
  assert.equal(await page.inputValue('[data-field=radar-date]'), '', 'no date proposed for the rest')
  assert.equal(await page.locator('[data-action=radar-confirm]').isDisabled(), true)
  await page.fill('[data-field=radar-date]', '09/12/2026')
  assert.equal(await page.locator('[data-action=radar-confirm]').isEnabled(), true)
  await tap(page, '[data-action=radar-confirm]')
  await homeFigures(page); await tap(page, '[data-action=radar]')
  await tap(page, '[data-action=m34-go][data-id=subscriptions]')
  await tap(page, '.ed-row[data-action=m34-open]', { hasText: 'Palestra FitLife' })
  const history = await text(page)
  assert.doesNotMatch(history, /Pagato il 3 dic 2026/)
  assert.match(history, /Storico importi Pagato il 9 dic 2026/)
  assert.deepEqual(errors, [])
})
