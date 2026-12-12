// Final CI summary: suite results carried from each job, job results, the exact commit tested, and the gates that CI
// cannot run (BLOCKED). Codex review of 20711b8: a job result alone is not evidence. A job that succeeded is PASS only
// if every suite it ran is PASS; skipped suites are shown as SKIP; a job that should report suites and reported none is
// UNKNOWN and fails the summary.
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const needs = JSON.parse(process.env.NEEDS ?? '{}')
const dir = process.env.WEALTH_CI_RESULTS ?? 'ci-results'
const reporting = new Set((process.env.SUITE_JOBS ?? '').split(/\s+/).filter(Boolean))
const suites = existsSync(dir) ? readdirSync(dir).filter(name => name.endsWith('.json'))
  .map(name => JSON.parse(readFileSync(join(dir, name), 'utf8'))) : []
suites.sort((a, b) => `${a.job}${a.suite}${a.node}`.localeCompare(`${b.job}${b.suite}${b.node}`))

const label = { success: 'PASS', failure: 'FAIL', cancelled: 'CANCELLED', skipped: 'SKIP' }
function jobOutcome(job, result) {
  const own = suites.filter(s => s.job === job)
  if (result !== 'success') return label[result] ?? result
  if (!reporting.has(job)) return 'PASS'
  if (!own.length) return 'UNKNOWN'
  if (own.some(s => s.status === 'FAIL')) return 'FAIL'
  if (own.every(s => s.status === 'SKIP')) return 'SKIP'
  if (own.some(s => s.status === 'SKIP')) return `PARZIALE (${own.filter(s => s.status === 'SKIP').length} SKIP)`
  return 'PASS'
}
const outcomes = Object.entries(needs).map(([job, { result }]) => [job, jobOutcome(job, result)])
const blocked = JSON.parse(readFileSync('scripts/ci/blocked-gates.json', 'utf8'))
  .map(gate => `| ${gate.id} | **BLOCKED** | ${gate.gate} | ${gate.reason} | \`${gate.evidence}\` |`)
const text = `## Wealth OS · riepilogo CI\n\nCommit verificato: \`${process.env.TESTED_SHA ?? 'sconosciuto'}\`\n\n` +
  `| Job | Esito |\n|---|---|\n${outcomes.map(([job, out]) => `| ${job} | **${out}** |`).join('\n')}\n\n` +
  '### Suite\n\n| Job | Suite | Esito | PASS | FAIL | SKIP | Node | Note |\n|---|---|---|---:|---:|---:|---|---|\n' +
  suites.map(s => `| ${s.job ?? '?'} | ${s.suite} | **${s.status}** | ${s.pass} | ${s.fail} | ${s.skipped} | ${s.node} | ${String(s.note).replaceAll('|', '/')} |`).join('\n') +
  '\n\n### Gate non eseguibili in CI\n\n| ID | Esito | Gate | Motivo | Fonte |\n|---|---|---|---|---|\n' + blocked.join('\n') + '\n'
console.log(text)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text)
// SKIP is reported, not hidden; it does not fail the run. FAIL, UNKNOWN, CANCELLED and job failures do.
process.exit(outcomes.some(([, out]) => !(out === 'PASS' || out === 'SKIP' || out.startsWith('PARZIALE'))) ? 1 : 0)
