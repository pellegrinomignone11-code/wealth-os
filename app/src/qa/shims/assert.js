// Browser stand-in for node:assert/strict, used ONLY by the QA Center bundle, with the strict semantics the
// existing suites rely on: equal (Object.is), deepEqual (deep strict), ok, match, throws, rejects and their negations.
class AssertionError extends Error {
  constructor(message, actual, expected) { super(message); this.name = 'AssertionError'; this.code = 'ERR_ASSERTION'; this.actual = actual; this.expected = expected }
}
const show = value => { try { return typeof value === 'bigint' ? value + 'n' : JSON.stringify(value, (k, v) => typeof v === 'bigint' ? v + 'n' : v) } catch { return String(value) } }
function same(a, b, seen = new Map()) {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false
  if (seen.get(a) === b) return true
  seen.set(a, b)
  if (a instanceof Date) return Object.is(a.getTime(), b.getTime())
  if (a instanceof RegExp) return String(a) === String(b)
  if (ArrayBuffer.isView(a)) return a.length === b.length && a.every((value, i) => Object.is(value, b[i]))
  if (a instanceof Map) return a.size === b.size && [...a].every(([key, value]) => b.has(key) && same(value, b.get(key), seen))
  if (a instanceof Set) return a.size === b.size && [...a].every(value => b.has(value))
  if (a instanceof Error && (a.message !== b.message || a.name !== b.name)) return false
  const keys = Reflect.ownKeys(a).filter(key => Object.prototype.propertyIsEnumerable.call(a, key))
  const other = Reflect.ownKeys(b).filter(key => Object.prototype.propertyIsEnumerable.call(b, key))
  return keys.length === other.length && keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && same(a[key], b[key], seen))
}
const fail = (message, actual, expected, fallback) => { throw new AssertionError(message ?? fallback, actual, expected) }
function matches(error, expected, message) {
  if (expected === undefined) return
  if (typeof expected === 'function') {
    if (expected.prototype !== undefined && error instanceof expected) return
    if (expected.prototype === undefined || expected === Error || Error.isPrototypeOf(expected)) {
      if (expected.prototype !== undefined) fail(message, error, expected, `Expected ${expected.name}, got ${show(error?.code ?? error?.message)}`)
    }
    if (expected(error) === true) return
    fail(message, error, expected, 'The validation function rejected ' + show(error?.code ?? error?.message))
  }
  if (expected instanceof RegExp) { if (expected.test(String(error?.message ?? error))) return; fail(message, error, expected, 'Error does not match ' + expected) }
  for (const [key, value] of Object.entries(expected)) {
    const actual = error?.[key]
    const ok = value instanceof RegExp && typeof actual === 'string' ? value.test(actual) : same(actual, value)
    if (!ok) fail(message, actual, value, `Error.${key}: expected ${show(value)}, got ${show(actual)}`)
  }
}
const assert = {
  AssertionError,
  ok: (value, message) => { if (!value) fail(message, value, true, 'Expected a truthy value, got ' + show(value)) },
  equal: (actual, expected, message) => { if (!Object.is(actual, expected)) fail(message, actual, expected, `Expected ${show(expected)}, got ${show(actual)}`) },
  notEqual: (actual, expected, message) => { if (Object.is(actual, expected)) fail(message, actual, expected, 'Expected a different value than ' + show(expected)) },
  deepEqual: (actual, expected, message) => { if (!same(actual, expected)) fail(message, actual, expected, `Expected ${show(expected)}, got ${show(actual)}`) },
  notDeepEqual: (actual, expected, message) => { if (same(actual, expected)) fail(message, actual, expected, 'Expected values to differ') },
  match: (string, regexp, message) => { if (!regexp.test(string)) fail(message, string, regexp, `${show(string)} does not match ${regexp}`) },
  doesNotMatch: (string, regexp, message) => { if (regexp.test(string)) fail(message, string, regexp, `${show(string)} matches ${regexp}`) },
  throws(fn, expected, message) {
    try { fn() } catch (error) { matches(error, expected, message); return }
    fail(message, undefined, expected, 'Missing expected exception')
  },
  async rejects(promiseOrFn, expected, message) {
    try { await (typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn) } catch (error) { matches(error, expected, message); return }
    fail(message, undefined, expected, 'Missing expected rejection')
  }
}
export default assert
export const { ok, equal, notEqual, deepEqual, notDeepEqual, match, doesNotMatch, throws, rejects } = assert
