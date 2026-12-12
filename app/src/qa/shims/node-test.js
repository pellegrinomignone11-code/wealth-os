// Browser stand-in for node:test, used ONLY by the QA Center bundle. The existing Node suites are bundled unchanged:
// each test() call is collected into the list that the QA Center has open while it imports that suite.
export function test(name, options, fn) {
  if (typeof options === 'function') { fn = options; options = {} }
  const into = globalThis.__wealthQaCollect
  if (!into) throw new Error('QA_TEST_OUTSIDE_COLLECTION')
  into.push({ name, fn, skip: Boolean(options?.skip), timeout: options?.timeout })
}
export default test
