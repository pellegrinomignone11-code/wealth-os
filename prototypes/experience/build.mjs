// Builds the self-contained prototype page: node prototypes/experience/build.mjs [out.html]
// esbuild is a build-time tool only (npm i --no-save esbuild); nothing is added to the app's runtime.
import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = process.argv[2] ?? join(here, 'dist/wealth-os-experience.html')
const result = await build({ entryPoints: [join(here, 'src/main.js')], bundle: true, format: 'esm', minify: true,
  target: ['safari16'], write: false, legalComments: 'none' })
const code = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const page = readFileSync(join(here, 'template.html'), 'utf8').replace('/*BUNDLE*/', () => code)
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, page)
console.log(`${out} — ${(page.length / 1024).toFixed(0)} KB`)
