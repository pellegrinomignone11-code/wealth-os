import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const root = new URL('../', import.meta.url)
const read = file => readFile(new URL(file, root))
const hash = data => createHash('sha256').update(data).digest('hex')

async function walk(dir) {
  const entries = await readdir(new URL(dir + '/', root), { withFileTypes: true })
  const paths = await Promise.all(entries.map(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return walk(path)
    return entry.name === '.gitkeep' ? [] : [path]
  }))
  return paths.flat()
}

const assets = ['index.html', 'manifest.json', 'manifest.webmanifest', 'icon.png', ...await walk('js'), ...await walk('css')].sort()
const fingerprints = Object.fromEntries(await Promise.all(assets.map(async path => ['./' + path, hash(await read(path))])))
fingerprints['./'] = fingerprints['./index.html']
const worker = (await read('sw.js')).toString()
const template = worker.replace(/\/\* BEGIN RELEASE \*\/[\s\S]*?\/\* END RELEASE \*\//, '/* BEGIN RELEASE */\n/* END RELEASE */')
if (template === worker && !worker.includes('/* BEGIN RELEASE */\n/* END RELEASE */')) throw new Error('Marcatori release mancanti')
const { version } = JSON.parse(await read('package.json'))
const revision = version + '-' + hash(JSON.stringify(fingerprints) + template).slice(0, 20)
const block = '/* BEGIN RELEASE */\nconst RELEASE = ' + JSON.stringify(revision) +
  '\nconst ASSETS = ' + JSON.stringify(fingerprints, null, 2) + '\n/* END RELEASE */'
const next = template.replace('/* BEGIN RELEASE */\n/* END RELEASE */', block)

if (process.argv.includes('--check')) {
  if (next !== worker) throw new Error('Precache obsoleta. Esegui npm run release:assets.')
} else {
  await writeFile(new URL('sw.js', root), next)
}
