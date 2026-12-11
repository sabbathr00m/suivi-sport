import { expect, test } from 'vitest'
import {
  isInWeek,
  isoWeekday,
  parisClock,
  parisDay,
  parisHour,
  parisInstant,
  parisWeekday,
  weekBounds,
} from '../../src/lib/domain/week'

// Novembre 2026 : heure d'hiver (UTC+1). Lundi 16 → dimanche 22.
const sunday2350Paris = new Date('2026-11-22T22:50:00Z')
const monday0005Paris = new Date('2026-11-22T23:05:00Z')

test('dimanche 23h50 Paris appartient à la semaine qui se termine', () => {
  const { start, end } = weekBounds(sunday2350Paris)

  expect(start.toISOString()).toBe('2026-11-15T23:00:00.000Z') // lundi 16, 00:00 Paris
  expect(end.toISOString()).toBe('2026-11-22T22:59:59.000Z') // dimanche 22, 23:59:59 Paris
  expect(isInWeek(sunday2350Paris, new Date('2026-11-18T12:00:00Z'))).toBe(true)
})

test('lundi 00h05 Paris ouvre une nouvelle semaine', () => {
  const { start } = weekBounds(monday0005Paris)

  expect(start.toISOString()).toBe('2026-11-22T23:00:00.000Z') // lundi 23, 00:00 Paris
  expect(isInWeek(monday0005Paris, sunday2350Paris)).toBe(false)
})

test('les bornes suivent l heure d été', () => {
  // Dimanche 5 juillet 2026, 23h50 Paris (UTC+2).
  const { start, end } = weekBounds(new Date('2026-07-05T21:50:00Z'))

  expect(start.toISOString()).toBe('2026-06-28T22:00:00.000Z')
  expect(end.toISOString()).toBe('2026-07-05T21:59:59.000Z')
})

test('parisDay donne le jour calendaire de Paris, pas celui d UTC', () => {
  expect(parisDay(monday0005Paris)).toBe('2026-11-23')
  expect(parisDay(sunday2350Paris)).toBe('2026-11-22')
})

test('parisWeekday numérote du lundi (1) au dimanche (7)', () => {
  expect(parisWeekday(sunday2350Paris)).toBe(7)
  expect(parisWeekday(monday0005Paris)).toBe(1)
})

test('isoWeekday donne le jour de la semaine d un jour calendaire, 1 = lundi … 7 = dimanche', () => {
  expect(isoWeekday('2026-11-16')).toBe(1)
  expect(isoWeekday('2026-11-19')).toBe(4)
  expect(isoWeekday('2026-11-22')).toBe(7)
})

test('parisHour donne l heure de Paris, en hiver comme en été', () => {
  expect(parisHour(new Date('2026-12-11T10:59:59Z'))).toBe(11)
  expect(parisHour(new Date('2026-12-10T23:30:00Z'))).toBe(0)
  expect(parisHour(new Date('2026-07-01T10:00:00Z'))).toBe(12)
})

test('parisInstant donne minuit à Paris d un jour, en instant UTC', () => {
  expect(parisInstant('2026-12-11')).toBe('2026-12-10T23:00:00.000Z')
  expect(parisInstant('2026-07-01')).toBe('2026-06-30T22:00:00.000Z')
})

// Heure des repas (11/12/2026) : une seule écriture « HH:MM » de l'heure de Paris.
test('parisClock donne l heure de Paris d un instant, en hiver comme en été', () => {
  expect(parisClock(sunday2350Paris)).toBe('23:50')
  expect(parisClock(monday0005Paris)).toBe('00:05')
  expect(parisClock(new Date('2026-07-01T10:00:00Z'))).toBe('12:00')
})
