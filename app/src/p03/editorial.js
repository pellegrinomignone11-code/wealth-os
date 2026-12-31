// Phase 03 · Signature Editorial (Design System § 13): the shared components of the secondary screens of the Phase 03
// build — page header, dominant figure, figure pair, segmented chips, section head with counter, status label, action
// tiles, minimal charts (line with estimated part, horizontal bars, columns), month calendar, check rows, empty state.
// Presentation only (strings in, HTML out). Approved tokens only: Obsidian, Champagne, Manrope, thin white numbers,
// hairlines; no shadow; touch targets ≥ 44 px. Loaded only by Phase 03 modules: the normal build never contains it.
import { chartText, escape, ICON, ICON_LARGE, money, plain } from '../ui/components.js'
import { glyph } from '../ui/glyphs.js'

// Extra glyphs of the editorial screens, on the same 24 grid and stroke (never a third-party mark).
const EXTRA = {
  upload: 'M12 15V4m-4 4 4-4 4 4M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  sparkle: 'M12 3v4m0 10v4M3 12h4m10 0h4M6.5 6.5l2 2m7 7 2 2m0-11-2 2m-7 7-2 2',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  tag: 'M3 12V4h8l10 10-8 8zM7.5 7.5h.01',
  store: 'M4 9 5.5 4h13L20 9M4 9h16v11H4zM4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M10 20v-5h4v5',
  pause: 'M9 6v12m6-12v12',
  skip: 'M6 6l12 12M18 6 6 18',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  layers: 'M12 3 3 8l9 5 9-5zM3 13l9 5 9-5',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  doc: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6m-6 4h6'
}
export const icon = (name, size = ICON, extra = 'accent') => EXTRA[name]
  ? `<svg class="glyph ${extra}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${EXTRA[name]}"/></svg>`
  : glyph(name, size, extra)

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
const SHORT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
export const day = date => { const [y, m, d] = date.split('-'); return `${Number(d)} ${SHORT[Number(m) - 1]} ${y}` }
export const monthLabel = month => { const [y, m] = month.split('-'); return `${MONTHS[Number(m) - 1].replace(/^./, c => c.toUpperCase())} ${y}` }
export const monthShort = month => SHORT[Number(month.slice(5, 7)) - 1]
// Percent from basis points: "+12,4 %" (§ 9 format); null → N/D.
export const percent = (bp, sign = true) => bp === null || bp === undefined ? 'N/D'
  // Rounded to one decimal as a whole (6,99 % → 7,0 %), never by truncating the decimal digit.
  : (t => `${bp > 0 && sign ? '+' : bp < 0 ? '−' : ''}${Math.floor(t / 10)},${t % 10} %`)(Math.round(Math.abs(bp) / 10))
export const plainText = escape
export const nd = minor => minor === null || minor === undefined ? '<span class="money nd">N/D</span>' : money(minor)

// ---------- Structure ----------
// Page: header (back · centred title · optional text action), content, bottom spacing above the navigation.
export const page = ({ cls = '', title, back, aside = '', notice = '', body }) => `<main class="home editorial ${cls}">
  <div class="texture quiet" aria-hidden="true"></div>
  <header class="ed-head"><button class="icon-button" data-action="${back}" aria-label="Indietro">${glyph('chevron', ICON_LARGE, 'flip')}</button>
    <h1>${escape(title)}</h1><span class="ed-aside">${aside}</span></header>
  ${notice ? `<p class="ed-notice" role="status"><span class="dot"></span>${escape(notice)}</p>` : ''}${body}</main>`
export const headAction = (action, label, id = '') => `<button class="text-button ed-action" data-action="${action}" ${id ? `data-id="${escape(id)}"` : ''}>${escape(label)}</button>`

// Dominant figure: label, thin white number, one context line.
export const hero = ({ label, value, context = '', estimate = false }) => `<section class="ed-hero">
  <p class="label">${escape(label)}${estimate ? ' <span class="ed-tag">Stima</span>' : ''}</p><p class="ed-figure">${value}</p>${context ? `<p class="ed-context">${context}</p>` : ''}</section>`
// Two (or three) supporting figures separated by vertical hairlines.
export const pair = items => `<div class="ed-pair">${items.map(i => `<div>${i.icon ? icon(i.icon) : ''}<p class="label">${escape(i.label)}</p><p class="ed-value">${i.value}</p>${i.note ? `<p class="caption">${escape(i.note)}</p>` : ''}</div>`).join('')}</div>`
export const segmented = (action, items, on, label = '') => `<div class="ed-seg" role="radiogroup" ${label ? `aria-label="${escape(label)}"` : ''}>${items.map(([id, text]) =>
  `<button role="radio" aria-checked="${on(id)}" class="${on(id) ? 'on' : ''}" data-action="${action}" data-id="${escape(id)}">${escape(text)}</button>`).join('')}</div>`
export const chips = (action, items, on, key = '') => `<div class="ed-chips">${items.map(([id, text]) =>
  `<button class="ed-chip ${on(id) ? 'on' : ''}" aria-pressed="${on(id)}" data-action="${action}" data-id="${escape(id)}" ${key ? `data-key="${key}"` : ''}>${escape(text)}</button>`).join('')}</div>`
export const section = (title, body, { count = null, aside = '' } = {}) => `<section class="ed-section"><div class="ed-section-head"><h2>${escape(title)}</h2>
  ${count !== null && count !== undefined ? `<span class="ed-count">${count}</span>` : aside}</div>${body}</section>`
const STATUS_CLS = { 'Più conveniente': 'ok', Registrato: 'ok', Associato: 'ok', Pagato: 'ok', Attivo: 'ok', Previsto: 'plain', Oggi: 'gold', 'Da verificare': 'gold', 'Scaduto, da confermare': 'warn',
  Saltato: 'off', 'Pagato in parte': 'gold', Sospeso: 'off', Terminato: 'off', Stimato: 'plain', Annullata: 'off', Attiva: 'ok', Archiviata: 'off', Suggerita: 'plain', Nuovo: 'plain',
  'Duplicato certo': 'off', 'In linea': 'ok', 'Vicino al limite': 'gold', Superato: 'warn', 'In ritardo': 'warn', Raggiunto: 'ok', Confermata: 'ok', Stimata: 'plain',
  'In anticipo': 'gold', 'In margine': 'ok', Sostenibile: 'ok', 'Deficit previsto': 'warn', 'Da ricollegare': 'gold', 'Ridotta da rimborso': 'plain', 'Non più coperta': 'warn', Fermo: 'warn', 'Possibile duplicato': 'gold', 'Già registrato': 'ok', 'Ricorrenza prevista': 'ok', Giroconto: 'plain', Errore: 'warn' }
export const status = text => `<span class="ed-status ${STATUS_CLS[text] ?? 'plain'}">${escape(text)}</span>`
// Row: icon · two-level text (with optional status label) · trailing figure · chevron when it opens something.
export const row = ({ icon: name = null, label, detail = '', statusText = '', trailing = '', action = '', id = '', aria = '', selected = null }) =>
  `<button class="ed-row ${selected ? 'selected' : ''}" ${action ? `data-action="${action}"` : 'disabled'} ${id !== '' ? `data-id="${escape(id)}"` : ''} ${aria ? `aria-label="${escape(aria)}"` : ''} ${selected !== null ? `aria-pressed="${selected}"` : ''}>
    ${selected !== null ? `<span class="ed-check ${selected ? 'on' : ''}" aria-hidden="true">${selected ? glyph('check', 16) : ''}</span>` : name ? icon(name) : '<span></span>'}
    <span class="ed-row-text"><span>${escape(label)}</span>${detail || statusText ? `<span class="caption">${statusText ? status(statusText) + ' ' : ''}${escape(detail)}</span>` : ''}</span>
    <span class="ed-trailing">${trailing}</span>${action ? glyph('chevron', ICON, 'quiet') : '<span></span>'}</button>`
export const rows = list => `<div class="ed-rows">${list.join('')}</div>`
export const kv = (label, value, name = null) => `<p class="ed-kv">${name ? icon(name) : ''}<span class="label">${escape(label)}</span><span class="ed-kv-value">${value}</span></p>`
export const tiles = list => `<div class="ed-tiles">${list.map(t => `<button class="ed-tile" data-action="${t.action}" ${t.id ? `data-id="${escape(t.id)}"` : ''} ${t.disabled ? 'disabled' : ''}>${icon(t.icon, ICON, 'accent')}<span>${escape(t.label)}</span></button>`).join('')}</div>`
export const primary = (action, label, { disabled = false, glyphName = 'check', id = '' } = {}) =>
  `<button class="primary ed-primary" data-action="${action}" ${id ? `data-id="${escape(id)}"` : ''} ${disabled ? 'disabled' : ''}>${glyphName ? glyph(glyphName, ICON) : ''}<span>${escape(label)}</span></button>`
export const secondary = (action, label, id = '') => `<button class="secondary" data-action="${action}" ${id ? `data-id="${escape(id)}"` : ''}>${escape(label)}</button>`
export const note = (text, name = 'info') => `<p class="ed-note">${icon(name, ICON, 'quiet')}<span>${escape(text)}</span></p>`
export const empty = (text, name = 'info') => `<div class="ed-empty">${icon(name, 32)}<p>${escape(text)}</p></div>`
export const counters = list => `<div class="ed-counters">${list.map(c => `<button class="ed-counter" ${c.action ? `data-action="${c.action}" data-id="${escape(c.id ?? '')}"` : 'disabled'}>${icon(c.icon, ICON, c.tone ?? 'accent')}<span class="ed-counter-n">${c.value}</span><span class="caption">${escape(c.label)}</span></button>`).join('')}</div>`
export const field = (label, name, value, extra = '') => `<label class="ed-field"><span class="label">${escape(label)}</span><input data-field="${name}" value="${escape(value ?? '')}" autocomplete="off" ${extra}></label>`
export const formError = text => `<p class="ed-error" role="status">${escape(text ?? '')}</p>`

// ---------- Charts (real data only; the estimated part dotted and labelled) ----------
// points: [{ label, minor (BigInt|null), estimated }] → line + soft area; null points are gaps (no data), never zero.
export function lineChart(points, { height = 96, legend = true, label = 'Grafico', values: spoken = true } = {}) {
  const usable = points.filter(p => p.minor !== null)
  if (usable.length < 2) return ''
  const values = usable.map(p => Number(p.minor))
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1
  const W = 320, x = i => points.length === 1 ? 0 : i / (points.length - 1) * W, y = v => 8 + (1 - (v - lo) / span) * (height - 24)
  const seg = est => { let d = '', pen = false; points.forEach((p, i) => {
    const inSeg = p.minor !== null && (est ? p.estimated || points[i + 1]?.estimated : !p.estimated)
    if (inSeg) { d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(Number(p.minor)).toFixed(1)}`; pen = true } else pen = false }); return d }
  const actual = seg(false), est = seg(true)
  const lastActual = points.map((p, i) => [p, i]).filter(([p]) => p.minor !== null && !p.estimated).at(-1)
  return `<div class="ed-chart" role="img" aria-label="${escape(spoken ? chartText(label, points) : label)}"><svg viewBox="0 0 ${W} ${height}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="ed-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C4A875" stop-opacity=".14"/><stop offset="1" stop-color="#C4A875" stop-opacity="0"/></linearGradient></defs>
    ${actual ? `<path d="${actual}L${lastActual ? x(lastActual[1]).toFixed(1) : W} ${height - 16}L${x(points.findIndex(p => p.minor !== null)).toFixed(1)} ${height - 16}Z" fill="url(#ed-fill)"/><path d="${actual}" fill="none" stroke="#C4A875" stroke-width="1.3" vector-effect="non-scaling-stroke"/>` : ''}
    ${est ? `<path d="${est}" fill="none" stroke="#C4A875" stroke-width="1.3" stroke-dasharray="2 4" vector-effect="non-scaling-stroke" opacity=".85"/>` : ''}
    </svg><p class="ed-axis"><span>${escape(points[0].label)}</span><span>${escape(points.at(-1).label)}</span></p>
    ${legend && est ? `<p class="ed-legend">${actual ? '<span class="solid"></span>Effettivo' : ''}<span class="dotted"></span>Stima</p>` : ''}</div>`
}
// Columns per period; null = no data (an empty slot with a dash), partial periods marked.
export function columns(items, { label = 'Andamento' } = {}) {
  const max = items.reduce((m, i) => i.minor !== null && i.minor > m ? i.minor : m, 0n) || 1n
  return `<div class="ed-columns" role="img" aria-label="${escape(label + ': ' + items.map(i => `${i.label} ${i.minor === null ? 'nessun dato' : plain(i.minor)}${i.partial ? ' (parziale)' : ''}`).join('; '))}">${items.map(i => `<div class="ed-col ${i.partial ? 'partial' : ''} ${i.on ? 'on' : ''}" title="${escape(i.label)}">
    ${i.minor === null ? '<span class="ed-col-nd">–</span>' : `<span class="ed-col-bar" style="height:${Math.max(2, Number((i.minor < 0n ? 0n : i.minor) * 100n / max))}%"></span>`}<span class="ed-col-label">${escape(i.label)}</span></div>`).join('')}</div>`
}
// Horizontal share bars (category distribution): label · bar · value; each row opens its movements.
export const bars = (items, action) => `<div class="ed-bars">${items.map(i => `<button class="ed-bar" ${action ? `data-action="${action}" data-id="${escape(i.id)}"` : 'disabled'}>
  <span class="ed-bar-head"><span>${escape(i.label)}</span><span>${money(i.minor)}</span></span>
  <span class="ed-bar-track"><span style="width:${Math.max(1, Math.min(100, Math.round((i.shareBp ?? 0) / 100)))}%"></span></span>
  ${i.detail ? `<span class="caption">${escape(i.detail)}</span>` : ''}</button>`).join('')}</div>`

// Month calendar: days with dues get a dot; today a gold disc; the chosen day outlined.
export function calendarGrid(month, { today, marks = new Set(), chosen = null, action }) {
  const [y, m] = month.split('-').map(Number)
  const first = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const cells = Array.from({ length: first }, () => '<span></span>')
  for (let d = 1; d <= length; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`
    cells.push(`<button class="ed-day ${date === today ? 'today' : ''} ${date === chosen ? 'chosen' : ''}" data-action="${action}" data-id="${date}" aria-label="${day(date)}${marks.has(date) ? ', con scadenze' : ''}">
      <span>${d}</span>${marks.has(date) ? '<i></i>' : ''}</button>`)
  }
  return `<div class="ed-cal"><div class="ed-cal-week">${['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'].map(d => `<span>${d}</span>`).join('')}</div><div class="ed-cal-days">${cells.join('')}</div></div>`
}
export const legend = items => `<div class="ed-legend-list">${items.map(([text, detail]) => `<p>${status(text)}<span class="caption">${escape(detail)}</span></p>`).join('')}</div>`

export { money, plain, escape }

export const EDITORIAL_CSS = `
.editorial { padding-bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + var(--s6)); }
.ed-head { display: grid; grid-template-columns: var(--target) 1fr minmax(var(--target), auto); align-items: center; min-height: var(--s7); margin: 0 calc(-1 * var(--s3)); }
.ed-head h1 { text-align: center; font-size: var(--t-heading); font-weight: 400; color: var(--ivory); }
.ed-aside { justify-self: end; }
.ed-action { color: var(--gold); padding: 0 var(--s3); }
.ed-notice { display: flex; gap: var(--s2); align-items: center; margin-top: var(--s3); padding: var(--s3) var(--s4); border: 1px solid var(--line); border-radius: var(--radius-small); background: var(--surface); color: var(--ivory); font-size: var(--t-label); }
.ed-notice .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--warn); flex: none; }
.ed-hero { margin-top: var(--s5); }
.ed-figure { margin-top: var(--s1); font-size: clamp(40px, 11vw, 48px); font-weight: 200; color: var(--money); letter-spacing: -.01em; line-height: 1.1; }
.ed-figure .money { font-weight: 200; font-size: inherit; }
.ed-context { margin-top: var(--s2); color: var(--muted); font-size: var(--t-label); }
.ed-context .money { font-size: inherit; }
.ed-tag { display: inline-block; margin-left: var(--s2); padding: 0 var(--s2); border: 1px solid var(--gold-line); border-radius: 999px; color: var(--gold); font-size: var(--t-caption); }
.ed-pair { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; margin-top: var(--s5); padding-top: var(--s4); border-top: 1px solid var(--line); }
.ed-pair > div { display: grid; gap: var(--s1); padding-right: var(--s4); align-content: start; }
.ed-pair > div + div { padding: 0 0 0 var(--s4); border-left: 1px solid var(--line); }
.ed-pair .glyph { margin-bottom: var(--s1); }
.ed-value { font-size: 24px; font-weight: 200; color: var(--money); }
.ed-value .money { font-size: inherit; font-weight: 200; }
.money.nd { color: var(--muted); }
.ed-seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: var(--s2); margin-top: var(--s4); }
.ed-seg button { min-height: var(--target); border: 1px solid var(--line); border-radius: 999px; color: var(--muted); font-size: var(--t-label); }
.ed-seg button.on { border-color: var(--gold-line); background: var(--gold-soft); color: var(--ivory); }
.ed-chips { display: flex; flex-wrap: wrap; gap: var(--s2); margin-top: var(--s3); }
.ed-chip { min-height: var(--target); padding: 0 var(--s4); border: 1px solid var(--line); border-radius: 999px; color: var(--muted); font-size: var(--t-label); }
.ed-chip.on { border-color: var(--gold-line); background: var(--gold-soft); color: var(--ivory); }
.ed-section { margin-top: var(--section); }
.ed-section-head { display: flex; align-items: center; justify-content: space-between; min-height: var(--s6); margin-bottom: var(--s2); }
.ed-section-head h2 { font-size: var(--t-heading); font-weight: 400; color: var(--ivory); }
.ed-count { display: grid; place-items: center; min-width: 22px; height: 22px; padding: 0 6px; border-radius: 999px; background: var(--gold); color: var(--obsidian); font-size: var(--t-caption); font-weight: 600; }
.ed-status { display: inline-block; padding: 0 var(--s2); border-radius: 999px; border: 1px solid var(--line); font-size: var(--t-caption); line-height: 18px; color: var(--ivory); white-space: nowrap; }
.ed-status.ok { border-color: #91B5A04D; color: var(--sage); }
.ed-status.gold { border-color: var(--gold-line); color: var(--gold); }
.ed-status.warn { border-color: #D6B07A4D; color: var(--warn); }
.ed-status.off { color: var(--faint); }
.ed-rows { border-top: 1px solid var(--line); }
.ed-row { display: grid; grid-template-columns: var(--icon) minmax(0, 1fr) auto var(--icon); align-items: center; gap: var(--s4); width: 100%; min-height: 60px; padding: var(--s3) 0; border-bottom: 1px solid var(--line); text-align: left; }
.ed-row:disabled { cursor: default; }
.ed-row:active:not(:disabled) { background: var(--surface); }
.ed-row-text { display: grid; gap: 3px; }
.ed-row-text > span:first-child { color: var(--ivory); overflow-wrap: anywhere; }
.ed-row .caption { display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center; }
.ed-trailing { text-align: right; }
.ed-trailing .money { font-size: var(--t-body); font-weight: 300; }
.ed-check { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 6px; border: 1px solid var(--divider); }
.ed-check.on { background: var(--gold); border-color: var(--gold); color: var(--obsidian); }
.ed-check .glyph { stroke: var(--obsidian); stroke-width: 2.2; }
.ed-kv { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: var(--s3); min-height: 52px; border-bottom: 1px solid var(--line); }
.ed-kv:not(:has(.glyph)) { grid-template-columns: 1fr auto; }
.ed-kv .label { font-size: var(--t-body); color: var(--muted); }
.ed-kv-value { color: var(--ivory); text-align: right; }
.ed-kv-value .money { font-size: var(--t-body); font-weight: 300; }
.ed-tiles { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: var(--s2); margin-top: var(--s5); }
.ed-tile { display: grid; justify-items: center; gap: var(--s1); min-height: 72px; padding: var(--s3) var(--s2); border: 1px solid var(--line); border-radius: var(--radius-small); color: var(--ivory); font-size: var(--t-label); }
.ed-tile:disabled { color: var(--faint); cursor: default; }
.ed-primary { margin-top: var(--s5); }
.ed-note { display: grid; grid-template-columns: var(--icon) 1fr; gap: var(--s3); margin-top: var(--s4); color: var(--muted); font-size: var(--t-label); }
.ed-empty { display: grid; justify-items: center; gap: var(--s3); margin-top: var(--s5); padding: var(--s6) var(--s4); border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); text-align: center; color: var(--muted); }
.ed-counters { display: grid; grid-template-columns: repeat(4, 1fr); margin-top: var(--s4); border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.ed-counter { display: grid; justify-items: center; gap: 2px; min-height: 76px; padding: var(--s3) 0; }
.ed-counter + .ed-counter { border-left: 1px solid var(--line); }
.ed-counter:disabled { cursor: default; }
.ed-counter-n { font-size: 22px; font-weight: 200; color: var(--money); }
.ed-field { display: grid; gap: var(--s2); margin-top: var(--s4); }
.ed-field input { min-height: 48px; padding: 0 var(--s4); border: 1px solid var(--line); border-radius: var(--radius-small); background: var(--surface); color: var(--ivory); }
.ed-field input:focus { border-color: var(--gold-line); outline: none; }
.ed-error { min-height: 18px; margin-top: var(--s3); color: var(--warn); font-size: var(--t-label); }
.ed-chart { margin: var(--s4) 0 0; }
.ed-chart svg { display: block; width: 100%; height: 96px; }
.ed-axis, .ed-legend { display: flex; justify-content: space-between; color: var(--faint); font-size: var(--t-caption); }
.ed-legend { justify-content: flex-start; gap: var(--s2); align-items: center; margin-top: var(--s1); }
.ed-legend .solid, .ed-legend .dotted { display: inline-block; width: 18px; border-top: 1.5px solid var(--gold); margin-left: var(--s2); }
.ed-legend .dotted { border-top-style: dotted; }
.ed-columns { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 6px; align-items: end; height: 120px; margin: var(--s4) 0 0; }
.ed-col { display: grid; grid-template-rows: 1fr auto; height: 100%; gap: 4px; justify-items: center; }
.ed-col-bar { align-self: end; width: 100%; max-width: 18px; border-radius: 3px 3px 0 0; background: #C4A87566; }
.ed-col.on .ed-col-bar { background: var(--gold); }
.ed-col.partial .ed-col-bar { background: repeating-linear-gradient(180deg, #C4A87566 0 3px, transparent 3px 6px); }
.ed-col-label { color: var(--faint); font-size: 10px; }
.ed-col-nd { align-self: end; color: var(--faint); font-size: var(--t-caption); }
.ed-bars { display: grid; border-top: 1px solid var(--line); }
.ed-bar { display: grid; gap: 6px; min-height: 60px; padding: var(--s3) 0; border-bottom: 1px solid var(--line); text-align: left; }
.ed-bar:disabled { cursor: default; }
.ed-bar-head { display: flex; justify-content: space-between; gap: var(--s3); color: var(--ivory); }
.ed-bar-head .money { font-size: var(--t-body); font-weight: 300; }
.ed-bar-track { height: 3px; border-radius: 2px; background: var(--line); overflow: hidden; }
.ed-bar-track span { display: block; height: 100%; background: var(--gold); }
.ed-cal { margin-top: var(--s4); }
.ed-cal-week, .ed-cal-days { display: grid; grid-template-columns: repeat(7, 1fr); text-align: center; }
.ed-cal-week span { color: var(--faint); font-size: var(--t-caption); padding-bottom: var(--s2); }
.ed-day { position: relative; display: grid; place-items: center; min-height: var(--target); color: var(--ivory); font-size: var(--t-body); font-weight: 300; }
.ed-day span { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; }
.ed-day.today span { background: var(--gold); color: var(--obsidian); font-weight: 500; }
.ed-day.chosen span { outline: 1px solid var(--gold-line); }
.ed-day i { position: absolute; bottom: 2px; width: 4px; height: 4px; border-radius: 50%; background: var(--gold); }
.ed-legend-list { display: grid; gap: var(--s3); }
.ed-legend-list p { display: grid; grid-template-columns: 120px 1fr; align-items: center; gap: var(--s3); }
.ed-month { display: flex; align-items: center; justify-content: space-between; margin-top: var(--s4); }
.ed-month h2 { font-size: 22px; font-weight: 300; color: var(--ivory); }
.ed-month .icon-button { width: var(--target); height: var(--target); display: grid; place-items: center; }
.ed-split { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s2); margin-top: var(--s3); }
.ed-amount-input { width: 100%; min-height: 64px; margin-top: var(--s2); font-size: 40px; font-weight: 200; color: var(--money); border-bottom: 1px solid var(--line); }
.ed-amount-input:focus { outline: none; border-color: var(--gold-line); }
`
