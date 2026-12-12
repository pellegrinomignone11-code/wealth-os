// Final CI summary: job results, the exact commit tested, and the gates that CI cannot run (BLOCKED).
import { appendFileSync, readFileSync } from 'node:fs'

const needs = JSON.parse(process.env.NEEDS ?? '{}')
const label = { success: 'PASS', failure: 'FAIL', cancelled: 'CANCELLED', skipped: 'SKIP' }
const jobs = Object.entries(needs).map(([job, { result }]) => `| ${job} | **${label[result] ?? result}** |`)
const blocked = JSON.parse(readFileSync('scripts/ci/blocked-gates.json', 'utf8'))
  .map(gate => `| ${gate.id} | **BLOCKED** | ${gate.gate} | ${gate.reason} | \`${gate.evidence}\` |`)
const text = `## Wealth OS · riepilogo CI\n\nCommit verificato: \`${process.env.TESTED_SHA ?? 'sconosciuto'}\`\n\n` +
  `| Job | Esito |\n|---|---|\n${jobs.join('\n')}\n\n` +
  '### Gate non eseguibili in CI\n\n| ID | Esito | Gate | Motivo | Fonte |\n|---|---|---|---|---|\n' + blocked.join('\n') + '\n'
console.log(text)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text)
process.exit(Object.values(needs).some(({ result }) => result !== 'success') ? 1 : 0)
