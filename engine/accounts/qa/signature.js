const paths = {
  home: 'M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3z',
  accounts: 'M3 7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zM3 10h18m-14 5h4',
  plus: 'M12 5v14M5 12h14',
  add: 'M12 8v8m-4-4h8m5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  wealth: 'M3 21h18M6 17v-6m6 6V7m6 10V3',
  more: 'M5 12h.01m6.99 0h.01m6.99 0h.01',
  chevron: 'm9 6 6 6-6 6',
  bank: 'm3 8 9-5 9 5M3 9h18M5 10v8m5-8v8m4-8v8m5-8v8M3 21h18m-18-3h18',
  savings: 'M4 13c0-4 3-7 8-7 1.4 0 3 .3 4 1l4-2v5l2 2v3l-3 1-1 4h-3l-1-2H9l-1 2H5v-4c-2-1-3-3-3-5m8-2h4m4 3h.01',
  cash: 'M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM14.4 12.5a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 0 1 4.8 0z',
  contactless: 'M5 9a7 7 0 0 1 0 6m4-8a11 11 0 0 1 0 10m4-12a15 15 0 0 1 0 14m4-16a19 19 0 0 1 0 18',
  up: 'm6 18 12-12M8 6h10v10',
  down: 'M18 6 6 18m10 0H6V8',
  move: 'M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4',
  settings: 'M10 3h4l.7 2.5 2 .9 2.3-1.1 2 3.4-1.8 1.8v2.9l1.8 1.8-2 3.4-2.3-1.1-2 .9L14 21h-4l-.7-2.5-2-.9L5 18.7l-2-3.4 1.8-1.8v-2.9L3 8.8l2-3.4 2.3 1.1 2-.9zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 4v-5m0-3h.01'
}
const namespace = 'http://www.w3.org/2000/svg'
function svg(viewBox) {
  const shape = document.createElementNS(namespace, 'svg')
  shape.setAttribute('viewBox', viewBox)
  shape.setAttribute('aria-hidden', 'true')
  shape.setAttribute('focusable', 'false')
  return shape
}
function path(d) {
  const line = document.createElementNS(namespace, 'path')
  line.setAttribute('d', d)
  return line
}
export function icon(name) {
  const shape = svg('0 0 24 24')
  shape.classList.add('glyph')
  shape.append(path(paths[name]))
  return shape
}

// A shared disclosure keeps the visible glyph separate from its touch target.
export function informationLabel(label, { name, id }, ...content) {
  const block = document.createElement('div')
  const row = document.createElement('div')
  const trigger = document.createElement('button')
  const panel = document.createElement('div')
  row.className = 'information-label'
  trigger.className = 'information-trigger'
  trigger.type = 'button'
  trigger.setAttribute('aria-label', name)
  trigger.setAttribute('aria-expanded', 'false')
  trigger.setAttribute('aria-controls', id)
  trigger.append(icon('info'))
  panel.className = 'information-panel'
  panel.id = id
  panel.hidden = true
  panel.append(...content)
  trigger.addEventListener('click', () => {
    panel.hidden = !panel.hidden
    trigger.setAttribute('aria-expanded', String(!panel.hidden))
  })
  row.append(label, trigger)
  block.append(row, panel)
  return block
}
