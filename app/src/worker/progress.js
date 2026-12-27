// Phase 07 M5 — «a long operation never runs without saying so»: one box, above the navigation, for whatever runs longer
// than 400 ms. The label is announced once (role="status"); the counter is for the eye and the progress bar for whoever
// asks, so a screen reader is not interrupted ten times a second.
const running = new Map() // id → { label, since, progress }
let timer = null
const number = n => n.toLocaleString('it-IT')

function draw() {
  if (typeof document === 'undefined') return
  const shown = [...running.values()].filter(r => performance.now() - r.since >= 400).at(-1)
  let box = document.querySelector('#working')
  if (!shown) { box?.remove(); return }
  if (!box) {
    box = document.createElement('div'); box.id = 'working'; box.className = 'working-box'; box.dataset.progress = ''
    const label = document.createElement('p'); label.setAttribute('role', 'status')
    const bar = document.createElement('progress'); bar.setAttribute('aria-label', 'Avanzamento')
    const detail = document.createElement('span'); detail.setAttribute('aria-hidden', 'true')
    box.append(label, bar, detail); document.body.append(box)
  }
  const [label, bar, detail] = box.children
  if (label.textContent !== shown.label + '…') label.textContent = shown.label + '…'
  const { commands = 0, rows = 0, total = null } = shown.progress ?? {}
  if (total && commands < total) { bar.max = total; bar.value = commands } else bar.removeAttribute('value')
  detail.textContent = rows ? number(rows) + ' righe scritte' : total && commands >= total ? 'Ultimi controlli' : commands ? number(commands) + (total ? ' di ' + number(total) : '') + ' operazioni rilette' : ''
}
export function begin(label) {
  const key = {}, since = performance.now()
  running.set(key, { label, since, progress: null })
  // For the QA Center of the test package only (qa/m7.js): what runs and how long, never the figures.
  const tell = (name, detail) => { if (typeof document !== 'undefined') dispatchEvent(new CustomEvent(name, { detail: { label, since, ...detail } })) }
  tell('wealth:working')
  timer ??= setInterval(draw, 200)
  return {
    update: progress => { const r = running.get(key); if (r) r.progress = progress },
    end: () => { if (running.delete(key)) tell('wealth:worked', { ms: performance.now() - since })
      if (!running.size) { clearInterval(timer); timer = null } draw() }
  }
}
