export const RUNNER_VERSION = 1
export const SUITE_VERSION = 'accounts-1'
export const statuses = ['PASS', 'FAIL', 'BLOCKED', 'SKIP', 'NOT RUN']
export const profiles = ['quick', 'full', 'stress']
export const databasePrefix = 'wealth-os-qa-runner-v1-'
const ownedPattern = /^wealth-os-qa-runner-v1-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const now = () => new Date().toISOString()

export function checkpointKey(info, mode) {
  return ['wealth-automated-qa', RUNNER_VERSION, SUITE_VERSION, info.buildId, mode].join(':')
}

export function forgetDatabase(name) {
  if (!ownedPattern.test(name)) throw new Error('QA_DATABASE_NAME')
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(new Error('QA_DATABASE_DELETE'))
    request.onblocked = () => reject(new Error('QA_DATABASE_BUSY'))
  })
}

export function exclusive(callback, locks = globalThis.navigator?.locks) {
  if (!locks) return Promise.reject(new Error('QA_WEB_LOCKS_UNAVAILABLE'))
  return locks.request('wealth-os-automated-qa-exclusive-v1', { ifAvailable: true }, lock => {
    if (!lock) throw new Error('QA_RUNNER_BUSY')
    return callback()
  })
}

export function newRun(registry, profile, options) {
  return { profile, options, startedAt: now(), durationMs: 0,
    tests: registry.map(row => ({ id: row.id, section: row.section, title: row.title, source: row.source,
      status: row.profiles.includes(profile) && (!row.enabled || row.enabled(options)) ? 'NOT RUN' : 'SKIP',
      assertions: [], attempts: [] })) }
}

export function checkAbort(signal) {
  if (signal.aborted) throw signal.reason
}

export function interrupted(run) {
  if (!run.current) return
  const row = run.tests.find(row => row.id === run.current)
  row.status = 'BLOCKED'
  row.interrupted = true
  row.error = 'QA_INTERRUPTED'
  row.attempts.at(-1).endedAt = now()
  row.attempts.at(-1).error = row.error
  delete run.current
}

export async function executeRun({ run, registry, save, owned, signal, guard, cleanup = forgetDatabase }) {
  const started = performance.now()
  const priorDuration = run.durationMs
  delete run.endedAt
  interrupted(run)
  for (const name of [...owned]) {
    await cleanup(name)
    owned.splice(owned.indexOf(name), 1)
    save()
  }
  try {
    for (const row of run.tests) {
      if (row.status !== 'NOT RUN' && !row.interrupted) continue
      checkAbort(signal)
      guard()
      const test = registry.find(test => test.id === row.id)
      row.assertions = []
      delete row.interrupted
      delete row.error
      const attempt = { startedAt: now() }
      row.attempts.push(attempt)
      run.current = row.id
      const controller = new AbortController()
      const stop = () => controller.abort(signal.reason)
      signal.addEventListener('abort', stop, { once: true })
      const timeout = setTimeout(() => controller.abort(new Error('QA_TIMEOUT')), test.timeout ?? 30000)
      const names = []
      const start = performance.now()
      const context = {
        signal: controller.signal,
        tick() { checkAbort(controller.signal); guard() },
        database() {
          context.tick()
          const name = databasePrefix + crypto.randomUUID()
          names.push(name)
          owned.push(name)
          save()
          return name
        },
        equal(label, actual, expected) {
          context.tick()
          const pass = JSON.stringify(actual) === JSON.stringify(expected)
          row.assertions.push({ label, expected, actual, pass })
          if (!pass) throw new Error('QA_ASSERTION_FAILED')
        },
        async rejects(label, callback, expected) {
          let actual = 'NO_ERROR'
          try { await callback() } catch (error) { actual = error.code ?? error.message }
          context.equal(label, actual, expected)
        },
        evidence(value) { row.evidence = value; save() },
        progress(label) { run.step = label; save() }
      }
      try {
        save()
        row.result = await test.run(context, run.options)
        context.tick()
        row.status = 'PASS'
      } catch (error) {
        row.interrupted = signal.aborted || error.message === 'QA_BUILD_CHANGED'
        row.status = row.interrupted || controller.signal.aborted ||
          ['QA_UNSUPPORTED', 'INDEXEDDB_UNAVAILABLE', 'STORAGE_DENIED', 'QUOTA'].includes(error.code ?? error.message)
          ? 'BLOCKED' : 'FAIL'
        row.error = error.code ?? error.message
      } finally {
        clearTimeout(timeout)
        signal.removeEventListener('abort', stop)
        for (const name of names) {
          try {
            await cleanup(name)
            owned.splice(owned.indexOf(name), 1)
          } catch (error) {
            row.status = 'BLOCKED'
            row.error = error.message
          }
        }
        attempt.endedAt = now()
        attempt.status = row.status
        attempt.error = row.error
        attempt.durationMs = Math.round(performance.now() - start)
        delete run.current
        delete run.step
        run.durationMs = priorDuration + Math.round(performance.now() - started)
        save()
      }
      if (row.error === 'QA_DATABASE_BUSY' || row.error === 'QA_DATABASE_DELETE') break
    }
  } finally {
    run.endedAt = now()
    run.durationMs = priorDuration + Math.round(performance.now() - started)
    save()
  }
}
