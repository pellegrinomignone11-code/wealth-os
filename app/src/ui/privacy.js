// «Nascondi importi» (EB-40): what the private mode covers on the screen is covered for who listens to it as well. One pass
// on the HTML of a private screen just before it is shown: no view can forget it, and nothing changes in the figures of the
// book, in the copies or when the mode is off. The blurred digits stay on the screen as approved, hidden from the voice.
export const HIDDEN = 'importo nascosto'
const FIGURE = String.raw`[−+-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?`
const AMOUNT = new RegExp(String.raw`${FIGURE}[\s\u00a0]*(?:€|euro\b)|€[\s\u00a0]*${FIGURE}|${FIGURE}[\s\u00a0]*(?:EUR|USD|GBP|CHF|JPY)\b`, 'g')
export const withoutAmounts = text => text.replace(AMOUNT, HIDDEN)
const has = text => text.search(AMOUNT) >= 0
const ATTRIBUTES = ['aria-label', 'aria-description', 'aria-valuetext', 'title', 'alt', 'placeholder']

export function hideAmounts(html) {
  const page = document.createElement('template')
  page.innerHTML = html
  const span = (name, ...content) => { const s = document.createElement('span'); s.className = name; s.append(...content); return s }
  const silent = (name, ...content) => { const s = span(name, ...content); s.setAttribute('aria-hidden', 'true'); return s }
  for (const el of page.content.querySelectorAll('*')) for (const name of ATTRIBUTES) {
    const value = el.getAttribute(name)
    if (value && has(value)) el.setAttribute(name, withoutAmounts(value))
  }
  for (const el of page.content.querySelectorAll('.money')) if (/\d/.test(el.textContent) && !el.parentElement?.closest('.money')) el.append(silent('digits', ...el.childNodes), span('visually-hidden', HIDDEN))
  // Amounts written in a sentence: covered like the others.
  const walk = document.createTreeWalker(page.content, NodeFilter.SHOW_TEXT), texts = []
  while (walk.nextNode()) if (has(walk.currentNode.data) && !walk.currentNode.parentElement?.closest('.money')) texts.push(walk.currentNode)
  for (const node of texts) {
    if (node.parentElement?.closest('svg, option, textarea')) { node.data = withoutAmounts(node.data); continue }
    let last = 0
    const parts = []
    for (const hit of node.data.matchAll(AMOUNT)) {
      parts.push(node.data.slice(last, hit.index), silent('covered', hit[0]), span('visually-hidden', HIDDEN)); last = hit.index + hit[0].length
    }
    node.replaceWith(span('', ...parts, node.data.slice(last)))
  }
  // Fields the private mode covers (Previsioni): the voice reads a value even when it is drawn as dots. The field shows that
  // there is one; what is typed replaces it, and an untouched field keeps it (the draft is not read from the page).
  for (const el of page.content.querySelectorAll('.p06.private input[inputmode=decimal]')) if (el.getAttribute('value')) { el.removeAttribute('value'); el.setAttribute('placeholder', HIDDEN) }
  return page.innerHTML
}
