// Quick Entry view (Signature, visual refinement). One dominant element: the amount.
// Reading order: merchant → category → amount → account and date → keypad → Registra. Every function of the
// previous version stays: suggestion, repeat last, categories, method, date, erase, duplicate warning.
import { escape, ICON, ICON_LARGE, keypad, money, pill, plain } from './components.js'
import { CATEGORY_GLYPH, glyph } from './glyphs.js'
import { hideAmounts } from './privacy.js'

// 1–9, comma, 0, erase: the erase key moves into the keypad, so the amount line carries only the amount.
export const KEYS = [...'123456789'].map(value => ({ value })).concat([{ value: ',', label: 'Virgola' }, { value: '0' }, { value: 'del', label: 'Cancella', glyph: 'back' }])
const shift = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)
const dayLabel = (date, today) => date === today ? 'Oggi' : date === shift(today, -1) ? 'Ieri'
  : new Date(date + 'T12:00:00Z').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export function quickView(s, { categories, methods, today, privacy = false }) {
  const suggestion = s.suggestions.find(g => g.merchant === s.merchant)
  const income = s.mode === 'income'
  // Frequent categories first; a young book (little history) completes the row with the book's own categories.
  const visible = income ? methods.categoryIds : [...new Set([s.categoryId, ...categories, ...methods.categoryIds].filter(Boolean))].slice(0, 4)
  const text = income
    ? { title: 'Nuova entrata', pick: 'Scegli la provenienza', who: 'Provenienza', missing: 'Importo, provenienza e categoria', same: 'Stessa entrata' }
    : { title: 'Nuova spesa', pick: 'Scegli l’esercente', who: 'Esercente', missing: 'Importo, esercente e categoria', same: 'Stessa spesa' }
  const ready = s.minor !== '0' && s.categoryId && s.merchant.trim() && s.method
  if (!s.method) text.missing = income ? 'Aggiungi prima un conto in Conti' : 'Aggiungi prima un conto o una carta in Conti'
  const reason = suggestion?.reasons[0].replace('negli ultimi 30 giorni', 'in 30 giorni')
  const detail = (s.categoryId ? methods.categoryLabel(s.categoryId) : 'Categoria da scegliere') + (reason ? ' · ' + reason : '')
  return `<div class="quick" role="dialog" aria-modal="true" aria-label="${text.title}">
    <div class="texture quiet" aria-hidden="true"></div>
    <h1 class="visually-hidden">${text.title}</h1>
    <header class="sheet-head">
      <button class="icon-button" data-action="close" aria-label="Chiudi">${glyph('down', ICON_LARGE)}</button>
      <div class="mode" role="radiogroup" aria-label="Tipo di movimento">${[['expense', 'Spesa'], ['income', 'Entrata']].map(([id, label]) =>
        `<button role="radio" aria-checked="${s.mode === id}" class="${s.mode === id ? 'on' : ''}" data-action="mode" data-id="${id}">${label}</button>`).join('')}</div>
      <button class="icon-button" data-action="repeat" aria-label="Ripeti l’ultima spesa" ${s.last ? '' : 'disabled'}>${glyph('repeat', ICON_LARGE)}</button>
    </header>

    <button class="merchant" data-action="pick-merchant" aria-label="${text.who}: ${escape(s.merchant || text.pick)} ${escape(detail)}${suggestion ? ', suggerito' : ''}">
      ${glyph(CATEGORY_GLYPH[s.categoryId] ?? 'more', ICON_LARGE, 'accent')}
      <span class="row-text"><span class="merchant-name">${escape(s.merchant || text.pick)}</span>
        <span class="caption">${escape(detail)}</span></span>
      ${suggestion ? `<span class="tick" aria-hidden="true">${glyph('check', ICON)}</span>` : glyph('chevron', ICON, 'quiet')}
    </button>

    <div class="categories ${income ? 'few' : ''}" role="radiogroup" aria-label="Categoria">
      ${visible.map(id => `<button class="category ${s.categoryId === id ? 'on' : ''}" role="radio" aria-checked="${s.categoryId === id}" data-action="category" data-id="${id}" aria-label="${escape(methods.categoryLabel(id))}">${glyph(CATEGORY_GLYPH[id], ICON_LARGE)}</button>`).join('')}
      ${income ? '' : `<button class="category" data-action="pick-category" aria-label="Altre categorie">${glyph('more', ICON_LARGE)}</button>`}
    </div>

    <p class="entry ${s.prefilled ? 'suggested' : ''} ${s.minor === '0' ? 'empty' : ''}" data-live><span>${escape(s.text || '0')}</span><span class="cur">&nbsp;€</span><span class="caret" aria-hidden="true"></span></p>

    <div class="meta">${pill({ icon: methods.icon(s.method), label: methods.label(s.method), action: 'pick-method', name: (income ? 'Conto: ' : 'Conto o carta: ') + methods.label(s.method) })}${pill({ icon: 'calendar', label: dayLabel(s.date, today), action: 'pick-date', name: 'Data: ' + dayLabel(s.date, today) })}</div>

    ${keypad(KEYS)}
    ${s.warning ? `<p class="warning">${glyph('alert', ICON)}<span>${text.same} registrata ${s.warning.seconds} secondi fa. Tocca di nuovo per registrarla comunque.</span></p>` : ''}
    <button class="primary" data-action="confirm" ${ready && !s.busy ? '' : 'disabled'}>${glyph('check', ICON)}<span>${ready ? 'Registra' : text.missing}</span></button>
    ${s.picker ? picker(s, { methods, today, text, privacy }) : ''}
  </div>`
}

function picker(s, { methods, today, text, privacy }) {
  const option = (action, id, label, detail = '', on = false, icon = '') =>
    `<button class="option ${on ? 'on' : ''}" data-action="${action}" data-id="${escape(id)}">${icon ? glyph(icon, ICON, 'accent') : '<span></span>'}<span class="row-text"><span>${escape(label)}</span>${detail ? `<span class="caption">${escape(detail)}</span>` : ''}</span>${on ? glyph('check', ICON, 'accent') : '<span></span>'}</button>`
  const title = { merchant: text.who, category: 'Categoria', method: s.mode === 'income' ? 'Su quale conto' : 'Conto o carta', date: 'Data' }[s.picker]
  const body = {
    merchant: `<h2>${text.who}</h2><div class="options">${s.suggestions.map(g => option('choose-merchant', g.merchant, g.merchant, `${plain(g.prefill.minor)} · ${g.reasons.filter(r => !r.startsWith('importo')).join(' · ')}`, g.merchant === s.merchant, CATEGORY_GLYPH[g.prefill.categoryId])).join('')}</div>
      <label class="field"><span class="label">${s.mode === 'income' ? 'Nuova provenienza' : 'Nuovo esercente'}</span><input data-field="merchant" value="${escape(s.suggestions.some(g => g.merchant === s.merchant) ? '' : s.merchant)}" placeholder="${s.mode === 'income' ? 'Datore di lavoro, cliente, persona' : 'Nome dell’esercente'}" autocomplete="off" enterkeyhint="done"></label>
      <button class="primary" data-action="close-picker">${glyph('check', ICON)}<span>Conferma</span></button>`,
    category: `<h2>Categoria</h2><div class="options">${methods.categoryIds.map(id => option('choose-category', id, methods.categoryLabel(id), '', id === s.categoryId, CATEGORY_GLYPH[id])).join('')}</div>`,
    method: `<h2>${s.mode === 'income' ? 'Su quale conto' : 'Conto o carta'}</h2><div class="options">${methods.ids.map(id => option('choose-method', id, methods.label(id), methods.detail(id), id === s.method, methods.icon(id))).join('')}</div>`,
    date: `<h2>Data</h2><div class="options">${option('choose-date', today, 'Oggi', '', s.date === today, 'calendar')}${option('choose-date', shift(today, -1), 'Ieri', '', s.date === shift(today, -1), 'calendar')}</div>
      <label class="field"><span class="label">Altro giorno</span><input type="date" data-field="date" max="${today}" value="${s.date}"></label>`
  }[s.picker]
  return `<div class="scrim" data-action="close-picker"></div><div class="picker" role="dialog" aria-modal="true" aria-label="${title}">${privacy ? hideAmounts(body) : body}</div>`
}

export function doneView(s, methods) {
  const income = s.item.kind === 'income'
  return `<div class="quick done" role="dialog" aria-modal="true" aria-label="${income ? 'Entrata registrata' : 'Spesa registrata'}">
    <div class="texture quiet" aria-hidden="true"></div>
    <div class="done-mark">${glyph('check', ICON_LARGE)}</div>
    <p class="heading">${income ? 'Entrata registrata' : 'Registrata'}</p>
    <p class="entry">${money(s.item.minor, income ? { sign: true, cls: 'positive' } : {})}</p>
    <p class="body-muted">${escape(s.item.merchant)} · ${escape(methods.categoryLabel(s.item.categoryId))} · ${escape(methods.label(s.item.method))}</p>
    <div class="actions"><button class="secondary" data-action="undo">Annulla</button><button class="primary" data-action="close">${glyph('check', ICON)}<span>Fatto</span></button></div>
  </div>`
}
