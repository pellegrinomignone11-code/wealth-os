// Freezes the legacy backup decoder of the current release: node scripts/freeze-planner.mjs <name> [extra entry ...]
// Extra entries (Phase 07 M1): the extension a release passes to decodeBackup, e.g. engine/phase06/index.js.
// Copies, byte for byte, every module that decodeBackup() reaches into engine/compat/frozen/<name>/,
// keeping their relative paths, and records SHA-256 per file. A frozen copy is never edited afterwards:
// legacy command-log backups of that release are decoded by it, whatever the live planner becomes.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const [name, ...extra] = process.argv.slice(2)
if (!/^[a-z0-9-]{3,40}$/.test(name ?? '')) throw new Error('Usage: freeze-planner.mjs <name>')
const target = join(root, 'engine/compat/frozen', name)
if (existsSync(target)) throw new Error('Frozen decoders are immutable: ' + name)

const seen = new Set()
const queue = [join(root, 'engine/application/snapshot.js'), ...extra.map(entry => join(root, entry))]
while (queue.length) {
  const file = queue.pop()
  if (seen.has(file)) continue
  seen.add(file)
  // Static and dynamic relative imports.
  for (const [, spec] of readFileSync(file, 'utf8').matchAll(/(?:from|import\()\s*'(\.{1,2}\/[^']+)'/g)) queue.push(resolve(dirname(file), spec))
}
const files = {}
for (const file of [...seen].sort()) {
  const path = relative(root, file)
  const bytes = readFileSync(file)
  mkdirSync(dirname(join(target, path)), { recursive: true })
  writeFileSync(join(target, path), bytes)
  files[path] = createHash('sha256').update(bytes).digest('hex')
}
writeFileSync(join(target, 'FROZEN.json'), JSON.stringify({ name, entry: 'engine/application/snapshot.js', ...(extra.length ? { extensions: extra } : {}), files }, null, 2) + '\n')
console.log(`Frozen ${Object.keys(files).length} modules into ${relative(root, target)}`)
