import { expect, test } from 'vitest'
import { formatCount, formatHourMinute, formatHours, formatTimeOfDay } from '../../src/lib/format'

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

// Espaces insécables autour du « h » : l'heure ne se coupe jamais en fin de ligne (11/12/2026).
test('formatHourMinute écrit une heure HH:MM à la française', () => {
  expect(formatHourMinute('08:05')).toBe('8\u00a0h\u00a005')
  expect(formatHourMinute('14:30')).toBe('14\u00a0h\u00a030')
  expect(formatHourMinute('00:00')).toBe('0\u00a0h\u00a000')
})

test('formatTimeOfDay donne l’heure de Paris d’un instant, en hiver comme en été', () => {
  expect(formatTimeOfDay('2026-11-30T13:05:00Z')).toBe('14\u00a0h\u00a005')
  expect(formatTimeOfDay('2026-07-01T12:05:00Z')).toBe('14\u00a0h\u00a005')
  expect(formatTimeOfDay('2026-11-30T23:05:00Z')).toBe('0\u00a0h\u00a005')
  // Horodatage de PostgREST : décalage « +00:00 » et microsecondes.
  expect(formatTimeOfDay('2026-11-30T07:12:00.123456+00:00')).toBe('8\u00a0h\u00a012')
  expect(formatTimeOfDay(new Date('2026-11-30T07:12:00Z'))).toBe('8\u00a0h\u00a012')
})
