import { expect, test } from 'vitest'
import {
  formatClock,
  formatDayLong,
  formatDayMonth,
  formatMinutes,
  formatWeekRange,
  weekdayName,
} from '../../src/lib/format'

test('jour de la semaine', () => {
  expect(weekdayName('2026-12-02')).toBe('mercredi')
})

test('date longue avec majuscule, et le premier du mois', () => {
  expect(formatDayLong('2026-11-30')).toBe('Lundi 30 novembre')
  expect(formatDayLong('2026-12-01')).toBe('Mardi 1er décembre')
})

test('jour et mois', () => {
  expect(formatDayMonth('2026-12-25')).toBe('25 décembre')
})

test('période d’une semaine, sur un ou deux mois', () => {
  expect(formatWeekRange('2026-11-23', '2026-11-29')).toBe('du 23 au 29 novembre')
  expect(formatWeekRange('2026-11-30', '2026-12-06')).toBe('du 30 novembre au 6 décembre')
})

test('heure de Paris', () => {
  expect(formatClock('2026-11-30T07:12:00Z')).toBe('08:12')
})

test('durée en minutes, en heures au-delà d’une heure', () => {
  expect(formatMinutes(12)).toBe('12 min')
  expect(formatMinutes(82)).toBe('1 h 22')
  expect(formatMinutes(60)).toBe('1 h 00')
})
