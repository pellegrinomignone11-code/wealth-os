// Phase 07 · M7 — the tools of the physical tests, in the QA package only (qa/center.js), never in the app. They prepare
// and record; the outcome of a physical test comes from what the phone did, or from the person who did it, never from here.
//   P01      a real engine on its own synthetic database: a write, «CONFERMATA n», the app is killed, the write is looked for;
//   P02      a database of filler that uses the space up, and gives it back;
//   books    synthetic books of 10,000 and 50,000 movements, kept as safety archives: restored by the app like any copy;
//   recorder how long every tap takes and how long the screen stays frozen. Names of commands and times, never figures;
//   fault    makes the synthetic book of this phone unreadable, for the guided recovery.
import { createEngine } from '../../../engine/application/engine.js'
import { openAccountsIndexedDB } from '../../../engine/persistence/indexed-db.js'
import { clock, movement, seed, send } from '../../../engine/accounts/fixtures.js'
import { DATABASE } from '../app/database.js'
import { currentDatabase } from '../security/archives.js'
import { OUTCOMES, PARTS, TESTS } from './m7-tests.js'

const KEY = 'wealth-os-qa-m7-v1', TRIALS = 20
// The prefix of the runner: the app does not take these for the archives of an earlier Wealth OS (F002-2).
const P01 = 'wealth-os-qa-runner-m7-p01', FILLER = 'wealth-os-qa-runner-m7-riempimento'
export const BOOKS = [10000, 50000]
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') } catch { return {} } }
const write = change => { const state = read(); change(state); try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* no space left: P02 */ } return state }
const now = () => new Date().toISOString()
const done = request => new Promise((ok, no) => { request.onsuccess = () => ok(request.result); request.onerror = () => no(request.error) })
const open = (name, upgrade) => { const r = upgrade ? indexedDB.open(name, 1) : indexedDB.open(name); if (upgrade) r.onupgradeneeded = () => upgrade(r.result); return done(r) }
const remove = name => new Promise((ok, no) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = () => ok(); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('Chiudi le altre schede e riprova')) })
const exists = async name => (await indexedDB.databases()).some(db => db.name === name)
const SESSION = 'wealth-os-qa-m7-session'
const session = (() => { try { let id = sessionStorage.getItem(SESSION); if (!id) sessionStorage.setItem(SESSION, id = crypto.randomUUID()); return id } catch { return null } })()
const ui = { message: '', busy: false, filling: null, confirmed: null, ask: null, danger: false, redraw: () => {} }

// ---------- P01: a confirmation, then the app is killed ----------
async function withP01(work) {
  const port = await openAccountsIndexedDB({ name: P01 })
  try { return await work(createEngine(port, { accountsEnabled: true, clock }), port) } finally { port.close() }
}
const found = async port => new Set((await port.transaction(['journal'], 'readonly', tx => tx.list('journal'))).map(e => e.id).filter(id => id.startsWith('p01-')).map(id => Number(id.slice(4))))
async function trial(mode) {
  await withP01(async (engine, port) => {
    if (!(await engine.context()).activeBookId) await seed(engine)
    const n = Math.max(0, ...await found(port), ...(read().p01?.trials ?? []).map(t => t.n)) + 1
    write(s => { (s.p01 ??= { trials: [] }).pending = { n, mode, session, at: now() } })
    await send(engine, movement('p01-' + n, 'expense', { accountId: 'bank', categoryId: 'expense', minor: '1' })) // resolves on «complete» only
    ui.confirmed = { n, mode }
    scrollTo(0, 0) // the tools open the page: the confirmation is on the screen at once
  })
}
// After the reopening. A confirmed write that is missing is a loss; one never confirmed is no trial.
const settleTrial = (result, extra = {}) => { ui.ask = null; return write(s => { const p = s.p01.pending; s.p01.trials.push({ n: p.n, mode: p.mode, at: p.at, checkedAt: now(), result, ...extra }); delete s.p01.pending }) }
async function evaluateP01() {
  const p = read().p01?.pending
  if (!await exists(P01)) { if (p && p.session !== session) ui.ask = p; return }
  const here = await withP01((engine, port) => found(port))
  // Earlier trials too: a write that was there and no longer is, is a loss.
  const gone = (read().p01?.trials ?? []).filter(t => t.result === 'PASS' && !here.has(t.n)).map(t => t.n)
  if (gone.length) write(s => { for (const t of s.p01.trials) if (gone.includes(t.n)) Object.assign(t, { result: 'FAIL', note: 'presente in un controllo precedente, poi scomparsa' }) })
  if (!p || p.session === session) return
  if (here.has(p.n)) settleTrial('PASS')
  else ui.ask = p
}
export function p01Summary(state = read()) {
  const trials = state.p01?.trials ?? [], count = r => trials.filter(t => t.result === r).length
  return { pass: count('PASS'), fail: count('FAIL'), annulled: count('ANNULLATA'), restarts: trials.filter(t => t.result === 'PASS' && t.mode === 'spegnimento').length, required: TRIALS,
    status: count('FAIL') ? 'FAIL' : count('PASS') >= TRIALS ? 'PASS' : 'NOT RUN' }
}

// ---------- P02: the space of the origin used up ----------
async function fill() {
  const db = await open(FILLER, d => d.createObjectStore('blocchi', { autoIncrement: true }))
  let written = 0, refused = null, size = 32 * 1048576
  ui.filling = { written, stop: false }
  try {
    const block = new Uint8Array(size)
    // Random bytes, new ones every time: a browser that compresses what it stores would never fill the space otherwise.
    // Smaller and smaller blocks: the space left at the end is less than an operation of the book needs.
    while (size >= 4096 && !ui.filling.stop) {
      for (let i = 0; i < size; i += 65536) crypto.getRandomValues(block.subarray(i, Math.min(size, i + 65536)))
      try {
        const tx = db.transaction('blocchi', 'readwrite'), end = new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = tx.onerror = () => no(tx.error ?? new Error('ABORTED')) })
        tx.objectStore('blocchi').add(block.slice(0, size)); await end
        ui.filling.written = written += size; ui.redraw()
      } catch (error) { refused = error?.name ?? String(error); size >>= 2 }
    }
  } finally { db.close() }
  const stopped = ui.filling.stop
  ui.filling = null
  write(s => { s.p02 = { at: now(), writtenMB: Math.round(written / 1048576), refused, full: !stopped && refused !== null } })
  ui.message = stopped ? 'Interrotto prima di esaurire lo spazio.' : 'Spazio esaurito. Ora prova a registrare una spesa, poi torna qui e tocca Svuota.'
}

// ---------- Synthetic books ----------
const hex = buffer => [...new Uint8Array(buffer)].map(v => v.toString(16).padStart(2, '0')).join('')
async function load(size) {
  const path = `/prove-m7/libro-${size}.json`
  const build = await fetch('/BUILD.json', { cache: 'no-store' }).then(r => r.json())
  const answer = await fetch(path, { cache: 'no-store' })
  if (!answer.ok) throw new Error('Libro non trovato: serve la rete e il pacchetto M7')
  const bytes = await answer.arrayBuffer()
  if (hex(await crypto.subtle.digest('SHA-256', bytes)) !== build.files[path.slice(1)]) throw new Error('Il file del libro è diverso da quello del pacchetto')
  const db = await open(DATABASE + '-sicurezza', d => d.createObjectStore('archives', { keyPath: 'id' }))
  try {
    const tx = db.transaction('archives', 'readwrite'), end = new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = () => no(tx.error) })
    tx.objectStore('archives').put({ id: 'libro-m7-' + size, kind: 'backup', reason: `libro di prova da ${size.toLocaleString('it-IT')} movimenti`, detail: [], bookId: null, revision: null, generation: null,
      events: size, at: now(), build: 'prove-m7', raw: new TextDecoder().decode(bytes) })
    await end
  } finally { db.close() }
}
async function movements() {
  try { const db = await open(await currentDatabase())
    try { const active = await done(db.transaction('control').objectStore('control').get('active')), store = db.transaction('journal').objectStore('journal')
      return await done(store.count(IDBKeyRange.bound([active.activeBookId], [active.activeBookId, []]))) } finally { db.close() }
  } catch { return null }
}

// ---------- Fault for the guided recovery ----------
async function damage() {
  const db = await open(await currentDatabase())
  try { const tx = db.transaction('books', 'readwrite'), end = new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = () => no(tx.error) }); tx.objectStore('books').clear(); await end } finally { db.close() }
  write(s => { s.fault = { at: now() } })
}

// ---------- Recorder ----------
const recorder = { on: false, last: 0, frozen: [], action: null, size: null }
const LIMIT = 2000 // M5: no freeze and no silent wait beyond this
function note_(name, ms, block, said) {
  write(s => { const r = (s.recorder ??= { rows: {} }), key = `${recorder.size ?? '?'}|${name}`, row = r.rows[key] ??= { movements: recorder.size, name, n: 0, ms: [], maxBlock: 0, silent: 0 }
    row.n++; row.ms = [...row.ms, Math.round(ms)].slice(-20); row.maxBlock = Math.max(row.maxBlock, Math.round(block)); if (ms > LIMIT && !said) row.silent++ })
}
function startRecorder() {
  if (recorder.on) return
  recorder.on = true; recorder.last = performance.now()
  let hidden = document.hidden
  document.addEventListener('visibilitychange', () => { hidden = true; recorder.last = performance.now() })
  setInterval(() => {
    const t = performance.now(), gap = t - recorder.last - 50
    if (gap > 100 && !hidden && !document.hidden) recorder.frozen.push([t - gap, gap])
    hidden = document.hidden; recorder.last = t
    if (recorder.frozen.length > 400) recorder.frozen.splice(0, 200)
    if (document.querySelector('#working')) recorder.said = t
  }, 50)
  const blockSince = since => Math.max(0, performance.now() - recorder.last - 50, ...recorder.frozen.filter(([at, gap]) => at + gap > since).map(([, gap]) => gap))
  document.addEventListener('click', event => {
    const el = event.composedPath().find(e => e.dataset && (e.dataset.action || e.dataset.tab || e.dataset.route))
    if (!el || event.composedPath().some(e => e.dataset?.qa)) return
    recorder.action = { name: el.dataset.action ? el.dataset.action + (el.dataset.action.endsWith('-go') && el.dataset.id ? ' ' + el.dataset.id : '') : 'barra ' + (el.dataset.tab ?? el.dataset.route), at: performance.now() }
  }, true)
  // The tap itself has its name; a step inside it (the verification, a copy) has its own label.
  const nameOf = detail => /^(Registro l|Preparo la schermata)/.test(detail.label) && recorder.action && Math.abs(recorder.action.at - detail.since) < 1000 ? recorder.action.name : detail.label
  // Kept until it ends: what is still here at the next opening was interrupted by the phone or by the person.
  addEventListener('wealth:working', ({ detail }) => write(s => { ((s.recorder ??= { rows: {} }).open ??= {})[detail.since] = { name: nameOf(detail), movements: recorder.size, at: now() } }))
  addEventListener('wealth:worked', ({ detail }) => {
    const tap = nameOf(detail)
    note_(tap, detail.ms, blockSince(detail.since), (recorder.said ?? 0) >= detail.since)
    write(s => { if (s.recorder?.open) delete s.recorder.open[detail.since] })
    void movements().then(n => { recorder.size = n })
  })
  // The opening of the app: from the navigation to the Home.
  const opened = () => { note_('avvio', performance.now(), Math.max(0, ...recorder.frozen.map(([, gap]) => gap)), Boolean(document.querySelector('#boot') || recorder.boot)) }
  if (!document.querySelector('.home-links')) {
    recorder.boot = Boolean(document.querySelector('#boot'))
    const seen = new MutationObserver(() => { if (document.querySelector('.home-links')) { seen.disconnect(); void movements().then(n => { recorder.size = n; opened() }) } })
    seen.observe(document.querySelector('#app'), { childList: true, subtree: true })
  }
  void movements().then(n => { recorder.size = n })
}
{ // An operation still open at the opening of the app: the app was closed or reloaded by the phone in the middle of it.
  const s = read()
  if (s.recorder?.open) write(x => { (x.recorder.interrupted ??= []).push(...Object.values(x.recorder.open)); delete x.recorder.open })
  if (s.recorder?.enabled) startRecorder()
}
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
export function recorderSummary(state = read()) {
  const rows = Object.values(state.recorder?.rows ?? {}).map(r => ({ movements: r.movements, name: r.name, samples: r.n, medianMs: median(r.ms), maxMs: Math.max(...r.ms), maxBlockMs: r.maxBlock, silentWaits: r.silent }))
  const large = rows.filter(r => r.movements >= 9000 && r.movements < 20000)
  return { rows, interrupted: state.recorder?.interrupted ?? [], limitMs: LIMIT,
    at10k: large.length ? { frozen: large.filter(r => r.maxBlockMs > LIMIT).map(r => r.name), silent: large.filter(r => r.silentWaits).map(r => r.name) } : null }
}

// ---------- Outcomes, report ----------
// Measured by the phone: P01 by its trials, C01–C03 by the checkpoints of the QA Center (which cannot be declared by hand).
const CHECKPOINT = /^C0[1-3]$/
const checkpoint = id => { try { const s = JSON.parse(localStorage.getItem('wealth-os-qa-center-checkpoints-v1') ?? '{}')[id]?.status; return { status: s === 'PASS' || s === 'FAIL' ? s : 'NOT RUN' } } catch { return { status: 'NOT RUN' } } }
// P04 of the specification is the whole of part D: one FAIL is a FAIL, a PASS needs every row.
function p04(state) {
  const all = TESTS.filter(t => t.part === 'D').map(t => state.outcomes?.[t.id]?.status ?? 'NOT RUN'), passed = all.filter(s => s === 'PASS').length
  return { status: ['FAIL', 'BLOCKED'].find(s => all.includes(s)) ?? (passed === all.length ? 'PASS' : 'NOT RUN'), note: `${passed} su ${all.length} prove della parte D superate.` }
}
const measured = id => id === 'P01' || CHECKPOINT.test(id)
export const outcomeOf = (id, state = read()) => CHECKPOINT.test(id) ? checkpoint(id) : id === 'P04' ? p04(state) : id === 'P01' && p01Summary(state).status !== 'NOT RUN' ? { status: p01Summary(state).status, note: `${p01Summary(state).pass}/${TRIALS} riuscite, ${p01Summary(state).fail} perse` } : state.outcomes?.[id] ?? { status: 'NOT RUN' }
export function m7Report() {
  const state = read()
  return { schema: 'wealth-os-m7-1', person: state.person ?? null, tests: TESTS.map(({ id, title, gate, device }) => ({ id, title, gate, device, ...outcomeOf(id, state) })),
    p01: { ...p01Summary(state), trials: state.p01?.trials ?? [] }, p02: state.p02 ?? null, recorder: recorderSummary(state), fault: state.fault ?? null,
    note: 'Esiti dichiarati dalla persona che ha eseguito la prova, salvo P01, C01, C02 e C03 (rilevati). NOT RUN = non eseguita.' }
}

// ---------- View ----------
const button = (what, label, { id = '', kind = 'secondary', disabled = false } = {}) => `<button class="${kind}" data-qa="m7-${what}" ${id ? `data-id="${escape(id)}"` : ''} ${disabled || ui.busy ? 'disabled' : ''}>${escape(label)}</button>`
const caption = text => `<p class="caption">${text}</p>`
export function m7View() {
  const state = read(), p01 = p01Summary(state), rec = recorderSummary(state)
  if (ui.confirmed) return `<section class="block" data-m7="confirmed" role="alert"><p class="display">CONFERMATA ${ui.confirmed.n}</p><p>${ui.confirmed.mode === 'spegnimento' ? 'Forza subito il riavvio del telefono.' : 'Chiudi subito l’app: scorrila via dal selettore delle app.'}</p>${caption('Poi riapri l’app e torna nel QA Center.')}</section>`
  return `<section class="block" data-m7="tools"><div class="section-head"><h2>Collaudo M7</h2><span class="caption">${TESTS.filter(t => outcomeOf(t.id, state).status !== 'NOT RUN').length} di ${TESTS.length}</span></div>
      ${caption('Solo dati inventati. Segui la guida: qui prepari le prove e annoti gli esiti.')}
      ${ui.message ? `<p class="caption" role="status">${escape(ui.message)}</p>` : ''}
      <label class="field"><span class="label">Eseguito da (sigla)</span><input data-qa="m7-person" value="${escape(state.person ?? '')}" autocomplete="off" maxlength="40"></label></section>
    <section class="block" data-m7="p01"><div class="section-head"><h2>P01 · Durabilità</h2><span class="caption">${p01.pass}/${TRIALS} · perse ${p01.fail}</span></div>
      ${ui.ask ? `<p>La prova ${ui.ask.n} non è nell’archivio. Prima di chiudere avevi letto «CONFERMATA ${ui.ask.n}»?</p>${button('p01-seen', 'Sì, l’avevo letta')}${button('p01-unseen', 'No, ho chiuso prima')}`
      : `${button('p01', 'Registra e poi chiudo l’app', { id: 'chiusura' })}${button('p01', 'Registra e poi spengo', { id: 'spegnimento' })}`}
      ${state.p01?.pending && !ui.ask ? caption(`Prova ${state.p01.pending.n}: chiudi l’app e riaprila per valutarla.`) : ''}</section>
    <section class="block" data-m7="p02"><div class="section-head"><h2>P02 · Spazio esaurito</h2></div>
      ${ui.filling ? `<p class="caption" role="status">Scritti ${(ui.filling.written / 1e9).toLocaleString('it-IT', { maximumFractionDigits: 1 })} GB…</p><button class="secondary" data-qa="m7-fill-stop">Interrompi</button>` : button('fill', 'Riempi lo spazio')}
      ${button('empty', 'Svuota', { disabled: Boolean(ui.filling) })}
      ${state.p02 ? caption(`Ultimo tentativo: ${state.p02.writtenMB.toLocaleString('it-IT')} MB, ${state.p02.full ? 'spazio esaurito' : 'interrotto'}.`) : ''}
      ${caption('Può scrivere molti GB: tieni il telefono in carica e tocca sempre Svuota alla fine.')}</section>
    <section class="block" data-m7="books"><div class="section-head"><h2>Libri di prova</h2></div>
      ${BOOKS.map(n => button('book', `Carica ${n.toLocaleString('it-IT')}`, { id: n })).join('')}
      ${caption('Poi: Altro → Sicurezza dei dati → Archivi di sicurezza → Anteprima del ripristino.')}</section>
    <section class="block" data-m7="recorder"><div class="section-head"><h2>Registratore</h2><span class="caption">${state.recorder?.enabled ? 'attivo' : 'spento'}</span></div>
      ${state.recorder?.enabled ? button('rec-stop', 'Ferma') : button('rec-start', 'Avvia')}${button('rec-clear', 'Azzera le misure', { kind: 'text-button' })}
      ${rec.at10k ? caption(`Con 10.000 movimenti: ${rec.at10k.frozen.length ? 'blocchi oltre 2 s in ' + escape(rec.at10k.frozen.join(', ')) : 'nessun blocco oltre 2 s'}; ${rec.at10k.silent.length ? 'attese senza avanzamento in ' + escape(rec.at10k.silent.join(', ')) : 'nessuna attesa lunga senza avanzamento'}.`) : ''}
      ${rec.interrupted.length ? caption('Interrotte: ' + escape(rec.interrupted.map(x => x.name).join(', '))) : ''}
      ${rec.rows.length ? `<details><summary>Misure (${rec.rows.length})</summary><div class="rows" role="list">${rec.rows.sort((a, b) => b.maxMs - a.maxMs).map(r => `<p class="caption" role="listitem">${escape(r.name)} · ${(r.movements ?? 0).toLocaleString('it-IT')} mov. · ${r.samples}× · mediana ${r.medianMs} ms · blocco ${r.maxBlockMs} ms</p>`).join('')}</div></details>` : ''}</section>
    <section class="block" data-m7="fault"><div class="section-head"><h2>Guasto di prova</h2></div>
      ${ui.danger ? `<p role="alert">Il libro dimostrativo di questo telefono non si aprirà più. Hai scaricato una copia?</p>${button('fault-yes', 'Danneggia il libro di prova')}${button('fault-no', 'Annulla', { kind: 'text-button' })}` : button('fault', 'Danneggia il libro di prova…')}</section>
    ${PARTS.map(([part, title]) => `<section class="block" data-m7="part-${part}"><div class="section-head"><h2>${part} · ${escape(title)}</h2></div>
      ${TESTS.filter(t => t.part === part).map(t => { const o = outcomeOf(t.id, state)
    return `<details data-m7-test="${t.id}" ${ui.opened === t.id ? 'open' : ''}><summary>${t.id} · ${escape(t.title)} · <strong>${o.status}</strong></summary>
        <ol>${t.steps.map(s => `<li>${escape(s)}</li>`).join('')}</ol><p class="caption">Atteso: ${escape(t.expected)}</p>
        ${measured(t.id) ? caption(t.id === 'P01' ? 'Esito rilevato dalle prove.' : 'Esito rilevato dal checkpoint, più in basso.') : `<div class="m7-outcomes" role="group" aria-label="Esito ${t.id}">${OUTCOMES.map(s => `<button class="text-button" data-qa="m7-outcome" data-id="${t.id}" data-value="${s}" aria-pressed="${o.status === s}">${s}</button>`).join('')}</div>
        <label class="field"><span class="label">Note su ${t.id} (nessun dato personale)</span><input data-qa="m7-note" data-id="${t.id}" value="${escape(o.note ?? '')}" autocomplete="off" maxlength="300"></label>`}</details>` }).join('')}</section>`).join('')}
    <style>.qa-center details { padding: 12px 0; border-bottom: 1px solid #FFFFFF12; } .qa-center summary { min-height: 44px; line-height: 1.5; cursor: pointer; } .qa-center [data-m7] > button { display: block; width: 100%; margin: 8px 0; }
      .qa-center ol { padding-left: 20px; line-height: 1.6; }   .qa-center summary strong { white-space: nowrap; } .m7-outcomes { display: flex; flex-wrap: wrap; gap: 4px; } .m7-outcomes [aria-pressed=true] { outline: 1px solid #C4A875; border-radius: 8px; }</style>`
}
const ACTIONS = {
  'p01': el => trial(el.dataset.id),
  'p01-seen': () => settleTrial('FAIL'), 'p01-unseen': () => settleTrial('ANNULLATA'),
  'fill': fill, 'fill-stop': () => { if (ui.filling) ui.filling.stop = true },
  'empty': async () => { await remove(FILLER); ui.message = 'Spazio liberato.' },
  'book': async el => { await load(Number(el.dataset.id)); ui.message = 'Libro pronto fra gli archivi di sicurezza.' },
  'rec-start': () => { write(s => { (s.recorder ??= { rows: {} }).enabled = true }); startRecorder() },
  'rec-stop': () => { write(s => { s.recorder.enabled = false }); ui.message = 'Il registratore si ferma alla prossima apertura.' },
  'rec-clear': () => { write(s => { s.recorder = { rows: {}, enabled: s.recorder?.enabled ?? false } }) },
  'fault': () => { ui.danger = true }, 'fault-no': () => { ui.danger = false },
  'fault-yes': async () => { await damage(); location.reload() },
  'outcome': el => { ui.opened = el.dataset.id; write(s => { const o = (s.outcomes ??= {})[el.dataset.id] ??= {}; Object.assign(o, { status: el.dataset.value, at: now() }) }) }
}
export async function m7Click(el, redraw) {
  const what = el.dataset.qa.slice(3), action = ACTIONS[what]
  if (!action || (ui.busy && what !== 'fill-stop')) return
  ui.redraw = redraw
  if (what === 'fill-stop') return action()
  ui.message = ''; ui.busy = true
  try { const work = action(el); redraw(); await work } catch (error) { ui.message = 'Non riuscito: ' + (error.code ?? error.name ?? '') + ' ' + (error.message ?? '') } finally { ui.busy = false; ui.filling = null }
  redraw()
}
export function m7Input(el) {
  if (el.dataset.qa === 'm7-person') write(s => { s.person = el.value })
  if (el.dataset.qa === 'm7-note') write(s => { const o = (s.outcomes ??= {})[el.dataset.id] ??= { status: 'NOT RUN' }; o.note = el.value })
}
export const m7Ready = () => evaluateP01()
