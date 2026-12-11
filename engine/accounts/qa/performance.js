import { accountsDataset } from '../fixtures.js'
import { openAccountsIndexedDB } from '../../persistence/indexed-db.js'
import { createEngine } from '../../application/engine.js'
import { encodeBackup } from '../../application/snapshot.js'

export async function runTrial(size, name = 'wealth-os-v5-accounts-qa', progress = () => {}) {
  const port = await openAccountsIndexedDB({ name })
  const clock = () => ({ today: '2037-01-02', timestamp: '2037-01-02T10:00:00.000Z' })
  const engine = createEngine(port, { accountsEnabled: true, clock })
  const stats = {}
  const time = async (label, action) => {
    progress(label)
    const start = performance.now()
    const result = await action()
    stats[label] = Math.round((performance.now() - start) * 100) / 100
    return result
  }
  try {
    const raw = await encodeBackup(accountsDataset(size))
    const before = (await navigator.storage.estimate()).usage
    const importBook = async (bookId, backup) => {
      const preview = await engine.previewRestore(backup)
      const staged = await engine.stageRestore({ raw: backup, bookId, expected: preview.expected, confirmation: preview.confirmation })
      await engine.activate(staged.bookId, preview.expected, staged.checksum)
    }
    await time('firstRestoreMs', () => importBook('bench-first', raw))
    stats.bytesFirstBook = (await navigator.storage.estimate()).usage - before
    await time('accountsQueryMs', () => engine.accountsView())
    await time('asOfMs', () => engine.accountsView({ through: '2035-01-01' }))
    const expected = await engine.context()
    await time('commitMs', () => engine.dispatch({ id: 'bench-single', action: 'money.record', movement: {
      type: 'expense', accountId: 'bank-0', categoryId: 'expense', date: clock().today, minor: '1' } }, expected))
    await time('reconciliationPreviewMs', () => engine.previewReconciliation({
      accountId: 'bank-0', date: '2036-12-31', minor: '0', source: 'Estratto sintetico', kind: 'statement-eod'
    }))
    const verified = await time('replayMs', () => engine.verify())
    if (verified.events !== size + 1) throw new Error('Event count mismatch')
    const backup = await time('backupMs', () => engine.exportBackup())
    stats.backupBytes = new TextEncoder().encode(backup).length
    await time('restoreWithRetainedMs', () => importBook('bench-second', backup))
    stats.bytesWithRetention = (await navigator.storage.estimate()).usage - before
    const catalog = await engine.catalog()
    if (catalog.books.length !== 2 || catalog.control.activeBookId !== 'bench-second') throw new Error('Restore incomplete')
    return stats
  } finally { port.close() }
}

export function percentiles(samples) {
  function percentile(values, point) {
    return values.sort((a, b) => a - b)[Math.ceil(values.length * point) - 1]
  }
  return Object.fromEntries([['p50', .5], ['p95', .95]].map(([label, point]) => [
    label, Object.fromEntries(Object.keys(samples[0]).map(key => [key, percentile(samples.map(row => row[key]), point)]))
  ]))
}

export async function deleteTrial(name) {
  if (!name.startsWith('wealth-os-v5-accounts-bench-')) throw new Error('Nome dei dati di prova non valido.')
  await new Promise((ok, fail) => {
    const operation = indexedDB.deleteDatabase(name)
    operation.onsuccess = ok
    operation.onerror = () => fail(operation.error)
    operation.onblocked = () => fail(new Error('Chiudi la precedente scheda di prova e riprova.'))
  })
}
