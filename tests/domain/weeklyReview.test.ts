import { expect, test } from 'vitest'
import type { HealthInput } from '../../src/lib/domain/health'
import { hasData, reviewPeriod, weekStats, type ReviewData } from '../../src/lib/domain/weeklyReview'

test('le bilan porte sur les sept jours complets qui précèdent', () => {
  // Mercredi 23 décembre 2026.
  expect(reviewPeriod('2026-12-23')).toEqual({
    from: '2026-12-16',
    to: '2026-12-22',
    weekOf: '2026-12-21',
  })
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
    // Lundi à jeudi prévus ; mercredi déclaré manqué.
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

test('sans mesure quatre semaines plus tôt, l évolution du tour de taille est inconnue', () => {
  const stats = weekStats(data({ waists: [{ day: '2026-12-20', value: 95 }] }))

  expect(stats.waist).toEqual({ lastCm: 95, deltaCm4Weeks: null })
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
