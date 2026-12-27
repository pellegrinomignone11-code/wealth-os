// Phase 07 · retest of Codex's V1 probe with the expectations of P07-CC-01-V1. Same corpus book, same injection (only
// `minor` of one persisted occurrence claim). The original probe.mjs asserted the DEFECT (the ordinary export produces a
// file that a restore refuses); on the closure it stops at that export, with BACKUP_NOT_RECOVERABLE.
//   node scripts/probes/p07/v1-retest.mjs [root of the build to test]
// Desired behaviour is asserted: on 8f01d0d the V1-01 and V1-02 rows FAIL, on the closure they PASS.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../../../', import.meta.url)))
const build = async base => {
  const load = path => import(pathToFileURL(join(base, path)).href)
  await load('engine/compat/rules-p06.js')
  const { createEngine } = await load('engine/application/engine.js'), { memoryStore } = await load('engine/persistence/memory.js'), { PHASE06 } = await load('engine/phase06/index.js')
  return () => { const port = memoryStore({ extraStores: PHASE06.stores }); return { port, engine: createEngine(port, { accountsEnabled: true, phase03: PHASE06 }) } }
}
const later = () => {
  const tmp = mkdtempSync(join(tmpdir(), 'v1-retest-'))
  for (const dir of ['engine', 'js']) cpSync(join(root, dir), join(tmp, dir), { recursive: true })
  const file = join(tmp, 'engine/domain/ledger.js'), text = readFileSync(file, 'utf8')
  const rule = "matching(i, 'income', false) ||\n        matching(i, 'expense', true)), 'INVALID_DIVIDEND'"
  if (!text.includes(rule)) throw new Error('mutation target missing')
  writeFileSync(file, text.replace(rule, "matching(i, 'income', false)), 'INVALID_DIVIDEND'"))
  return tmp
}
const code = async f => { try { await f(); return 'OK' } catch (e) { return e.code ?? e.message } }
const restore = async ({ engine }, raw) => {
  const p = await engine.previewRestore(raw)
  const s = await engine.stageRestore({ raw, bookId: 'synthetic', expected: p.expected, confirmation: p.confirmation })
  await engine.activate('synthetic', p.expected, s.checksum)
}
let failed = 0
const report = (ok, text) => { if (!ok) failed++; console.log((ok ? 'PASS ' : 'FAIL ') + text) }
const raw = readFileSync(join(root, 'engine/compat/corpus/p07/demo-phase06.archive.json'), 'utf8')

const make = await build(root)
const source = make()
await restore(source, raw)
report(await source.engine.exportArchive() === raw, 'roundtrip esatto del libro valido')
const row = JSON.parse(raw).payload.claims.find(c => c.type === 'occurrence')
await source.port.transaction(['claims'], 'readwrite', tx => tx.put('claims', { ...row, bookId: 'synthetic', value: { ...row.value, minor: '1' } }))
let bytes = null
const exported = await code(async () => { bytes = await source.engine.exportArchive() })
const target = make()
const read = bytes === null ? 'nessun file' : await code(() => target.engine.previewRestore(bytes))
report(exported !== 'OK' || read === 'OK', `V1-01 claim divergente: esportazione ordinaria ${exported}; destinatario: ${read}`)
if (source.engine.prepareBackup) {
  const copy = await source.engine.prepareBackup()
  report(copy.kind === 'diagnostic' && copy.reason === 'ARCHIVE_PARITY_MISMATCH', `V1-01 copia di conservazione dichiarata: ${copy.kind} · ${copy.reason}`)
  report(await code(() => target.engine.previewRestore(copy.raw)) === 'ARCHIVE_PARITY_MISMATCH' && (await target.engine.catalog()).books.length === 0, 'V1-01 la copia diagnostica è rifiutata prima dello staging')
}
const future = await build(later())
const empty = future()
const outcome = await code(() => restore(empty, raw))
report(outcome === 'OK' && await empty.engine.exportArchive() === raw, `V1-02 planner modificato, dispositivo vuoto: ripristino ${outcome}`)
if (outcome === 'OK') report(await code(async () => empty.engine.clearVerification(await empty.engine.context())) === 'BOOK_VERIFICATION_REQUIRED', 'V1-02 il recupero non autorizza scritture (barriera D83 attiva)')
process.exitCode = failed ? 1 : 0
