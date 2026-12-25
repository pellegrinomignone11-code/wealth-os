// Phase 07 M1 — test-only instrumentation (never part of the app or the engine). Loaded with
//   node --import ./scripts/probes/p07/sweep-register.mjs --test <files>
// it wraps createEngine at load time so that, when the test process ends, every engine the tests created is
// exported to Ledger Archive 2 and restored through the archive path. Results are appended to $P07_SWEEP_OUT.
export async function load(url, context, next) {
  const result = await next(url, context)
  if (!url.endsWith('/engine/application/engine.js') || url.includes('/frozen/')) return result
  const source = String(result.source)
    .replace('export function createEngine(', 'function __p07CreateEngine(') +
    `\nexport function createEngine(port, options = {}) {\n  const engine = __p07CreateEngine(port, options)\n` +
    `  ;(globalThis.__P07_ENGINES ??= []).push({ engine, port, options })\n  return engine\n}\n`
  return { ...result, source, shortCircuit: true }
}
