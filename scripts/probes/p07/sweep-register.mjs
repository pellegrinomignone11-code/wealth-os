import { register } from 'node:module'
import { appendFileSync } from 'node:fs'
register(new URL('./sweep-hook.mjs', import.meta.url))
let done = false
process.on('beforeExit', async () => {
  if (done) return
  done = true
  const { sweep } = await import('./sweep.mjs')
  const lines = await sweep(globalThis.__P07_ENGINES ?? [])
  appendFileSync(process.env.P07_SWEEP_OUT ?? '/tmp/p07-sweep.jsonl', lines.map(l => JSON.stringify({ file: process.argv.at(-1), ...l }) + '\n').join(''))
})
