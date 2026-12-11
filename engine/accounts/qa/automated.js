import { button, field, make } from './forms.js'
import { canonical, sha256 } from '../engine/application/canonical.js'
import { createEngine } from '../engine/application/engine.js'
import { openAccountsIndexedDB } from '../engine/persistence/indexed-db.js'
import { clock, seed, movement, send } from '../engine/accounts/fixtures.js'
import { suite } from './runner/suites.js'
import { RUNNER_VERSION, SUITE_VERSION, checkpointKey, databasePrefix, exclusive, executeRun, forgetDatabase,
  interrupted, newRun, statuses } from './runner/runtime.js'

const ownershipKey = 'wealth-automated-qa-transient-databases-v1'
const manual = [
  [1,'Installazione dalla Home e aggiornamento della PWA precedente'],
  [2,'Chiusura effettiva e riapertura di Safari o della PWA'],
  [5,'Interazioni essenziali della shell QA e feedback sui pulsanti'],
  [9,'Esportazione, condivisione e reimportazione tramite File'],
  [10,'Modalità aereo: riapertura e scrittura guidata'],
  [11,'Concorrenza effettiva tra due schede Safari'],
  [13,'VoiceOver, navigazione e leggibilità'],
  [14,'Resa grafica e fluidità sul dispositivo'],
  [15,'Riavvio fisico e riapertura']
]
const historical = {
  source:'manual-attestation', commit:'25214598d0ce183204e7f1df20b30fc23d5f68cb', mode:'Safari iPhone',
  tests:[{ id:'historical-launch', status:'PASS' },{ id:'D16',status:'PASS' }],
  operator:'Product Owner'
}
const timestamp = () => new Date().toISOString()

export async function activeFingerprint(probe) {
  const start = await probe.context()
  let totals = null
  let backup = null
  if (start.activeBookId) {
    totals = (await probe.query()).totals
    backup = await probe.exportBackup()
  }
  // Only booleans leave this closure. Neither identifiers nor digests of user data enter the report.
  const fingerprint = { identity:start.activeBookId, revision:start.revision, generation:start.generation,
    balances: totals === null ? null : await sha256(canonical(totals)),
    integrity:backup === null ? null : await sha256(backup) }
  if (canonical(start) !== canonical(await probe.context())) throw new Error('QA_ACTIVE_CHANGED_DURING_READ')
  return fingerprint
}

function download(report) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)], { type:'application/json' }))
  const link = make('a')
  link.download = 'Wealth-OS-Automated-Hardware-Report.json'
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url),30000)
}

export function renderAutomated(container, env) {
  const { info, mode, probe, getManual, controller } = env
  const registry = suite(env)
  const key = checkpointKey(info,mode)
  const area = make('section',undefined,'panel')
  area.append(make('h2','Automated Hardware Test Runner'))
  const status = make('p')
  status.setAttribute('role','status')
  const actionStatus = make('p')
  actionStatus.setAttribute('role','status')
  const rows = make('ul')
  const remaining = make('ul')
  const progress = make('progress')
  progress.setAttribute('aria-label','Avanzamento collaudo automatico')
  const elapsed = make('p')
  area.append(make('p',`Commit ${info.commit} · Build ${info.buildId} · modalità ${mode}`))
  const profile = field(area,'qa-profile','Profilo di collaudo',{ options:[
    ['quick','Quick Check'],['full','Full Certification'],['stress','Extended Stress & Performance']
  ] })
  const volume = field(area,'qa-volume','Benchmark opzionale',{ options:[
    ['0','Nessun benchmark'],['1000','1.000 eventi'],['10000','10.000 eventi'],['50000','50.000 eventi']
  ] })
  const repeats = field(area,'qa-repetitions','Ripetizioni benchmark',{ options:[['1','Una misura rapida'],['3','Tre misure']] })
  const performanceFields = () => { for (const control of [volume,repeats]) control.parentElement.hidden = profile.value !== 'stress' }
  profile.addEventListener('change',performanceFields)
  const load = () => JSON.parse(localStorage.getItem(key)) ?? {}
  let state
  try { state = load() } catch {
    area.append(make('p','Archivio della certificazione non leggibile. I dati finanziari sono separati.'))
    container.append(area)
    return
  }
  if (state.run) {
    profile.value = state.run.profile
    volume.value = String(state.run.options.size)
    repeats.value = String(state.run.options.repetitions)
  }
  performanceFields()
  let cancellation
  let liveSince
  let liveBase
  const guard = () => {
    if (navigator.serviceWorker.controller !== controller) throw new Error('QA_BUILD_CHANGED')
  }
  function residual() {
    const { tests } = getManual()
    return manual.filter(([section]) => tests.find(row => row.id === section)?.status !== 'PASS')
      .map(([section, title]) => ({ section,title,status: tests.find(row => row.id === section)?.status ?? 'NOT RUN' }))
  }
  function render() {
    const run = state.run
    const list = run?.tests ?? registry.map(test => ({...test,status:'NOT RUN'}))
    const applicable = list.filter(row => row.status !== 'SKIP')
    const completed = applicable.filter(row => row.status !== 'NOT RUN' && row.id !== run?.current && !row.interrupted).length
    progress.max = Math.max(1,applicable.length)
    progress.value = completed
    rows.replaceChildren(...list.map(row => make('li',`${row.id} · ${row.title} · ${row.status}${row.error ? ' · ' + row.error : ''}`)))
    remaining.replaceChildren(...residual().map(row => make('li',`${row.title} · ${row.status}`)))
    status.textContent = [
      run?.current ? `In corso ${run.current} ${run.step ?? ''}` : state.isolation?.status ? `Isolamento ${state.isolation.status}` : '',
      `Completati ${completed}/${applicable.length}`,
      ...statuses.map(value => value + ' ' + list.filter(row => row.status === value).length)
    ].filter(Boolean).join(' · ')
    start.textContent = run?.current || list.some(row => row.interrupted) ? 'Riprendi collaudo automatico' : 'Avvia collaudo automatico'
    drawTime()
  }
  function drawTime() {
    if (area.isConnected) elapsed.textContent = `Tempo trascorso ${Math.round((liveSince ? liveBase + performance.now() - liveSince : state.run?.durationMs ?? 0)/1000)} s`
  }
  const clockInterval = setInterval(() => {
    if (!area.isConnected) clearInterval(clockInterval)
    else drawTime()
  },1000)
  const stop = button('Interrompi in sicurezza', () => cancellation?.abort(new Error('QA_STOPPED')))
  stop.disabled = true
  const start = button('Avvia collaudo automatico', async () => {
    if (cancellation) return
    const wanted = profile.value
    const size = wanted === 'stress' ? Number(volume.value) : 0
    const repetitions = Number(repeats.value)
    if (![0,1000,10000,50000].includes(size) || ![1,3].includes(repetitions)) return
    if (wanted === 'stress' && !confirm(size ? `Avviare stress test e benchmark sintetico con ${size} eventi?` : 'Avviare le prove sintetiche estese?')) return
    actionStatus.textContent = ''
    cancellation = new AbortController()
    stop.disabled = false
    for (const control of [start,profile,volume,repeats]) control.disabled = true
    const onHide = () => cancellation?.abort(new Error('QA_PAGE_CLOSED'))
    const onChange = () => cancellation?.abort(new Error('QA_BUILD_CHANGED'))
    addEventListener('pagehide',onHide,{ once:true })
    navigator.serviceWorker.addEventListener('controllerchange',onChange,{ once:true })
    try {
      await exclusive(async () => {
        guard()
        state = load()
        const resuming = state.run && state.run.profile === wanted && state.run.options.size === size &&
          state.run.options.repetitions === repetitions &&
          (state.run.current || state.run.tests.some(row => row.status === 'NOT RUN' || row.interrupted))
        if (size >= 10000) {
          const storage = await navigator.storage?.estimate?.()
          if (!Number.isFinite(storage?.quota - storage?.usage) || storage.quota - storage.usage < size * 10000) {
            throw new Error('QA_ESTIMATED_SPACE_INSUFFICIENT')
          }
        }
        const owned = JSON.parse(localStorage.getItem(ownershipKey)) ?? []
        if (!Array.isArray(owned)) throw new Error('QA_CLEANUP_RECORD_INVALID')
        if (!resuming) {
          state.run = newRun(registry,wanted,{ profile:wanted,size,repetitions })
          state.isolation = { status:'NOT RUN' }
        }
        interrupted(state.run)
        const save = () => {
          localStorage.setItem(ownershipKey,JSON.stringify(owned))
          localStorage.setItem(key,JSON.stringify(state))
          render()
        }
        liveSince = performance.now()
        liveBase = state.run.durationMs
        state.isolation = { status:'NOT RUN' }
        save()
        let before
        let observationError
        try { before = await activeFingerprint(probe) } catch { observationError = 'QA_ACTIVE_STATE_NOT_VERIFIABLE' }
        try { await executeRun({ run:state.run,registry,signal:cancellation.signal,guard,save,owned }) }
        finally {
          if (before) try {
            const after = await activeFingerprint(probe)
            const checks = Object.fromEntries(Object.keys(before).map(field => [field, before[field] === after[field]]))
            state.isolation = { status:Object.values(checks).every(Boolean) ? 'PASS' : 'FAIL', checks,
              scope:before.identity === null ? 'no-active-book' : 'active-book',
              note:'Differenze possono provenire da altre finestre. Il runner non ha accesso a comandi di scrittura sul libro attivo.' }
          } catch { observationError = 'QA_ACTIVE_STATE_NOT_VERIFIABLE' }
          if (observationError) state.isolation = { status:'BLOCKED', error:observationError }
          save()
        }
      })
    } catch (error) {
      actionStatus.textContent = error.message === 'QA_RUNNER_BUSY' ? 'Collaudo già in corso in un’altra vista.'
        : error.message === 'QA_STOPPED' ? 'Prova interrotta. Puoi riprendere dal checkpoint.'
        : error.message
    } finally {
      liveSince = null
      cancellation = null
      stop.disabled = true
      for (const control of [start,profile,volume,repeats]) control.disabled = false
      removeEventListener('pagehide',onHide)
      navigator.serviceWorker.removeEventListener('controllerchange',onChange)
      drawTime()
    }
  },true)
  const exported = button('Esporta report', () => {
    const session = getManual()
    const model = session.operator.model?.trim()
    const ios = session.operator.ios?.trim()
    const modelDeclared = /^iPhone(?: [0-9]{1,2}e?| SE| X[RS]?| Air)(?: (?:Pro|Max|Plus|mini)){0,2}$/i.test(model) ? model : null
    const iOSDeclared = /^(?:iOS )?\d{1,2}(?:\.\d{1,2}){0,2}$/i.test(ios) ? ios : null
    download({
      format:'wealth-os-automated-hardware', version:1, runnerVersion:RUNNER_VERSION,
      suites:{ accounts:SUITE_VERSION }, build:info, environment:{
        mode, iOSDeclared, modelDeclared,
        runtime:/iP(?:hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
          ? 'Apple mobile reported by browser' : /Chrom(?:e|ium)\//.test(navigator.userAgent) ? 'Chromium' : 'Browser',
        hardwareAttestation:'operator-only'
      }, exportedAt:timestamp(), run:state.run ?? null, isolation:state.isolation ?? null,
      guided:state.guided ?? null,
      manual:session.tests.map(({ id,name,status,timestamp }) => ({ id,name,status,timestamp,source:'manual' })),
      previousCandidateAttestation:historical, residual:residual()
    })
  })
  const guided = make('div')
  const guidedStatus = make('p')
  guidedStatus.setAttribute('role','status')
  const testGuided = button('Verifica dopo riapertura o in modalità aereo', () => void runGuided(false))
  const setupGuided = button('Prepara prova guidata', () => void runGuided(true))
  const removeGuided = button('Rimuovi solo la prova guidata', async () => {
    try {
      await exclusive(async () => {
        guard()
        state = load()
        if (state.fixture) await forgetDatabase(state.fixture.name)
        delete state.fixture
        localStorage.setItem(key,JSON.stringify(state))
        guidedStatus.textContent = 'Dati sintetici della prova guidata rimossi.'
      })
    } catch (error) { guidedStatus.textContent = error.message }
  })
  async function runGuided(setup) {
    try {
      await exclusive(async () => {
        guard()
        state = load()
        if (setup && state.fixture) {
          await forgetDatabase(state.fixture.name)
          delete state.fixture
          localStorage.setItem(key,JSON.stringify(state))
        }
        if (setup) {
          state.fixture = { name:databasePrefix+crypto.randomUUID(), stage:'creating', startedAt:timestamp() }
          localStorage.setItem(key,JSON.stringify(state))
        }
        const fixture = state.fixture
        if (!fixture || !setup && fixture.stage !== 'ready') throw new Error('Prepara prima la prova guidata.')
        if (!fixture.name.startsWith(databasePrefix) || !/^wealth-os-qa-runner-v1-[0-9a-f-]{36}$/.test(fixture.name))
          throw new Error('QA_DATABASE_NAME')
        const port = await openAccountsIndexedDB({ name:fixture.name })
        let complete = false
        try {
          guard()
          const e = createEngine(port,{ accountsEnabled:true, clock })
          if (setup) {
            await seed(e)
            fixture.stage = 'ready'
            state.guided = { status:'NOT RUN',source:'native-indexeddb',startedAt:fixture.startedAt }
            guidedStatus.textContent = 'Dati sintetici pronti. Chiudi e riapri, oppure attiva la modalità aereo e riapri per verificare.'
          } else {
            const before = await e.query()
            const offline = !navigator.onLine
            const cache = await caches.open(info.serviceWorker)
            const home = await cache.match(new URL('./',location.href))
            if (!home?.ok || home.redirected) throw new Error('QA_CACHED_NAVIGATION_MISSING')
            const cmd = movement('guided-write','expense',{ accountId:'bank',categoryId:'expense',minor:'1' })
            if (before.totals.cash === '10000') await send(e,cmd)
            const verified = await e.verify()
            if (verified.totals.cash !== '9999') throw new Error('QA_GUIDED_UNEXPECTED_BALANCE')
            state.guided = { status:'PASS',source:'native-indexeddb',startedAt:fixture.startedAt,performedAt:timestamp(),
              browserReportedOffline:offline, cachedCanonicalPage:true,persistence:true,syntheticWrite:true,
              physicalActions:'operator attestation required' }
            guidedStatus.textContent = 'Persistenza e scrittura sintetica verificate. Attesta separatamente l’azione fisica eseguita.'
            complete = true
          }
          localStorage.setItem(key,JSON.stringify(state))
        } catch (error) {
          state.guided = { status:'BLOCKED',source:'native-indexeddb',performedAt:timestamp(),error:error.code ?? error.message }
          localStorage.setItem(key,JSON.stringify(state))
          throw error
        } finally { port.close() }
        if (complete) {
          await forgetDatabase(fixture.name)
          delete state.fixture
          localStorage.setItem(key,JSON.stringify(state))
        }
      })
    } catch (error) { guidedStatus.textContent = error.message }
  }
  guided.append(make('h3','Verifica guidata'),make('p','La prova usa un libro sintetico persistente e lo elimina al completamento.'),
    setupGuided,testGuided,removeGuided,guidedStatus)
  area.append(start,stop,exported,progress,elapsed,status,actionStatus,rows,guided,make('h3','Verifiche manuali residue'),remaining)
  container.append(area)
  render()
  return render
}
