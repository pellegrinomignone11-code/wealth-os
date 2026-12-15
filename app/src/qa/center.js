// QA Center — present ONLY in QA builds (loaded by the QA package, never by the app bundle). Opened from Altro.
// Reuses the Automated Hardware Test Runner of Phase 02 (engine/accounts/qa/runner): profiles, PASS / FAIL / BLOCKED /
// SKIP / NOT RUN, runner-owned synthetic databases and their cleanup, exclusive lock, build guard, resumable state.
// Adds: the existing Node suites (unchanged, D35/D36 regressions included) run on REAL IndexedDB through
// shims/memory-on-indexeddb.js, the commit / service worker check against BUILD.json, the no-downgrade check, proof that
// the active book is untouched, checkpoints that need the app closed and reopened, and the exportable JSON report.
// Physical checks are never simulated: they stay BLOCKED or NOT RUN with their reason.
import { executeRun, exclusive, forgetDatabase, newRun, RUNNER_VERSION, SUITE_VERSION } from '../../../engine/accounts/qa/runner/runtime.js'
import { suite } from '../../../engine/accounts/qa/runner/suites.js'
import { ACCOUNT_STORES, ACCOUNT_VERSIONS } from '../../../engine/accounts/schema.js'
import { PLAN_BACKUP_VERSION } from '../../../engine/application/plan.js'
import { canonical } from '../../../engine/application/canonical.js'
import { createEngine } from '../../../engine/application/engine.js'
import { decodeBackup } from '../../../engine/application/snapshot.js'
import { openAccountsIndexedDB } from '../../../engine/persistence/indexed-db.js'
import { memoryStore } from '../../../engine/persistence/memory.js'
import { STORES as CORE_STORES } from '../../../engine/persistence/schema.js'
import { clock, seed, movement, send } from '../../../engine/accounts/fixtures.js'
import { glyph } from '../ui/glyphs.js'

import { DATABASE as ACTIVE_DATABASE } from '../app/database.js' // read only, for the certification snapshots (D57)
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
    q.evidence({ tests: results })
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
// ---------- Snapshot-based certification of the active book (D57, D58) ----------
// Contract (D57). The isolation verdict covers exactly one certified interval, from the reference snapshot S0 (taken
// before the first row) to the certification snapshot S1 (taken once every controlled activity and the cleanup have
// settled). Each snapshot is ONE readonly IndexedDB transaction over every store of the active database: IndexedDB
// serialises it with every readwrite transaction whose scope overlaps, so it shows the database exactly as it was at
// one point of that order — its linearization point — identified by the control row (revision, generation) read in
// the same transaction. A write committed after S1 is outside the interval: the report never claims anything about it.
// Everything after the read works on a frozen in-memory copy: no further read of the live database can mix states.
const SNAPSHOT_STORES = Object.keys({ ...CORE_STORES, ...ACCOUNT_STORES })
const CONTROL_ID = 'active' // the engine's control row (engine/application/engine.js)
async function snapshot() {
  const port = await openAccountsIndexedDB({ name: ACTIVE_DATABASE })
  try {
    const rows = await port.transaction(SNAPSHOT_STORES, 'readonly', tx => Promise.all(SNAPSHOT_STORES.map(name => tx.list(name))))
    const stores = Object.fromEntries(SNAPSHOT_STORES.map((name, i) => [name, rows[i]]))
    const control = stores.control.find(row => row.id === CONTROL_ID) ?? null
    return { stores, raw: canonical(stores), at: new Date().toISOString(),
      point: { revision: control?.revision ?? null, generation: control?.generation ?? null }, book: control?.activeBookId ?? null }
  } finally { port.close() }
}
// D58 — integrity of a frozen snapshot: the engine replays it from an in-memory copy (memory port, engine unchanged).
// The copy cannot change while it is checked, so a failure here is an established integrity error (REPLAY_MISMATCH and
// the like), never a read instability. Returns null when sound, otherwise the error code. Only the code leaves.
async function integrityOf(snap) {
  if (!snap.book) return { error: null, log: [] }
  const memory = memoryStore()
  await memory.transaction(SNAPSHOT_STORES, 'readwrite', async tx => {
    for (const name of SNAPSHOT_STORES) for (const row of snap.stores[name]) await tx.put(name, row)
  })
  try {
    const engine = createEngine(memory, { accountsEnabled: true })
    const { snapshot: book } = await decodeBackup(await engine.exportBackup())
    return { error: null, log: book.log, lineage: book.lineageId }
  } catch (error) { return { error: String(error?.code ?? 'INTEGRITY_ERROR') } }
}
// The isolation verdict of the certified interval [S0, S1]:
// - NON VERIFICABILE: a snapshot could not be read (database unavailable, transaction aborted): nothing is established;
// - FAIL: an established integrity error in S0 or S1 (D58), or any change other than the one below (D56): a first
//   book created, the active book changed, a restore, rows rewritten;
// - NON CONCLUSIVO: same book and generation, only valid commands appended, S1 sound — their origin is not proven (D56);
// - PASS: S1 is identical to S0, every store, row by row.
// Only statuses, the two revisions, the two times, booleans and counts enter the report: no identifier, digest or content.
async function isolationOf(before, after) {
  if (!before || !after) return { status: 'NON VERIFICABILE', reason: 'snapshot non disponibile', unchangedInInterval: null }
  const certifiedInterval = { from: before.at, to: after.at, fromRevision: before.point.revision, toRevision: after.point.revision,
    linearization: 'transazione readonly unica su tutti gli store' }
  const [a, b] = [await integrityOf(before), await integrityOf(after)]
  if (a.error || b.error) return { status: 'FAIL', certifiedInterval, unchangedInInterval: before.raw === after.raw, integrity: b.error ?? a.error }
  if (before.raw === after.raw) return { status: 'PASS', certifiedInterval, unchangedInInterval: true }
  const appended = before.book && before.book === after.book && before.point.generation === after.point.generation &&
    a.lineage === b.lineage && a.log.length < b.log.length && a.log.every((entry, i) => canonical(entry) === canonical(b.log[i]))
  if (appended) return { status: 'NON CONCLUSIVO', certifiedInterval, unchangedInInterval: false, appendedCommands: b.log.length - a.log.length, origin: 'NON DIMOSTRATA' }
  return { status: 'FAIL', certifiedInterval, unchangedInInterval: false }
}

// ---------- Session: the authoritative verdict (006-A1, 006-A2, 007-1, 007-2) ----------
// A global error (`unhandledrejection`, or `error` from an exception in an asynchronous callback) carries no proof of
// where it came from. It is NEVER charged to a row. Rule (007-1), without inventing a provenance:
// - if no other session ran on this page, only this session (or the app) can have produced it: it is an error of the
//   session, which turns FAIL — during the run, while draining, or after the conclusion until another session starts;
// - if an earlier session ran on this page, its uncontrolled work may still be running: the error is AMBIGUOUS. It is
//   recorded with every possible session, belongs to none, and the current session can only be NON CONCLUSIVO.
//   A certifiable session after an ambiguous error needs a fresh page (reload).
// Controlled activities (rows, probes, cleanup) belong to the session that started them, by identifier; a new session
// cannot start while the previous one still has any (no overlap).
// A session goes running → draining → concluded. It concludes only when no controlled activity is pending and nothing
// arrived for QUIET_MS; then, and only then, the active book is checked (007-2: no window after the check). A session
// whose activities are still pending after DRAIN_MS is "unsettled" (FAIL) until they settle and it can conclude.
const QUIET_MS = 400, DRAIN_MS = 15000, TIMEOUT_GRACE_MS = 3000
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const describe = value => String(value?.code ?? value?.message ?? value).slice(0, 200)
const sessions = { current: null, started: [], installed: false, onChange: () => {} }
// Dormant test hook (QA build only): lets the QA Center's own tests synchronise on the real phase of the session.
const phase = (session, name) => { try { globalThis.WEALTH_QA_FAULT?.('SESSION', name, session.id) } catch { /* probe */ } }
function observe(kind, message, event) {
  const target = sessions.current
  if (!target) return
  const entry = { kind, message, at: new Date().toISOString(), phase: target.state === 'concluded' ? 'after-conclusion' : target.state, rowInProgress: target.row }
  if (sessions.started.length === 1) target.errors.push(entry)
  else target.ambiguous.push({ ...entry, possibleSessions: [...sessions.started] })
  target.lastEventAt = Date.now()
  event.preventDefault()
  sessions.onChange()
}
function installObservers() {
  if (sessions.installed) return
  sessions.installed = true
  addEventListener('unhandledrejection', event => observe('unhandledrejection', describe(event.reason), event))
  addEventListener('error', event => observe('error', describe(event.error ?? event.message), event))
}
function openSession(profile) {
  installObservers()
  const previous = sessions.current
  if (previous?.pending.size) throw Object.assign(new Error('QA_PREVIOUS_SESSION_PENDING'), { code: 'QA_PREVIOUS_SESSION_PENDING' })
  if (previous) previous.sealed = true
  const session = { id: crypto.randomUUID(), profile, state: 'running', startedAt: new Date().toISOString(), concludedAt: null,
    errors: [], ambiguous: [], pending: new Map(), row: null, sealed: false, lastEventAt: Date.now(), isolation: null, before: null }
  sessions.started.push(session.id)
  sessions.current = session
  return session
}
// The conclusion: the final check of the active book happens here, after every controlled activity has settled.
async function conclude(session) {
  if (session.concluding) return
  session.concluding = true
  // D57 — the certification point: every controlled activity and the cleanup have settled.
  phase(session, 'certifying')
  session.isolation = await isolationOf(session.before, await snapshot().catch(() => null))
  session.before = null
  session.state = 'concluded'
  session.concludedAt = new Date().toISOString()
  phase(session, 'concluded')
  sessions.onChange()
}
function track(session, label, promise) {
  const key = Symbol(label)
  session.pending.set(key, label + ' · ' + session.id.slice(0, 8))
  const done = () => { session.pending.delete(key); if (session.state === 'unsettled' && !session.pending.size) conclude(session) }
  promise.then(done, done)
  return promise
}
// Each row runs as a tracked activity. Its timeout (runner) is cooperative: if the row ignores the abort, the runner
// is released after TIMEOUT_GRACE_MS (row BLOCKED) while the row's work stays tracked as pending.
const tracked = row => ({ ...row, run: (q, options) => {
  const session = sessions.current
  // Fault injection for the QA Center's own tests: dormant unless a test defines it; QA build only. A promise returned
  // by the probe is a controlled activity of the session (it must settle before the session can conclude).
  try { const injected = globalThis.WEALTH_QA_FAULT?.(row.id, 'start'); if (injected?.then && session) track(session, 'probe ' + row.id, injected) }
  catch { /* a probe never breaks the run */ }
  if (session) session.row = row.id
  const work = Promise.resolve().then(() => row.run(q, options))
  if (session) track(session, row.id, work)
  let grace = null
  const onAbort = () => { grace = setTimeout(() => release(Object.assign(new Error('QA_TIMEOUT'), { code: 'QA_TIMEOUT' })), TIMEOUT_GRACE_MS) }
  let release
  const outcome = new Promise((resolve, reject) => { release = reject; work.then(resolve, reject) })
  q.signal.addEventListener('abort', onAbort, { once: true })
  const end = () => { clearTimeout(grace); q.signal.removeEventListener('abort', onAbort); if (session?.row === row.id) session.row = null
    try { const injected = globalThis.WEALTH_QA_FAULT?.(row.id, 'end'); if (injected?.then && session) track(session, 'probe ' + row.id, injected) } catch { /* probe */ } }
  return outcome.finally(end)
} })
async function drain(session, owned) {
  session.state = 'draining'
  session.row = null
  // Cleanup verified, not assumed: whatever the runner could not delete is retried once and otherwise recorded.
  for (const name of [...owned]) {
    const deletion = new Promise((resolve, reject) => { const request = indexedDB.deleteDatabase(name); request.onsuccess = resolve; request.onerror = () => reject(request.error); request.onblocked = () => reject(new Error('BLOCKED')) })
    const result = await Promise.race([track(session, 'cleanup ' + name, deletion).then(() => true, () => false), sleep(3000).then(() => false)])
    if (result) owned.splice(owned.indexOf(name), 1)
    else session.errors.push({ kind: 'cleanup', message: 'Database sintetico non eliminato: ' + name, at: new Date().toISOString(), phase: 'draining', rowInProgress: null })
  }
  session.lastEventAt = Math.max(session.lastEventAt, Date.now())
  phase(session, 'draining')
  const limit = globalThis.WEALTH_QA_DRAIN_MS ?? DRAIN_MS // shorter only in the QA Center's own tests
  const deadline = Date.now() + limit
  while (Date.now() < deadline && (session.pending.size || Date.now() - session.lastEventAt < QUIET_MS)) await sleep(50)
  if (session.pending.size) {
    session.state = 'unsettled'
    session.errors.push({ kind: 'pending', message: `Attività ancora in corso dopo ${limit / 1000} s: ${[...session.pending.values()].join(', ')}`, at: new Date().toISOString(), phase: 'draining', rowInProgress: null })
    phase(session, 'unsettled')
    sessions.onChange()
  } else await conclude(session)
}
// The verdict: FAIL with any error of the session (whatever its phase), with any pending activity, with any FAILed row
// or a changed active book; then BLOCKED if a selected row could not run; PASS only when everything is clean.
function sessionVerdict(session, run, isolation = session?.isolation) {
  if (!session || !run) return { status: 'NOT RUN', reasons: [] }
  const applicable = run.tests.filter(t => t.status !== 'SKIP')
  const reasons = []
  if (session.errors.length) reasons.push(`${session.errors.length} errori inattesi nella sessione`)
  if (session.state === 'unsettled') reasons.push('attività controllate ancora pendenti')
  if (session.state === 'interrupted') reasons.push('sessione interrotta prima della chiusura')
  const failed = applicable.filter(t => t.status === 'FAIL').map(t => t.id)
  if (failed.length) reasons.push('prove FAIL: ' + failed.join(', '))
  if (isolation?.status === 'FAIL') reasons.push(isolation.integrity ? `libro attivo non integro nell’intervallo certificato (${isolation.integrity})` : 'libro attivo modificato nell’intervallo certificato')
  if (reasons.length) return { status: 'FAIL', reasons }
  if (['running', 'draining'].includes(session.state)) return { status: 'IN CORSO', reasons: [] }
  // 007: what cannot be attributed or verified is never a PASS, and never presented as a failure of the build.
  const open = []
  if (session.ambiguousErrors?.length) open.push(`${session.ambiguousErrors.length} errori globali di provenienza non dimostrabile (sessioni precedenti su questa pagina): ricarica la pagina per una sessione certificabile`)
  if (isolation?.status === 'NON CONCLUSIVO') open.push('libro attivo modificato nell’intervallo certificato da comandi validi in coda, di provenienza non dimostrabile: isolamento non verificabile')
  if (isolation?.status === 'NON VERIFICABILE') open.push('istantanea del libro attivo non disponibile: isolamento non verificabile')
  if (open.length) return { status: 'NON CONCLUSIVO', reasons: open }
  const blocked = applicable.filter(t => ['BLOCKED', 'NOT RUN'].includes(t.status)).map(t => t.id)
  if (blocked.length || isolation?.status !== 'PASS') return { status: 'BLOCKED', reasons: blocked.length ? ['prove non eseguite: ' + blocked.join(', ')] : ['isolamento non verificato'] }
  return { status: 'PASS', reasons: [] }
}
// The session of this page if it is the one in the state; otherwise the stored record (a reload ends a session that
// was still running or draining: it is "interrupted", FAIL).
const liveSession = state => sessions.current && state.session?.id === sessions.current.id ? sessionRecord(sessions.current) : state.session ?? null
const sessionRecord = session => session && ({ id: session.id, profile: session.profile, state: session.state, startedAt: session.startedAt,
  concludedAt: session.concludedAt, errors: session.errors, ambiguousErrors: session.ambiguous, pending: [...session.pending.values()],
  isolation: session.isolation })

function registry() {
  const native = suite({ info: ACCOUNT_VERSIONS }).filter(row => row.id !== 'A-J01') // A-J01 belongs to the Phase 02 shell
    .map(row => ({ ...row, section: 'Motore nativo · Phase 02' }))
  return [
    { id: 'S01', section: 'Build', title: 'Commit, service worker e integrità dei file in cache', source: 'BUILD.json + sw.js', profiles: all, run: buildRow },
    { id: 'S02', section: 'Build', title: 'Compatibilità dell’archivio, nessun downgrade', source: 'IndexedDB', profiles: all, run: compatibilityRow },
    ...native,
    ...NODE_SUITES.map(nodeRow)
  ].map(tracked)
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
    isolation: liveSession(state)?.isolation ?? { status: ['running', 'draining', 'unsettled'].includes(liveSession(state)?.state) ? 'IN CORSO' : 'NOT RUN' },
    // 005-A: asynchronous errors that arrived during the run but outside any row (late callbacks): never silent.
    // 006: the authoritative result of the run. Rows say what each check found; the verdict also counts the errors of
    // the session that no row can be proven to have caused, pending activities and cleanup.
    verdict: sessionVerdict(liveSession(state), state.run),
    session: liveSession(state),
    tests,
    checkpoints: CHECKPOINTS.map(({ id, title }) => ({ id, title, status: checkpoints[id]?.status === 'PASS' || checkpoints[id]?.status === 'FAIL' ? checkpoints[id].status : 'NOT RUN',
      prepared: Boolean(checkpoints[id]), note: checkpoints[id]?.note ?? null, evidence: checkpoints[id]?.evidence ?? null })),
    physical: PHYSICAL, productionBlocks: PRODUCTION_BLOCKS,
    limits: ['Le prove fisiche non sono simulate: restano BLOCKED o NOT RUN.', 'Il modello del telefono non è esposto da Safari: va indicato a mano.',
      'Le suite usano database sintetici isolati. L’isolamento del libro attivo vale solo per l’intervallo certificato tra due istantanee locali, non esportate (D57): nulla è attestato dopo il punto di certificazione.']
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
  if (state.session && state.session.id !== sessions.current?.id && ['running', 'draining', 'unsettled'].includes(state.session.state))
    state.session = { ...state.session, state: 'interrupted' }
  let running = null, checkpoints = readCheckpoints(), model = state.model ?? '', message = ''
  let queued = false
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw() }) } }
  const controller = navigator.serviceWorker?.controller ?? null

  async function start(profile) {
    if (running) return
    let session
    // 007-1 — no overlap: while the previous session has controlled activities pending, no new session starts.
    try { session = openSession(profile) } catch (error) { message = 'Collaudo non avviato: la sessione precedente ha attività ancora in corso'; schedule(); return }
    const abort = new AbortController()
    running = abort
    message = ''
    state.run = newRun(rows, profile, profile === 'stress' ? { size: 1000, repetitions: 1 } : { size: 0, repetitions: 1 }) // K01: 1.000 eventi nello Stress
    // The stored state mirrors the session (its isolation included) for tools reading it after a reload.
    sessions.onChange = () => { state.session = sessionRecord(session); state.isolation = session.isolation ?? { status: 'IN CORSO' }; save() }
    sessions.onChange()
    try {
      await exclusive(async () => {
        // 007-2 — the reference picture; the comparison happens at the conclusion of the session (see conclude).
        session.before = await snapshot().catch(() => null)
        await executeRun({ run: state.run, registry: rows, save, owned: state.owned ??= [], signal: abort.signal,
          guard: () => { if ((navigator.serviceWorker?.controller ?? null) !== controller) throw new Error('QA_BUILD_CHANGED') } })
      })
      const build = state.run.tests.find(t => t.id === 'S01')?.result
      if (build) state.build = build
    } catch (error) { message = 'Collaudo non avviato: ' + (error.code ?? error.message) }
    finally {
      await drain(session, state.owned ??= []) // the session is concluded only when nothing controlled is pending
      sessions.onChange()
    }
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
        <p class="caption">Isolamento del libro attivo: ${escape(liveSession(state)?.isolation?.status ?? (['running', 'draining', 'unsettled'].includes(liveSession(state)?.state) ? 'IN CORSO' : 'NOT RUN'))}${(i => i ? ` · intervallo certificato: revisione ${escape(String(i.fromRevision))} → ${escape(String(i.toRevision))}` : '')(liveSession(state)?.isolation?.certifiedInterval)}</p>
        ${(() => { const v = sessionVerdict(liveSession(state), state.run); return v.status === 'NOT RUN' ? '' : `<p class="caption qa-verdict" data-verdict="${escape(v.status)}">Esito della sessione: ${escape(v.status)}${v.reasons.length ? ' · ' + escape(v.reasons.join(' · ')) : ''}</p>` })()}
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
