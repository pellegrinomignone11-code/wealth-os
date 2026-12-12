// Workstream A measurements: node --expose-gc engine/compat/benchmark.mjs [sizes...]
// Node, single process, no storage adapter: decoding and verification costs only. Not an iPhone measurement.
import { decodeBackup, encodeBackup } from '../application/snapshot.js'
import { accountsDataset } from '../accounts/fixtures.js'
import { archiveFromCompiled, decodeArchive } from './ledger-archive.js'

const sizes = process.argv.slice(2).map(Number).filter(Boolean)
const gc = () => globalThis.gc?.()
async function measure(task) {
  gc(); const base = process.memoryUsage().heapUsed; let peak = base
  const timer = setInterval(() => { peak = Math.max(peak, process.memoryUsage().heapUsed) }, 5)
  const start = performance.now(); const result = await task(); const ms = performance.now() - start
  clearInterval(timer); peak = Math.max(peak, process.memoryUsage().heapUsed)
  return { result, ms: Math.round(ms), peakMB: Math.round((peak - base) / 1048576) }
}
for (const events of sizes.length ? sizes : [1000, 10000, 50000]) {
  const legacy = await encodeBackup(accountsDataset(events))
  const decodeLegacy = await measure(() => decodeBackup(legacy))
  const { snapshot, compiled } = decodeLegacy.result
  const build = await measure(() => archiveFromCompiled(snapshot, compiled))
  const archive = build.result
  const decodeNew = await measure(() => decodeArchive(archive))
  console.log(JSON.stringify({ events, legacyMB: +(legacy.length / 1048576).toFixed(1), archiveMB: +(archive.length / 1048576).toFixed(1),
    legacyDecodeMs: decodeLegacy.ms, legacyDecodePeakMB: decodeLegacy.peakMB, archiveBuildMs: build.ms,
    archiveDecodeMs: decodeNew.ms, archiveDecodePeakMB: decodeNew.peakMB }))
}
