// FLAKY-001 diagnostics for browser tests that wait on service worker transitions.
// Codex P2: the evidence must appear in what the reporter prints. A new Error carries it in its own message
// and stack, keeps the original failure as `cause`, and the same evidence is written as a JSON artifact.
// Codex P3: every record has a timestamp; requests carry status and duration; worker transitions and identity
// are captured in the page; collection has its own time budget, separate from the step that failed.
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const COLLECT_BUDGET_MS = 5000

// Installed with context.addInitScript before any page of the scenario loads. It observes only:
// it wraps register() to record calls and outcome, and listens to state changes of every worker it sees.
export function pageProbe() {
  const log = window.__flaky001 = []
  const at = () => Math.round(performance.timeOrigin + performance.now())
  // Each ServiceWorker object gets a local id: RC1 and RC2 share the script URL.
  const ids = new WeakMap()
  const idOf = worker => { if (!ids.has(worker)) ids.set(worker, 'w' + (ids.size ?? 0) + '-' + Math.random().toString(36).slice(2, 6)); return ids.get(worker) }
  const seen = new WeakSet()
  const watch = (worker, role) => {
    if (!worker || seen.has(worker)) return
    seen.add(worker)
    log.push({ at: at(), event: 'worker', role, id: idOf(worker), url: worker.scriptURL, state: worker.state })
    worker.addEventListener('statechange', () => log.push({ at: at(), event: 'statechange', id: idOf(worker), url: worker.scriptURL, state: worker.state }))
  }
  if (globalThis.ServiceWorker) {
    const post = ServiceWorker.prototype.postMessage
    ServiceWorker.prototype.postMessage = function (...args) {
      log.push({ at: at(), event: 'postMessage', id: idOf(this), state: this.state })
      return post.apply(this, args)
    }
  }
  const container = navigator.serviceWorker
  if (!container) return
  container.addEventListener('controllerchange', () => log.push({ at: at(), event: 'controllerchange', url: container.controller?.scriptURL ?? null }))
  const register = container.register.bind(container)
  container.register = async (...args) => {
    log.push({ at: at(), event: 'register', url: String(args[0]) })
    try {
      const registration = await register(...args)
      log.push({ at: at(), event: 'registered', scope: registration.scope })
      for (const role of ['installing', 'waiting', 'active']) watch(registration[role], role)
      registration.addEventListener('updatefound', () => {
        log.push({ at: at(), event: 'updatefound', scope: registration.scope })
        watch(registration.installing, 'installing')
      })
      const update = registration.update.bind(registration)
      registration.update = async () => {
        log.push({ at: at(), event: 'update' })
        try { const result = await update(); log.push({ at: at(), event: 'updated' }); return result } catch (error) {
          log.push({ at: at(), event: 'update-error', error: String(error) })
          throw error
        }
      }
      return registration
    } catch (error) {
      log.push({ at: at(), event: 'register-error', error: String(error) })
      throw error
    }
  }
}

export function createTrace(label) {
  const started = Date.now()
  const trace = { label, started: new Date(started).toISOString(), requests: [], steps: [], browser: [] }
  return {
    trace,
    // Server side: call at request start; returns the callback for the finished response.
    request(method, path) {
      const entry = { at: Date.now(), method, path, status: null, ms: null }
      trace.requests.push(entry)
      return status => { entry.status = status; entry.ms = Date.now() - entry.at }
    },
    // Playwright side: service worker targets and console output of the scenario.
    attach(context) {
      context.on('serviceworker', worker => trace.browser.push({ at: Date.now(), event: 'serviceworker', url: worker.url() }))
      context.on('page', page => page.on('console', message => trace.browser.push({ at: Date.now(), event: 'console', type: message.type(), text: message.text().slice(0, 300) })))
    },
    // Runs one awaited step. On failure, collects evidence within its own budget and throws a new Error.
    async step(name, page, run, { artifactDir = process.env.WEALTH_FLAKY_DIR } = {}) {
      const entry = { name, at: Date.now(), ms: null, ok: null }
      trace.steps.push(entry)
      try {
        const result = await run()
        Object.assign(entry, { ms: Date.now() - entry.at, ok: true })
        return result
      } catch (error) {
        Object.assign(entry, { ms: Date.now() - entry.at, ok: false, error: String(error.message).split('\n')[0] })
        const evidence = { ...trace, failedStep: name, page: await withBudget(collectPage(page)) }
        const file = await writeArtifact(evidence, artifactDir).catch(failure => 'artefatto non scritto: ' + failure.message)
        throw new Error(`${label}: step "${name}" non completato.\nFLAKY-001 diagnostics (artefatto: ${file}):\n` +
          JSON.stringify(summarize(evidence), null, 1), { cause: error })
      }
    }
  }
}

function collectPage(page) {
  return page.evaluate(async () => ({
    url: location.href,
    status: document.querySelector('#status')?.textContent ?? null,
    controller: navigator.serviceWorker?.controller?.scriptURL ?? null,
    registrations: (await navigator.serviceWorker.getRegistrations()).map(r => ({ scope: r.scope,
      installing: r.installing && [r.installing.scriptURL, r.installing.state],
      waiting: r.waiting && [r.waiting.scriptURL, r.waiting.state],
      active: r.active && [r.active.scriptURL, r.active.state] })),
    caches: await caches.keys(),
    timeline: window.__flaky001 ?? null
  }))
}

async function withBudget(promise) {
  let timer
  const budget = new Promise(resolve => { timer = setTimeout(() => resolve({ collect: 'budget di ' + COLLECT_BUDGET_MS + ' ms esaurito' }), COLLECT_BUDGET_MS) })
  try { return await Promise.race([promise.catch(error => ({ collect: String(error.message).split('\n')[0] })), budget]) } finally { clearTimeout(timer) }
}

async function writeArtifact(evidence, dir = join(tmpdir(), 'wealth-flaky')) {
  await mkdir(dir, { recursive: true })
  const file = join(dir, `flaky-001-${evidence.failedStep}-${Date.now()}.json`)
  await writeFile(file, JSON.stringify(evidence, null, 2))
  return file
}

// The message keeps the most recent entries; the artifact keeps everything.
function summarize(evidence) {
  return { failedStep: evidence.failedStep, steps: evidence.steps, page: evidence.page && { ...evidence.page,
    timeline: evidence.page.timeline?.slice(-25) }, requests: evidence.requests.slice(-20), browser: evidence.browser.slice(-15) }
}
