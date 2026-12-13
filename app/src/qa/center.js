// QA Center — present ONLY in QA builds (loaded by the QA package, never by the app bundle). Opened from Altro.
// Reuses the Automated Hardware Test Runner of Phase 02 (engine/accounts/qa/runner): profiles, PASS / FAIL / BLOCKED /
// SKIP / NOT RUN, runner-owned synthetic databases and their cleanup, exclusive lock, build guard, resumable state.
// Adds: the existing Node suites (unchanged, D35/D36 regressions included) run on REAL IndexedDB through
// shims/memory-on-indexeddb.js, the commit / service worker check against BUILD.json, the no-downgrade check, proof that
// the active book is untouched, checkpoints that need the app closed and reopened, and the exportable JSON report.
// Physical checks are never simulated: they stay BLOCKED or NOT RUN with their reason.
import { executeRun, exclusive, forgetDatabase, newRun, RUNNER_VERSION, SUITE_VERSION } from '../../../engine/accounts/qa/runner/runtime.js'
import { suite } from '../../../engine/accounts/qa/runner/suites.js'
import { ACCOUNT_VERSIONS } from '../../../engine/accounts/schema.js'
import { PLAN_BACKUP_VERSION } from '../../../engine/application/plan.js'
import { canonical, sha256 } from '../../../engine/application/canonical.js'
import { createEngine } from '../../../engine/application/engine.js'
import { openAccountsIndexedDB } from '../../../engine/persistence/indexed-db.js'
import { clock, seed, movement, send } from '../../../engine/accounts/fixtures.js'
import { glyph } from '../ui/glyphs.js'

import { DATABASE as ACTIVE_DATABASE } from '../app/database.js' // read only, for the isolation fingerprint
const CENTER_VERSION = 1
const all = ['quick', 'full', 'stress'], full = ['full', 'stress'], stress = ['stress']
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const qa = () => globalThis.WEALTH_QA ?? { version: 'sconosciuta' }
const blocked = message => Object.assign(new Error(message), { code: 'QA_UNSUPPORTED' })

// ---------- Existing Node suites, on native IndexedDB ----------
const NODE_SUITES = [
  ['N-D36', 'D36 · piano atomico', 'engine/accounts/d36.test.js', all, () => import('../../../engine/accounts/d36.test.js')],
  ['N-F002', 'F002-1 · identità durevole del piano', 'engine/accounts/d36-identity.test.js', all, () => import('../../../engine/accounts/d36-identity.test.js')],
  ['N-REC', 'Riconciliazione e revisioni', 'engine/experimental/reconciliation2*.test.js', all, () => import('../../../engine/experimental/reconciliation2.test.js'), () => import('../../../engine/experimental/reconciliation2.review.test.js')],
  ['N-CARD', 'Carte, preautorizzazioni e liquidità', 'engine/experimental/card-matching*.test.js', full, () => import('../../../engine/experimental/card-matching.test.js'), () => import('../../../engine/experimental/card-matching.review.test.js')],
  ['N-QE', 'Quick Entry', 'engine/experimental/quick-entry.test.js', full, () => import('../../../engine/experimental/quick-entry.test.js')],
  ['N-ACC', 'Conti, carte e contratti', 'engine/accounts/accounts.test.js', full, () => import('../../../engine/accounts/accounts.test.js')],
  ['N-HARD', 'Hardening del motore', 'engine/accounts/hardening.test.js', full, () => import('../../../engine/accounts/hardening.test.js')],
  ['N-BASE', 'Backup, restore, carte e verifiche (baseline)', 'engine/integration/baseline-engine.test.js', full, () => import('../../../engine/integration/baseline-engine.test.js')],
  ['N-CORE', 'Motore V5 core', 'engine/qa/core.test.js', full, () => import('../../../engine/qa/core.test.js')],
  ['N-ADV', 'Avversariale', 'engine/qa/adversarial.test.js', stress, () => import('../../../engine/qa/adversarial.test.js')]
]
const collected = new Map()
async function collect(id, loaders) {
  if (collected.has(id)) return collected.get(id)
  const list = []
  for (const load of loaders) {
    globalThis.__wealthQaCollect = list
    try { await load() } finally { globalThis.__wealthQaCollect = null }
  }
  collected.set(id, list)
  return list
}
function nodeRow([id, title, source, profiles, ...loaders]) {
  return { id, section: 'Regressioni', title, source: source + ' su IndexedDB nativo', profiles, timeout: 900000, run: async q => {
    const tests = await collect(id, loaders)
    const results = []
    for (const t of tests) {
      if (t.skip) { results.push({ name: t.name, status: 'SKIP' }); continue }
      q.tick(); q.progress(t.name)
      const ports = []
      globalThis.__wealthQaDatabase = () => q.database()
      globalThis.__wealthQaPorts = ports
      const started = performance.now()
      try {
        await t.fn({ skip() {}, diagnostic() {}, name: t.name })
        results.push({ name: t.name, status: 'PASS', ms: Math.round(performance.now() - started) })
      } catch (error) {
        if (q.signal.aborted) throw error
        results.push({ name: t.name, status: 'FAIL', error: String(error.code ?? error.message).slice(0, 300) })
      } finally {
        for (const port of ports) { try { port.close() } catch { /* already closed */ } }
        globalThis.__wealthQaDatabase = null
      }
    }
    await settle()
    q.evidence({ tests: results, unhandledRejections: [...q.unhandled], uncaughtErrors: [...q.uncaught] })
    q.equal(`Test della suite superati (${results.length})`, results.filter(r => r.status === 'FAIL').map(r => r.name + ': ' + r.error), [])
    return { tests: results.length }
  } }
}

// ---------- Build, service worker, compatibility, isolation ----------
async function workerVersion() {
  const controller = navigator.serviceWorker?.controller
  if (!controller) return null
  const channel = new MessageChannel()
  return new Promise(resolve => { channel.port1.onmessage = e => resolve(e.data); controller.postMessage('VERSION', [channel.port2]); setTimeout(() => resolve(null), 3000) })
}
const hex = buffer => [...new Uint8Array(buffer)].map(v => v.toString(16).padStart(2, '0')).join('')
async function buildRow(q) {
  const build = await fetch(new URL('/BUILD.json', location.href), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null)
  if (!build) throw blocked('BUILD.json non raggiungibile (offline o pacchetto non pubblicato alla radice)')
  q.equal('Versione della pagina = BUILD.json', qa().version, build.version)
  q.equal('Pacchetto generato da un albero pulito', build.clean, true)
  q.equal('Worker controllante presente', Boolean(navigator.serviceWorker?.controller), true)
  q.equal('Versione del worker = pagina', await workerVersion(), qa().version)
  const cacheName = 'wealth-os-app-qa-' + build.version
  q.equal('Cache della build presente', (await caches.keys()).includes(cacheName), true)
  const cache = await caches.open(cacheName)
  const scope = new URL('./', location.href)
  const keys = (await cache.keys()).map(r => new URL(r.url).pathname)
  q.equal('Nessun index.html in cache (URL canonici)', keys.filter(p => p.endsWith('index.html')), [])
  const prefix = scope.pathname.replace(/^\//, '')
  let checked = 0
  for (const [path, expected] of Object.entries(build.files)) {
    if (!path.startsWith(prefix) || path.endsWith('sw.js')) continue
    const relative = path.slice(prefix.length)
    q.tick()
    const hit = await cache.match(new URL(relative === 'index.html' ? './' : relative, scope).href)
    q.equal('In cache: ' + relative, Boolean(hit?.ok) && !hit.redirected, true)
    if (relative === 'index.html') continue // the page is checked by version; its bytes are the served bundle
    q.equal('SHA-256 ' + relative, hex(await crypto.subtle.digest('SHA-256', await hit.arrayBuffer())), expected)
    checked++
  }
  return { commit: build.commit, version: build.version, files: checked }
}
async function compatibilityRow(q) {
  const list = await indexedDB.databases?.()
  if (!list) throw blocked('indexedDB.databases() non disponibile in questo browser')
  const active = list.find(db => db.name === ACTIVE_DATABASE)
  q.equal('Archivio attivo presente', Boolean(active), true)
  q.equal('Nessun downgrade: versione dell’archivio ≤ versione della build', active.version <= ACCOUNT_VERSIONS.database, true)
  q.equal('Versione dell’archivio = versione della build', active.version, ACCOUNT_VERSIONS.database)
  return { database: active.version, build: ACCOUNT_VERSIONS.database, planBackup: PLAN_BACKUP_VERSION }
}
// Only booleans leave this function: no identifier or digest of the active book enters the report.
async function fingerprint() {
  const port = await openAccountsIndexedDB({ name: ACTIVE_DATABASE })
  try {
    const probe = createEngine(port, { accountsEnabled: true })
    const c = await probe.context()
    return { revision: c.revision, generation: c.generation, book: c.activeBookId,
      totals: c.activeBookId ? await sha256(canonical((await probe.query()).totals)) : null,
      backup: c.activeBookId ? await sha256(await probe.exportBackup()) : null }
  } finally { port.close() }
}

// ---------- Registry ----------
// F004-2 / 005-A: an asynchronous error that nobody handles is never a PASS, whichever form it takes: a rejected
// promise without a handler (`unhandledrejection`) or an exception thrown in an asynchronous callback (`error`, e.g. a
// timer, an IndexedDB or BroadcastChannel callback). One pair of listeners for the page, installed once and never
// stacked: while a row runs, what they receive belongs to that row (evidence + FAIL with an explicit assertion); while a
// run is in progress but between rows (an error that arrives late, after its row has settled), it is recorded as
// unattributed in the run's evidence and never charged to the next row; outside a run they do nothing.
// The runner deletes the row's synthetic databases in its own finally.
const settle = async () => { for (let i = 0; i < 3; i++) await new Promise(resolve => setTimeout(resolve, 0)) }
const errorWatch = { row: null, run: null, installed: false }
const describe = value => String(value?.code ?? value?.message ?? value).slice(0, 200)
function watchErrors() {
  if (errorWatch.installed) return
  errorWatch.installed = true
  const take = (kind, text, event) => {
    const target = errorWatch.row ?? errorWatch.run
    if (!target) return
    target[kind].push(text)
    event.preventDefault()
  }
  addEventListener('unhandledrejection', event => take('unhandled', describe(event.reason), event))
  addEventListener('error', event => take('errors', describe(event.error ?? event.message), event))
}
const watched = row => ({ ...row, run: async (q, options) => {
  watchErrors()
  const collected = { unhandled: [], errors: [] }
  errorWatch.row = collected
  let result
  // Fault injection for the QA Center's own tests (005-A): dormant unless a test defines it; QA build only.
  try { globalThis.WEALTH_QA_FAULT?.(row.id) } catch { /* a probe never breaks the run */ }
  let failure = null
  try { result = await row.run(Object.assign(Object.create(q), { unhandled: collected.unhandled, uncaught: collected.errors }), options) }
  catch (error) { failure = error }
  finally { await settle(); if (errorWatch.row === collected) errorWatch.row = null }
  const caught = [...collected.unhandled, ...collected.errors]
  // Kept as evidence also when the row has already failed for another reason.
  if (failure) { if (caught.length) try { q.equal('Nessun errore asincrono non gestito', caught, []) } catch { /* recorded */ } throw failure }
  q.equal('Nessun errore asincrono non gestito', caught, [])
  return result
} })
function registry() {
  const native = suite({ info: ACCOUNT_VERSIONS }).filter(row => row.id !== 'A-J01') // A-J01 belongs to the Phase 02 shell
    .map(row => ({ ...row, section: 'Motore nativo · Phase 02' }))
  return [
    { id: 'S01', section: 'Build', title: 'Commit, service worker e integrità dei file in cache', source: 'BUILD.json + sw.js', profiles: all, run: buildRow },
    { id: 'S02', section: 'Build', title: 'Compatibilità dell’archivio, nessun downgrade', source: 'IndexedDB', profiles: all, run: compatibilityRow },
    ...native,
    ...NODE_SUITES.map(nodeRow)
  ].map(watched)
}
const PHYSICAL = [
  { id: 'P01', title: 'Durabilità dopo interruzione improvvisa (spegnimento, batteria)', status: 'BLOCKED', reason: 'Non verificabile via software. La durabilità strict dell’adattatore non è attiva: rischio residuo.' },
  { id: 'P02', title: 'Saturazione reale della quota del dispositivo', status: 'BLOCKED', reason: 'Il QA Center non satura lo spazio del dispositivo. Gli errori di quota sono provati solo per iniezione (G02).' },
  { id: 'P03', title: 'Due schede Safari reali sullo stesso libro', status: 'NOT RUN', reason: 'Prova manuale.' },
  { id: 'P04', title: 'VoiceOver, leggibilità e resa grafica sul dispositivo', status: 'NOT RUN', reason: 'Prova manuale.' },
  { id: 'P05', title: 'Riavvio fisico del telefono e riapertura', status: 'NOT RUN', reason: 'Prova manuale; il checkpoint C01 copre la chiusura dell’app.' }
]
const PRODUCTION_BLOCKS = [{ id: 'F003-1', status: 'OPEN', note: 'Blocco di produzione aperto; fuori dal perimetro del QA Center.' },
  { id: 'STRICT-DURABILITY', status: 'OPEN', note: 'Durabilità IndexedDB strict da valutare prima della produzione (D51).' }]

// ---------- Checkpoints (close and reopen the app) ----------
const CHECKPOINTS_KEY = 'wealth-os-qa-center-checkpoints-v1'
const SESSION_KEY = 'wealth-os-qa-center-session'
const CHECKPOINTS = [
  { id: 'C01', title: 'Chiusura completa e riapertura dell’app', instruction: 'Chiudi completamente l’app (scorrila via dal selettore delle app), riaprila e torna in Altro → QA Center.' },
  { id: 'C02', title: 'Riapertura offline', instruction: 'Attiva la modalità aereo, chiudi completamente l’app, riaprila e torna in Altro → QA Center. Poi riattiva la rete.' },
  { id: 'C03', title: 'Aggiornamento a una nuova build con dati conservati', instruction: 'Pubblica una nuova build QA con Create deployment, riapri l’app, torna in Altro → QA Center.' }
]
const session = (() => {
  try { let id = sessionStorage.getItem(SESSION_KEY); if (!id) sessionStorage.setItem(SESSION_KEY, id = crypto.randomUUID()); return id } catch { return null }
})()
const readCheckpoints = () => { try { return JSON.parse(localStorage.getItem(CHECKPOINTS_KEY) ?? '{}') } catch { return {} } }
const writeCheckpoints = value => localStorage.setItem(CHECKPOINTS_KEY, JSON.stringify(value))
const checkpointDatabase = () => 'wealth-os-qa-runner-v1-' + crypto.randomUUID()
async function syntheticTotals(name, write) {
  const port = await openAccountsIndexedDB({ name })
  try {
    const e = createEngine(port, { accountsEnabled: true, clock })
    if (write) { await seed(e); await send(e, movement('checkpoint', 'expense', { accountId: 'bank', categoryId: 'expense', minor: '1234' })) }
    return (await e.query()).totals
  } finally { port.close() }
}
async function prepareCheckpoint(id) {
  const saved = readCheckpoints()
  if (saved[id]?.database) await forgetDatabase(saved[id].database).catch(() => {})
  const database = checkpointDatabase()
  const totals = await syntheticTotals(database, true)
  saved[id] = { status: 'PENDING', preparedAt: new Date().toISOString(), database, totals, session, version: qa().version, timeOrigin: performance.timeOrigin }
  writeCheckpoints(saved)
}
// Evaluated when the QA Center opens: PASS only on observed evidence; otherwise it stays pending.
async function evaluateCheckpoints() {
  const saved = readCheckpoints()
  for (const { id } of CHECKPOINTS) {
    const c = saved[id]
    if (c?.status !== 'PENDING') continue
    const newSession = session !== null && session !== c.session
    let note = null, status = 'PENDING'
    if (id === 'C01') { if (newSession) status = 'CHECK'; else note = 'Solo ricaricata: la sessione è la stessa. Chiudi completamente l’app.' }
    if (id === 'C02') {
      const offline = navigator.onLine === false && !(await fetch(new URL('/BUILD.json', location.href), { cache: 'no-store' }).then(() => true).catch(() => false))
      if (newSession && offline) status = 'CHECK'; else note = newSession ? 'Riaperta online: serve la modalità aereo.' : 'Chiudi completamente l’app in modalità aereo.'
    }
    if (id === 'C03') { if (qa().version !== c.version) status = 'CHECK'; else note = 'Stessa build: pubblica una nuova build QA.' }
    if (status === 'CHECK') {
      try {
        const totals = await syntheticTotals(c.database, false)
        Object.assign(c, { status: JSON.stringify(totals) === JSON.stringify(c.totals) ? 'PASS' : 'FAIL', verifiedAt: new Date().toISOString(),
          evidence: { newSession, online: navigator.onLine, from: c.version, to: qa().version, dataIntact: JSON.stringify(totals) === JSON.stringify(c.totals) } })
      } catch (error) { Object.assign(c, { status: 'FAIL', error: error.code ?? error.message }) }
      await forgetDatabase(c.database).catch(() => {})
      delete c.database
    } else c.note = note
  }
  writeCheckpoints(saved)
  return saved
}

// ---------- Device and report ----------
function device(model) {
  const ua = navigator.userAgent
  const ios = ua.match(/OS (\d+)_(\d+)(?:_(\d+))? like Mac OS X/)
  return {
    model: model || 'non indicato (Safari non espone il modello)',
    iosVersion: ios ? ios.slice(1).filter(Boolean).join('.') : 'non rilevata',
    mode: navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'Safari',
    userAgent: ua, screen: `${screen.width}×${screen.height}@${devicePixelRatio}`, language: navigator.language
  }
}
async function report(state, model) {
  const run = state.run
  const tests = run?.tests ?? []
  const count = status => tests.filter(t => t.status === status).length
  const checkpoints = readCheckpoints()
  return {
    schema: 'wealth-os-qa-center-report-1', centerVersion: CENTER_VERSION, runner: { RUNNER_VERSION, SUITE_VERSION },
    exportedAt: new Date().toISOString(),
    build: { version: qa().version, built: qa().built, commit: state.build?.commit ?? null, worker: await workerVersion(), database: ACCOUNT_VERSIONS.database, planBackup: PLAN_BACKUP_VERSION },
    device: device(model),
    storage: await navigator.storage?.estimate?.().then(e => ({ usage: e.usage, quota: e.quota })).catch(() => null) ?? null,
    persisted: await navigator.storage?.persisted?.().catch(() => null) ?? null,
    profile: run?.profile ?? null, startedAt: run?.startedAt ?? null, endedAt: run?.endedAt ?? null, durationMs: run?.durationMs ?? 0,
    summary: { PASS: count('PASS'), FAIL: count('FAIL'), BLOCKED: count('BLOCKED'), 'NOT RUN': count('NOT RUN'), SKIP: count('SKIP') },
    isolation: state.isolation ?? { status: 'NOT RUN' },
    // 005-A: asynchronous errors that arrived during the run but outside any row (late callbacks): never silent.
    unattributedErrors: state.run?.unattributed ? { status: state.run.unattributed.unhandled.length + state.run.unattributed.errors.length ? 'FAIL' : 'PASS', ...state.run.unattributed } : { status: 'NOT RUN' },
    tests,
    checkpoints: CHECKPOINTS.map(({ id, title }) => ({ id, title, status: checkpoints[id]?.status === 'PASS' || checkpoints[id]?.status === 'FAIL' ? checkpoints[id].status : 'NOT RUN',
      prepared: Boolean(checkpoints[id]), note: checkpoints[id]?.note ?? null, evidence: checkpoints[id]?.evidence ?? null })),
    physical: PHYSICAL, productionBlocks: PRODUCTION_BLOCKS,
    limits: ['Le prove fisiche non sono simulate: restano BLOCKED o NOT RUN.', 'Il modello del telefono non è esposto da Safari: va indicato a mano.',
      'Le suite usano database sintetici isolati; il libro attivo è verificato invariato con un’impronta locale, non esportata.']
  }
}
async function exportReport(json) {
  const text = JSON.stringify(json, null, 2)
  const name = `wealth-os-qa-${json.build.version}-${json.exportedAt.replace(/[:.]/g, '-')}.json`
  const file = new File([text], name, { type: 'application/json' })
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return 'condiviso' } catch { /* fall back to download */ } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  return 'scaricato'
}

// ---------- View (Signature components) ----------
const STATE_KEY = `wealth-os-qa-center-run-v${CENTER_VERSION}`
const icon = status => glyph(status === 'PASS' ? 'check' : status === 'FAIL' ? 'alert' : 'clock', 20, status === 'PASS' ? 'accent' : 'quiet')
const row = (status, title, detail) => `<div class="row" role="listitem">${icon(status)}<span class="row-text"><span>${escape(title)}</span>${detail ? `<span class="caption">${escape(detail)}</span>` : ''}</span><span class="row-trailing qa-status">${escape(status)}</span><span></span></div>`

function mount(container, { close }) {
  const rows = registry()
  let state
  try { state = JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}') } catch { state = {} }
  const save = () => { try { localStorage.setItem(STATE_KEY, JSON.stringify(state)) } catch { /* QA state only */ } ; schedule() }
  let running = null, checkpoints = readCheckpoints(), model = state.model ?? '', message = ''
  let queued = false
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw() }) } }
  const controller = navigator.serviceWorker?.controller ?? null

  async function start(profile) {
    if (running) return
    const abort = new AbortController()
    running = abort
    message = ''
    state.run = newRun(rows, profile, profile === 'stress' ? { size: 1000, repetitions: 1 } : { size: 0, repetitions: 1 }) // K01: 1.000 eventi nello Stress
    state.isolation = { status: 'NOT RUN' }
    save()
    watchErrors()
    errorWatch.run = state.run.unattributed = { unhandled: [], errors: [] }
    try {
      await exclusive(async () => {
        const before = await fingerprint()
        await executeRun({ run: state.run, registry: rows, save, owned: state.owned ??= [], signal: abort.signal,
          guard: () => { if ((navigator.serviceWorker?.controller ?? null) !== controller) throw new Error('QA_BUILD_CHANGED') } })
        const after = await fingerprint()
        state.isolation = { status: JSON.stringify(before) === JSON.stringify(after) ? 'PASS' : 'FAIL', activeBookUnchanged: JSON.stringify(before) === JSON.stringify(after) }
      })
      const build = state.run.tests.find(t => t.id === 'S01')?.result
      if (build) state.build = build
    } catch (error) { message = 'Collaudo non avviato: ' + (error.code ?? error.message) }
    finally { await settle(); errorWatch.row = null; errorWatch.run = null }
    running = null
    save()
  }
  function draw() {
    const run = state.run
    const list = run?.tests ?? rows.map(r => ({ id: r.id, title: r.title, section: r.section, status: 'NOT RUN' }))
    const applicable = list.filter(t => t.status !== 'SKIP')
    const done = applicable.filter(t => !['NOT RUN'].includes(t.status) && t.id !== run?.current).length
    const counts = ['PASS', 'FAIL', 'BLOCKED', 'NOT RUN'].map(s => `${s} ${applicable.filter(t => t.status === s).length}`).join(' · ')
    container.innerHTML = `<main class="home qa-center" aria-label="QA Center">
      <div class="texture" aria-hidden="true"></div>
      <header class="masthead"><span class="brand">QA Center</span><button class="icon-button" data-qa="close" aria-label="Chiudi il QA Center">${glyph('down', 24)}</button></header>
      <section class="hero">
        <p class="eyebrow">Build ${escape(qa().version)} · solo collaudo</p>
        <p class="caption">Database sintetici isolati: il libro attivo non viene letto né modificato.</p>
      </section>
      <section class="block">
        <div class="section-head"><h2>Collaudo automatico</h2><span class="caption">${running ? 'in corso' : run ? escape(run.profile) : ''}</span></div>
        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">
          <button class="secondary" data-qa="quick" ${running ? 'disabled' : ''}>Quick Test</button>
          <button class="secondary" data-qa="full" ${running ? 'disabled' : ''}>Full</button>
          <button class="secondary" data-qa="stress" ${running ? 'disabled' : ''}>Stress</button>
        </div>
        ${running ? `<button class="text-button" data-qa="stop">Interrompi</button>` : ''}
        <p class="caption" role="status">${run ? `${done}/${applicable.length} · ${escape(counts)}${run.current ? ' · ' + escape(run.current + (run.step ? ': ' + run.step : '')) : ''} · ${Math.round((run.durationMs ?? 0) / 1000)} s` : 'Nessun collaudo eseguito.'}${message ? ' · ' + escape(message) : ''}</p>
        <p class="caption">Isolamento del libro attivo: ${escape(state.isolation?.status ?? 'NOT RUN')}</p>
        ${(state.run?.unattributed?.unhandled.length || state.run?.unattributed?.errors.length) ? `<p class="caption">Errori asincroni fuori dalle prove: FAIL (${state.run.unattributed.unhandled.length + state.run.unattributed.errors.length})</p>` : ''}
        <div class="rows" role="list">${list.filter(t => t.status !== 'SKIP').map(t => row(t.status, `${t.id} · ${t.title}`, t.error ? (t.assertions?.filter(x => !x.pass).map(x => x.label).join(', ') || t.error) : (t.evidence?.tests ? `${t.evidence.tests.filter(x => x.status === 'PASS').length}/${t.evidence.tests.length} test` : ''))).join('')}</div>
      </section>
      <section class="block">
        <div class="section-head"><h2>Checkpoint</h2></div>
        <div class="rows" role="list">${CHECKPOINTS.map(c => {
          const s = checkpoints[c.id]
          const status = s?.status === 'PASS' || s?.status === 'FAIL' ? s.status : s ? 'IN ATTESA' : 'NOT RUN'
          return row(status, `${c.id} · ${c.title}`, s?.status === 'PENDING' ? (s.note ?? c.instruction) : status === 'NOT RUN' ? c.instruction : '') +
            `<button class="text-button" data-qa="prepare" data-id="${c.id}">${s ? 'Prepara di nuovo' : 'Prepara'} ${c.id}</button>`
        }).join('')}</div>
      </section>
      <section class="block">
        <div class="section-head"><h2>Verifiche fisiche</h2></div>
        <div class="rows" role="list">${PHYSICAL.map(p => row(p.status, `${p.id} · ${p.title}`, p.reason)).join('')}
          ${PRODUCTION_BLOCKS.map(b => row('APERTO', `${b.id} · requisito di produzione`, b.note)).join('')}</div>
      </section>
      <section class="block">
        <div class="section-head"><h2>Report</h2></div>
        <label class="field"><span class="label">Modello del telefono (facoltativo)</span><input data-qa="model" value="${escape(model)}" placeholder="iPhone 15 Pro" autocomplete="off"></label>
        <button class="primary" data-qa="export">${glyph('check', 20)}<span>Esporta report JSON</span></button>
      </section>
    </main>`
  }
  container.onclick = async event => {
    const el = event.target.closest('[data-qa]')
    if (!el) return
    event.stopPropagation()
    const what = el.dataset.qa
    if (what === 'close') { if (!running) { container.onclick = null; close() } else message = 'Interrompi prima il collaudo.'; return draw() }
    if (['quick', 'full', 'stress'].includes(what)) return start(what)
    if (what === 'stop') return running?.abort(new Error('QA_STOPPED'))
    if (what === 'prepare') { el.disabled = true; try { await prepareCheckpoint(el.dataset.id); checkpoints = readCheckpoints() } catch (error) { message = error.code ?? error.message } return draw() }
    if (what === 'export') { const json = await report(state, model); message = 'Report ' + await exportReport(json); state.lastReport = json.summary; save() }
  }
  container.oninput = event => { if (event.target.dataset.qa === 'model') { model = event.target.value; state.model = model; try { localStorage.setItem(STATE_KEY, JSON.stringify(state)) } catch {} } }
  draw()
  evaluateCheckpoints().then(value => { checkpoints = value; draw() }).catch(() => {})
}

globalThis.WEALTH_QA_CENTER = { mount, report: () => report(JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}'), '') }
