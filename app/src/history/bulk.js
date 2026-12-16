// Phase 03 · P03-T4 — multiple operations on the selected movements: recategorise (D70 correction in an open period,
// D72 reclassification in a closed one), add or remove a tag, selective export. Preview first: the engine plans the
// exact commands in a transaction that is always rolled back (D36 previewPlan); confirming writes them in ONE
// transaction bound to the context shown (dispatchPlan + token): any change in between refuses the whole operation
// (STALE_CONTEXT), so D68 holds for every movement. Limit: PLAN_LIMIT (16) commands, declared and verified. Amounts
// and dates never change; nothing is undone in bulk.
import * as data from '../app/data.js'
import { escape } from '../ui/components.js'
import * as E from '../p03/editorial.js'
import { PLAN_LIMIT } from '../../../engine/application/plan.js'
import { availableOf } from './source.js'
import { text } from '../../../engine/phase03/allocation.js'

export const BULK_LIMIT = PLAN_LIMIT
const OPS = [['category', 'Ricategorizza'], ['tag-add', 'Aggiungi tag'], ['tag-remove', 'Rimuovi tag']]

// What each movement would become, or why it is left out (never silently).
export function planBulk(op, movements, h, { categoryId, tag }) {
  const steps = [], rows = []
  const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  for (const [i, m] of movements.entries()) {
    const sid = `p03-bulk-${stamp}-${i}`
    if (op === 'category') {
      const current = m.categories.filter(c => c.minor < 0n).map(c => c.id)
      if (!categoryId) { rows.push({ m, skip: 'Scegli la categoria' }); continue }
      if (current.length === 1 && current[0] === categoryId && !m.effective) { rows.push({ m, skip: 'Già in questa categoria' }); continue }
      if (m.canSplit) {
        const source = m.cardId ? { cardId: m.cardId } : { accountId: m.money.find(a => a.minor < 0n).id }
        steps.push({ id: sid, action: 'money.correct', originalId: m.id, reason: 'Ricategorizzazione multipla',
          movement: { type: 'expense', date: m.date, minor: String(-m.effect), ...source, categoryId } })
        rows.push({ m, change: `${current.map(h.names.category).join(' + ')} → ${h.names.category(categoryId)}`, kind: 'Correzione tracciata (D70)' })
      } else if (m.canReclassify) {
        const available = availableOf(m, h.byId).filter(p => p.minor > 0n)
        const moves = available.filter(p => p.categoryId !== categoryId).map(p => ({ from: p.categoryId, to: categoryId, minor: String(p.minor) }))
        if (!moves.length) { rows.push({ m, skip: 'Nulla da spostare' }); continue }
        steps.push({ id: sid, action: 'money.reclassify', originalId: m.id, reason: 'Ricategorizzazione multipla', moves,
          confirmed: { version: m.reclassVersion ?? 0, available: text(available) } })
        rows.push({ m, change: `${available.map(p => h.names.category(p.categoryId)).join(' + ')} → ${h.names.category(categoryId)}`, kind: 'Riclassificazione di periodo chiuso (D72)' })
      } else rows.push({ m, skip: m.reversedBy ? 'Annullato' : m.liveRefunds?.length ? 'Ha rimborsi collegati' : !['expense', 'cardPurchase'].includes(m.kind) ? 'Non è una spesa' : 'Non modificabile' })
    } else {
      if (!m.canAnnotate) { rows.push({ m, skip: 'Non annotabile' }); continue }
      const clean = (tag ?? '').trim()
      if (!clean) { rows.push({ m, skip: 'Scrivi il tag' }); continue }
      const has = m.tags.some(t => t.toLocaleLowerCase('it') === clean.toLocaleLowerCase('it'))
      if (op === 'tag-add' && (has || m.tags.length >= 20)) { rows.push({ m, skip: has ? 'Ha già il tag' : 'Già 20 tag' }); continue }
      if (op === 'tag-remove' && !has) { rows.push({ m, skip: 'Non ha il tag' }); continue }
      const tags = op === 'tag-add' ? [...m.tags, clean] : m.tags.filter(t => t.toLocaleLowerCase('it') !== clean.toLocaleLowerCase('it'))
      steps.push({ id: sid, action: 'meta.put', kind: 'movement', key: m.id, expectedVersion: m.metaVersion, value: { note: m.note, tags, merchantId: null } })
      rows.push({ m, change: op === 'tag-add' ? `+ ${clean}` : `− ${clean}`, kind: 'Tag' })
    }
  }
  return { steps, rows, tooMany: steps.length > BULK_LIMIT }
}
export async function previewBulk(steps, scope) {
  const ctx = await data.store.engine.context()
  if (!data.sameScope(scope, ctx)) throw Object.assign(new Error('Libro cambiato'), { code: 'BOOK_CHANGED' })
  return data.store.engine.previewPlan(steps, ctx)
}
export async function applyBulk(preview, scope) {
  const ctx = await data.store.engine.context()
  if (!data.sameScope(scope, ctx)) throw Object.assign(new Error('Libro cambiato'), { code: 'BOOK_CHANGED' })
  return data.store.engine.dispatchPlan(preview.commands, preview.expected, preview.token)
}

export function bulkView(s, names, categories) {
  const r = s.plan
  const count = r?.steps.length ?? 0
  return `<div class="quick flow history-bulk" role="dialog" aria-modal="true" aria-label="Operazioni multiple">
    <header class="ed-head"><button class="icon-button" data-action="history-bulk-close" aria-label="Chiudi">${E.icon('close')}</button><h1>${s.size} selezionati</h1><span></span></header>
    ${E.segmented('history-bulk-op', OPS, id => id === s.op, 'Operazione')}
    ${s.op === 'category' ? `<p class="label ed-gap">Nuova categoria</p>${E.chips('history-bulk-cat', categories.map(id => [id, names.category(id)]), id => id === s.categoryId)}`
      : E.field('Tag', 'history-bulk-tag', s.tag, 'maxlength="40" autocomplete="off"')}
    ${E.secondary('history-bulk-preview', 'Anteprima delle modifiche')}
    ${r ? `${E.section('Anteprima', E.rows(r.rows.map(x => E.row({ label: x.m.reason || '—', detail: x.skip ? `Escluso: ${x.skip}` : `${x.change} · ${x.kind}`, statusText: x.skip ? 'Saltato' : '' }))), { count: count || null })}
      ${r.tooMany ? E.note(`Al massimo ${BULK_LIMIT} movimenti per operazione: riduci la selezione.`, 'alert') : ''}` : ''}
    ${E.formError(s.error)}
    ${E.primary('history-bulk-apply', count ? `Applica a ${count} ${count === 1 ? 'movimento' : 'movimenti'}` : 'Applica', { disabled: !s.ready || s.busy })}
    ${E.note('Una sola operazione atomica: tutto o niente. Importi e date non cambiano; nei periodi chiusi la categoria cambia con una riclassificazione, il rendiconto chiuso resta invariato.')}
  </div>`
}
export { escape }
