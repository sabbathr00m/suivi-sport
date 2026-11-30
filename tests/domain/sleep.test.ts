import { expect, test } from 'vitest'
import { meanClock, nightSeries, sleepSummary, sleepWeek, stagesOf, type SleepNight } from '../../src/lib/domain/sleep'

const night = (day: string, asleepH: number, extra: Partial<SleepNight> = {}): SleepNight => ({
  night: day,
  asleepH,
  deepH: null,
  coreH: null,
  remH: null,
  awakeH: null,
  start: null,
  end: null,
  ...extra,
})

// Les sept nuits de la maquette 9:291, du 23 au 29 novembre.
const WEEK = [7.2, 6.8, 7.5, 5.83, 7.4, 7.92, 6.67].map((hours, index) => night(`2026-11-${23 + index}`, hours))

test('nuits courtes et moyenne', () => {
  expect(sleepWeek(WEEK, '2026-11-23', '2026-11-29')).toEqual({ averageHours: 7.05, nightsMeasured: 7, shortNights: 1 })
})

test('sans nuit, pas de moyenne', () => {
  expect(sleepWeek([], '2026-11-23', '2026-11-29')).toEqual({ averageHours: null, nightsMeasured: 0, shortNights: 0 })
})

test('une nuit par jour, nuits manquantes explicites', () => {
  expect(nightSeries(WEEK.slice(0, 2), '2026-11-23', '2026-11-25')).toEqual([
    { day: '2026-11-23', value: 7.2 },
    { day: '2026-11-24', value: 6.8 },
    { day: '2026-11-25', value: null },
  ])
})

test('phases de la nuit en minutes et en parts', () => {
  const full = night('2026-11-30', 6.47, { awakeH: 0.2, remH: 82 / 60, coreH: 242 / 60, deepH: 64 / 60 })
  const stages = stagesOf(full)

  expect(stages?.map((stage) => [stage.key, stage.minutes])).toEqual([
    ['eveil', 12],
    ['paradoxal', 82],
    ['leger', 242],
    ['profond', 64],
  ])
  expect(stages?.reduce((total, stage) => total + stage.share, 0)).toBeCloseTo(1)
  expect(stages?.[2].share).toBeCloseTo(242 / 400)
})

test('une phase manquante : pas de phases', () => {
  expect(stagesOf(night('2026-11-30', 6.5, { awakeH: 0.2, remH: 1.4, coreH: 4 }))).toBeNull()
})

test('heure moyenne autour de minuit, à Paris', () => {
  expect(meanClock(['2026-11-28T22:40:00Z', '2026-11-29T23:20:00Z'])).toBe('00:00')
  expect(meanClock(['2026-11-30T05:50:00Z', null, '2026-11-29T05:50:00Z'])).toBe('06:50')
  expect(meanClock([null])).toBeNull()
})

test('synthèse : au-dessus de l’objectif, la seule nuit courte nommée par son jour', () => {
  expect(sleepSummary(WEEK, '2026-11-23', '2026-11-29')).toEqual({
    title: 'Au-dessus de votre objectif',
    sentence: 'Vous dormez en moyenne 7 h 03, au-dessus de l’objectif de 7 h. Une seule nuit sous 6 h, jeudi.',
  })
})

test('synthèse : sous l’objectif, les nuits courtes comptées', () => {
  const short = [5.5, 6.2, 5.8, 6.4, 6.9, 6.1, 6.6].map((hours, index) => night(`2026-11-${23 + index}`, hours))
  expect(sleepSummary(short, '2026-11-23', '2026-11-29')).toEqual({
    title: 'Sous votre objectif',
    sentence: 'Vous dormez en moyenne 6 h 13, sous l’objectif de 7 h. 2 nuits sous 6 h.',
  })
})

test('synthèse : moins de 6 h en moyenne, des nuits courtes', () => {
  const nights = [5.5, 5.6, 5.4].map((hours, index) => night(`2026-11-${27 + index}`, hours))
  expect(sleepSummary(nights, '2026-11-23', '2026-11-29')?.title).toBe('Nuits courtes')
})

test('synthèse sur un mois : la nuit courte est datée, et aucune autre', () => {
  const month = Array.from({ length: 30 }, (_, index) => night(`2026-11-${String(index + 1).padStart(2, '0')}`, index === 9 ? 5.5 : 7.5))
  expect(sleepSummary(month, '2026-11-01', '2026-11-30')?.sentence).toBe(
    'Vous dormez en moyenne 7 h 26, au-dessus de l’objectif de 7 h. Une seule nuit sous 6 h, le 10 novembre.',
  )
  const calm = month.map((entry) => ({ ...entry, asleepH: 7.5 }))
  expect(sleepSummary(calm, '2026-11-01', '2026-11-30')?.sentence).toBe(
    'Vous dormez en moyenne 7 h 30, au-dessus de l’objectif de 7 h. Aucune nuit sous 6 h.',
  )
})

test('synthèse sans nuit : rien', () => {
  expect(sleepSummary([], '2026-11-23', '2026-11-29')).toBeNull()
})
