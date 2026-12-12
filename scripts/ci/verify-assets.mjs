// Asset integrity for CI: every fingerprint that the repository promises is recomputed here.
// - V4.2 production precache (sw.js) matches the shipped files.
// - Frozen legacy decoders (engine/compat/frozen/*/FROZEN.json) are byte-identical to their record.
// - The compatibility corpus (engine/compat/corpus/manifest.json) is unchanged.
// - Both QA packages build from the current tree (build.py binds asset bytes into each QA worker).
// Sections whose sources are absent on this commit are reported SKIP, never PASS.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const rows = []
const check = (name, applicable, run) => {
  if (!applicable) return rows.push([name, 'SKIP', 'non presente su questo commit'])
  try { rows.push([name, 'PASS', run() ?? '']) } catch (error) { rows.push([name, 'FAIL', String(error.message).split('\n')[0]]) }
}

check('Precache V4.2 (sw.js)', existsSync('scripts/release.mjs'), () => {
  execFileSync(process.execPath, ['scripts/release.mjs', '--check'], { stdio: 'pipe' })
})

const frozenRoot = 'engine/compat/frozen'
check('Decoder legacy congelati', existsSync(frozenRoot), () => {
  const releases = readdirSync(frozenRoot)
  let count = 0
  for (const release of releases) {
    const record = JSON.parse(readFileSync(join(frozenRoot, release, 'FROZEN.json'), 'utf8'))
    for (const [file, digest] of Object.entries(record.files)) {
      if (sha(join(frozenRoot, release, file)) !== digest) throw new Error(`${release}/${file}: SHA-256 diverso da FROZEN.json`)
      count++
    }
  }
  return `${releases.length} release, ${count} moduli`
})

const corpus = 'engine/compat/corpus/manifest.json'
check('Corpus di compatibilità', existsSync(corpus), () => {
  const { members } = JSON.parse(readFileSync(corpus, 'utf8'))
  for (const member of members) {
    if (sha(join('engine/compat/corpus', member.file)) !== member.sha256) throw new Error(`${member.file}: SHA-256 diverso dal manifest`)
  }
  return `${members.length} backup`
})

const build = 'engine/qa/iphone/build.py'
for (const [name, args] of [['Pacchetto QA Phase 01', ['phase01.zip']], ['Pacchetto QA Phase 02', ['phase02', '--phase02', '--test-directory']]]) {
  check(name, existsSync(build), () => {
    const dir = mkdtempSync(join(tmpdir(), 'wealth-ci-build-'))
    try {
      const target = join(dir, args[0])
      execFileSync('python3', [build, target, ...args.slice(1)], { stdio: 'pipe' })
      if (!existsSync(target)) throw new Error('pacchetto non generato')
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
}

const table = '| Verifica | Esito | Dettaglio |\n|---|---|---|\n' + rows.map(([a, b, c]) => `| ${a} | **${b}** | ${c} |`).join('\n') + '\n'
console.log(table)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### Verifica degli asset\n\n' + table + '\n')
process.exit(rows.some(([, status]) => status === 'FAIL') ? 1 : 0)
