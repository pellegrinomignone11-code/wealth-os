// M2 · Wealth Intelligence 1.0 — navigation and actions, wired by main.js in Phase 05+ builds only.
import * as data from '../app/data.js'
import { scaled } from '../ui/scale.js'
import { listRow } from '../ui/components.js'
import { say } from '../m34/controller.js'
import { invalidateM5 } from '../m5/controller.js'
import { merchantLabel } from '../m5/source.js'
import { cached, ignore, insights, invalidateInsights, restore, toggleRule } from './source.js'
import { LIMITS, reduction } from './rules.js'
import * as V from './view.js'

let hooks
// shown: the state the page was last drawn from. A choice is written on it (R7): if the book has changed since on that very
// choice the engine refuses it, and the page is read again.
const wi = { stack: [], notice: null, all: {}, from: 'home', shown: null }
const top = () => wi.stack.at(-1)
const push = p => { wi.stack.push(p); wi.notice = null; scrollTo?.(0, 0) }
export function installInsights(h) { hooks = h; const style = document.createElement('style'); style.textContent = scaled(V.WI_CSS); document.head.append(style) }
export const invalidateWI = invalidateInsights
export const wiReset = () => { wi.stack = []; wi.notice = null }

export async function drawInsights() {
  if (!wi.stack.length) wi.stack = [{ name: 'list' }]
  const s = wi.shown = await insights()
  const c = data.choices()
  const st = { ...s, notice: wi.notice, all: wi.all, hiddenKeys: new Set(s.hidden.map(x => x.key)), merchant: k => merchantLabel(s.base, k), category: id => c.categories?.[id] ?? id }
  const p = top()
  if (p.name === 'checks') return V.checksView(st)
  if (p.name === 'hidden') return V.hiddenView(st)
  if (p.name === 'signal') {
    const item = [...s.signals, ...s.hidden].find(x => x.key === p.key)
    if (item) return V.signalView(st, item, p.reductionBp, reduction, item.movementIds.map(id => s.base.h.byId.get(id)).filter(Boolean))
    wi.stack.pop() // the fact is no longer there: back to the list
    return drawInsights()
  }
  return V.listView(st)
}
// D87: the choices are written only in the book the page was opened on.
async function write(f, notice) {
  try { await f(); invalidateM5(); invalidateInsights(); wi.notice = notice }
  catch (e) { invalidateM5(); invalidateInsights(); wi.stack = wi.stack.slice(0, 1); wi.notice = say(e) }
}
export const wiActions = {
  insights: () => { wi.from = hooks.ui.tab; hooks.ui.tab = 'insights'; hooks.ui.sheet = null; wi.stack = [{ name: 'list' }]; wi.notice = null; wi.all = {}; scrollTo?.(0, 0) },
  'wi-back': () => { if (wi.stack.length > 1) { wi.stack.pop(); wi.notice = null } else { hooks.ui.tab = 'home'; wi.stack = [] } scrollTo?.(0, 0) },
  'wi-go': (s, el) => push({ name: el.dataset.id }),
  'wi-all': (s, el) => { wi.all[el.dataset.id] = true },
  'wi-open': async (s, el) => push({ name: 'signal', key: el.dataset.id, reductionBp: LIMITS.reductionBp, bound: (await insights()).scope }),
  'wi-reduction': (s, el) => { top().reductionBp = Number(el.dataset.id) },
  'wi-ignore': async () => { const p = top(), item = wi.shown.signals.find(x => x.key === p.key); if (!item) return
    await write(async () => { await ignore(item, p.bound, wi.shown); wi.stack.pop() }, 'Segnalazione ignorata.') },
  'wi-restore': async () => { const p = top(), item = wi.shown.hidden.find(x => x.key === p.key); if (!item) return
    await write(async () => { await restore(item, p.bound, wi.shown); wi.stack = wi.stack.slice(0, 1) }, 'Segnalazione di nuovo visibile.') },
  'wi-rule': async (s, el) => { const st = wi.shown, id = el.dataset.id, off = st.status.find(x => x.id === id).state !== 'off', scope = top().bound ?? st.scope
    await write(async () => { await toggleRule(id, off, scope, st); if (top().name === 'signal') wi.stack.pop() }, off ? 'Verifica disattivata: puoi riattivarla da Verifiche.' : 'Verifica riattivata.') },
  'wi-opportunities': async () => { await hooks.actions.analysis(null, null); await hooks.actions['m5-go'](null, { dataset: { id: 'opportunities' } }) },
  // The page of the app where the fact is handled: opened with the app's own actions, nothing is done for the person.
  'wi-do': async () => { const p = top(), item = [...(await insights()).signals, ...(await insights()).hidden].find(x => x.key === p.key), [first, then, id = ''] = item?.go ?? []
    if (!first) return
    if (first === 'home' || first === 'accounts') { hooks.ui.tab = first; return }
    await hooks.actions[first](null, { dataset: { id } })
    if (then) await hooks.actions[then[0]](null, { dataset: { id: then[1] ?? '' } }) }
}
// Home: a row, drawn at once; the count follows when the device is idle, so that Home never waits for the analyses.
export function homeInsights() {
  if (data.protectedBook()) return ''
  const now = cached(), scope = data.shownScope()
  const known = now && data.sameScope(now.scope, scope) ? now.signals.length : null
  setTimeout(async () => {
    if (hooks.ui.tab !== 'home' || hooks.ui.sheet) return
    try { const n = (await insights()).signals.length, el = hooks.app.querySelector('[data-action=insights] .caption'); if (el) el.textContent = V.homeRow(n).detail } catch { /* the row stays as it is */ }
  }, 1200)
  return listRow(V.homeRow(known))
}
