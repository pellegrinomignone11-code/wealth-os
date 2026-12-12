// Repository security checks for CI. Deterministic, no network, no dependencies.
// 1. No runtime or development dependency declared without authorization (package.json).
// 2. Runtime code: no eval / new Function / document.write, no remote URL.
// 3. Tracked text files: no secret material, no valid-checksum PAN or IBAN (synthetic fixtures use invalid ones).
// 4. Workflows run with read-only contents permission.
// Exceptions live in scripts/ci/security-allowlist.json, one entry per file and rule, with a reason.
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)
const allow = existsSync('scripts/ci/security-allowlist.json') ? JSON.parse(readFileSync('scripts/ci/security-allowlist.json', 'utf8')) : []
const findings = []
const flag = (rule, file, detail) => {
  if (!allow.some(entry => entry.rule === rule && entry.file === file)) findings.push({ rule, file, detail })
}

// 1. Dependencies
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
for (const key of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies']) {
  if (pkg[key] && Object.keys(pkg[key]).length) flag('dependency', 'package.json', key + ': ' + Object.keys(pkg[key]).join(', '))
}
for (const lock of ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml']) if (files.includes(lock)) flag('dependency', lock, 'lockfile tracciato')
if (files.some(file => file.startsWith('node_modules/'))) flag('dependency', 'node_modules/', 'dipendenze tracciate')

// 2. Runtime code: shipped to a browser or executed on financial data.
const runtime = file => /\.(m?js|html)$/.test(file) && !/(^|\/)(tests?|qa)\//.test(file) && !/\.test\.m?js$/.test(file) &&
  !/^(scripts|prototypes)\//.test(file) && !/\/(frozen|corpus)\//.test(file) && !/(benchmark|stress|server|fixtures)\.m?js$/.test(file)
const remote = /\bhttps?:\/\/(?!www\.w3\.org\/|localhost[/:'"]|127\.0\.0\.1[/:'"])[^\s'"`)<]+/g
for (const file of files.filter(runtime)) {
  const text = readFileSync(file, 'utf8')
  if (/\beval\s*\(|\bnew\s+Function\s*\(|document\.write\s*\(/.test(text)) flag('dynamic-code', file, 'eval / new Function / document.write')
  for (const [url] of text.matchAll(remote)) flag('remote-url', file, url)
}

// 3. Secrets and real-looking identifiers in every tracked text file.
const binary = /\.(png|jpe?g|webp|woff2?|ico|zip|pdf)$/i
const luhn = digits => {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2) d = d * 2 > 9 ? d * 2 - 9 : d * 2
    sum += d
  }
  return sum % 10 === 0
}
const ibanValid = iban => {
  const moved = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55))
  let rest = 0
  for (const c of moved) rest = (rest * 10 + Number(c)) % 97
  return rest === 1
}
const brands = /^(4\d{12}(\d{3})?(\d{3})?|5[1-5]\d{14}|2[2-7]\d{14}|3[47]\d{13}|6011\d{12})$/
for (const file of files.filter(file => !binary.test(file) && existsSync(file))) {
  const text = readFileSync(file, 'utf8')
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{36}\b|\bAKIA[0-9A-Z]{16}\b|\bsk-ant-[A-Za-z0-9-]{20,}/.test(text)) flag('secret', file, 'materiale segreto')
  for (const [raw] of text.matchAll(/(?<![\d.])\d(?:[ -]?\d){12,18}(?![\d.])/g)) {
    const digits = raw.replace(/[ -]/g, '')
    if (brands.test(digits) && luhn(digits) && !/^(\d)\1+$/.test(digits)) flag('pan', file, digits.slice(0, 4) + '…' + digits.slice(-4))
  }
  for (const [raw] of text.matchAll(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g)) {
    const iban = raw.replace(/ /g, '')
    if (iban.length >= 15 && iban.length <= 34 && ibanValid(iban)) flag('iban', file, iban.slice(0, 4) + '…' + iban.slice(-4))
  }
}

// 4. Workflow permissions
for (const file of files.filter(file => /^\.github\/workflows\/.+\.ya?ml$/.test(file))) {
  const text = readFileSync(file, 'utf8')
  if (!/^permissions:\s*\n\s+contents:\s*read\s*$/m.test(text)) flag('workflow-permissions', file, 'permissions: contents: read mancante')
  if (/\bwrite\b/.test(text.match(/^permissions:[\s\S]*?(?=^\S)/m)?.[0] ?? '')) flag('workflow-permissions', file, 'permesso di scrittura')
  if (/pull_request_target/.test(text)) flag('workflow-permissions', file, 'pull_request_target')
}

const unused = allow.filter(entry => !files.includes(entry.file))
for (const entry of unused) findings.push({ rule: 'allowlist', file: entry.file, detail: 'eccezione per un file inesistente' })

const lines = findings.map(f => `| ${f.rule} | \`${f.file}\` | ${f.detail} |`)
const summary = findings.length ? `| Regola | File | Dettaglio |\n|---|---|---|\n${lines.join('\n')}\n` : 'Nessun finding.\n'
console.log(`Controlli di sicurezza: ${findings.length ? 'FAIL' : 'PASS'} (${files.length} file tracciati, ${allow.length} eccezioni)\n` + summary)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Controlli di sicurezza: ${findings.length ? 'FAIL' : 'PASS'}\n\n${summary}\n`)
process.exit(findings.length ? 1 : 0)
