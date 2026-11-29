import { expect, test } from 'vitest'
import { formatCount, formatHours } from '../../src/lib/format'

test('formatCount groupe les milliers', () => {
  expect(formatCount(7450)).toBe('7 450')
  expect(formatCount(7449.6)).toBe('7 450')
  expect(formatCount(8000)).toBe('8 000')
  expect(formatCount(950)).toBe('950')
})

test('formatHours écrit heures et minutes', () => {
  expect(formatHours(6.6667)).toBe('6 h 40')
  expect(formatHours(7)).toBe('7 h 00')
  expect(formatHours(95 / 60)).toBe('1 h 35')
})
