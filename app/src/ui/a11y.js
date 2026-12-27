// Phase 07 M6 (D150) — what a screen reader and a keyboard need when a screen is drawn again. The app redraws by replacing
// the page: without this the focus falls back to the top of the document at every tap. One observer, no change to the views.
//   · same screen redrawn → the focus returns to the same control;
//   · new screen or sheet → its heading, which is therefore read;
//   · back, or a sheet closed → the control it was opened from;
//   · what changes without moving the focus (the amount being typed, a notice, a refusal) is said by one live region.
const HEADING = '[role=dialog] [role=dialog] h2, [role=dialog] h1, [role=alertdialog] h1, [role=dialog] .heading, main h1, main h2, main [role=alert] p'
const attributes = ['action', 'tab', 'key', 'field', 'id']
const signature = el => attributes.map(name => el.dataset?.[name] === undefined ? '' : `[data-${name}="${CSS.escape(el.dataset[name])}"]`).join('')

export function installAccessibility(app) {
  const region = document.createElement('p')
  region.id = 'announce'; region.className = 'visually-hidden'; region.setAttribute('role', 'status')
  document.body.append(region)
  // The text size of the device, measured on the page (tokens.css): from 130 % the layout opens up (components.css).
  const ruler = document.createElement('div')
  ruler.setAttribute('aria-hidden', 'true'); ruler.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;height:0;width:calc(100 * var(--u))'
  document.body.append(ruler)
  const measure = () => { const large = ruler.getBoundingClientRect().width >= 130; document.documentElement.classList.toggle('large', large)
    app.querySelector('.phase02-host')?.toggleAttribute('data-large', large) }
  measure()
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measure).observe(ruler)
  const heading = () => [...app.querySelectorAll('[role=dialog][aria-modal=true], [role=alertdialog]')].at(-1)?.querySelector('h1, h2, .heading') ?? app.querySelector(HEADING) ??
    app.querySelector('.phase02-host')?.shadowRoot?.querySelector('main h1, h1')
  // A screen is known by its heading and by the sheets open on it; the month or the amount shown in it do not change it.
  const screen = () => [...app.querySelectorAll('[role=dialog], [role=alertdialog]')].map(d => d.getAttribute('aria-label') ?? '').join('›') + '|' + (app.querySelector('main h1')?.textContent ?? (app.querySelector('.phase02-host') ? 'conti' : ''))
  const path = [] // the screens left, each with the control that was used to leave it
  let held = null // { screen, control } the person was on
  let said = ''

  const hold = target => { const el = target.closest?.('[data-action],[data-tab],[data-key],[data-field]'); if (el && app.contains(el)) held = { screen: screen(), control: signature(el), tab: Boolean(el.dataset.tab) } }
  app.addEventListener('focusin', event => hold(event.target))
  app.addEventListener('click', event => hold(event.target), true)

  function focus(el) {
    if (!el) return
    if (!el.matches('button, input, select, textarea, a[href], [tabindex]')) el.tabIndex = -1
    el.focus({ preventScroll: true })
    // An input keeps the caret where typing continues.
    if (el.matches('input[type=text], input:not([type])')) try { el.setSelectionRange(el.value.length, el.value.length) } catch { /* not a text field */ }
  }
  // Only what a person who listens may hear: the figures covered by the private mode are not said either (EB-40).
  const heard = el => { const copy = el.cloneNode(true); for (const hidden of copy.querySelectorAll('[aria-hidden=true]')) hidden.remove(); return copy.textContent }
  const say = text => { if (text !== said) { said = text; region.textContent = text } }

  function settle() {
    measure()
    // Behind an open choice (Quick Entry, filters) nothing can be reached.
    for (const inner of app.querySelectorAll('[role=dialog] [role=dialog], main ~ [role=dialog]')) for (const el of inner.parentElement.children) if (el !== inner && !el.classList.contains('scrim')) el.inert = true
    say([app.querySelector('.quick > .entry[data-live]')?.textContent.replace('€', 'euro'), ...[...app.querySelectorAll('.ed-notice, .ed-error, .quick .warning')].map(heard)]
      .map(text => text?.replace(/\s+/g, ' ').trim()).filter(Boolean).join('. '))
    if (!held || (document.activeElement && document.activeElement !== document.body && document.activeElement !== app)) return
    const now = screen(), same = held.control && app.querySelector(held.control)
    if (now === held.screen || (held.tab && same)) { if (held.tab) path.length = 0; focus(same || heading()); if (held.tab) held.screen = now; return }
    const back = path.findLastIndex(step => step.screen === now)
    const from = back >= 0 ? path[back].control : null
    if (back >= 0) path.length = back
    else path.push({ screen: held.screen, control: held.control })
    held = { screen: now, control: from, tab: false }
    focus((from && app.querySelector(from)) || heading())
  }
  new MutationObserver(settle).observe(app, { childList: true })
  addEventListener('wealth:idle', () => setTimeout(() => { if (held && document.activeElement === document.body && app.querySelector('.phase02-host')) focus(heading()) })) // Conti e Carte draws its heading later

  app.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      const dialog = [...app.querySelectorAll('[role=dialog], [role=alertdialog]')].at(-1)
      const close = dialog && (dialog.parentElement.querySelector(':scope > .scrim') ?? dialog.querySelector('.sheet-head .icon-button'))
      if (close) { event.preventDefault(); close.click() }
    }
    if (/^Arrow/.test(event.key) && event.target.matches?.('[role=radio]')) {
      const all = [...event.target.closest('[role=radiogroup]').querySelectorAll('[role=radio]')], step = /Right|Down/.test(event.key) ? 1 : -1
      event.preventDefault(); all[(all.indexOf(event.target) + step + all.length) % all.length].focus()
    }
  })
}
