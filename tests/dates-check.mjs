import assert from 'node:assert/strict'
import { localDate, localYearMonth, shiftYearMonth } from '../js/dates/local.js'

const romeNewYear = new Date('2026-01-01T00:30:00+01:00')
const romeMarch = new Date('2026-03-01T00:30:00+01:00')
const leap = new Date(2024, 1, 29, 12, 0, 0)
const tz = process.env.TZ

assert.equal(localDate(leap), '2024-02-29', tz)
assert.equal(shiftYearMonth('2024-02', 1), '2024-03')
assert.equal(shiftYearMonth('2024-02', -1), '2024-01')
assert.equal(shiftYearMonth('2026-12', 1), '2027-01')
assert.equal(romeNewYear.toISOString().slice(0, 10), '2025-12-31')
assert.equal(romeMarch.toISOString().slice(0, 10), '2026-02-28')

const expect = {
  'Europe/Rome': ['2026-01-01', '2026-03-01'],
  UTC: ['2025-12-31', '2026-02-28'],
  'America/New_York': ['2025-12-31', '2026-02-28'],
  'Pacific/Pago_Pago': ['2025-12-31', '2026-02-28'],
  'Pacific/Kiritimati': ['2026-01-01', '2026-03-01']
}
assert.deepEqual([localDate(romeNewYear), localDate(romeMarch)], expect[tz], tz)
assert.equal(localYearMonth(romeNewYear), expect[tz][0].slice(0, 7))

if (tz === 'Pacific/Kiritimati') {
  assert.equal(localDate(new Date('2026-01-01T12:00:00Z')), '2026-01-02')
}
if (tz === 'UTC') {
  assert.equal(localDate(new Date('2026-06-15T23:30:00Z')), '2026-06-15')
}
console.log('ok', tz)
