import { cases, identify } from './cases.js'
import { COMMIT } from './build-info.js'
import { VERSIONS } from '../engine/versions.js'

const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
const mode = standalone ? 'standalone' : 'browser'
const prefix = 'wealth-v5-core-qa:' + mode + ':'
const databasePrefix = 'wealth-v5-core-qa-' + mode + '-'
const page = identify()
let busy = false
let storageAvailable = true
let results = {}
const get = id => document.getElementById(id)
const node = (tag, text) => {
  const item = document.createElement(tag)
  if (text !== undefined) item.textContent = text
  return item
}
function read(key) { return JSON.parse(localStorage.getItem(prefix + key) ?? 'null') }
function write(key, value) {
  if (value === null) localStorage.removeItem(prefix + key)
  else localStorage.setItem(prefix + key, JSON.stringify(value))
}
try {
  write('storage-check', true)
  write('storage-check', null)
  for (const id of Object.keys(cases)) {
    const saved = read('result:' + id)
    if (saved?.commit === COMMIT) results[id] = saved.result
  }
} catch {
  storageAvailable = false
}

get('build').textContent = VERSIONS.release + ' · ' + mode + ' · commit ' + COMMIT
async function capacities() {
  const api = [globalThis.indexedDB ? 'IndexedDB disponibile' : 'IndexedDB assente',
    storageAvailable ? 'localStorage QA disponibile' : 'localStorage QA non scrivibile',
    navigator.serviceWorker?.controller ? 'Service worker attivo' : 'Service worker in attesa']
  get('platform').textContent = api.join(' · ')
  try {
    const estimate = await navigator.storage?.estimate?.()
    const persistent = await navigator.storage?.persisted?.()
    const mib = value => (value / 1048576).toFixed(2) + ' MiB'
    get('storage').textContent = estimate && Number.isFinite(estimate.quota) && Number.isFinite(estimate.usage)
      ? 'Origine QA: ' + mib(estimate.usage) + ' usati / ' + mib(estimate.quota) + ' stimati. Persistenza protetta: ' + (persistent ? 'sì' : 'non confermata')
      : 'Stima dello storage non disponibile.'
  } catch { get('storage').textContent = 'Stima dello storage non disponibile.' }
}
function dashboard() {
  const values = Object.values(results)
  const count = status => values.filter(result => result.status === status).length
  get('stats').textContent = values.length + '/18 avviati · ' + count('PASS') + ' PASS · ' + count('FAIL') +
    ' FAIL · ' + count('BLOCKED') + ' BLOCKED · ' + (18 - values.length + count('NOT RUN')) + ' NOT RUN'
}
function registeredName(name) {
  if (!/^qa-[a-f0-9-]{36}$/.test(name)) throw new Error('Nome database QA non valido')
  return databasePrefix + name
}
async function deleteDatabase(name) {
  const fullName = registeredName(name)
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(fullName)
    request.onsuccess = resolve
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Eliminazione bloccata. Chiudi le altre schede QA e riprova.'))
  })
  write('database:' + name, null)
}
function lock(value) {
  busy = value
  for (const button of document.querySelectorAll('button:not(.cancel)')) button.disabled = value
}
function saveReport(id) { write('result:' + id, { commit: COMMIT, result: results[id] }) }
function blobLink(filename, raw) {
  const link = node('a', 'Scarica ' + filename)
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }))
  link.href = url
  link.download = filename
  return { link, revoke: () => URL.revokeObjectURL(url) }
}
get('export').onclick = () => {
  const report = { commit: COMMIT, engine: VERSIONS, mode, platform: navigator.userAgent,
    exportedAt: new Date().toISOString(), cases: Object.fromEntries(Object.entries(cases).map(([id, test]) =>
      [id, { name: test.title, expected: test.expected, ...(results[id] ?? { status: 'NOT RUN' }) }])) }
  const { link, revoke } = blobLink('Wealth-OS-V5-Core-QA-' + mode + '.json', JSON.stringify(report, null, 2))
  const output = get('action')
  output.replaceChildren(link)
  setTimeout(revoke, 300_000)
}
get('reset').onclick = async () => {
  if (busy || !window.confirm('Eliminare i libri sintetici e i risultati QA della sola modalità ' + mode + '?')) return
  lock(true)
  try {
    if (!storageAvailable) throw new Error('Registro QA non accessibile.')
    const registry = prefix + 'database:'
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(registry)) await deleteDatabase(key.slice(registry.length))
    }
    for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key)
    location.reload()
  } catch (error) {
    get('action').textContent = error.message
    lock(false)
  }
}
function render(id, test) {
  const article = node('article')
  article.id = id
  const heading = node('h2', id + ' · ' + test.title)
  const indicator = node('strong')
  const detail = node('output')
  const progress = node('progress')
  progress.hidden = true
  progress.setAttribute('aria-label', 'Test in esecuzione')
  detail.setAttribute('aria-live', 'polite')
  const attachments = node('p')
  const buttons = node('div')
  article.append(heading, node('p', test.description), node('p', 'Atteso: ' + test.expected),
    indicator, detail, progress, buttons, attachments)
  const file = node('input')
  file.type = 'file'
  file.accept = '.json,application/json'
  file.setAttribute('aria-label', 'Backup sintetico da Files')
  if (test.file) article.append(file)
  const size = node('select')
  size.setAttribute('aria-label', 'Eventi sintetici')
  if (test.size) {
    for (const count of [1000, 10000, 50000]) {
      const option = node('option', count.toLocaleString('it-IT') + ' eventi')
      option.value = count
      size.append(option)
    }
    article.insertBefore(size, buttons)
  }
  const cancel = node('button', 'Interrompi prova')
  cancel.className = 'cancel'
  cancel.hidden = true
  let cancelled
  cancel.onclick = () => { cancelled = true }
  if (test.cancel) article.append(cancel)
  let current
  let revoke
  const paint = () => {
    const result = results[id] ?? { status: 'NOT RUN' }
    indicator.textContent = result.status
    indicator.dataset.status = result.status
    const actual = typeof result.value === 'object' ? JSON.stringify(result.value, null, 2) : result.value
    detail.textContent = actual ? 'Effettivo: ' + actual : ''
  }
  for (const [label, step] of test.controls ?? [['Avvia test', 'start']]) {
    const button = node('button', label)
    button.onclick = async () => {
      if (busy) return
      lock(true)
      cancelled = false
      progress.hidden = false
      detail.textContent = 'In esecuzione…'
      const ui = {
        read, write, page, standalone, file: () => file.files[0], size: () => Number(size.value),
        cancelled: () => cancelled, allowCancel: enabled => { cancel.hidden = !enabled },
        progress: value => { detail.textContent = 'In esecuzione · ' + value },
        databaseName: name => {
          const fullName = registeredName(name)
          write('database:' + name, true)
          current = name
          return fullName
        },
        currentDatabase: () => current, deleteDatabase,
        download: (filename, raw) => {
          revoke?.()
          const download = blobLink(filename, raw)
          revoke = download.revoke
          attachments.replaceChildren(download.link)
        }
      }
      try {
        results[id] = storageAvailable ? await test.run(ui, step)
          : { status: 'BLOCKED', value: 'Storage del registro QA non scrivibile.' }
      } catch (error) {
        results[id] = { status: error.code === 'QUOTA' ? 'BLOCKED' : 'FAIL',
          value: (error.code ? error.code + ' · ' : '') + error.message }
      }
      results[id].recordedAt = new Date().toISOString()
      try { saveReport(id) }
      catch { get('action').textContent = 'Risultati non salvati nello storage. Esporta il report prima di chiudere.' }
      progress.hidden = true
      paint()
      dashboard()
      lock(false)
      void capacities()
    }
    buttons.append(button)
  }
  paint()
  get('cases').append(article)
}
for (const [id, test] of Object.entries(cases)) render(id, test)
dashboard()
void capacities()
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', capacities)
  navigator.serviceWorker.register('./sw.js').then(capacities).catch(error => {
    get('action').textContent = 'Service worker non disponibile. Offline non collaudabile. ' + error.message
  })
}
