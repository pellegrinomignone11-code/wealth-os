// The structural probe and Codex's probes adapted to the Structural Hardening contract, run on this checkout (CI).
// Each must end with every scenario PASS. The before evidence (baseline 27be097) is in docs/v5/evidence/sh-probe-*.log.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))
// FC: retests of Codex's Final Independent Structural probes (scripts/probes/fc; before evidence in docs/v5/evidence/fc).
for (const probe of ['sh-probe.mjs', 'adapted/fd-probe-retest.mjs', 'adapted/fg-probes.mjs', 'fc/commands-fc-retest.mjs', 'fc/independent-fc-retest.mjs', 'fc/final-targeted-retest.mjs', 'p04/integrity-retest.mjs']) {
  test('probe ' + probe, () => {
    const out = execFileSync(process.execPath, [fileURLToPath(new URL(probe, import.meta.url)), root], { encoding: 'utf8' })
    assert.doesNotMatch(out, /^(FAIL|KO)\b/m, out)
  })
}
