// Phase 07 M1 — Ledger Archive 2 costs: node --expose-gc scripts/bench/p07-archive-bench.mjs [sizes...] > docs/v5/evidence/p07/archive-bench.json
// Node 22, single process, no storage: export = encodeArchive2 on the rows the engine reads (kernel only), decode = kernel +
// replay parity, and the envelope decode of the certified path for comparison. The Node memory adapter is not used: its
// staging is quadratic (EB-08) and would measure the test adapter, not the archive. Synthetic accounts books.
// NOT an IndexedDB nor an iPhone measurement (M5, M7).
import { encodeBackup, decodeBackup } from '../../engine/application/snapshot.js'
import { accountsDataset } from '../../engine/accounts/fixtures.js'
import { decodeArchive2, encodeArchive2 } from '../../engine/compat/archive2.js'
import { PHASE06 } from '../../engine/phase06/index.js'
import '../../engine/compat/rules-p06.js'

const sizes = process.argv.slice(2).map(Number).filter(Boolean)
const gc = () => globalThis.gc?.()
async function measure(task) {
  gc(); const base = process.memoryUsage().heapUsed; let peak = base
  const timer = setInterval(() => { peak = Math.max(peak, process.memoryUsage().heapUsed) }, 5)
  const start = performance.now(); const result = await task(); const ms = performance.now() - start
  clearInterval(timer); peak = Math.max(peak, process.memoryUsage().heapUsed)
  return { result, ms: Math.round(ms), peakMB: Math.round((peak - base) / 1048576) }
}
const rows = []
for (const events of sizes.length ? sizes : [1000, 10000, 50000]) {
  const envelope = await encodeBackup(accountsDataset(events))
  const { snapshot, compiled } = await decodeBackup(envelope, undefined, PHASE06)
  const data = { book: { datasetVersion: snapshot.datasetVersion, lineageId: snapshot.lineageId, timezone: snapshot.timezone, meta: compiled.meta },
    audit: compiled.audit, events: compiled.events, accounts: compiled.accounts, claims: compiled.claims, extras: compiled.extras, snapshot }
  const exportArchive = await measure(() => encodeArchive2(data, { phase03: PHASE06 }))
  const exportEnvelope = await measure(() => encodeBackup(snapshot))
  const archive = exportArchive.result
  const decodeArchive = await measure(() => decodeArchive2(archive, undefined, PHASE06))
  const decodeEnvelope = await measure(() => decodeBackup(envelope, undefined, PHASE06))
  rows.push({ events, envelopeMB: +(envelope.length / 1048576).toFixed(1), archiveMB: +(archive.length / 1048576).toFixed(1),
    exportArchiveMs: exportArchive.ms, exportEnvelopeMs: exportEnvelope.ms, decodeArchiveMs: decodeArchive.ms, decodeArchivePeakMB: decodeArchive.peakMB,
    decodeEnvelopeMs: decodeEnvelope.ms, decodeEnvelopePeakMB: decodeEnvelope.peakMB })
  console.error(JSON.stringify(rows.at(-1)))
}
console.log(JSON.stringify({ node: process.version, adapter: 'memory', note: 'Node, no storage adapter; export = archive encoding of the stored rows (kernel only); not an IndexedDB or iPhone measurement', rows }, null, 2))
