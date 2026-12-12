// Runs one CI suite with node:test, without retries, and records PASS / FAIL / SKIP in the job summary.
// Codex review of 20711b8: the outcome is also written as JSON (WEALTH_CI_RESULTS, default ci-results/), uploaded by the
// job and read by summary.mjs, so that a job that succeeded with a skipped suite is never reported as PASS.
// Usage: node scripts/ci/run-suite.mjs "<suite name>" [--serial] [--if-present] <test files…>
//   --if-present  missing files are not applicable on this branch: the suite is SKIP when none exists.
//   --serial      one test file at a time (browser suites share CPU and loopback ports).
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [name, ...rest] = process.argv.slice(2)
const flags = new Set(rest.filter(arg => arg.startsWith('--')))
const requested = rest.filter(arg => !arg.startsWith('--'))
if (!name || !requested.length) throw new Error('usage: run-suite.mjs "<name>" [--serial] [--if-present] <files…>')

const missing = requested.filter(file => !existsSync(file))
if (missing.length && !flags.has('--if-present')) {
  report('FAIL', { pass: 0, fail: 0, skipped: 0 }, 'file mancanti: ' + missing.join(', '))
  process.exit(1)
}
const files = requested.filter(file => existsSync(file))
if (!files.length) {
  report('SKIP', { pass: 0, fail: 0, skipped: 0 }, 'non applicabile su questo commit: ' + requested.join(', '))
  process.exit(0)
}

const tap = join(mkdtempSync(join(tmpdir(), 'wealth-ci-')), 'suite.tap')
const args = ['--test', '--test-reporter=spec', '--test-reporter-destination=stdout',
  '--test-reporter=tap', '--test-reporter-destination=' + tap]
if (flags.has('--serial')) args.push('--test-concurrency=1')
const run = spawnSync(process.execPath, [...args, ...files], { stdio: 'inherit' })

const text = existsSync(tap) ? readFileSync(tap, 'utf8') : ''
const count = key => Number(text.match(new RegExp('^# ' + key + ' (\\d+)$', 'm'))?.[1] ?? 0)
const totals = { pass: count('pass'), fail: count('fail') + count('cancelled'), skipped: count('skipped') + count('todo') }
const status = run.status === 0 && totals.fail === 0 && totals.pass > 0 ? 'PASS' : 'FAIL'
const skippedNames = [...text.matchAll(/^\s*ok \d+ - (.+?) # SKIP(.*)$/gm)].map(([, test, why]) => test + (why ? ' —' + why : ''))
report(status, totals, skippedNames.length ? 'SKIP: ' + skippedNames.join('; ') : '')
process.exit(status === 'PASS' ? 0 : 1)

function report(status, { pass, fail, skipped }, note) {
  const line = `| ${name} | **${status}** | ${pass} | ${fail} | ${skipped} | ${process.version} | ${note.replaceAll('|', '/')} |`
  console.log('\n' + line)
  const dir = process.env.WEALTH_CI_RESULTS ?? 'ci-results'
  mkdirSync(dir, { recursive: true })
  const slug = name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  writeFileSync(join(dir, `${slug}-node${process.versions.node.split('.')[0]}.json`), JSON.stringify({
    suite: name, status, pass, fail, skipped, node: process.version, note, job: process.env.GITHUB_JOB ?? null }, null, 2))
  if (!process.env.GITHUB_STEP_SUMMARY) return
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    '| Suite | Esito | PASS | FAIL | SKIP | Node | Note |\n|---|---|---:|---:|---:|---|---|\n' + line + '\n')
}
