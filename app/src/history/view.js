// Phase 03 · M1 Smart Transaction History — views (strings in, HTML out). Same components and tokens as Home and
// Quick Entry (Design System § 11–12): rows like Home's, one primary action per screen, thin white amounts, Italian
// formats. The few styles of their own live in HISTORY_CSS, injected only when the history is used (Phase 03 builds).
import { escape, ICON, ICON_LARGE, listRow, money, plain } from '../ui/components.js'
import { CATEGORY_GLYPH, glyph } from '../ui/glyphs.js'
import { activeFilterCount, CLOSED_MOVEMENT_MESSAGE, filterProblems, groupByDay, KIND_LABEL, PROBLEM_TEXT, STATUS_LABEL, TYPE_LABEL } from './model.js'

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
const SHORT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
const shift = (iso, days) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10) }
export const dayLabel = (iso, today) => {
  const [y, m, d] = iso.split('-')
  const words = Number(d) + ' ' + SHORT[Number(m) - 1] + (y === today.slice(0, 4) ? '' : ' ' + y)
  return iso === today ? 'Oggi · ' + words : iso === shift(today, -1) ? 'Ieri · ' + words : words
}
const monthLabel = month => { const [y, m] = month.split('-'); return MONTHS[Number(m) - 1].replace(/^./, c => c.toUpperCase()) + ' ' + y }
const moment = iso => iso ? new Date(iso).toLocaleString('it-IT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }) : ''
const SEARCH = `<svg class="glyph quiet" viewBox="0 0 24 24" width="${ICON}" height="${ICON}" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>`
const head = (title, back, aside = '<span></span>') => `<div class="texture quiet" aria-hidden="true"></div><header class="sheet-head">
  <button class="icon-button" data-action="${back}" aria-label="Indietro">${glyph('chevron', ICON_LARGE, 'flip')}</button><h1>${escape(title)}</h1>${aside}</header>`

const iconOf = m => m.type === 'transfer' ? 'bank' : m.kind === 'refund' ? 'refund' : m.kind === 'reversal' ? 'repeat'
  : m.kind === 'adjustment' ? 'scale' : CATEGORY_GLYPH[m.categories[0]?.id] ?? 'more'
const amountOf = m => m.effect !== 0n ? money(m.effect, { sign: true, cls: m.effect > 0n ? 'positive' : '' }) : money(m.moved, { cls: 'dim' })
const title = m => m.reason || KIND_LABEL[m.kind] || 'Movimento'
const where = (m, names) => [m.cardId ? names.card(m.cardId) : m.money.map(a => names.account(a.id)).join(' → ')].filter(Boolean).join('')
const caption = (m, names) => [m.type === 'transfer' || m.kind === 'reversal' || m.kind === 'refund' ? KIND_LABEL[m.kind] : m.categories.map(c => names.category(c.id)).join(' + '),
  where(m, names), m.status !== 'active' ? STATUS_LABEL[m.status] : ''].filter(Boolean).join(' · ')

function movementRow(m, names, selection) {
  const picked = selection?.has(m.id)
  return `<button class="row history-row ${picked ? 'picked' : ''}" data-action="history-open" data-id="${escape(m.id)}" ${selection ? `aria-pressed="${picked}"` : ''}>
    ${selection ? `<span class="history-check ${picked ? 'on' : ''}" aria-hidden="true">${picked ? glyph('check', ICON) : ''}</span>` : glyph(iconOf(m), ICON, 'accent')}
    <span class="row-text"><span>${escape(title(m))}</span><span class="caption">${escape(caption(m, names))}</span></span>
    <span class="row-trailing">${amountOf(m)}</span><span class="chevron-space"></span></button>`
}

// The list: the month's ledger totals first (the reference), then search, filters, and the movements by day.
export function movementsView(h, st) {
  const s = st.summary
  return `<main class="home history ${st.selection ? 'selecting' : ''}">${head('Movimenti', 'history-back', st.selection
      ? `<button class="text-button history-head-action" data-action="history-select">Fine</button>`
      : `<button class="text-button history-head-action" data-action="history-select" aria-label="Seleziona più movimenti per esportarli">Seleziona</button>`)}
    ${st.notice ? `<p class="flag history-notice" role="status">${escape(st.notice)}</p>` : ''}
    ${st.custom ? `<section class="history-month"><p class="label">Periodo personalizzato</p></section>` : `<section class="history-month">
      <div class="history-month-nav">
        <button class="icon-button" data-action="history-month" data-id="-1" aria-label="Mese precedente">${glyph('chevron', ICON, 'flip')}</button>
        <h2>${escape(monthLabel(s.month))}</h2>
        <button class="icon-button" data-action="history-month" data-id="1" aria-label="Mese successivo" ${st.month >= h.today.slice(0, 7) ? 'disabled' : ''}>${glyph('chevron', ICON)}</button>
      </div>
      <p class="label">Uscite</p><p class="ed-figure history-dominant">${money(s.expenses)}</p>
      <div class="history-figures ed-pair">
        <div><p class="label">Entrate</p><p class="ed-value value">${money(s.income)}</p></div>
        <div><p class="label">Flusso netto</p><p class="ed-value value">${money(s.net, { sign: true })}</p></div>
      </div>
      <p class="caption">${s.count + s.historical.count} movimenti · ${st.month === h.today.slice(0, 7) ? 'mese in corso, cifre fino a oggi' : 'mese concluso'}${st.status?.quality === 'incomplete' ? '' : ' · cifre registrate'}</p>
      ${st.coverage && st.coverage.status !== 'incomplete' && st.coverage.status !== 'confirmed' ? `<p class="caption history-coverage">${escape(st.coverage.reason)}</p>` : ''}
      ${st.status?.quality === 'incomplete' ? `<p class="flag history-quality">Incompleto · ${plain(st.status.gap)} di differenze da classificare</p>` : ''}
      ${s.historical.count ? `<p class="caption history-historical">Rettifiche di periodi chiusi: ${plain(s.historical.income - s.historical.expenses)} · riferite a ${escape(s.historical.periods.map(monthLabel).join(', '))}, escluse da entrate e uscite del mese</p>` : ''}
    </section>`}
    <label class="history-search">${SEARCH}<span class="sr-only">Cerca nei movimenti</span>
      <input type="search" data-field="history-query" value="${escape(st.filters.query)}" placeholder="Cerca movimenti" enterkeyhint="search" autocomplete="off"></label>
    <div id="history-results">${resultsView(h, st)}</div>
  </main>
  ${st.selection ? `<div class="history-bar" role="region" aria-label="Selezione">
    <span>${st.selection.size === 1 ? '1 selezionato' : `${st.selection.size} selezionati`}</span>
    ${typeof __PHASE03__ !== 'undefined' && __PHASE03__ ? `<button class="secondary history-bar-edit" data-action="history-bulk" ${st.selection.size ? '' : 'disabled'}>Modifica</button>` : ''}
    <button class="primary" data-action="history-export-selected" ${st.selection.size ? '' : 'disabled'}>Esporta CSV</button></div>` : ''}`
}

// What changes while typing in the search field (the field itself is never redrawn, so the keyboard stays open).
export function resultsView(h, st) {
  const filtered = st.results
  const count = activeFilterCount(st.filters)
  const shown = filtered.slice(0, st.limit)
  const days = groupByDay(shown)
  const chips = [
    ...st.filters.types.map(v => [TYPE_LABEL[v], 'types', v]), ...st.filters.statuses.map(v => [STATUS_LABEL[v], 'statuses', v]),
    ...st.filters.accounts.map(v => [h.names.account(v), 'accounts', v]), ...st.filters.cards.map(v => [h.names.card(v), 'cards', v]),
    ...st.filters.categories.map(v => [h.names.category(v), 'categories', v]),
    ...(st.filters.merchant ? [['Esercente: ' + st.filters.merchant, 'merchant', '']] : []),
    ...(st.filters.min || st.filters.max ? [[`Importo ${st.filters.min || '0'}–${st.filters.max || '∞'} €`, 'amount', '']] : []),
    ...(st.filters.from || st.filters.to ? [[`${st.filters.from ? dayLabel(st.filters.from, h.today) : '…'} → ${st.filters.to ? dayLabel(st.filters.to, h.today) : '…'}`, 'period', '']] : [])]
  const total = filtered.reduce((sum, m) => sum + m.effect, 0n)
  return `<div class="history-chips">
      <button class="history-chip ${count ? 'on' : ''}" data-action="history-filters">Filtri${count ? ` · ${count}` : ''}</button>
      ${chips.map(([label, key, value]) => `<button class="history-chip on" data-action="history-unfilter" data-key="${key}" data-value="${escape(value)}" aria-label="Togli il filtro ${escape(label)}">${escape(label)} ${glyph('close', 16)}</button>`).join('')}
      ${count || st.filters.query ? `<button class="text-button" data-action="history-reset">Azzera</button>` : ''}
    </div>
    <p class="caption history-count" role="status">${filtered.length === 1 ? '1 risultato' : `${filtered.length} risultati`}${count || st.filters.query ? ` · effetto ${plain(total)}` : ''}</p>
    ${days.length ? days.map(d => `<section class="history-day"><h3 class="label">${escape(dayLabel(d.date, h.today))}</h3>
      <div class="rows">${d.items.map(m => movementRow(m, h.names, st.selection)).join('')}</div></section>`).join('')
      : `<section class="block empty-state">${glyph('calendar', ICON_LARGE, 'accent')}<p>Nessun movimento</p><p class="caption">${count || st.filters.query ? 'Nessun risultato con questi criteri.' : 'Nessun movimento in questo mese.'}</p></section>`}
    ${filtered.length > shown.length ? `<button class="secondary history-more" data-action="history-more">Mostra altri ${Math.min(200, filtered.length - shown.length)}</button>` : ''}
    ${filtered.length && !st.selection ? `<button class="text-button history-export" data-action="history-export">Esporta i ${filtered.length} risultati in CSV</button>` : ''}
    ${st.selection ? '' : `<button class="text-button history-export" data-action="import">Importa movimenti da CSV</button>`}`
}

// Detail: figures as rows (label · value), linked movements, the change history, then the actions.
export function detailView(m, h, planning = '') {
  const n = h.names
  const linked = [
    ...(m.originalId && h.byId.get(m.originalId) ? [h.byId.get(m.originalId)] : []),
    ...m.refunds.map(id => h.byId.get(id)).filter(Boolean), ...(m.reversedBy && h.byId.get(m.reversedBy) ? [h.byId.get(m.reversedBy)] : [])]
  const lines = [
    ['Data', dayLabel(m.date, h.today)],
    ['Tipo', KIND_LABEL[m.kind] ?? m.kind],
    ...(m.categories.length && m.type !== 'transfer' ? [['Categoria', m.categories.map(c => n.category(c.id)).join(' + ')]] : []),
    ...(m.cardId ? [['Carta', n.card(m.cardId)]] : []),
    ...m.money.map(a => [m.money.length > 1 ? (a.minor < 0n ? 'Da' : 'A') : 'Conto', n.account(a.id)]),
    ...(m.type === 'transfer' && m.effect !== 0n ? [['Commissione', plain(-m.effect)]] : []),
    ['Stato', STATUS_LABEL[m.status]],
    ...(m.effective ? [['Ripartizione aggiornata', m.effective.map(p => `${n.category(p.id)} ${plain(p.minor)}`).join(' + ')]] : []),
    ...(m.historical ? [['Rettifica storica', 'riferita a ' + monthLabel(m.historical.period)]] : []),
    ...(m.note ? [['Nota', m.note]] : []), ...(m.tags.length ? [['Tag', m.tags.join(', ')]] : [])]
  const history = [
    [`Registrato`, moment(m.createdAt)],
    ...m.refunds.map(id => h.byId.get(id)).filter(Boolean).map(r => [`Rimborso ${plain(r.effect)}`, moment(r.createdAt)]),
    ...(m.reversedBy ? [['Annullato', moment(h.byId.get(m.reversedBy)?.createdAt)]] : []),
    ...(m.originalId ? [[m.kind === 'reversal' ? 'Annulla un movimento' : 'Collegato a un movimento', '']] : [])]
  const why = m.canReverse && m.closedPeriod && m.kind !== 'reclassification' ? CLOSED_MOVEMENT_MESSAGE : !m.canReverse && !['reversal', 'refund', 'adjustment'].includes(m.kind) && !m.reversedBy
    ? 'Con rimborsi collegati il movimento non si annulla: si annullano prima i rimborsi.' : ''
  return `<div class="quick flow history-detail" role="dialog" aria-modal="true" aria-label="Movimento">${head('Movimento', 'close')}
    <p class="entry">${amountOf(m)}</p>
    <p class="history-title">${escape(title(m))}</p>
    ${m.reason ? `<p class="caption center">Descrizione originale, non modificata</p>` : ''}
    <div class="history-lines">${lines.map(([k, v]) => `<p class="line"><span class="label">${escape(k)}</span><span>${escape(v)}</span></p>`).join('')}
      ${m.spent > 0n ? `<p class="line"><span class="label">Rimborsato</span>${money(m.refunded)}</p><p class="line"><span class="label">Residuo rimborsabile</span>${money(m.refundable)}</p>` : ''}</div>
    ${linked.length ? `<h2 class="history-section">Movimenti collegati</h2><div class="rows">${linked.map(x => listRow({ icon: iconOf(x), label: title(x), detail: `${KIND_LABEL[x.kind]} · ${dayLabel(x.date, h.today)}`, trailing: amountOf(x), action: 'history-open', id: x.id })).join('')}</div>` : ''}
    ${planning}
    <h2 class="history-section">Storico</h2>
    <div class="history-lines">${history.map(([k, v]) => `<p class="line"><span>${escape(k)}</span><span class="caption">${escape(v)}</span></p>`).join('')}</div>
    <p class="caption">Ogni modifica resta nello storico del libro: nulla viene cancellato. Il riferimento tecnico è nell’esportazione CSV.</p>
    <div class="history-actions">
      ${m.canRepeat ? `<button class="primary" data-action="history-repeat" data-id="${escape(m.id)}">${glyph('repeat', ICON)}<span>Ripeti</span></button>` : ''}
      ${m.canRefund ? `<button class="secondary" data-action="history-refund" data-id="${escape(m.id)}">Registra un rimborso</button>` : ''}
      ${m.canSplit ? `<button class="text-button" data-action="history-edit" data-op="split" data-id="${escape(m.id)}">Dividi tra categorie</button>` : ''}
      ${m.canReclassify ? `<button class="text-button" data-action="history-edit" data-op="reclassify" data-id="${escape(m.id)}">Riclassifica</button>` : ''}
      ${m.canAnnotate ? `<button class="text-button" data-action="history-edit" data-op="meta" data-id="${escape(m.id)}">Nota e tag</button>` : ''}
      ${m.canReverse ? `<button class="text-button" data-action="history-reverse" data-id="${escape(m.id)}">Annulla il movimento</button>` : ''}
      ${why ? `<p class="caption center">${escape(why)}</p>` : ''}
    </div></div>`
}

// C2: how the refund is attributed. Proportional on the residuals (default) or per category (alternative); each line
// shows the category, its residual and the part it gets, computed with the engine's own helpers.
function allocationView(s) {
  const part = id => s.preview?.parts?.find(p => p.categoryId === id)?.minor
  return `<div class="history-toggles" role="group" aria-label="Ripartizione del rimborso">
      <button class="history-chip ${s.mode === 'explicit' ? '' : 'on'}" data-action="history-refund-mode" data-id="proportional" aria-pressed="${s.mode !== 'explicit'}">In proporzione</button>
      <button class="history-chip ${s.mode === 'explicit' ? 'on' : ''}" data-action="history-refund-mode" data-id="explicit" aria-pressed="${s.mode === 'explicit'}">Per categoria</button></div>
    <div class="history-lines">${(s.preview?.list ?? []).map(r => `<p class="line"><span class="label">${escape(s.name(r.categoryId))} · residuo ${plain(r.minor)}</span>
      ${s.mode === 'explicit' ? `<input class="history-part" data-field="history-refund-part" data-id="${escape(r.categoryId)}" inputmode="decimal" value="${escape(s.explicitText[r.categoryId] ?? '')}" autocomplete="off" aria-label="Rimborso per ${escape(s.name(r.categoryId))}">`
        : `<span class="caption-money history-alloc" data-id="${escape(r.categoryId)}">${part(r.categoryId) === undefined ? '—' : plain(part(r.categoryId))}</span>`}</p>`).join('')}</div>`
}

// Phase 03 operations on one movement, in one sheet of the approved kind: Dividi (C2/D70), Riclassifica (D72), Nota e
// tag (C1). The engine decides; the sheet shows what will be recorded and the reason when it is refused.
export function editView(m, s, h) {
  const n = h.names
  const chips = (key, ids, on) => `<div class="history-toggles">${ids.map(id => `<button class="history-chip ${on(id) ? 'on' : ''}" data-action="history-edit-pick" data-key="${key}" data-id="${escape(id)}" aria-pressed="${on(id)}">${escape(n.category(id))}</button>`).join('')}</div>`
  const field = (label, name, value, extra = '') => `<label class="history-field"><span class="label">${escape(label)}</span><input data-field="${name}" value="${escape(value)}" autocomplete="off" ${extra}></label>`
  const titles = { split: 'Dividi tra categorie', reclassify: 'Riclassifica', meta: 'Nota e tag' }
  let body = ''
  if (s.op === 'split') {
    body = `<p class="body-muted center">${escape(title(m))} · ${plain(-m.effect)}. Stessa data, stesso conto o carta, stesso totale: cambia solo la ripartizione.</p>
      ${chips('category', s.categories, id => s.rows.some(r => r.id === id))}
      ${s.rows.map(r => field(n.category(r.id) + ' €', 'history-edit-amount', r.text, `inputmode="decimal" data-id="${escape(r.id)}"`)).join('')}
      <p class="caption center history-edit-rest">${escape(s.rest)}</p>`
  } else if (s.op === 'reclassify') {
    body = `<p class="body-muted center">${escape(title(m))} · periodo chiuso. Il rendiconto chiuso resta com’è: l’analisi per categoria si aggiorna, i totali no.</p>
      <p class="label">Da</p>${chips('from', s.available.map(a => a.categoryId), id => s.from === id)}
      <p class="label">A</p>${chips('to', s.categories.filter(id => id !== s.from), id => s.to === id)}
      ${field('Importo €', 'history-edit-amount', s.text, 'inputmode="decimal"')}
      <p class="caption center history-edit-rest">${escape(s.rest)}</p>`
  } else {
    body = field('Nota', 'history-edit-note', s.note, 'maxlength="500"') + field('Tag, separati da virgola', 'history-edit-tags', s.tags)
  }
  return `<div class="quick flow history-edit" role="dialog" aria-modal="true" aria-label="${titles[s.op]}">${head(titles[s.op], 'history-back-detail')}
    ${body}
    ${s.op === 'meta' ? '' : field('Motivo', 'history-edit-reason', s.reason, 'maxlength="120"')}
    <p class="flag history-refund-state" role="status">${escape(s.error ?? s.conditions ?? '')}</p>
    <button class="primary" data-action="history-edit-confirm" ${s.busy || !s.valid ? 'disabled' : ''}>${glyph('check', ICON)}<span>${s.op === 'meta' ? 'Salva' : 'Registra'}</span></button>
    <button class="text-button" data-action="history-back-detail">Non registrare</button></div>`
}

// The status line of the refund sheet: a change of conditions (D68) first, then the error of what is being typed.
export const refundState = s => [s.conditions, s.text && s.error ? s.error : ''].filter(Boolean).join(' ')
export function refundView(m, s) {
  return `<div class="quick flow" role="dialog" aria-modal="true" aria-label="Rimborso">${head('Rimborso', 'history-back-detail')}
    <p class="label center">Importo del rimborso</p>
    <p class="entry history-refund-amount">${refundAmount(s.minor)}</p>
    <p class="body-muted center">${escape(title(m))}. Il rimborso riduce la spesa: non è un’entrata.</p>
    <div class="history-lines"><p class="line"><span class="label">Residuo rimborsabile</span><span class="caption-money">${plain(m.refundable)}</span></p>
      <p class="line"><span class="label">Residuo dopo il rimborso</span><span class="caption-money history-refund-after">${s.minor !== null && !s.error ? plain(m.refundable - s.minor) : '—'}</span></p></div>
    ${s.parts?.length > 1 ? allocationView(s) : ''}
    ${s.mode === 'explicit' ? '' : `<label class="history-field"><span class="label">Importo rimborsato</span><input data-field="history-refund-amount" inputmode="decimal" value="${escape(s.text)}" autocomplete="off"></label>`}
    <label class="history-field"><span class="label">Motivo</span><input data-field="history-refund-reason" value="${escape(s.reason)}" maxlength="120" autocomplete="off"></label>
    <p class="flag history-refund-state" role="status">${escape(refundState(s))}</p>
    <button class="primary" data-action="history-refund-confirm" ${s.busy || !s.valid ? 'disabled' : ''}>${glyph('check', ICON)}<span>Registra il rimborso</span></button>
    <button class="text-button" data-action="history-back-detail">Non registrare</button></div>`
}

export function reverseView(m, s) {
  return `<div class="quick flow" role="dialog" aria-modal="true" aria-label="Annulla il movimento">${head('Annulla il movimento', 'history-back-detail')}
    <p class="entry">${amountOf(m)}</p>
    <p class="body-muted center">${escape(title(m))}. L’annullamento registra oggi un movimento opposto: l’originale resta nello storico, il saldo torna com’era.</p>
    <label class="history-field"><span class="label">Motivo</span><input data-field="history-reverse-reason" value="${escape(s.reason)}" maxlength="120" autocomplete="off"></label>
    ${m.closedPeriod && m.kind !== 'reclassification' ? `<p class="caption center history-adjustment">${escape(CLOSED_MOVEMENT_MESSAGE)}</p>` : ''}
    <p class="flag history-refund-state" role="status">${s.conditions ? escape(s.conditions + (s.blocked ? ' Ora il movimento non si può annullare.' : '')) : ''}</p>
    <button class="primary" data-action="history-reverse-confirm" ${s.busy || s.blocked || !s.reason.trim() ? 'disabled' : ''}>${glyph('check', ICON)}<span>Annulla il movimento</span></button>
    <button class="text-button" data-action="history-back-detail">Non annullare</button></div>`
}

// Filters: a sheet from the bottom, every group combinable; the primary action shows how many results it will give.
export const refundAmount = minor => minor === null || minor === undefined ? '<span class="money dim">—</span>' : money(minor, { sign: true, cls: 'positive' })
export function filtersView(h, draft, resultCount, categoryIds, dateText = { from: '', to: '' }, problems = filterProblems(draft)) {
  const group = (titleText, key, values, label) => values.length ? `<p class="label">${escape(titleText)}</p><div class="history-toggles">${values.map(v =>
    `<button class="history-chip ${draft[key].includes(v) ? 'on' : ''}" data-action="history-toggle" data-key="${key}" data-value="${escape(v)}" aria-pressed="${draft[key].includes(v)}">${escape(label(v))}</button>`).join('')}</div>` : ''
  return `<button class="scrim" data-action="history-filters-close" aria-label="Chiudi i filtri"></button>
  <div class="picker history-filters" role="dialog" aria-modal="true" aria-label="Filtri">
    <h2>Filtri</h2>
    <p class="label">Periodo</p><div class="history-pair">
      <label class="history-field"><span class="label">Dal</span><input data-field="history-from" inputmode="numeric" placeholder="gg/mm/aaaa" value="${escape(dateText.from)}" autocomplete="off"></label>
      <label class="history-field"><span class="label">Al</span><input data-field="history-to" inputmode="numeric" placeholder="gg/mm/aaaa" value="${escape(dateText.to)}" autocomplete="off"></label></div>
    ${group('Tipo', 'types', Object.keys(TYPE_LABEL), v => TYPE_LABEL[v])}
    ${group('Stato', 'statuses', Object.keys(STATUS_LABEL), v => STATUS_LABEL[v])}
    ${group('Conto', 'accounts', h.names.accountIds, h.names.account)}
    ${group('Carta', 'cards', h.names.cardIds, h.names.card)}
    ${group('Categoria', 'categories', categoryIds, h.names.category)}
    <label class="history-field"><span class="label">Esercente o descrizione</span><input data-field="history-merchant" value="${escape(draft.merchant)}" autocomplete="off"></label>
    <p class="label">Importo</p><div class="history-pair">
      <label class="history-field"><span class="label">Da €</span><input inputmode="decimal" data-field="history-min" value="${escape(draft.min)}" autocomplete="off" aria-invalid="${problems.includes('min') || problems.includes('amount-range')}"></label>
      <label class="history-field"><span class="label">A €</span><input inputmode="decimal" data-field="history-max" value="${escape(draft.max)}" autocomplete="off" aria-invalid="${problems.includes('max') || problems.includes('amount-range')}"></label></div>
    <p class="flag history-filter-state" role="status">${escape(problems.map(p => PROBLEM_TEXT[p]).join(' '))}</p>
    <button class="primary" data-action="history-filters-apply" ${problems.length ? 'disabled' : ''}>Mostra ${resultCount === 1 ? '1 risultato' : `${resultCount} risultati`}</button>
    <button class="text-button" data-action="history-filters-clear">Azzera i filtri</button>
  </div>`
}

// Styles of the history only (Phase 03 builds), on the app's tokens.
export const HISTORY_CSS = `
.history .sheet-head { margin: 0 calc(-1 * var(--s3)); }
.history-month { margin-top: var(--s4); }
.history-month .ed-pair { margin-top: var(--s4); margin-bottom: var(--s3); }
.history-month-nav { display: grid; grid-template-columns: var(--target) 1fr var(--target); align-items: center; margin: calc(-1 * var(--s3)) calc(-1 * var(--s3)) var(--s3); }
.history-month-nav h2 { text-align: center; font-size: 22px; font-weight: 300; color: var(--ivory); }
.glyph.flip { transform: scaleX(-1); }
.history-month-nav button:disabled { opacity: .3; }
.history-figures .value { font-size: 24px; font-weight: 200; color: var(--money); white-space: nowrap; }
.history-figures .value .money { font-size: inherit; }
.history-search { display: flex; align-items: center; gap: var(--s3); min-height: 48px; margin-top: var(--s4); padding: 0 var(--s4); border: 1px solid var(--line); border-radius: var(--radius-small); background: var(--surface); }
.history-search:focus-within { border-color: var(--gold-line); }
.history-search input { flex: 1; min-width: 0; height: 46px; background: none; border: 0; color: var(--ivory); font: inherit; font-size: 16px; outline: none; }
.history-search input::placeholder { color: var(--faint); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.history-chips, .history-toggles { display: flex; flex-wrap: wrap; gap: var(--s2); margin-top: var(--s3); align-items: center; }
.history-chip { display: inline-flex; align-items: center; gap: 4px; min-height: 44px; padding: 0 var(--s4); border: 1px solid var(--line); border-radius: 22px; color: var(--muted); font-size: var(--t-label); }
.history-chip.on { color: var(--gold); border-color: var(--gold-line); background: var(--gold-soft); }
.history-count { margin-top: var(--s3); }
.history-day { margin-top: var(--s5); }
.history-day h3 { margin-bottom: var(--s2); }
.history-row.picked { background: #C4A8750F; }
.history-check { display: grid; place-items: center; width: 22px; height: 22px; border: 1px solid var(--muted); border-radius: 50%; color: var(--obsidian); }
.history-check.on { background: var(--gold); border-color: var(--gold); }
.history-more { margin-top: var(--s5); }
.history-export { display: block; margin: var(--s4) auto 0; }
.history.selecting { padding-bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 96px); } /* the last row stays above the selection bar */
.history-bar { position: fixed; z-index: 4; left: 0; right: 0; bottom: calc(env(safe-area-inset-bottom) + 78px); max-width: 472px; margin: 0 auto; padding: var(--s3) var(--s4);
  display: grid; grid-template-columns: 1fr auto auto; align-items: center; gap: var(--s3); border: 1px solid var(--divider); border-radius: var(--radius); background: #0E1014F2; color: var(--ivory); }
.history-bar .secondary { width: auto; min-height: 44px; padding: 0 var(--s4); margin-left: auto; }
.history-bar .primary { width: auto; min-height: 44px; padding: 0 var(--s5); }
.history-detail .history-title { text-align: center; font-size: var(--t-heading); color: var(--ivory); margin-bottom: var(--s1); overflow-wrap: anywhere; }
.history-lines { display: grid; border-top: 1px solid var(--line); margin-top: var(--s4); }
.history-lines .line { min-height: 44px; padding: var(--s2) 0; border-bottom: 1px solid var(--line); align-items: center; }
.history-lines .line > span:last-child { text-align: right; overflow-wrap: anywhere; }
.history-section { margin-top: var(--s6); margin-bottom: var(--s2); font-size: var(--t-heading); font-weight: 400; color: var(--ivory); }
.history-actions { display: grid; gap: var(--s2); margin-top: var(--s6); }
.history-field { display: grid; gap: 6px; margin-top: var(--s3); }
.history-field input { min-height: 48px; padding: 0 var(--s4); border-radius: var(--radius-small); border: 1px solid var(--line); background: var(--surface); color: var(--ivory); font: inherit; font-size: 16px; color-scheme: dark; }
.history-field input:focus { outline: none; border-color: var(--gold-line); }
.history-pair { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s3); }
.history-field input::placeholder { color: var(--faint); }
.history-field input[aria-invalid=true] { border-color: var(--warn, #D6B07A); }
.history-head-action { min-height: var(--target); padding: 0 var(--s2); color: var(--gold); font-size: var(--t-label); font-weight: 600; justify-self: end; }
.history-quality { margin-top: var(--s2); }
.history-part { width: 7em; min-height: 40px; padding: 0 var(--s3); border-radius: var(--radius-small); border: 1px solid var(--line); background: var(--surface); color: var(--ivory); font: inherit; font-size: 16px; text-align: right; color-scheme: dark; }
.history-notice { display: block; margin: 0 0 var(--s4); }
.caption-money { color: var(--muted); font-weight: 300; white-space: nowrap; }
.history-filters > .label { margin-top: var(--s2); }
.history-filters .history-toggles { margin-top: 0; }
.center { text-align: center; }
`
