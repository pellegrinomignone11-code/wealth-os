import { ACCOUNT_VERSIONS } from '../engine/accounts/schema.js'
import { deleteTrial, percentiles, runTrial } from '../engine/accounts/qa/performance.js'
import { button, make } from './forms.js'
import { renderAutomated } from './automated.js'

const cases = [
  'Installazione e aggiornamento', 'Persistenza', 'Conti', 'Carte', 'Movimenti',
  'Storni e rimborsi', 'Carte chiuse e regolarizzazione', 'Verifica saldo',
  'Backup e ripristino', 'Offline', 'Concorrenza', 'Benchmark',
  'Accessibilità', 'Controlli visivi', 'Riavvio del dispositivo'
]
const states = ['NOT RUN', 'PASS', 'FAIL', 'BLOCKED']
const mode = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser'
const time = () => new Date().toISOString()

export async function buildIdentity(controller = navigator.serviceWorker?.controller) {
  if (!controller) throw new Error('Riapri l’app dopo l’attivazione della nuova versione.')
  const channel = new MessageChannel()
  try {
    return await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Versione della cache non verificabile. Riapri l’app.')), 2000)
      channel.port1.onmessage = event => {
        clearTimeout(timeout)
        resolve(event.data)
      }
      controller.postMessage('qa-build-info', [channel.port2])
    })
  } finally { channel.port1.close() }
}

export function certificationKey(info, context) {
  return ['wealth-os-phase02-certification-v1', info.commit, info.serviceWorker, context].join(':')
}

export function newCertification(info, context) {
  return {
    format: 'wealth-os-hardware-certification', version: 1, build: info,
    context: { detectedMode: context }, operator: {}, startedAt: time(),
    tests: cases.map((name, index) => ({ id: index + 1, name, status: 'NOT RUN', source: 'manual' })),
    benchmarks: []
  }
}

export async function renderCertification(container, commit, probe) {
  const status = make('p', 'Verifica della build in corso…')
  status.setAttribute('role', 'status')
  container.append(status)
  const controller = navigator.serviceWorker?.controller
  let info
  try {
    const meta = await buildIdentity(controller)
    if (meta.commit !== commit || controller !== navigator.serviceWorker.controller) {
      throw new Error('La pagina e la versione offline non coincidono. Riapri l’app.')
    }
    info = { ...meta, buildId: `${commit}/${meta.serviceWorker}`, ...ACCOUNT_VERSIONS }
  } catch (error) {
    status.textContent = error.message
    return
  }
  const detectedMode = mode()
  const key = certificationKey(info, detectedMode)
  let report
  try { report = JSON.parse(localStorage.getItem(key)) ?? newCertification(info, detectedMode) }
  catch {
    status.textContent = 'Certificazione non leggibile. Conserva i risultati già esportati.'
    return
  }
  const persist = () => {
    try {
      if (navigator.serviceWorker.controller !== controller) throw new Error('build changed')
      localStorage.setItem(key, JSON.stringify(report))
      status.textContent = 'Progressi salvati.'
      return true
    } catch {
      status.textContent = 'Progressi non salvati. Scarica subito il report e verifica la versione e lo spazio disponibile.'
      return false
    }
  }
  if (report.pendingBenchmark) {
    report.benchmarks.push({ ...report.pendingBenchmark, status: 'BLOCKED', error: 'Interruzione prima del completamento.' })
    await deleteTrial(report.pendingBenchmark.name).catch(() => {
      status.textContent = 'Chiudi le altre schede QA per liberare il libro di prova interrotto.'
    })
    delete report.pendingBenchmark
    persist()
  }
  status.textContent = 'Build verificata.'
  container.append(make('p', `Build ${info.buildId} · schema ${info.database} · backup ${info.backup} · modalità ${detectedMode}`))
  function input(parent, title, initial, changed, maxLength = 200) {
    const label = make('label', title)
    const control = make('input')
    control.type = 'text'
    control.maxLength = maxLength
    control.value = initial ?? ''
    control.addEventListener('change', () => { changed(control.value); persist() })
    label.append(control)
    parent.append(label)
  }
  for (const [field, title] of [['model', 'Modello iPhone dichiarato'], ['ios', 'Versione iOS dichiarata'], ['notes', 'Osservazioni del collaudatore']]) {
    input(container, title, report.operator[field], value => { report.operator[field] = value })
  }
  const updateAutomated = renderAutomated(container,{ info,mode:detectedMode,controller,commit,probe,getManual:() => report })
  const summary = make('p')
  container.append(summary)
  function summarize() {
    summary.textContent = states.map(state => state + ' ' + report.tests.filter(test => test.status === state).length).join(' · ')
  }
  for (const test of report.tests) {
    const details = make('details')
    details.append(make('summary', test.name))
    const label = make('label', 'Esito attestato')
    const select = make('select')
    for (const state of states) {
      const option = make('option', state)
      option.value = state
      select.append(option)
    }
    select.value = test.status
    select.addEventListener('change', () => {
      test.status = select.value
      test.timestamp = time()
      persist()
      summarize()
      updateAutomated?.()
    })
    label.append(select)
    details.append(label)
    input(details, 'Note ed evidenza sintetica', test.evidence, value => {
      test.evidence = value
      test.timestamp = time()
    }, 500)
    container.append(details)
  }
  summarize()
  const controls = make('div')
  container.append(controls)
  const size = make('select')
  const sizeLabel = make('label', 'Movimenti sintetici')
  for (const count of [1000, 10000, 50000]) {
    const option = make('option', String(count))
    option.value = count
    size.append(option)
  }
  sizeLabel.append(size)
  let cancelled = false
  let running = false
  const stop = button('Interrompi dopo il tentativo', () => { cancelled = true })
  stop.hidden = true
  const benchmark = button('Esegui tre misurazioni', async () => {
    if (running) return
    running = true
    benchmark.disabled = true
    cancelled = false
    stop.hidden = false
    const count = Number(size.value)
    const result = { source: 'automatic', size: count, startedAt: time(), samples: [] }
    try {
      if (![1000, 10000, 50000].includes(count)) throw new Error('Dimensione non prevista.')
      if (count > 1000) {
        const estimate = await navigator.storage?.estimate?.()
        if (!estimate || !Number.isFinite(estimate.quota - estimate.usage) ||
            estimate.quota - estimate.usage < count * 10000) throw new Error('Spazio stimato insufficiente o non misurabile.')
        if (!confirm('Avvia la prova con questo volume sintetico?')) return
      }
      for (let attempt = 1; attempt <= 3 && !cancelled; attempt++) {
        const name = 'wealth-os-v5-accounts-bench-' + crypto.randomUUID()
        report.pendingBenchmark = { name, size: count, attempt, startedAt: time() }
        if (!persist()) throw new Error('Impossibile salvare le informazioni per il recupero del benchmark.')
        try {
          result.samples.push(await runTrial(count, name, label => { status.textContent = `${attempt}/3 · ${label}` }))
        } finally {
          await deleteTrial(name)
          delete report.pendingBenchmark
        }
      }
      result.status = result.samples.length === 3 ? 'PASS' : 'BLOCKED'
    } catch (error) {
      result.status = 'BLOCKED'
      result.error = error.message
    } finally {
      running = false
      benchmark.disabled = false
      stop.hidden = true
      if (result.status) {
        if (result.samples.length) Object.assign(result, percentiles(result.samples))
        report.benchmarks.push(result)
        if (persist()) status.textContent = 'Benchmark: ' + result.status + ' · ' + result.samples.length + ' misurazioni.'
      }
    }
  })
  controls.append(sizeLabel, benchmark, stop, button('Scarica report JSON', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ ...report, exportedAt: time() }, null, 2)], { type: 'application/json' }))
    const link = make('a')
    link.href = url
    link.download = 'Wealth-OS-Hardware-Certification.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }))
}
