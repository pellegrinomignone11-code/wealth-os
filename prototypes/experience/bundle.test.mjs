// Codex review of 404640f (P2): the tracked dist/ must be exactly what this commit's sources build. A stale bundle fails.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
test('dist/ corrisponde byte per byte alla build dei sorgenti di questo commit', () => {
  const out = mkdtempSync(join(tmpdir(), 'bundle-'))
  execFileSync(process.execPath, [join(here, 'build.mjs'), out], { stdio: 'ignore' })
  const files = dir => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
    .map(f => join(f.parentPath ?? f.path, f.name).slice(dir.length + 1)).sort()
  assert.deepEqual(files(join(here, 'dist')), files(out))
  for (const name of files(out)) assert.ok(readFileSync(join(here, 'dist', name)).equals(readFileSync(join(out, name))), name + ' differs: rebuild dist/')
})
