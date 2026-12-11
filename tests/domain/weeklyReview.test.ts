import { expect, test } from 'vitest'
import type { HealthInput } from '../../src/lib/domain/health'
import { hasData, reviewPeriod, waistChange, weekStats, type ReviewData } from '../../src/lib/domain/weeklyReview'

test('le bilan porte sur la dernière semaine complète, du lundi au dimanche', () => {
  // Mercredi 23 décembre 2026 : la semaine du 14 au 20, quel que soit le jour d'ouverture.
  expect(reviewPeriod('2026-12-23')).toEqual({
    from: '2026-12-14',
    to: '2026-12-20',
    weekOf: '2026-12-21',
  })
  // Un lundi, rien ne change.
  expect(reviewPeriod('2026-12-21')).toEqual({ from: '2026-12-14', to: '2026-12-20', weekOf: '2026-12-21' })
  // Un dimanche, la semaine qui finit ce jour-là n'est pas encore complète.
  expect(reviewPeriod('2026-12-27')).toEqual({ from: '2026-12-14', to: '2026-12-20', weekOf: '2026-12-21' })
})

test('un bilan par semaine : la clé est le lundi de la semaine en cours', () => {
  expect(reviewPeriod('2026-12-21').weekOf).toBe('2026-12-21')
  expect(reviewPeriod('2026-12-27').weekOf).toBe('2026-12-21')
  expect(reviewPeriod('2026-12-28').weekOf).toBe('2026-12-28')
})

const day = (d: string) => ({ day: d, programDayId: 'jour', status: 'done' as const })
const meal = (d: string, proteinG: number, deviationDeclared = false) => ({
  day: d,
  proteinG,
  targetMet: proteinG >= 120,
  deviationDeclared,
})

// Lundi 21 décembre 2026 : période du lundi 14 au dimanche 20.
const data = (overrides: Partial<ReviewData> = {}): ReviewData => ({
  today: '2026-12-21',
  programWeekdays: [1, 2, 3, 4],
  proteinTargetG: 120,
  sessions: [
    day('2026-10-05'),
    day('2026-12-14'),
    day('2026-12-15'),
    { day: '2026-12-16', programDayId: 'jour', status: 'skipped' },
    day('2026-12-17'),
  ],
  exercises: [],
  nutrition: [
    meal('2026-12-14', 125),
    meal('2026-12-15', 90),
    meal('2026-12-16', 130),
    meal('2026-12-17', 0, true),
    meal('2026-12-18', 121),
    meal('2026-12-19', 125),
  ],
  weighIns: [
    { day: '2026-11-29', value: 91 },
    { day: '2026-12-06', value: 90.6 },
    { day: '2026-12-13', value: 90.4 },
    { day: '2026-12-20', value: 90.2 },
  ],
  waists: [
    { day: '2026-11-22', value: 96 },
    { day: '2026-11-29', value: 95.5 },
    { day: '2026-12-13', value: 95.2 },
    { day: '2026-12-20', value: 95 },
  ],
  ...overrides,
})

test('les chiffres de la semaine : séances, protéines, poids moyen et tour de taille', () => {
  expect(weekStats(data())).toEqual({
    from: '2026-12-14',
    to: '2026-12-20',
    // Objectif de la semaine : 4 séances ; mercredi déclaré manqué.
    sessions: { done: 3, planned: 4 },
    // L'écart du jeudi, sans rien de saisi, ne compte ni comme atteint ni comme saisi.
    protein: { daysMet: 4, daysLogged: 5, targetG: 120 },
    // Une seule pesée dans la période ; la tendance porte sur les quatre dernières.
    weight: { averageKg: 90.2, trendKgPerWeek: -0.26 },
    // 95 cm contre 96 cm quatre semaines plus tôt.
    waist: { lastCm: 95, deltaCm4Weeks: -1 },
    health: null,
  })
})

test('sans pesée ni mesure, poids et tour de taille restent inconnus', () => {
  const stats = weekStats(data({ weighIns: [], waists: [] }))

  expect(stats.weight).toEqual({ averageKg: null, trendKgPerWeek: null })
  expect(stats.waist).toEqual({ lastCm: null, deltaCm4Weeks: null })
})

test('avec une pesée du matin par jour, le poids moyen de la semaine est la moyenne de ses matins', () => {
  // Du lundi 14 au dimanche 20 : 90,6 kg à 90 kg, 0,1 kg de moins chaque matin ; le 21 n'est pas de la période.
  const mornings = Array.from({ length: 7 }, (_, i) => ({ day: `2026-12-${14 + i}`, value: 90.6 - i * 0.1 }))
  const stats = weekStats(data({ weighIns: [{ day: '2026-12-13', value: 91 }, ...mornings, { day: '2026-12-21', value: 89 }] }))

  expect(stats.weight.averageKg).toBe(90.3)
})

test('sans mesure quatre semaines plus tôt, l évolution du tour de taille est inconnue', () => {
  const stats = weekStats(data({ waists: [{ day: '2026-12-20', value: 95 }] }))

  expect(stats.waist).toEqual({ lastCm: 95, deltaCm4Weeks: null })
})

test('tour de taille : écart sur 4 semaines à 3 jours près', () => {
  const waists = [
    { day: '2026-10-27', value: 93.5 },
    { day: '2026-11-23', value: 92 },
  ]
  expect(waistChange(waists, '2026-11-29')).toEqual({ lastCm: 92, deltaCm4Weeks: -1.5 })
  // Une mesure postérieure au jour de référence est ignorée.
  expect(waistChange([...waists, { day: '2026-11-30', value: 91 }], '2026-11-29')).toEqual({
    lastCm: 92,
    deltaCm4Weeks: -1.5,
  })
  expect(waistChange([], '2026-11-29')).toEqual({ lastCm: null, deltaCm4Weeks: null })
})

test('avant la première séance, aucune séance n est encore prévue', () => {
  expect(weekStats(data({ sessions: [] })).sessions).toEqual({ done: 0, planned: 0 })
})

const watch = (overrides: Partial<HealthInput> = {}): HealthInput => ({
  daily: [14, 15, 16, 17, 18].map((d) => ({ day: `2026-12-${d}`, metric: 'steps' as const, value: 9000 })),
  nights: [{ night: '2026-12-15', asleepH: 7.5 }],
  workouts: [],
  lastSyncAt: '2026-12-21T05:12:00Z',
  ...overrides,
})

test('weekStats transmet les chiffres de la montre pour la période', () => {
  const { health } = weekStats(data({ health: watch() }))

  expect(health?.steps).toEqual({ averagePerDay: 9000, daysMeasured: 5, daysAtTarget: 5, target: 8000 })
  expect(health?.sleep.nightsMeasured).toBe(1)
})

test('weekStats.health est nul sans synchronisation', () => {
  expect(weekStats(data({ health: watch({ lastSyncAt: null }) })).health).toBeNull()
  expect(weekStats(data()).health).toBeNull()
})

const empty = (): ReviewData => data({ sessions: [], nutrition: [], weighIns: [], waists: [] })

test('hasData : des mesures de la montre seules suffisent', () => {
  expect(hasData(weekStats(empty()))).toBe(false)
  expect(hasData(weekStats({ ...empty(), health: watch() }))).toBe(true)
})

test('hasData : une semaine vide n en a pas', () => {
  expect(hasData(weekStats(empty()))).toBe(false)
  expect(hasData(weekStats(data()))).toBe(true)
})

test('la semaine de la première séance attend 2 séances, même commencée un mercredi', () => {
  const sessions = [day('2026-12-16'), day('2026-12-18')]
  expect(weekStats(data({ sessions })).sessions).toEqual({ done: 2, planned: 2 })
})

test('un bilan ouvert en milieu de semaine compte la dernière semaine complète, pas la semaine en cours', () => {
  // Mercredi 23 décembre, programme commencé le 5 octobre : la semaine du 14 au 20 compte trois séances
  // sur quatre ; celles du 21 et du 22 sont pour le bilan suivant.
  const sessions = [day('2026-10-05'), day('2026-12-14'), day('2026-12-16'), day('2026-12-19'), day('2026-12-21'), day('2026-12-22')]
  const stats = weekStats(data({ today: '2026-12-23', sessions }))
  expect(stats).toMatchObject({ from: '2026-12-14', to: '2026-12-20' })
  expect(stats.sessions).toEqual({ done: 3, planned: 4 })
})

test('la première semaine : rien avant la première séance, puis l objectif de la semaine 1', () => {
  // Séances le lundi 30 novembre et le mercredi 2 décembre.
  const sessions = [day('2026-11-30'), day('2026-12-02')]
  // Jeudi 3 décembre : la dernière semaine complète précède la première séance.
  expect(weekStats(data({ today: '2026-12-03', sessions })).sessions).toEqual({ done: 0, planned: 0 })
  // Lundi 7 décembre : la semaine du 30 novembre, deux séances sur deux.
  expect(weekStats(data({ today: '2026-12-07', sessions })).sessions).toEqual({ done: 2, planned: 2 })
})
