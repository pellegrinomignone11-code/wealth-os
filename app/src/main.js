// Wealth OS — Experience prototype: wiring of state, events and views. Synthetic data, isolated from any real book.
//   app/data.js   application layer (engine, experimental modules)
//   ui/*          presentation (tokens, glyphs, components, views)
//   /engine       the real V5 ledger, unchanged
import * as data from './app/data.js'
import { homeView } from './ui/home.js'
import { doneView, quickView } from './ui/quick.js'
import { differenceView, holdView, nav, placeholder, legacyView, protectedView } from './ui/sheets.js'
import { escape, ICON_LARGE } from './ui/components.js'
import { glyph } from './ui/glyphs.js'
import { accountsIdle, mountAccounts } from './accounts/conti.js'
import { drawHistory, drawHistorySheet, historyActions, historyIdle, installHistory, invalidateHistory } from './history/controller.js'
import { drawImport, drawRadar, installM34, m34Actions, m34Idle, m34Reset, homeRadar } from './m34/controller.js'
import { drawAnalysis, drawCatalog, homeAnalysis, installM5, invalidateM5, m5Actions, m5Idle, m5Reset } from './m5/controller.js'
import { drawPlanning, homePlanning, installP04, invalidateP04, p04Actions, p04Idle, p04Reset } from './p04/controller.js'
import { drawWealth, installP05, invalidateP05, p05Actions, p05Idle, p05Reset, wealthMode } from './p05/controller.js'
import { switcher } from './p05/view.js'
import { drawTools, installTools, toolsActions, toolsIdle, toolsReset } from './tools/controller.js'
import { installPlan, planActions } from './plan/controller.js'
import { drawInsights, homeInsights, installInsights, invalidateWI, wiActions, wiReset } from './wi/controller.js'
import { drawFailure, drawSecurity, failureSheet, installSecurity, securityActions } from './security/controller.js'
import { installAccessibility } from './ui/a11y.js'
import { cover, hideAmounts, setPrivacy } from './ui/privacy.js'
import { begin } from './worker/progress.js'
import { SAFETY_MESSAGES } from './security/messages.js'
import { drawBanner, installUpdate } from './security/update.js'
// Phase 03 pages drawn above the navigation (the Home tab stays selected: no new navigation item).
const P03_TABS = ['movements', 'radar', 'import', 'analysis', 'catalog', ...(__PHASE06__ ? ['insights', 'tools'] : [])]

const app = document.querySelector('#app')
const ui = { tab: 'home', privacy: false, open: { prudent: false, tasks: false, why: false }, sheet: null }
// F002-3 / F004-1: the QA package's update script applies a new build only when nothing is in progress: no sheet of the
// app open (Quick Entry, its confirmation, a Home sheet) and nothing in progress in Conti e Carte (form being filled,
// confirmation, restore). Both announce wealth:idle when they become idle again.
globalThis.wealthIdle = () => !ui.sheet && accountsIdle() && (!__PHASE03__ || (historyIdle() && m34Idle() && m5Idle())) && (!__PHASE04__ || p04Idle()) && (!__PHASE05__ || p05Idle()) && (!__PHASE06__ || toolsIdle())
// Methods and categories come from the book (UF2): the cards and accounts of Conti e Carte, the ledger's categories.
// Income: only accounts can receive it (no cards); its own categories.
const book = () => data.choices()
const methods = {
  get ids() { return book().expense }, label: id => book().methods[id]?.label ?? (id ? '' : 'Nessun conto'), detail: id => book().methods[id]?.detail ?? '',
  icon: id => book().methods[id]?.icon ?? 'bank',
  get categoryIds() { return book().expenseCategories }, categoryLabel: id => book().categories[id] ?? ''
}
const incomeMethods = { ...methods, get ids() { return book().income }, get categoryIds() { return book().incomeCategories },
  detail: id => book().methods[id]?.incomeDetail ?? '' }
const methodsFor = kind => kind === 'income' ? incomeMethods : methods

// Amount entry with a decimal comma: up to 7 integer digits and 2 decimals.
const toMinor = text => {
  if (!text) return '0'
  const [units, cents = ''] = text.split(',')
  return String(Number(units || '0') * 100 + Number((cents + '00').slice(0, 2)))
}
const fromMinor = minor => { const v = Number(minor); return `${Math.floor(v / 100)},${String(v % 100).padStart(2, '0')}` }
function typeKey(s, key) {
  let text = s.prefilled ? '' : s.text
  s.prefilled = false
  if (key === 'del') text = text.slice(0, -1)
  else if (key === ',') text = text.includes(',') ? text : (text || '0') + ','
  else {
    const [units, cents] = text.split(',')
    if (cents !== undefined ? cents.length + key.length > 2 : (units + key).replace(/^0+/, '').length > 7) return
    text = (text + key).replace(/^0+(?=\d)/, '')
  }
  s.text = text; s.minor = toMinor(text)
}

// Renders are not serialized: only the latest one may write the page. A Home render waiting on IndexedDB must never
// overwrite a sheet opened in the meantime (D35: reads are asynchronous and slower than in memory).
let renders = 0
// F004-3: a view that cannot be read (storage error, interrupted transaction) never leaves the previous screen in place
// without a word: a Signature message with Riprova, the draft kept in memory. render() itself never rejects.
async function render() {
  try { await draw() }
  catch (error) {
    app.innerHTML = retryView(error) + nav(ui.tab === 'backup' ? 'more' : (__PHASE03__ && P03_TABS.includes(ui.tab)) ? 'home' : ui.tab)
    console.error(error?.code ?? error?.name ?? 'ERROR') // the code only: an engine error can carry figures of the book
  }
  drawBanner()
}
const retryView = error => `<main class="home"><div class="texture" aria-hidden="true"></div><section class="block empty-state" role="alert">
  ${glyph('alert', ICON_LARGE, 'accent')}<p>Non riesco a leggere i dati</p>
  <p class="caption">${escape(MESSAGES[error?.code] ?? 'La lettura dall’archivio del dispositivo si è interrotta. Nessun dato è stato modificato.')}</p>
  <button class="primary" data-action="retry">Riprova</button></section></main>`
// EB-40: a screen covered by the private mode is covered for the voice too.
const shown = view => ui.privacy ? hideAmounts(view) : view
async function draw() {
  const id = ++renders
  const s = ui.sheet
  if (s?.kind === 'failure') { app.innerHTML = drawFailure(s); return }
  if (s?.kind === 'quick') { const ctx = data.quickContext(s.mode); app.innerHTML = quickView(s, { categories: ctx.categories, methods: methodsFor(s.mode), today: ctx.t.date, privacy: ui.privacy }); return }
  if (s?.kind === 'done') { app.innerHTML = doneView(s, methodsFor(s.item.kind)); return }
  if (s?.kind === 'difference') { app.innerHTML = cover(differenceView(s, { ids: methods.categoryIds, label: methods.categoryLabel })); return }
  if (s?.kind === 'hold') { app.innerHTML = cover(holdView(s, data.holdLabel(s.hold.id))); return }
  if (s?.kind === 'legacy') { app.innerHTML = legacyView(data.store.legacy); return }
  if (__PHASE03__ && s?.kind === 'protected') { app.innerHTML = protectedView({ ...data.protection(), busy: s.busy }); return }
  // Phase 03 (M1 Smart Transaction History): its own sheets, in Phase 03 builds only.
  if (__PHASE03__ && s?.kind?.startsWith('history-')) { const view = await drawHistorySheet(s); if (id === renders) app.innerHTML = cover(view); return }
  // QA builds only: the QA Center draws itself; while it is open the app is not idle (no update, no tab refresh).
  if (s?.kind === 'qa') { if (!s.mounted) { s.mounted = true; globalThis.WEALTH_QA_CENTER.mount(app, { close: () => { ui.sheet = null; render() } }) } return }
  if (__PHASE06__ && ui.tab === 'forecast') {
    const view = await forecastView()
    if (id === renders) app.innerHTML = shown(view) + nav('wealth')
    return
  }
  await data.fresh()
  if (id !== renders) return
  if (ui.tab === 'security') {
    const view = await drawSecurity()
    if (id !== renders) return
    app.innerHTML = view + nav('more')
    dispatchEvent(new Event('wealth:idle'))
    return
  }
  // Conti e Carte (Phase 02, approved) and backup/restore: same engine, same book, their own Shadow DOM.
  if (ui.tab === 'accounts' || ui.tab === 'backup') {
    app.innerHTML = '<div class="phase02-host"></div>' + nav(ui.tab === 'backup' ? 'more' : ui.tab)
    await mountAccounts(app.firstElementChild, { engine: data.store.engine, route: ui.tab === 'backup' ? 'recovery' : 'accounts',
      qa: data.QA_BUILD, privacy: ui.privacy, changed: data.invalidate, downloaded: data.backupDownloaded, missing: data.missingFrom, diagnostic: data.diagnosticCopy, openCopy: data.openCopy, preloaded: data.takePreloaded, archive: data.archiveBeforePromotion,
      activated: async () => { if (await data.checkActiveBook()) { ui.tab = 'home'; ui.sheet = { kind: 'protected' }; data.invalidate(); await render(); return true } },
      categories: kind => (kind === 'income' ? book().incomeCategories : book().expenseCategories).map(id => [id, book().categories[id]]),
      feeCategory: () => book().expenseCategories.find(id => id === 'fees') ?? null,
      navigate: (next, id) => {
        if (next === 'entry' || next === 'expense' || next === 'income') {
          openQuick(next === 'income' ? 'income' : 'expense')
          if (id && methodsFor(ui.sheet.mode).ids.includes(id)) ui.sheet.method = id // "Registra spesa" from a card: that card
          return render()
        }
        ui.tab = next === 'wealth' ? 'wealth' : next === 'home' ? 'home' : 'more'
        render()
      } })
    dispatchEvent(new Event('wealth:idle'))
    return
  }
  // Phase 04 (R-01): the fourth place of the navigation is «Piano», the planning pages.
  // Phase 05 (D103): the same place holds Piano and Patrimonio, with a persistent selector at the top of each.
  if (__PHASE05__ && ui.tab === 'wealth' && wealthMode() === 'patrimonio') {
    const view = await drawWealth()
    if (id !== renders) return
    app.innerHTML = shown(view) + nav('wealth')
    dispatchEvent(new Event('wealth:idle'))
    return
  }
  if (__PHASE04__ && ui.tab === 'wealth') {
    let view = await drawPlanning()
    if (__PHASE05__ && view.includes('data-action="p04-home"')) view = view.replace('</header>', '</header>' + switcher('piano'))
    if (id !== renders) return
    app.innerHTML = cover(view) + nav('wealth')
    dispatchEvent(new Event('wealth:idle'))
    return
  }
  if (__PHASE03__ && P03_TABS.includes(ui.tab)) {
    const view = ui.tab === 'movements' ? await drawHistory() : ui.tab === 'radar' ? await drawRadar() : ui.tab === 'import' ? await drawImport()
      : ui.tab === 'analysis' ? await drawAnalysis() : __PHASE06__ && ui.tab === 'insights' ? await drawInsights() : __PHASE06__ && ui.tab === 'tools' ? await drawTools() : await drawCatalog()
    if (id !== renders) return
    app.innerHTML = cover(view) + nav('home')
    dispatchEvent(new Event('wealth:idle'))
    return
  }
  const view = ui.tab === 'home' ? homeView(await data.homeData(), { privacy: ui.privacy, open: ui.open, holdLabel: data.holdLabel, radar: __PHASE03__ ? (__PHASE04__ ? await homePlanning() : '') + (await homeRadar()) + (await homeAnalysis()) + (__PHASE06__ ? homeInsights() : '') : null })
    : placeholder(ui.tab, data.store.timings)
  if (id !== renders) return
  app.innerHTML = (ui.tab === 'home' ? shown(view) : view) + nav(ui.tab)
  dispatchEvent(new Event('wealth:idle'))
}

function openQuick(mode = 'expense') {
  ui.sheet = { kind: 'quick', id: 'qe-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), openedAt: performance.now(), scope: data.shownScope() } // D87
  setMode(ui.sheet, mode)
}
// Spesa · Entrata: same sheet and command id; switching mode reloads suggestions and defaults for that kind.
function setMode(s, mode) {
  const typed = s.mode && !s.prefilled && s.minor !== '0' ? { text: s.text, minor: s.minor } : null // keep an amount the user typed
  const ctx = data.quickContext(mode)
  const top = ctx.suggestions[0]
  Object.assign(s, { mode, suggestions: ctx.suggestions, last: ctx.last, date: ctx.t.date, picker: null, warning: null, busy: false,
    merchant: top?.merchant ?? '', categoryId: top?.prefill.categoryId ?? null, method: (top && book().methods[top.prefill.method] ? top.prefill.method : null) ?? methodsFor(mode).ids[0] ?? null,
    text: top ? fromMinor(top.prefill.minor) : '', minor: top?.prefill.minor ?? '0', prefilled: Boolean(top) })
  if (typed) Object.assign(s, typed, { prefilled: false })
}
function apply(s, prefill) {
  Object.assign(s, { merchant: prefill.merchant, categoryId: prefill.categoryId, method: prefill.method,
    text: fromMinor(prefill.minor), minor: prefill.minor, prefilled: true, warning: null })
}

async function confirm(s) {
  if (s.busy) return
  const risk = data.duplicateOf({ merchant: s.merchant.trim(), minor: s.minor, method: s.method }, s.mode)
  if (risk && !s.warning) { s.warning = { ...risk, at: performance.now() }; return }
  if (s.warning && performance.now() - s.warning.at < 600) return // a double tap is not a second decision
  s.busy = true; await render()
  const result = await data.recordMovement({ kind: s.mode, id: s.id, merchant: s.merchant.trim(), minor: s.minor, categoryId: s.categoryId,
    method: s.method, date: s.date, openedAt: s.openedAt, scope: s.scope }) // D87: only in the book the sheet was opened on (Ripeti too)
  ui.sheet = { kind: 'done', ...result, scope: s.scope }
}

const actions = {
  quick: () => openQuick(),
  backup: () => { ui.sheet = null; ui.tab = 'backup' },
  ...securityActions,
  close: () => { ui.sheet = null },
  'legacy-ok': () => { data.acknowledgeLegacy(); ui.sheet = null },
  // D83: the protected book stays as it is; a new one is created only on this explicit request.
  'protected-new': async s => { if (s.busy) return; s.busy = true; render(); try { await data.leaveProtectedBook(progress); ui.sheet = null; ui.tab = 'home' } catch (error) { s.busy = false; toast(error.code) } },
  'protected-read': () => { ui.sheet = null },
  'protected-open': () => { if (data.protectedBook()) ui.sheet = { kind: 'protected' } },
  'qa-center': () => { if (globalThis.WEALTH_QA_CENTER) ui.sheet = { kind: 'qa' } },
  privacy: () => { ui.privacy = !ui.privacy; setPrivacy(ui.privacy) },
  prudent: () => { ui.open.prudent = !ui.open.prudent },
  tasks: () => { ui.open.tasks = !ui.open.tasks },
  why: () => { ui.open.why = !ui.open.why },
  'pick-merchant': s => { s.picker = 'merchant' }, 'pick-category': s => { s.picker = 'category' },
  'pick-method': s => { s.picker = 'method' }, 'pick-date': s => { s.picker = 'date' },
  'close-picker': s => { s.picker = null },
  'choose-merchant': (s, el) => { apply(s, s.suggestions.find(g => g.merchant === el.dataset.id).prefill); s.picker = null },
  'choose-category': (s, el) => { s.categoryId = el.dataset.id; s.picker = null },
  'choose-method': (s, el) => { s.method = el.dataset.id; s.warning = null; s.picker = null },
  'choose-date': (s, el) => { s.date = el.dataset.id; s.picker = null },
  category: (s, el) => { s.categoryId = el.dataset.id },
  repeat: s => { if (s.last) apply(s, s.last) },
  mode: (s, el) => { if (el.dataset.id !== s.mode) setMode(s, el.dataset.id) },
  confirm,
  undo: async s => { await data.undoExpense(s.item, s.scope); ui.sheet = null },
  retry: async () => {}, // the handler renders again
  reset: async () => { app.innerHTML = bootScreen(); await data.reset(progress); ui.tab = 'home' },
  difference: async (s, el) => { const scope = data.shownScope(); ui.sheet = { kind: 'difference', row: await data.differenceRow(el.dataset.id), categoryId: null, scope } },
  classify: async (s, el) => { s.busy = true; await render(); await data.classifyDifference(s.row, el.dataset.choice, s.categoryId, s.scope); ui.sheet = null },
  hold: async (s, el) => { const scope = data.shownScope(); ui.sheet = { kind: 'hold', ...await data.holdDetail(el.dataset.id), scope } },
  release: async s => { s.busy = true; await render(); await data.releaseHold(s.hold.id, s.paid?.id, s.scope); ui.sheet = null },
  'keep-hold': async s => { await data.keepHold(s.hold.id); ui.sheet = null }
}

// V3-M5-01: whatever a tap starts says so when it takes longer than 400 ms (worker/progress.js), until its screen is shown:
// a confirmation on a large book above all. The forms already refuse a second confirmation while one is running.
const WRITES = /^(?!security|recovery|history-filters).*(confirm|save|apply|undo|release|classify|settle|skip)$/
app.addEventListener('click', async event => {
  const el = event.target.closest('[data-action],[data-tab],[data-key]')
  if (!el || el.disabled) return
  const s = ui.sheet
  const work = begin(WRITES.test(el.dataset.action ?? '') ? 'Registro l’operazione' : 'Preparo la schermata')
  try {
    if (el.dataset.tab) { ui.tab = el.dataset.tab; ui.sheet = null; await render(); return }
    if (el.dataset.key && s?.kind === 'quick') { typeKey(s, el.dataset.key); s.warning = null; await render(); return }
    const action = actions[el.dataset.action]
    if (!action) return
    if (__PHASE03__ && !el.dataset.action.startsWith('history-') && !el.dataset.action.startsWith('radar-') && !el.dataset.action.startsWith('import') && el.dataset.action !== 'movements' &&
      !/^(m34|m5|cat|mer|rule|analysis|catalog|p04|plan-|wi-|tl-|insights)/.test(el.dataset.action)) invalidateHistory() // a write elsewhere: reread
    await action(s, el)
    await render()
  } catch (error) {
    if (ui.sheet) ui.sheet.busy = false
    // D87: the sheet belonged to another book or activation: it closes, the screens are read again from the active book,
    // and the operation needs a new, explicit confirmation there.
    if (['BOOK_CHANGED', 'SCOPE_REQUIRED'].includes(error.code)) { ui.sheet = null; data.invalidate(); if (__PHASE03__) { invalidateHistory(); invalidateM5() } if (__PHASE04__) { invalidateP04(); p04Reset() } if (__PHASE05__) { invalidateP05(); p05Reset() } if (__PHASE06__) { invalidateWI(); wiReset(); toolsReset() } }
    await render() // first the screen without the refused sheet, then the message about it (FLAKY-P07-01)
    toast(error.code ?? error.message)
  } finally { work.end() }
})
app.addEventListener('input', event => {
  const s = ui.sheet
  if (s?.kind === 'quick' && event.target.dataset.field === 'merchant') { s.merchant = event.target.value; s.warning = null }
})
app.addEventListener('change', event => {
  const s = ui.sheet
  if (s?.kind === 'quick' && event.target.dataset.field === 'date' && event.target.value) { s.date = event.target.value; s.picker = null; render() }
})
const MESSAGES = {
  QUOTA: 'Non registrata: lo spazio del dispositivo è esaurito. Nulla è stato salvato.',
  INDEXEDDB_UNAVAILABLE: 'L’archivio del dispositivo non è disponibile in questa modalità del browser.',
  STORAGE_ERROR: 'Non registrata: errore dell’archivio del dispositivo. Nulla è stato salvato.',
  ABORTED: 'Non registrata: l’operazione è stata interrotta. Nulla è stato salvato.',
  STORAGE_DENIED: 'L’archivio del dispositivo non è accessibile. Nulla è stato salvato.',
  CONNECTION_CLOSED: 'Wealth OS è stato aggiornato in un’altra scheda. Riapri la pagina.',
  UPGRADE_BLOCKED: 'Aggiornamento in attesa: Wealth OS è aperto in un’altra scheda con una versione precedente. Chiudi quella scheda; nulla è stato modificato.',
  ...SAFETY_MESSAGES,
  INCOMPATIBLE_DATABASE: 'L’archivio di questo dispositivo è stato aggiornato da una versione più recente.',
  INCOMPATIBLE_DATASET: 'Il libro ha un formato più recente di quello che questa versione conosce.',
  PROMOTION_REQUIRED: 'Questo libro ha un formato precedente. Per usarlo serve una copia compatibile: i dati restano gli stessi.',
  INTEGRITY_ERROR: 'Il contenuto dell’archivio non è coerente.',
  BACKUP_FROM_NEWER_RELEASE: 'Questa copia viene da una versione più recente di Wealth OS. Nulla è stato modificato.',
  ARCHIVE_PARITY_MISMATCH: 'Questa copia non è coerente con il proprio registro: non può essere ripristinata. Nulla è stato modificato.',
  CHECKSUM_MISMATCH: 'Il file è danneggiato o modificato: non può essere ripristinato. Nulla è stato modificato.',
  INVALID_VAULT: 'Questa copia cifrata è danneggiata o non è valida. Nulla è stato modificato.',
  RECOVERY_IN_PROGRESS: 'Un recupero è già in corso in un’altra scheda. Qui nulla è stato modificato: quando finisce, premi Riprova.',
  RECOVERY_SUPERSEDED: 'Il libro è già stato recuperato in un’altra scheda. Questa copia non è stata attivata e quel libro non è cambiato: premi Riprova per aprirlo.',
  BACKUP_SIZE: 'Il file è troppo grande per essere una copia di Wealth OS.',
  INVALID_JSON: 'Il file è incompleto o danneggiato: non può essere ripristinato. Nulla è stato modificato.',
  PASSPHRASE_REQUIRED: 'Questa copia è cifrata: inserisci la passphrase.',
  VAULT_OPEN_FAILED: 'La passphrase non è corretta oppure il file è stato modificato. Nulla è stato modificato.',
  ENCRYPTION_NOT_ENABLED: 'Le copie cifrate non sono ancora attive in questa versione.',
  BOOK_UNVERIFIED: 'Libro non ancora verificato da questa versione: nessuna modifica è stata salvata. Riapri la pagina.',
  STALE_CONTEXT: 'I dati sono cambiati nel frattempo. Riprova.',
  RECONCILIATION_INTERRUPTED: 'La verifica è stata interrotta. Riprova: riprende da dove si era fermata.',
  // D87: a confirmation belongs to the book it was prepared on; after a change of book nothing is written.
  BOOK_CHANGED: 'Non registrata: il libro attivo è cambiato dopo l’apertura. Nulla è stato salvato: controlla i dati aggiornati e conferma di nuovo.',
  SCOPE_REQUIRED: 'Non registrata: riapri l’operazione e conferma di nuovo. Nulla è stato salvato.',
  ...(__PHASE03__ ? { BOOK_CONTRACT_INCOMPATIBLE: 'Questo libro di prova è stato scritto con una regola di associazione delle scadenze poi corretta (D83): non può essere verificato né ripristinato; se ne può scaricare solo una copia diagnostica. Nulla è stato modificato. Nella build QA puoi ricreare i dati dimostrativi da Altro; il libro attuale resta conservato.',
    BOOK_PROTECTED: 'Non registrata: questo libro è protetto e si consulta in sola lettura. Da Altro puoi creare un nuovo libro.' } : {})
}
function toast(code) {
  const box = document.createElement('p'); box.className = 'toast'; box.setAttribute('role', 'alert')
  box.textContent = MESSAGES[code] ?? 'Operazione non completata: ' + code
  document.body.append(box); setTimeout(() => box.remove(), 4000)
}
const bootScreen = () => `<main class="boot"><h1 class="visually-hidden">Wealth OS</h1><svg class="monogram" viewBox="0 0 100 90" aria-hidden="true"><path d="M8 16 L28 73 L50 31 L72 73 L92 16" stroke="#C4A875" stroke-width="3" fill="none"/></svg><p id="boot">${__QA_BUILD__ ? 'Preparo il libro dimostrativo…' : 'Apro il libro…'}</p></main>`
// F004-4: the normal build opens a real book and never speaks of demonstration data.
const progress = n => { const el = document.querySelector('#boot'); if (el) el.textContent = __QA_BUILD__ ? `Registro i movimenti dimostrativi… ${n}` : 'Apro il libro…' }

// Another tab committed: refresh here when nothing is being edited, so this tab never shows stale figures.
data.subscribe(() => { if (__PHASE03__) { invalidateHistory(); invalidateM5() } if (__PHASE04__) invalidateP04(); if (__PHASE05__) { invalidateP05(); if (__PHASE06__) invalidateWI() }; if (globalThis.wealthIdle()) void render() })
if (__PHASE03__) {
  Object.assign(actions, historyActions, m34Actions, m5Actions)
  installHistory({ app, ui, render, openQuick, apply, methodsFor }); installM34({ app, ui, render, actions }); installM5({ app, ui, render })
  // A tab change from the navigation leaves the Phase 03 pages: their stacks start again next time.
  app.addEventListener('click', event => { if (event.target.closest?.('[data-tab]')) { m34Reset(); m5Reset(); if (__PHASE04__) p04Reset(); if (__PHASE05__) { p05Reset(); if (__PHASE06__) { wiReset(); toolsReset() } } } }, true)
}
if (__PHASE04__) {
  Object.assign(actions, p04Actions)
  installP04({ app, ui, render, actions })
}
if (__PHASE05__) {
  Object.assign(actions, p05Actions)
  installP05({ app, ui, render, actions })
  globalThis.wealthModeLabel = () => wealthMode() === 'patrimonio' ? 'Patrimonio' : 'Piano'
}

if (__PHASE06__) {
  Object.assign(actions, wiActions, planActions, toolsActions)
  installPlan({ app }); installInsights({ app, ui, actions }); installTools({ app, ui, actions, cover, draw: () => void render() })
}
const forecastView = __PHASE06__ ? (await import('./p06/controller.js')).installForecast(app, ui, actions) : null

installSecurity({ ui, render, boot: () => start(), messages: MESSAGES })
installUpdate(() => globalThis.wealthIdle())
installAccessibility(app)

async function start() {
  ui.sheet = null
  app.innerHTML = bootScreen()
  try {
    await data.boot(progress, {
      // FC-04: a tab of an earlier build keeps the database open: the upgrade waits, and says so (never reported as done).
      onBlocked: () => { const boot = document.querySelector('#boot'); if (boot) boot.textContent = MESSAGES.UPGRADE_BLOCKED; else toast('UPGRADE_BLOCKED') },
      onVersionChange: () => toast('CONNECTION_CLOSED')
    })
    if (data.legacyNoticeDue()) ui.sheet = { kind: 'legacy' }
    else if (__PHASE03__ && data.protectedBook()) ui.sheet = { kind: 'protected' }
  } catch (error) { ui.sheet = await failureSheet(error) } // M3: guided recovery, nothing written
  return render()
}
void start()
