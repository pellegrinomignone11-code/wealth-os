// Phase 07 M4 (D22, D148) — a copy an EARLIER release can read, produced only if that release (its frozen decoder)
// rebuilds exactly this book from it. Otherwise LEGACY_EXPORT_LOSSY with what would be lost, and no file.
// Input: the text of a verified Ledger Archive 2 (engine.exportArchive). Nothing is read from or written to storage.
import { canonical, sha256 } from '../application/canonical.js'
import { VERSIONS } from '../versions.js'
import * as foundation from './frozen/r245bf7e/engine/application/snapshot.js'
import * as phase06 from './frozen/r83571c1/engine/application/snapshot.js'
import { PHASE06 } from './frozen/r83571c1/engine/phase06/index.js'

export const LEGACY_RELEASES = Object.freeze({
  r83571c1: { datasets: [1, 2, 3], capabilities: PHASE06.capabilities, plans: true,
    encode: (snapshot, digest) => phase06.encodeBackup(snapshot, digest, PHASE06), decode: (raw, digest) => phase06.decodeBackup(raw, digest, PHASE06) },
  r245bf7e: { datasets: [1, 2], capabilities: [], plans: false,
    encode: (snapshot, digest) => foundation.encodeBackup(snapshot, digest), decode: (raw, digest) => foundation.decodeBackup(raw, digest) }
})
const lossy = differences => { throw Object.assign(new Error('LEGACY_EXPORT_LOSSY'), { code: 'LEGACY_EXPORT_LOSSY', differences }) }
const sorted = (rows, key) => [...rows].map(({ bookId, ...row }) => row).sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)
const byId = rows => sorted(rows, row => row.id)
const byClaim = rows => sorted(rows, row => canonical([row.type, row.key]))

export async function exportForRelease(raw, id, digest = sha256) {
  const release = LEGACY_RELEASES[id]
  const { payload } = JSON.parse(raw)
  const plans = payload.audit.some(entry => entry.plan !== undefined)
  // Known before trying: what that release has no notion of.
  const unknown = [...payload.capabilities.filter(name => !release.capabilities.includes(name)).map(name => 'capacità ' + name),
    ...(release.datasets.includes(payload.datasetVersion) ? [] : ['formato dati ' + payload.datasetVersion]),
    ...(plans && !release.plans && !payload.capabilities.includes('d36-plans') ? ['capacità d36-plans'] : [])]
  if (unknown.length) lossy([...new Set(unknown)])
  const snapshot = { datasetVersion: payload.datasetVersion, metricsVersion: VERSIONS.metrics, lineageId: payload.lineageId,
    timezone: payload.timezone, archive: payload.archive, log: payload.audit.map(({ command, clock, plan }) => ({ command, clock, ...(plan ? { plan } : {}) })),
    ...(payload.datasetVersion === 3 ? { capabilities: payload.capabilities } : {}) }
  let file, compiled
  try {
    file = await release.encode(snapshot, digest)
    compiled = (await release.decode(file, digest)).compiled
  } catch (error) { if (!error?.code) throw error; lossy(['rilettura: ' + error.code]) }
  const parts = { meta: [compiled.meta, payload.meta], movimenti: [compiled.events, payload.events], registro: [compiled.audit, payload.audit],
    conti: [byId(compiled.accounts), byId(payload.accounts)], collegamenti: [byClaim(compiled.claims), byClaim(payload.claims)],
    ...Object.fromEntries(Object.entries(payload.extras).map(([store, rows]) => [store, [byId(compiled.extras?.[store] ?? []), byId(rows)]])) }
  const differences = Object.entries(parts).filter(([, [a, b]]) => canonical(a) !== canonical(b)).map(([name]) => name)
  if (differences.length) lossy(differences)
  return file
}
