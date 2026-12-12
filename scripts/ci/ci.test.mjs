// Codex review of 20711b8: suite outcomes must reach the summary. A skipped suite is never PASS; a job without
// results is UNKNOWN and fails the summary.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const node = (args, env) => spawnSync(process.execPath, args, { env: { ...process.env, GITHUB_STEP_SUMMARY: '', ...env }, encoding: 'utf8' })

test('a skipped suite reaches the summary as SKIP; a job with no results is UNKNOWN and fails', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-'))
  assert.equal(node(['scripts/ci/run-suite.mjs', 'Prototipi', '--if-present', 'engine/experimental/absent.test.js'],
    { WEALTH_CI_RESULTS: dir, GITHUB_JOB: 'prototypes' }).status, 0)
  const ok = node(['scripts/ci/summary.mjs'], { WEALTH_CI_RESULTS: dir, SUITE_JOBS: 'prototypes',
    NEEDS: JSON.stringify({ prototypes: { result: 'success' } }) })
  assert.match(ok.stdout, /\| prototypes \| \*\*SKIP\*\* \|/)
  assert.doesNotMatch(ok.stdout, /\| prototypes \| \*\*PASS\*\* \|/)
  assert.equal(ok.status, 0)
  const unknown = node(['scripts/ci/summary.mjs'], { WEALTH_CI_RESULTS: dir, SUITE_JOBS: 'prototypes compat',
    NEEDS: JSON.stringify({ prototypes: { result: 'success' }, compat: { result: 'success' } }) })
  assert.match(unknown.stdout, /\| compat \| \*\*UNKNOWN\*\* \|/)
  assert.equal(unknown.status, 1)
})

test('a missing required suite file is FAIL, not SKIP', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-'))
  assert.equal(node(['scripts/ci/run-suite.mjs', 'Obbligatoria', 'engine/absent.test.js'], { WEALTH_CI_RESULTS: dir, GITHUB_JOB: 'x' }).status, 1)
})
