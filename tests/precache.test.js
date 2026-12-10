import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8')

test('ogni asset distribuito corrisponde alla fingerprint della release', () => {
  const verification = spawnSync(process.execPath, ['scripts/release.mjs', '--check'], { cwd: root, encoding: 'utf8' })
  assert.equal(verification.status, 0, verification.stderr)
  const assets = JSON.parse(worker.match(/const ASSETS = (\{[\s\S]*?\})/)[1])
  assert.equal(assets['./'], assets['./index.html'])
  assert.equal(assets['./sw.js'], undefined)
  assert.ok(Object.values(assets).every(hash => /^[a-f0-9]{64}$/.test(hash)))
})

test('la precache contiene le dipendenze statiche dei moduli', () => {
  const assets = JSON.parse(worker.match(/const ASSETS = (\{[\s\S]*?\})/)[1])
  for (const name of Object.keys(assets).filter(path => path.startsWith('./js/'))) {
    const code = readFileSync(new URL('../' + name.slice(2), import.meta.url), 'utf8')
    for (const specifier of code.matchAll(/from '(\.[^']+)'/g)) {
      const resolved = new URL(specifier[1], 'https://local.test/' + name.slice(2)).pathname
      assert.ok(assets['.' + resolved], name + ' → ' + resolved)
    }
  }
})
