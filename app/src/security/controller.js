// Phase 07 M3–M4 — «Sicurezza dei dati» (Altro) and the guided recovery shown when the book cannot be opened.
import * as data from '../app/data.js'
import * as archives from './archives.js'
import { LEGACY_EXPORT } from '../app/database.js'
import { failureView, securityView } from './view.js'

let host = { ui: null, render: null, boot: null }
const state = { legacy: null, copy: null, file: null, busy: false, removing: null }
let url = null
export function installSecurity(context) { host = context }
export function resetSecurity() { Object.assign(state, { legacy: null, copy: null, busy: false, removing: null }); release() }
function release() { if (url) URL.revokeObjectURL(url); url = null }
function offer(raw, name) { release(); url = URL.createObjectURL(new Blob([raw], { type: 'application/json' })); return { href: url, name } }
const stamp = () => data.now().date
const diagnosticName = () => `Wealth-OS-Diagnostica-NON-ripristinabile-${stamp()}.json`

// Safari on the web can remove the data of a site left unused; an app added to the Home screen is not treated that way.
function safariTab() {
  const nav = globalThis.navigator ?? {}
  const safari = /Safari\//.test(nav.userAgent ?? '') && !/(Chrome|Chromium|CriOS|FxiOS|EdgiOS|Android)/.test(nav.userAgent ?? '')
  return safari && !(nav.standalone === true || globalThis.matchMedia?.('(display-mode: standalone)').matches)
}
export async function drawSecurity() {
  const [backup, storage, safety, aside, catalog] = await Promise.all([data.backupStatus(), data.store.port.diagnostics(), archives.safetyArchives(), archives.setAside(data.store.database), data.store.engine.catalog()])
  const retained = catalog.books.filter(book => book.status === 'retained').map(book => ({ id: book.id, events: book.meta?.events ?? null, lastDate: book.meta?.lastDate ?? null }))
  return securityView({ backup, storage, safety, aside, retained, safari: safariTab(), protectedBook: data.protectedBook(), legacy: LEGACY_EXPORT !== null, state })
}

async function working(action) {
  if (state.busy) return
  state.busy = true
  await host.render()
  try { await action() } finally { state.busy = false }
}

export const securityActions = {
  security: () => { resetSecurity(); host.ui.tab = 'security' },
  // D22: a copy for an earlier release, or the list of what it would lose. Never a partial file.
  'security-legacy': (s, el) => working(async () => {
    const release_ = el.dataset.id
    try {
      const raw = await LEGACY_EXPORT.exportForRelease(await data.store.engine.exportArchive(), release_)
      state.legacy = { release: release_, link: offer(raw, `Wealth-OS-Copia-per-${release_}-${stamp()}.json`) }
    } catch (error) {
      if (!['LEGACY_EXPORT_LOSSY', 'BACKUP_NOT_RECOVERABLE'].includes(error.code)) throw error
      state.legacy = { release: release_, refused: error.code, differences: error.differences ?? [error.reason] }
    }
  }),
  // The last resort (D148): the same preview and confirmation as any restore, in «Backup e ripristino».
  'security-restore': async (s, el) => {
    const row = await archives.safetyArchive(el.dataset.id)
    data.preload({ raw: row.raw, label: 'Archivio di sicurezza del ' + new Date(row.at).toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' }) })
    host.ui.tab = 'backup'
  },
  'security-download': async (s, el) => {
    const row = await archives.safetyArchive(el.dataset.id)
    state.copy = { id: row.id, kind: row.kind, link: offer(row.raw, row.kind === 'backup' ? `Wealth-OS-Archivio-di-sicurezza-${row.at.slice(0, 10)}.json` : diagnosticName()) }
  },
  'security-remove': (s, el) => { state.removing = el.dataset.id },
  'security-keep': () => { state.removing = null },
  'security-remove-confirm': async (s, el) => { await archives.removeSafetyArchive(el.dataset.id); state.removing = null; state.copy = null },
  // D148: the book a restore has replaced stays on the device and can be exported like the active one.
  'security-retained': (s, el) => working(async () => {
    const copy = await data.store.engine.prepareBackup(el.dataset.id)
    state.copy = { id: el.dataset.id, kind: copy.kind, link: offer(copy.raw, copy.kind === 'backup' ? `Wealth-OS-Libro-conservato-${stamp()}.json` : diagnosticName()) }
  }),
  'security-aside': (s, el) => working(async () => {
    const copy = await archives.copyOf(el.dataset.id)
    state.copy = copy ? { id: el.dataset.id, kind: copy.kind, link: offer(copy.raw, copy.kind === 'backup' ? `Wealth-OS-Archivio-precedente-${stamp()}.json` : diagnosticName()) } : { id: el.dataset.id, kind: 'empty' }
  }),

  // ---------- Guided recovery (the book could not be opened; nothing has been written) ----------
  'recovery-retry': async s => { if (s.busy) return; s.busy = true; await host.boot() },
  'recovery-promote': async s => {
    if (s.busy) return
    s.busy = true; await host.render()
    try { await data.promoteBook() } catch (error) { s.busy = false; s.message = message(error); return }
    await host.boot()
  },
  'recovery-dump': async s => {
    s.message = null
    const copy = await archives.copyOf(data.store.database, s.code)
    s.dump = copy ? offer(copy.raw, diagnosticName()) : null
    if (!copy) s.message = 'Su questo dispositivo non c’è un archivio da esportare.'
  },
  'recovery-safety': async (s, el) => { await preview(s, async () => (await archives.safetyArchive(el.dataset.id)).raw) },
  'recovery-preview': async s => {
    const file = document.querySelector('[data-field=recovery-file]')?.files?.[0] ?? state.file
    const passphrase = document.querySelector('[data-field=recovery-passphrase]')?.value ?? ''
    if (!file) { s.message = 'Seleziona una copia.'; return }
    state.file = file
    await preview(s, () => data.openCopy(file, passphrase))
  },
  'recovery-cancel': s => { s.preview = null; state.file = null },
  // Into a NEW database: the one that does not open is neither read again nor modified.
  'recovery-confirm': async s => {
    if (s.busy) return
    s.busy = true; await host.render()
    try { await data.recoverInto(s.preview.raw) } catch (error) { s.busy = false; s.message = message(error); return }
    state.file = null
    await host.boot()
  }
}
const message = error => host.messages[error.code] ?? 'Operazione non riuscita (' + (error.code ?? 'STORAGE_ERROR') + '). Nulla è stato modificato.'
async function preview(s, read) {
  s.message = null; s.preview = null
  try { const raw = await read(); s.preview = { raw, ...await data.previewCopy(raw) }; s.passphrase = false } catch (error) {
    if (error.code === 'PASSPHRASE_REQUIRED') s.passphrase = true
    s.message = message(error)
  }
}
// Causes where the book is sound and only this version is too old: a restore would leave its later operations behind.
// Codes whose sentence describes the archive; the others speak of an operation being recorded, not of an opening.
const OPENING = new Set(['INCOMPATIBLE_DATABASE', 'INCOMPATIBLE_DATASET', 'PROMOTION_REQUIRED', 'INTEGRITY_ERROR', 'UPGRADE_BLOCKED', 'CONNECTION_CLOSED'])
const NEWER = ['INCOMPATIBLE_DATABASE', 'INCOMPATIBLE_DATASET', 'BOOK_FROM_NEWER_RELEASE']
export async function failureSheet(error) {
  const code = typeof error?.code === 'string' ? error.code : 'STORAGE_ERROR'
  return { kind: 'failure', code, newer: NEWER.includes(code), promotion: code === 'PROMOTION_REQUIRED', text: OPENING.has(code) ? host.messages[code] : code === 'BOOK_FROM_NEWER_RELEASE' ? 'Questo libro usa funzioni che questa versione non conosce.' : code === 'SAFETY_ARCHIVE_FAILED' ? 'Il contenuto del libro non supera la verifica: l’archivio non è stato aggiornato e resta com’era.' : null, preview: null, message: null, passphrase: false, dump: null, busy: false,
    safety: NEWER.includes(code) || code === 'PROMOTION_REQUIRED' ? [] : (await archives.safetyArchives().catch(() => [])).filter(row => row.kind === 'backup') }
}
export const drawFailure = s => failureView(s)
