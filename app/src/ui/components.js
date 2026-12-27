// Reusable Signature components (presentation only: strings in, HTML out). No engine access here.
// Icons come in two sizes only: 20 (inline, rows) and 24 (actions, navigation, keypad).
import { glyph, MONOGRAM } from './glyphs.js'

export const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const group = digits => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
export const ICON = 20, ICON_LARGE = 24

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

// What a line or column chart says to who does not see it: from, to, lowest and highest value. Real values only.
export const chartText = (label, points) => {
  const known = points.filter(p => p.minor !== null && p.minor !== undefined).map(p => ({ ...p, minor: BigInt(p.minor) }))
  if (known.length < 2) return label
  const low = known.reduce((a, b) => b.minor < a.minor ? b : a), high = known.reduce((a, b) => b.minor > a.minor ? b : a)
  const at = p => `${plain(p.minor)}${p.label ? ` (${p.label})` : ''}`
  return `${label}: da ${at(known[0])} a ${at(known.at(-1))}; minimo ${at(low)}, massimo ${at(high)}${known.some(p => p.estimated) ? '; parte stimata' : ''}`
}
export const brand = () => `<span class="brand">${MONOGRAM}<span>WEALTH OS</span></span>`

// Thin net-worth line drawn from verified daily values.
export function sparkline(series, { width = 112, height = 44 } = {}) {
  if (series.length < 2) return ''
  const values = series.map(point => Number(BigInt(point.minor)))
  const low = Math.min(...values), high = Math.max(...values), span = high - low || 1
  const x = i => (i / (values.length - 1)) * width
  const y = v => high === low ? height / 2 : 4 + (1 - (v - low) / span) * (height - 8)
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')
  return `<svg class="spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C4A875" stop-opacity=".16"/><stop offset="1" stop-color="#C4A875" stop-opacity="0"/></linearGradient></defs>
    <path d="${line}L${width} ${height}L0 ${height}Z" fill="url(#spark-fill)"/><path d="${line}" fill="none" stroke="#C4A875" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>`
}

// Two figures side by side, no containers, separated by a hairline.
export const figurePair = items => `<div class="pair">${items.map(i =>
  `<div class="figure">${glyph(i.icon, ICON, 'accent')}<span><span class="label">${escape(i.label)}</span>${i.value}</span></div>`).join('')}</div>`

export const sectionHead = (title, aside = '') => `<div class="section-head"><h2>${escape(title)}</h2>${aside}</div>`

export const listRow = ({ icon, label, detail = '', trailing = '', action = '', id = '' }) =>
  `<button class="row" ${action ? `data-action="${action}"` : 'disabled'} ${id ? `data-id="${escape(id)}"` : ''}>
    ${glyph(icon, ICON, 'accent')}<span class="row-text"><span>${escape(label)}</span>${detail ? `<span class="caption">${escape(detail)}</span>` : ''}</span>
    <span class="row-trailing">${trailing}</span>${action ? glyph('chevron', ICON, 'quiet') : `<span class="chevron-space"></span>`}</button>`

// Progressive disclosure: secondary information stays one tap away, never removed.
export const disclosure = ({ action, open, label }) =>
  `<button class="disclosure" data-action="${action}" aria-expanded="${open}">${escape(label)}${glyph('down', ICON, 'quiet ' + (open ? 'turned' : ''))}</button>`

export const keypad = keys => `<div class="keypad">${keys.map(k => `<button class="key" data-key="${k.value}" aria-label="${escape(k.label ?? k.value)}">${k.glyph ? glyph(k.glyph, ICON_LARGE) : `<span>${escape(k.value)}</span>`}</button>`).join('')}</div>`

export const pill = ({ icon, label, action, name }) =>
  `<button class="pill" data-action="${action}"${name ? ` aria-label="${escape(name)}"` : ''}>${glyph(icon, ICON, 'accent')}<span>${escape(label)}</span>${glyph('down', ICON, 'quiet')}</button>`
