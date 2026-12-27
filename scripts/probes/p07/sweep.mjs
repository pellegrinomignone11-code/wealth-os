// Survey + archive round trip over every engine a test process created (see sweep-register.mjs). Test tooling only.
import { STORE_NAMES } from '../../../engine/persistence/schema.js'
import { ACCOUNT_STORE_NAMES } from '../../../engine/accounts/schema.js'
import '../../../engine/compat/rules-p06.js'

const strip = rows => rows.map(({ bookId, ...row }) => row)
export async function sweep(entries) {
  const out = []
  let archive2 = null
  try { archive2 = await import('../../../engine/compat/archive2.js') } catch { /* survey only */ }
  for (const [n, { engine, port, options }] of entries.entries()) {
    const line = { n }
    try {
      const context = await engine.context()
      if (!context.activeBookId || context.purge) continue
      const extra = options.accountsEnabled ? [...ACCOUNT_STORE_NAMES, ...(options.phase03?.storeNames ?? [])] : []
      const rows = await port.transaction([...STORE_NAMES, ...extra], 'readonly', async tx => {
        const o = { book: await tx.get('books', context.activeBookId) }
        for (const s of ['journal', 'claims', ...extra]) o[s] = strip(await tx.list(s, [context.activeBookId]))
        return o
      })
      line.dataset = rows.book.datasetVersion ?? 1
      line.capabilities = rows.book.capabilities ?? []
      line.metaKeys = Object.keys(rows.book.meta).sort()
      line.claimTypes = [...new Set(rows.claims.map(c => c.type))].sort()
      line.kinds = [...new Set(rows.journal.map(e => e.kind))].sort()
      line.records = [...new Set((rows.records ?? []).map(r => r.id.replace(/:.*$/, '')))].sort()
      line.events = rows.journal.length
      let replay = 'ok'
      try { const envelope = await engine.exportBackup(); if (process.env.P07_SWEEP_KEEP) line.envelope = envelope } catch (error) { replay = error.code ?? error.message; if (error.stores) line.replayStores = error.stores }
      line.replay = replay
      if (archive2 && typeof engine.exportArchive === 'function') {
        let raw
        try { const copy = await engine.prepareBackup(); raw = copy.raw; line.archive = copy.kind === 'backup' ? 'ok' : 'diagnostic'; line.reason = copy.reason } catch (error) {
          line.archive = error.code ?? error.message; line.detail = error.message
        }
        if (raw) {
          try {
            await archive2.decodeArchive2(raw, undefined, options.phase03 ?? null)
            line.restore = 'ok'
          } catch (error) { line.restore = error.code ?? error.message; line.detail = error.message }
          if (process.env.P07_SWEEP_KEEP) line.raw = raw
        }
      }
    } catch (error) { line.error = error.code ?? error.message }
    out.push(line)
  }
  return out
}
