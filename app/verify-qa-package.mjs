// Checks that a QA package corresponds exactly to its sources:
//   node app/verify-qa-package.mjs Wealth-OS-Experience-QA-<commit>.zip
// 1. the ZIP matches its .sha256; 2. every file matches BUILD.json; 3. BUILD.json names a clean commit;
// 4. the package rebuilt from that commit (in a temporary worktree) has byte-identical files and, the archive being
//    reproducible, the same ZIP checksum.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const zip = resolve(process.argv[2] ?? '')
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const unpack = file => { const dir = mkdtempSync(join(tmpdir(), 'verify-')); execFileSync('unzip', ['-q', file, '-d', dir]); return dir }
const files = dir => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
  .map(f => join(f.parentPath ?? f.path, f.name).slice(dir.length + 1)).sort()

const expected = readFileSync(zip + '.sha256', 'utf8').split(/\s+/)[0]
assert.equal(sha(zip), expected, 'ZIP checksum')
const got = unpack(zip)
const build = JSON.parse(readFileSync(join(got, 'BUILD.json'), 'utf8'))
assert.equal(build.clean, true, 'built from a clean tree')
assert.deepEqual(files(got).filter(f => f !== 'BUILD.json'), Object.keys(build.files).sort(), 'file list')
for (const [name, hash] of Object.entries(build.files)) assert.equal(sha(join(got, name)), hash, name)

const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: fileURLToPath(new URL('.', import.meta.url)) }).toString().trim()
const tree = mkdtempSync(join(tmpdir(), 'verify-tree-'))
execFileSync('git', ['worktree', 'add', '--detach', '-q', tree, build.commit], { cwd: repo })
try {
  if (existsSync(join(repo, 'node_modules'))) symlinkSync(join(repo, 'node_modules'), join(tree, 'node_modules'))
  const again = join(mkdtempSync(join(tmpdir(), 'verify-out-')), 'again.zip')
  execFileSync(process.execPath, [join(tree, 'app/qa-package.mjs'), again, '--release', ...(build.m7 ? ['--m7'] : []), ...(build.phase06 ? ['--phase06'] : build.phase05 ? ['--phase05'] : build.phase04 ? ['--phase04'] : build.phase03 ? ['--phase03'] : [])], { cwd: tree, stdio: 'ignore' })
  const rebuilt = unpack(again)
  assert.deepEqual(files(rebuilt), files(got), 'same files when rebuilt from the commit')
  for (const name of files(got)) assert.equal(sha(join(rebuilt, name)), sha(join(got, name)), 'rebuilt ' + name)
  assert.equal(sha(again), expected, 'the rebuilt ZIP has the same checksum')
} finally { execFileSync('git', ['worktree', 'remove', '--force', tree], { cwd: repo }) }
console.log(`OK ${zip.split('/').pop()} · sha256 ${expected} · commit ${build.commit} · ${Object.keys(build.files).length} file identici alla ricostruzione, ZIP identico (stesso checksum)`)
