import { expect, test } from 'vitest'
import type { HealthDay } from '../../src/lib/domain/health'
import {
  baselineAt,
  dailySeries,
  lastDayWith,
  meanOf,
  seriesOf,
  weeklyMeans,
  type DayValue,
} from '../../src/lib/domain/series'
import { addDays } from '../../src/lib/domain/week'

test('série jour par jour de mesures espacées : un trou les jours sans mesure, la dernière du jour fait foi', () => {
  const weighIns = [
    { day: '2026-11-16', value: 84.6 },
    { day: '2026-11-23', value: 84.4 },
    { day: '2026-11-23', value: 84.2 },
    { day: '2026-11-30', value: 83.9 },
  ]

  const series = seriesOf(weighIns, '2026-11-20', '2026-11-26')

  expect(series).toHaveLength(7)
  expect(series.filter((entry) => entry.value !== null)).toEqual([{ day: '2026-11-23', value: 84.2 }])
  expect(series[0]).toEqual({ day: '2026-11-20', value: null })
})

test('dernier jour mesuré : le plus récent qui porte l’une des mesures, dans la fenêtre', () => {
  // La journée en cours n'est pas encore arrivée : rien aujourd'hui, le 30.
  const daily: HealthDay[] = [
    { day: '2026-11-26', metric: 'distance_km', value: 5.04 },
    { day: '2026-11-28', metric: 'flights', value: 6 },
    { day: '2026-11-29', metric: 'steps', value: 1685 },
  ]

  expect(lastDayWith(daily, ['distance_km', 'flights'], '2026-11-24', '2026-11-30')).toBe('2026-11-28')
  expect(lastDayWith(daily, ['distance_km'], '2026-11-27', '2026-11-30')).toBeNull()
  expect(lastDayWith(daily, ['steps'], '2026-11-24', '2026-11-28')).toBeNull()
})

test('jours manquants explicites', () => {
  const daily: HealthDay[] = [
    { day: '2026-11-27', metric: 'steps', value: 7820 },
    { day: '2026-11-29', metric: 'steps', value: 5250 },
    { day: '2026-11-28', metric: 'resting_hr', value: 56 },
  ]

  expect(dailySeries(daily, 'steps', '2026-11-27', '2026-11-29')).toEqual([
    { day: '2026-11-27', value: 7820 },
    { day: '2026-11-28', value: null },
    { day: '2026-11-29', value: 5250 },
  ])
})

test('deux valeurs le même jour : la dernière fait foi', () => {
  const daily: HealthDay[] = [
    { day: '2026-11-29', metric: 'steps', value: 4000 },
    { day: '2026-11-29', metric: 'steps', value: 5250 },
  ]

  expect(dailySeries(daily, 'steps', '2026-11-29', '2026-11-29')).toEqual([{ day: '2026-11-29', value: 5250 }])
})

test('moyennes par semaine du lundi au dimanche', () => {
  const series: DayValue[] = [
    { day: '2026-11-21', value: 6000 },
    { day: '2026-11-22', value: 8000 },
    { day: '2026-11-23', value: 9000 },
    { day: '2026-11-24', value: null },
  ]

  expect(weeklyMeans(series)).toEqual([
    { weekOf: '2026-11-16', value: 7000 },
    { weekOf: '2026-11-23', value: 9000 },
  ])
})

test('moyenne des seuls jours mesurés', () => {
  expect(meanOf([{ day: 'a', value: 6 }, { day: 'b', value: null }, { day: 'c', value: 8 }])).toBe(7)
  expect(meanOf([{ day: 'a', value: null }])).toBeNull()
})

const RESTING = [55, 56, 57, 56, 55, 58, 56, 57, 56, 55, 57, 56, 58, 56]
const days = (count: number): HealthDay[] =>
  RESTING.slice(0, count).map((value, index) => ({ day: addDays('2026-11-28', -index), metric: 'resting_hr', value }))

test('habitude : rien sous 14 valeurs, la médiane au-delà', () => {
  expect(baselineAt(days(13), 'resting_hr', '2026-11-29')).toBeNull()
  expect(baselineAt(days(14), 'resting_hr', '2026-11-29')).toBe(56)
})

test('habitude : seuls les 28 jours qui précèdent comptent', () => {
  const tooOld = days(14).map((entry) => ({ ...entry, day: addDays(entry.day, -30) }))
  expect(baselineAt(tooOld, 'resting_hr', '2026-11-29')).toBeNull()
})
