import { formatMoney } from '../format/format.js'
import { el, svg } from './dom.js'

export const PALETTE = ['#c6b28a', '#8298b4', '#91bba5', '#a69aba', '#c98f88', '#8ca1b9']

export function emptySeries(message) {
  const node = svg('svg', { class: 'dashplaceholder', viewBox: '0 0 300 90', role: 'img', 'aria-label': message })
  for (const y of [10, 33, 56, 79]) {
    node.append(svg('path', { d: `M0 ${y}H300`, stroke: 'currentColor', opacity: '.1' }))
  }
  node.append(svg('path', { d: 'M0 56H300', stroke: '#c6b28a', opacity: '.5', 'stroke-dasharray': '3 4' }))
  node.append(svg('circle', { cx: '150', cy: '56', r: '2.6', fill: '#c6b28a' }))
  const label = svg('text', { x: '150', y: '29', 'text-anchor': 'middle', fill: 'currentColor', opacity: '.72', 'font-size': '9.5' })
  label.textContent = message
  node.append(label)
  return node
}

export function bars(items, moneyMode = 'compact') {
  const wrap = el('div')
  const max = Math.max(1, ...items.map(([, value]) => Math.abs(value)))
  items.forEach(([label, value], index) => {
    const row = el('div', { class: 'chartrow' }, [el('span', { text: label }), el('b', { text: formatMoney(value, moneyMode) })])
    const track = el('div', { class: 'bar' })
    const fill = el('i')
    fill.style.width = `${Math.abs(value) / max * 100}%`
    fill.style.background = PALETTE[index % PALETTE.length]
    track.append(fill)
    wrap.append(row, track)
  })
  return wrap
}

export function donut(items, moneyMode = 'compact') {
  const wrap = el('div')
  const total = items.reduce((sum, [, value]) => sum + Math.max(0, value), 0)
  const chart = svg('svg', { class: 'chart donut', viewBox: '0 0 140 140', role: 'img', 'aria-label': 'Composizione' })
  chart.append(svg('circle', { cx: '70', cy: '70', r: '52', fill: 'none', stroke: 'var(--track)', 'stroke-width': '4' }))
  let offset = 0
  items.forEach(([, value], index) => {
    const pct = total ? Math.max(0, value) / total * 100 : 0
    chart.append(svg('circle', {
      cx: '70', cy: '70', r: '52', fill: 'none', stroke: PALETTE[index % PALETTE.length],
      'stroke-width': '4', pathLength: '100', 'stroke-dasharray': `${pct} ${100 - pct}`,
      'stroke-dashoffset': String(-offset), transform: 'rotate(-90 70 70)'
    }))
    offset += pct
  })
  const a = svg('text', { x: '70', y: '67', 'text-anchor': 'middle' })
  a.textContent = 'Totale'
  const b = svg('text', { x: '70', y: '83', 'text-anchor': 'middle', 'font-size': '12' })
  b.textContent = formatMoney(total, moneyMode)
  chart.append(a, b)
  const legend = el('div', { class: 'legend' })
  items.forEach(([label, value], index) => {
    const dot = el('i', { class: 'dot' })
    dot.style.background = PALETTE[index % PALETTE.length]
    legend.append(el('span', {}, [dot, `${label} · ${formatMoney(value, moneyMode)}`]))
  })
  wrap.append(chart, legend)
  return wrap
}

export function lineChart(points) {
  if (points.length < 2) return emptySeries(points.length ? 'Una sola rilevazione non è un andamento.' : 'Nessuna rilevazione. Lo storico inizia quando registri un punto.')
  const values = points.map(([, value]) => value)
  const lo = Math.min(0, ...values)
  const hi = Math.max(1, ...values)
  const x = i => 42 + i * 268 / (points.length - 1)
  const y = value => 130 - (value - lo) / (hi - lo) * 110
  const coords = values.map((value, i) => `${x(i)},${y(value)}`).join(' ')
  const chart = svg('svg', { class: 'chart', viewBox: '0 0 320 155', role: 'img', 'aria-label': 'Andamento patrimoniale' })
  for (const t of [0, .5, 1]) {
    const yy = y(lo + (hi - lo) * t)
    chart.append(svg('line', { x1: '42', x2: '310', y1: yy, y2: yy, stroke: 'currentColor', opacity: '.15' }))
    const label = svg('text', { x: '0', y: yy + 3 })
    label.textContent = `${Math.round((lo + (hi - lo) * t) / 100000)}k`
    chart.append(label)
  }
  chart.append(svg('polygon', { points: `42,130 ${coords} 310,130`, fill: '#c6b28a', opacity: '.12' }))
  chart.append(svg('polyline', { points: coords, fill: 'none', stroke: '#c6b28a', 'stroke-width': '1.3', 'stroke-linejoin': 'round' }))
  values.forEach((value, i) => {
    const dot = svg('circle', { cx: x(i), cy: y(value), r: '1.8', fill: '#c6b28a' })
    const title = svg('title')
    title.textContent = `${points[i][0]}: ${formatMoney(value, 'full')}`
    dot.append(title)
    chart.append(dot)
  })
  const start = svg('text', { x: '42', y: '148' })
  start.textContent = points[0][0]
  const end = svg('text', { x: '310', y: '148', 'text-anchor': 'end' })
  end.textContent = points.at(-1)[0]
  chart.append(start, end)
  return chart
}
