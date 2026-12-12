// Reusable Signature components (presentation only: strings in, HTML out). No engine access here.
import { glyph, MONOGRAM } from './glyphs.js'

export const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const group = digits => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')

// Monetary value: white, thin, tabular; euro sign after the amount as on the approved Conti screen.
export function money(minor, { sign = false, cls = '' } = {}) {
  const value = BigInt(minor)
  const abs = value < 0n ? -value : value
  const prefix = value < 0n ? '−' : sign && value > 0n ? '+' : ''
  return `<span class="money ${cls}">${prefix}${group((abs / 100n).toString())},${(abs % 100n).toString().padStart(2, '0')}<span class="cur">&nbsp;€</span></span>`
}
export const plain = minor => {
  const value = BigInt(minor), abs = value < 0n ? -value : value
  return `${value < 0n ? '−' : ''}${group((abs / 100n).toString())},${(abs % 100n).toString().padStart(2, '0')} €`
}

export const brand = () => `<span class="brand">${MONOGRAM}<span>WEALTH OS</span></span>`

// Thin net-worth line drawn from verified daily values. Flat line when there is no change.
export function sparkline(series, { width = 150, height = 58 } = {}) {
  if (series.length < 2) return ''
  const values = series.map(point => Number(BigInt(point.minor)))
  const low = Math.min(...values), high = Math.max(...values), span = high - low || 1
  const x = i => (i / (values.length - 1)) * width
  const y = v => high === low ? height * 0.55 : 6 + (1 - (v - low) / span) * (height - 12)
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')
  return `<svg class="spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C4A875" stop-opacity=".22"/><stop offset="1" stop-color="#C4A875" stop-opacity="0"/></linearGradient></defs>
    <path d="${line}L${width} ${height}L0 ${height}Z" fill="url(#spark-fill)"/><path d="${line}" fill="none" stroke="#C4A875" stroke-width="1.2" vector-effect="non-scaling-stroke"/>
    <circle cx="${x(values.length - 1).toFixed(1)}" cy="${y(values.at(-1)).toFixed(1)}" r="2.2" fill="#C4A875"/></svg>`
}

export const tile = ({ icon, label, value, action }) =>
  `<button class="tile" data-action="${action}">${glyph(icon, 21, 'tile-icon')}<span class="tile-text"><span class="tile-label">${escape(label)}</span>${value}</span>${glyph('chevron', 14, 'tile-chevron')}</button>`

export const sectionHeader = (title, aside = '') => `<div class="section-head"><h2>${escape(title)}</h2>${aside}</div>`

export const listRow = ({ icon, label, detail = '', trailing = '', action = '', id = '' }) =>
  `<button class="list-row" ${action ? `data-action="${action}"` : 'disabled'} ${id ? `data-id="${escape(id)}"` : ''}>
    ${glyph(icon, 21, 'row-icon')}<span class="row-text"><span>${escape(label)}</span>${detail ? `<em>${escape(detail)}</em>` : ''}</span>
    <span class="row-trailing">${trailing}</span>${action ? glyph('chevron', 14, 'row-chevron') : '<span></span>'}</button>`

// A figure that cannot be computed reliably: N/D with its reason, never a placeholder number (D25).
export const unavailable = ({ icon, label, reason }) =>
  `<div class="stat">${glyph(icon, 21, 'row-icon')}<span><span class="stat-label">${escape(label)}</span><span class="stat-value">N/D</span><em class="stat-why">${escape(reason)}</em></span></div>`

export const keypad = keys => `<div class="keypad">${keys.map(k => `<button class="key" data-key="${k.value}" aria-label="${escape(k.label ?? k.value)}">${k.glyph ? glyph(k.glyph, 24) : escape(k.value)}</button>`).join('')}</div>`

export const pill = ({ icon, label, action, extra = '' }) =>
  `<button class="pill ${extra}" data-action="${action}">${icon ? glyph(icon, 18) : ''}<span>${escape(label)}</span>${glyph('down', 15, 'pill-down')}</button>`
