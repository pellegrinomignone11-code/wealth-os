import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const sw = readFileSync(join(root, 'sw.js'), 'utf8')

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    if (name === '.gitkeep') continue
    const abs = join(dir, name)
    if (statSync(abs).isDirectory()) out.push(...walk(abs))
    else out.push('./' + relative(root, abs).split('\\').join('/'))
  }
  return out
}

test('la precache è una sola generazione e coincide coi file pubblicati', () => {
  assert.match(sw, /const CACHE = 'wealth-os-v4\.1\.0'/)
  const match = sw.match(/const ASSETS = (\[[\s\S]*?\])/)
  assert.ok(match, 'ASSETS')
  const assets = JSON.parse(match[1])
  assert.equal(new Set(assets).size, assets.length)
  assert.equal(assets.includes('./sw.js'), false)
  assert.equal(assets.includes('./'), true)
  const shipped = [
    ...walk(join(root, 'css')),
    ...walk(join(root, 'js')),
    './icon.png',
    './index.html',
    './manifest.json',
    './manifest.webmanifest'
  ].sort()
  assert.deepEqual(assets.filter(item => item !== './').sort(), shipped)
  const install = sw.slice(sw.indexOf("addEventListener('install'"), sw.indexOf("addEventListener('activate'"))
  assert.ok(install.includes('addAll'))
  assert.ok(install.indexOf('skipWaiting') > install.indexOf('addAll'))
  assert.match(sw, /wealth-os-\|wealth-v/)
  assert.match(sw, /4000/)
  assert.match(sw, /pathname\.endsWith\('\/sw\.js'\)/)
})

test('ogni import statico è nella precache', () => {
  const match = sw.match(/const ASSETS = (\[[\s\S]*?\])/)
  const assets = new Set(JSON.parse(match[1]))
  const missing = []
  for (const file of walk(join(root, 'js'))) {
    const text = readFileSync(join(root, file.slice(2)), 'utf8')
    for (const spec of text.matchAll(/from '(\.[^']+)'/g)) {
      const resolved = new URL(spec[1], 'http://local/' + file.slice(2)).pathname
      const listed = '.' + resolved
      if (!assets.has(listed)) missing.push(`${file} -> ${listed}`)
    }
  }
  assert.deepEqual(missing, [])
})
