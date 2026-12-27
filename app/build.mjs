// Builds the prototype: node app/build.mjs [outDir]
// Output: index.html (CSS and JS inlined) + assets/ (original Manrope font and Signature texture, copied byte for byte).
// esbuild is a build-time tool only (npm i --no-save esbuild); nothing is added to the app's runtime.
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scaled } from './src/ui/scale.js'
import { withPolicy } from './csp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const out = process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? join(here, 'dist')
// --qa: QA variant (synthetic demo book on first opening). The normal build starts from an empty book.
const qa = process.argv.includes('--qa')
const phase06 = process.argv.includes('--phase06')
if (phase06 && !qa) throw new Error('--phase06 requires --qa')
const phase05 = phase06 || process.argv.includes('--phase05') // Phase 05 wealth (D120: QA only, own database; implies Phase 03 and 04)
const phase04 = phase05 || process.argv.includes('--phase04') // Phase 04 planning (D89: QA only, own database; implies the Phase 03 features)
const phase03 = phase04 || process.argv.includes('--phase03') // Phase 03 features (D64: QA only, own database and origin)
const options = { bundle: true, format: 'esm', minify: true,
  target: ['safari16'], write: false, legalComments: 'none', define: { __QA_BUILD__: String(qa), __PHASE03__: String(phase03), __PHASE04__: String(phase04), __PHASE05__: String(phase05), __PHASE06__: String(phase06) },
  loader: { '.css': 'text' } } // qa.css of Conti e Carte goes into its Shadow DOM as text
// Phase 07 M5: the book worker, a file of this origin (CSP worker-src 'self'). Its name is its content: a page never
// starts the worker of another build. The QA packages of the closed phases keep working on the page alone.
const worker = !qa || phase06 ? (await build({ ...options, entryPoints: [join(here, 'src/worker/book-worker.js')] })).outputFiles[0].contents : null
const workerName = worker ? `wealth-worker-${createHash('sha256').update(worker).digest('hex').slice(0, 16)}.js` : ''
const result = await build({ ...options, entryPoints: [join(here, 'src/main.js')], define: { ...options.define, __WORKER__: JSON.stringify(workerName) } })
const code = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const css = scaled(['tokens.css', 'components.css'].map(file => readFileSync(join(here, 'src/ui', file), 'utf8')).join('\n'))
const plain = readFileSync(join(here, 'template.html'), 'utf8').replace('/*CSS*/', () => css).replace('/*BUNDLE*/', () => code)
// The QA packages of the closed phases (Foundation, 03, 04, 05) stay as they were accepted: no policy added to them.
const page = !qa || phase06 ? withPolicy(plain) : plain
mkdirSync(join(out, 'assets'), { recursive: true })
writeFileSync(join(out, 'index.html'), page)
for (const name of readdirSync(join(out, 'assets'))) if (/^wealth-worker-[0-9a-f]{16}\.js$/.test(name)) rmSync(join(out, 'assets', name))
if (worker) writeFileSync(join(out, 'assets', workerName), worker)
copyFileSync(join(root, 'engine/accounts/qa/fonts/Manrope-Variable.woff2'), join(out, 'assets/Manrope-Variable.woff2'))
copyFileSync(join(root, 'engine/accounts/qa/fonts/OFL.txt'), join(out, 'assets/Manrope-OFL.txt'))
copyFileSync(join(root, 'assets/signature/textures/signature-gold-wave.webp'), join(out, 'assets/signature-gold-wave.webp'))
// Conti e Carte (qa.css) reads its textures from ./assets/signature/textures/, as in Phase 02.
mkdirSync(join(out, 'assets/signature/textures'), { recursive: true })
for (const name of ['signature-gold-wave.webp', 'signature-titanium-blue.webp', 'signature-champagne-bronze.webp'])
  copyFileSync(join(root, 'assets/signature/textures', name), join(out, 'assets/signature/textures', name))
console.log(`${out}/index.html — ${(page.length / 1024).toFixed(0)} KB${qa ? ' (QA)' : ''}`)
