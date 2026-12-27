// Phase 07 M1 — builds the Ledger Archive 2 corpus (engine/compat/corpus/p07/) ONCE, from books the engine test suites
// create (synthetic data only), plus the QA demo book. Members are immutable afterwards (D20): archive2.test.js checks
// their SHA-256 and expected outcome. Usage:
//   P07_SWEEP_KEEP=1 P07_SWEEP_OUT=/tmp/keep.jsonl node --import ./scripts/probes/p07/sweep-register.mjs --test $(cat scripts/probes/p07/engine-suites.txt)
//   node scripts/probes/p07/make-corpus.mjs /tmp/keep.jsonl
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PHASE06 } from '../../../engine/phase06/index.js'
import { demoBook } from './demo-book.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const target = join(root, 'engine/compat/corpus/p07')
if (existsSync(join(target, 'manifest.json'))) throw new Error('Corpus members are immutable: ' + target)
mkdirSync(target, { recursive: true })
const lines = readFileSync(process.argv[2], 'utf8').trim().split('\n').map(JSON.parse).filter(line => !line.error && line.raw)
const sha = text => createHash('sha256').update(text).digest('hex')
const members = []
const write = (name, raw, envelope, expected, source, capabilities) => {
  writeFileSync(join(target, name + '.archive.json'), raw)
  if (envelope) writeFileSync(join(target, name + '.envelope.json'), envelope)
  members.push({ name, source, capabilities, expected, archive: sha(raw), ...(envelope ? { envelope: sha(envelope) } : {}),
    bytes: raw.length, events: JSON.parse(raw).payload.events.length })
}
const tag = line => line.file.split('/').slice(-2).join('/') + '#' + line.n
// One positive member per capability (smallest book that has it), then one per dataset without capabilities.
const positives = lines.filter(line => line.restore === 'ok' && line.envelope).sort((a, b) => a.raw.length - b.raw.length)
const taken = new Set()
for (const capability of PHASE06.capabilities) {
  const line = positives.find(l => l.capabilities.includes(capability))
  if (!line || taken.has(line)) continue
  taken.add(line)
  write('cap-' + capability, line.raw, line.envelope, 'ok', tag(line), line.capabilities)
}
for (const dataset of [1, 2]) {
  const line = positives.find(l => l.dataset === dataset && !taken.has(l))
  if (line) { taken.add(line); write('dataset-' + dataset, line.raw, line.envelope, 'ok', tag(line), line.capabilities) }
}
// Negative members: the archive was produced (export is planner-free) but the restore must refuse it, as the certified path.
for (const code of ['BOOK_CONTRACT_INCOMPATIBLE', 'ARCHIVE_PARITY_MISMATCH', 'RESERVE_USE_EXCEEDS_EXPENSE']) {
  const line = lines.find(l => l.restore === code)
  if (line) write('refused-' + code.toLowerCase(), line.raw, null, code, tag(line), line.capabilities)
}
// The full QA demo book (Phase 03–06 capabilities together), built through the real engine.
const { engine } = await demoBook()
const raw = await engine.exportArchive()
write('demo-phase06', raw, await engine.exportBackup(), 'ok', 'scripts/probes/p07/demo-book.mjs', JSON.parse(raw).payload.capabilities)
const covered = new Set(members.filter(m => m.expected === 'ok').flatMap(m => m.capabilities))
const missing = PHASE06.capabilities.filter(c => !covered.has(c))
writeFileSync(join(target, 'manifest.json'), JSON.stringify({ description: 'Ledger Archive 2 corpus (Phase 07 M1). Synthetic books only. Immutable.',
  generatedFrom: 'engine test suites at claude/phase07 (see make-corpus.mjs) and the QA demo book', registry: PHASE06.capabilities, missing, members }, null, 2) + '\n')
console.log(members.length, 'members; capabilities missing:', missing)
