// «Nascondi importi» (EB-40): what the private mode covers on the screen is covered for who listens to it as well. One pass
// on the HTML of a private screen just before it is shown: no view can forget it, and nothing changes in the figures of the
// book, in the copies or when the mode is off. The blurred digits stay on the screen as approved, hidden from the voice.
export const HIDDEN = 'importo nascosto'
const FIGURE = String.raw`[−+-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?`
const AMOUNT = new RegExp(String.raw`${FIGURE}[\s\u00a0]*(?:€|euro\b)|€[\s\u00a0]*${FIGURE}|${FIGURE}[\s\u00a0]*(?:EUR|USD|GBP|CHF|JPY)\b`, 'g')
export const withoutAmounts = text => text.replace(AMOUNT, HIDDEN)
const has = text => text.search(AMOUNT) >= 0
const ATTRIBUTES = ['aria-label', 'aria-description', 'aria-valuetext', 'title', 'alt', 'placeholder']

// keep: a selector whose content stays readable (the button that confirms an amount says which amount).
export function hideAmounts(html, keep = null) {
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
  while (walk.nextNode()) if (has(walk.currentNode.data) && !walk.currentNode.parentElement?.closest(keep ? '.money, ' + keep : '.money')) texts.push(walk.currentNode)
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

// M1 (functional mandate): the mode covers every page, not only Home, Patrimonio and Previsioni. The one exception is what the
// person is entering or confirming right now: nothing financial may be confirmed unread, so a page that carries its own
// confirmation is shown as it is. Partial redraws go through cover() too.
let on = false
export const setPrivacy = value => { on = value }
const CONFIRMING = /data-action="(?:[a-z0-9-]+-)?(?:confirm|save|apply|undo|classify|release|settle|accept)"/, PROPOSAL = /data-action="p04-saving-confirm"/g
export const cover = html => on && !CONFIRMING.test(html.replace(PROPOSAL, '')) ? hideAmounts(html, '[data-action=p04-saving-confirm]') : html

// Conti e Carte lives in its own Shadow DOM and builds its nodes one by one: the same rule on the nodes, forms excepted.
export function coverNodes(root) {
  if (!on) return
  const span = (name, text, silent) => { const s = document.createElement('span'); s.className = name; s.textContent = text; if (silent) s.setAttribute('aria-hidden', 'true'); return s }
  const kept = el => !el || el.closest('form, style, .covered, .private-voice')
  for (const el of root.querySelectorAll('*')) if (!kept(el)) for (const name of ATTRIBUTES) { const value = el.getAttribute(name); if (value && has(value)) el.setAttribute(name, withoutAmounts(value)) }
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), texts = []
  while (walk.nextNode()) if (has(walk.currentNode.data) && !kept(walk.currentNode.parentElement)) texts.push(walk.currentNode)
  for (const node of texts) {
    if (node.parentElement.closest('option, svg')) { node.data = withoutAmounts(node.data); continue }
    let last = 0
    const parts = []
    for (const hit of node.data.matchAll(AMOUNT)) { parts.push(node.data.slice(last, hit.index), span('covered', hit[0], true), span('private-voice', HIDDEN)); last = hit.index + hit[0].length }
    node.replaceWith(...parts, node.data.slice(last))
  }
}
