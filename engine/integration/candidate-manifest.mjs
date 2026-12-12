// Modules of the integrated candidate (Foundation Consolidation 001) and their SHA-256. candidate.test.js fails when a
// module is missing or differs from the pinned content: a green run always names the exact modules it exercised.
// Regenerate after an intended change: node engine/integration/candidate-manifest.mjs --write
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const MODULES = Object.freeze({
  '#9 Ledger Archive': 'engine/compat/ledger-archive.js',
  '#10 Card matching and liquidity': 'engine/experimental/card-matching.js',
  '#11 Smart Reconciliation': 'engine/experimental/reconciliation2.js',
  '#6 Quick Entry': 'engine/experimental/quick-entry.js',
  '#6 Metric quality': 'engine/experimental/metric-quality.js',
  '#6 Signature application layer': 'prototypes/experience/src/app/data.js',
  '#6 Signature seed': 'prototypes/experience/src/seed.js'
})
const root = fileURLToPath(new URL('../../', import.meta.url))
export const hashOf = path => createHash('sha256').update(readFileSync(root + path)).digest('hex')
const pinned = new URL('./candidate-manifest.json', import.meta.url)
export const readPinned = () => JSON.parse(readFileSync(pinned, 'utf8'))
if (process.argv.includes('--write')) {
  writeFileSync(pinned, JSON.stringify(Object.fromEntries(Object.values(MODULES).map(path => [path, hashOf(path)])), null, 2) + '\n')
  console.log('candidate-manifest.json updated')
}
