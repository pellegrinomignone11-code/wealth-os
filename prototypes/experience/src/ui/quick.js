// Quick Entry view (Signature Experience proposal). Presentation of the sheet state kept in main.js.
import { escape, keypad, money, pill, plain } from './components.js'
import { CATEGORY_GLYPH, glyph } from './glyphs.js'

export const KEYS = [...'123456789'].map(value => ({ value })).concat([{ value: ',' }, { value: '0' }, { value: '00' }])
const dayLabel = (date, today) => date === today ? 'Oggi' : date === shift(today, -1) ? 'Ieri'
  : new Date(date + 'T12:00:00Z').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const shift = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)

export function quickView(s, { categories, methods, today }) {
  const suggestion = s.suggestions.find(g => g.merchant === s.merchant)
  const visible = [...new Set([s.categoryId, ...categories].filter(Boolean))].slice(0, 4)
  const ready = s.minor !== '0' && s.categoryId && s.merchant.trim()
  return `<div class="quick" role="dialog" aria-modal="true" aria-label="Nuova spesa">
    <div class="texture quiet" aria-hidden="true"></div>
    <button class="grabber" data-action="close" aria-label="Chiudi">${glyph('down', 26)}</button>
    <h1 class="quick-title">Nuova spesa</h1>
    <button class="merchant-card ${suggestion ? 'chosen' : ''}" data-action="pick-merchant" aria-label="Esercente: ${escape(s.merchant || 'da scegliere')}">
      <span class="merchant-icon">${glyph(CATEGORY_GLYPH[s.categoryId] ?? 'more', 26)}</span>
      <span class="merchant-text"><b>${escape(s.merchant || 'Scegli l’esercente')}</b>
        <em>${escape(s.categoryId ? methods.categoryLabel(s.categoryId) : 'Categoria da scegliere')}${suggestion ? ' · ' + escape(suggestion.reasons[0].replace('negli ultimi 30 giorni', 'in 30 giorni')) : ''}</em>
        ${suggestion?.reasons[1]?.startsWith('di solito') ? `<em>${escape('Di solito' + suggestion.reasons[1].slice(9))}</em>` : ''}</span>
      ${suggestion ? `<span class="tick">${glyph('check', 16)}</span>` : glyph('chevron', 15, 'row-chevron')}
    </button>
    <div class="categories" role="radiogroup" aria-label="Categoria">
      ${visible.map(id => `<button class="category ${s.categoryId === id ? 'on' : ''}" role="radio" aria-checked="${s.categoryId === id}" data-action="category" data-id="${id}" aria-label="${escape(methods.categoryLabel(id))}">${glyph(CATEGORY_GLYPH[id], 24)}</button>`).join('')}
      <button class="category" data-action="pick-category" aria-label="Altre categorie">${glyph('more', 24)}</button>
    </div>
    <div class="entry">
      <p class="entry-amount ${s.prefilled ? 'suggested' : ''} ${s.minor === '0' ? 'empty' : ''}" aria-live="polite"><span class="digits">${escape(s.text || '0')}</span><span class="cur">&nbsp;€</span><span class="caret"></span></p>
      <button class="icon-button erase" data-key="del" aria-label="Cancella">${glyph('back', 24)}</button>
    </div>
    <div class="pills">${pill({ icon: methods.icon(s.method), label: methods.label(s.method), action: 'pick-method' })}</div>
    ${keypad(KEYS)}
    ${s.warning ? `<p class="warning">${glyph('alert', 17)}Stessa spesa registrata ${s.warning.seconds} secondi fa. Tocca di nuovo per registrarla comunque.</p>` : ''}
    <button class="register" data-action="confirm" ${ready && !s.busy ? '' : 'disabled'}>${glyph('check', 20)}<span>${ready ? 'Registra' : 'Importo, esercente e categoria'}</span></button>
    <div class="secondary">
      <button class="soft" data-action="repeat" ${s.last ? '' : 'disabled'}>${glyph('repeat', 19)}<span>Ripeti ultima</span></button>
      ${pill({ icon: 'calendar', label: dayLabel(s.date, today), action: 'pick-date', extra: 'soft' })}
    </div>
    ${s.picker ? picker(s, { categories, methods, today }) : ''}
  </div>`
}

function picker(s, { methods, today }) {
  const option = (action, id, label, detail = '', on = false, icon = '') =>
    `<button class="option ${on ? 'on' : ''}" data-action="${action}" data-id="${escape(id)}">${icon ? glyph(icon, 21, 'row-icon') : ''}<span><span>${escape(label)}</span>${detail ? `<em>${escape(detail)}</em>` : ''}</span>${on ? glyph('check', 17, 'option-check') : ''}</button>`
  const body = {
    merchant: `<h2>Esercente</h2><div class="options">${s.suggestions.map(g => option('choose-merchant', g.merchant, g.merchant, `${plain(g.prefill.minor)} · ${g.reasons[0]}`, g.merchant === s.merchant, CATEGORY_GLYPH[g.prefill.categoryId])).join('')}</div>
      <label class="new-merchant"><span>Nuovo esercente</span><input data-field="merchant" value="${escape(s.suggestions.some(g => g.merchant === s.merchant) ? '' : s.merchant)}" placeholder="Nome dell’esercente" autocomplete="off" enterkeyhint="done"></label>
      <button class="register" data-action="close-picker">${glyph('check', 20)}<span>Conferma</span></button>`,
    category: `<h2>Categoria</h2><div class="options grid">${methods.categoryIds.map(id => option('choose-category', id, methods.categoryLabel(id), '', id === s.categoryId, CATEGORY_GLYPH[id])).join('')}</div>`,
    method: `<h2>Conto o carta</h2><div class="options">${methods.ids.map(id => option('choose-method', id, methods.label(id), methods.detail(id), id === s.method, methods.icon(id))).join('')}</div>`,
    date: `<h2>Data</h2><div class="options">${option('choose-date', today, 'Oggi', '', s.date === today, 'calendar')}${option('choose-date', shift(today, -1), 'Ieri', '', s.date === shift(today, -1), 'calendar')}</div>
      <label class="new-merchant"><span>Altro giorno</span><input type="date" data-field="date" max="${today}" value="${s.date}"></label>`
  }[s.picker]
  return `<div class="scrim" data-action="close-picker"></div><div class="picker" role="dialog" aria-modal="true">${body}</div>`
}

export function doneView(s, methods) {
  return `<div class="quick done" role="dialog" aria-modal="true" aria-label="Spesa registrata">
    <div class="texture quiet" aria-hidden="true"></div>
    <div class="done-mark">${glyph('check', 30)}</div>
    <p class="done-title">Registrata</p>
    <p class="entry-amount">${money(s.item.minor)}</p>
    <p class="done-detail">${escape(s.item.merchant)} · ${escape(methods.categoryLabel(s.item.categoryId))} · ${escape(methods.label(s.item.method))}</p>
    <p class="done-meta">in ${(s.ms / 1000).toFixed(1).replace('.', ',')} secondi · movimento definitivo nel libro contabile</p>
    <div class="secondary"><button class="soft" data-action="undo">Annulla</button><button class="register" data-action="close">${glyph('check', 20)}<span>Fatto</span></button></div>
  </div>`
}
