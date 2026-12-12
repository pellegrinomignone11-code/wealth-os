// Builds the prototype: node app/build.mjs [outDir]
// Output: index.html (CSS and JS inlined) + assets/ (original Manrope font and Signature texture, copied byte for byte).
// esbuild is a build-time tool only (npm i --no-save esbuild); nothing is added to the app's runtime.
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const out = process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? join(here, 'dist')
// --qa: QA variant (synthetic demo book on first opening). The normal build starts from an empty book.
const qa = process.argv.includes('--qa')
const result = await build({ entryPoints: [join(here, 'src/main.js')], bundle: true, format: 'esm', minify: true,
  target: ['safari16'], write: false, legalComments: 'none', define: { __QA_BUILD__: String(qa) } })
const code = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const css = ['tokens.css', 'components.css'].map(file => readFileSync(join(here, 'src/ui', file), 'utf8')).join('\n')
const page = readFileSync(join(here, 'template.html'), 'utf8').replace('/*CSS*/', () => css).replace('/*BUNDLE*/', () => code)
mkdirSync(join(out, 'assets'), { recursive: true })
writeFileSync(join(out, 'index.html'), page)
copyFileSync(join(root, 'engine/accounts/qa/fonts/Manrope-Variable.woff2'), join(out, 'assets/Manrope-Variable.woff2'))
copyFileSync(join(root, 'engine/accounts/qa/fonts/OFL.txt'), join(out, 'assets/Manrope-OFL.txt'))
copyFileSync(join(root, 'assets/signature/textures/signature-gold-wave.webp'), join(out, 'assets/signature-gold-wave.webp'))
console.log(`${out}/index.html — ${(page.length / 1024).toFixed(0)} KB${qa ? ' (QA)' : ''}`)
