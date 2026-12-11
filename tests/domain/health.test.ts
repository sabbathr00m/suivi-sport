import { expect, test } from 'vitest'
import {
  daysSinceSync,
  healthSignals,
  healthStats,
  isHourlyAutomation,
  syncState,
  waitsForWatch,
  type HealthDay,
  type HealthInput,
} from '../../src/lib/domain/health'
import { addDays } from '../../src/lib/domain/week'
import type { HealthMetric } from '../../src/lib/domain/healthMetrics'

// Période du lundi 14 au dimanche 20 décembre 2026, bilan du lundi 21.
const FROM = '2026-12-14'
const TO = '2026-12-20'

const SYNCED = '2026-12-21T05:12:00Z'

const input = (overrides: Partial<HealthInput> = {}): HealthInput => ({
  daily: [],
  nights: [],
  workouts: [],
  lastSyncAt: SYNCED,
  ...overrides,
})

/** Une valeur par jour, à partir de `start`. */
const series = (metric: HealthMetric, start: string, values: number[]): HealthDay[] =>
  values.map((value, i) => ({ day: addDays(start, i), metric, value }))

const nights = (...hours: number[]) =>
  hours.map((asleepH, i) => ({ night: addDays(FROM, i), asleepH }))

const stats = (health: HealthInput) => healthStats(health, FROM, TO)!
const signals = (health: HealthInput) => healthSignals(health, FROM, TO)

test('healthStats est nul tant qu aucune synchronisation n a eu lieu', () => {
  expect(healthStats(input({ lastSyncAt: null }), FROM, TO)).toBeNull()
})

test('moyenne des pas sur les seuls jours mesurés', () => {
  const result = stats(input({ daily: series('steps', FROM, [9000, 7000, 8000, 6000, 10000]) }))

  expect(result.steps).toEqual({ averagePerDay: 8000, daysMeasured: 5, daysAtTarget: 3, target: 8000 })
  expect(result.missingDays).toBe(2)
})

test('low_steps sous 8 000 pas de moyenne sur 5 jours mesurés', () => {
  expect(signals(input({ daily: series('steps', FROM, [8000, 8000, 8000, 8000, 7995]) }))).toEqual([
    { kind: 'low_steps', detail: { averagePerDay: 7999, daysMeasured: 5, target: 8000 } },
  ])
})

test('pas de low_steps à 8 000 pas de moyenne', () => {
  expect(signals(input({ daily: series('steps', FROM, [9000, 7000, 8000, 6000, 10000]) }))).toEqual([])
})

test('pas de low_steps avec 4 jours mesurés', () => {
  expect(signals(input({ daily: series('steps', FROM, [5000, 5000, 5000, 5000]) }))).toEqual([])
})

test('la journée en cours est ignorée', () => {
  const daily = [...series('steps', FROM, [5000, 5000, 5000, 5000]), { day: '2026-12-21', metric: 'steps' as const, value: 5000 }]

  expect(stats(input({ daily })).steps.daysMeasured).toBe(4)
  expect(signals(input({ daily }))).toEqual([])
})

test('short_sleep : moyenne sous 7 h sur 5 nuits', () => {
  expect(signals(input({ nights: nights(6.9, 6.9, 6.9, 6.9, 6.9) }))).toEqual([
    { kind: 'short_sleep', detail: { averageHours: 6.9, nightsMeasured: 5, shortNights: 0 } },
  ])
})

test('short_sleep : 3 nuits sous 6 h suffisent', () => {
  expect(signals(input({ nights: nights(5.5, 5.9, 5.8) }))).toEqual([
    { kind: 'short_sleep', detail: { averageHours: 5.73, nightsMeasured: 3, shortNights: 3 } },
  ])
})

test('pas de short_sleep avec 7 h de moyenne et 2 nuits sous 6 h', () => {
  expect(signals(input({ nights: nights(5.5, 5.5, 8, 8, 8, 7.5, 6.5) }))).toEqual([])
})

const baseline = (metric: HealthMetric, value: number, count = 14) =>
  series(metric, addDays(FROM, -count), Array(count).fill(value))

test('resting_hr_up à 5 bpm au-dessus de la référence', () => {
  const daily = [...baseline('resting_hr', 56), ...series('resting_hr', FROM, Array(5).fill(61))]

  expect(signals(input({ daily }))).toEqual([
    { kind: 'resting_hr_up', detail: { averageBpm: 61, baselineBpm: 56 } },
  ])
})

test('pas de resting_hr_up à 4,9 bpm au-dessus', () => {
  const daily = [...baseline('resting_hr', 56), ...series('resting_hr', FROM, Array(5).fill(60.9))]

  expect(signals(input({ daily }))).toEqual([])
})

test('pas de référence sous 14 valeurs', () => {
  const daily = [...baseline('resting_hr', 56, 13), ...series('resting_hr', FROM, Array(5).fill(70))]

  expect(stats(input({ daily })).restingHr.baselineBpm).toBeNull()
  expect(signals(input({ daily }))).toEqual([])
})

test('la référence est une médiane', () => {
  const daily = [...baseline('resting_hr', 56, 13), { day: addDays(FROM, -14), metric: 'resting_hr' as const, value: 90 }]

  expect(stats(input({ daily })).restingHr.baselineBpm).toBe(56)
})

test('hrv_down à 20 % sous la référence', () => {
  const daily = [...baseline('hrv', 50), ...series('hrv', FROM, Array(5).fill(40))]

  expect(signals(input({ daily }))).toEqual([{ kind: 'hrv_down', detail: { averageMs: 40, baselineMs: 50 } }])
})

test('pas de hrv_down à 19 % sous la référence', () => {
  const daily = [...baseline('hrv', 50), ...series('hrv', FROM, Array(5).fill(40.5))]

  expect(signals(input({ daily }))).toEqual([])
})

test('forme cardio : écart avec la valeur d il y a 8 semaines', () => {
  const daily: HealthDay[] = [
    { day: '2026-10-24', metric: 'vo2max', value: 40.4 },
    { day: '2026-12-19', metric: 'vo2max', value: 41.2 },
  ]

  expect(stats(input({ daily })).vo2max).toEqual({ last: 41.2, delta8Weeks: 0.8 })
})

test('forme cardio sans valeur 8 semaines plus tôt : écart nul', () => {
  const daily: HealthDay[] = [{ day: '2026-12-19', metric: 'vo2max', value: 41.2 }]

  expect(stats(input({ daily })).vo2max).toEqual({ last: 41.2, delta8Weeks: null })
})

test('activités de la semaine groupées par type', () => {
  const workouts = [
    { kind: 'Outdoor Walk', startedAt: '2026-12-15T17:00:00Z', durationS: 2820 },
    { kind: 'Outdoor Walk', startedAt: '2026-12-18T17:00:00Z', durationS: 2880 },
    { kind: 'Outdoor Walk', startedAt: '2026-12-12T17:00:00Z', durationS: 3000 },
  ]

  expect(stats(input({ workouts })).workouts).toEqual([{ kind: 'Outdoor Walk', count: 2, minutes: 95 }])
})

test('état de la synchronisation', () => {
  const now = new Date('2026-12-21T09:00:00Z')

  expect(syncState(null, now)).toBe('never')
  expect(syncState('2026-12-21T05:12:00Z', now)).toBe('fresh')
  expect(syncState('2026-12-20T19:00:00Z', now)).toBe('waiting')
  expect(syncState('2026-12-19T08:00:00Z', now)).toBe('stale')
  expect(daysSinceSync('2026-12-19T08:00:00Z', now)).toBe(2)
  expect(syncState('2026-12-06T08:00:00Z', now)).toBe('stopped')
})

test('une synchronisation à 0 h 10 heure de Paris compte pour le jour même', () => {
  expect(syncState('2026-12-20T23:10:00Z', new Date('2026-12-21T09:00:00Z'))).toBe('fresh')
})

test('avec des envois toutes les heures, seul un envoi d’après minuit prouve la veille complète', () => {
  // Lundi 21 décembre, 7 h 30 à Paris. « Mesures du jour » envoie la veille et la journée en cours
  // (11/12/2026) : l'envoi de dimanche 23 h 50 laisse dimanche incomplet, celui de 7 h 05 le porte entier.
  const now = new Date('2026-12-21T06:30:00Z')

  expect(syncState('2026-12-20T22:50:00Z', now)).toBe('waiting')
  expect(syncState('2026-12-21T06:05:00Z', now)).toBe('fresh')
})

test('au plus 20 types d activité sont gardés, de 80 caractères au plus', () => {
  const workouts = Array.from({ length: 30 }, (_, i) => ({
    kind: `Activité ${i}`.padEnd(200, 'x'),
    startedAt: '2026-12-15T17:00:00Z',
    durationS: 600 + i,
  }))

  const kept = stats(input({ workouts })).workouts

  expect(kept).toHaveLength(20)
  expect(kept.every((workout) => workout.kind.length <= 80)).toBe(true)
  expect(kept[0].minutes).toBeGreaterThanOrEqual(kept[19].minutes)
})

test('un envoi de « Mesures du jour » se reconnaît à son nom, sans tenir compte de la casse ni des espaces', () => {
  expect(isHourlyAutomation('Mesures du jour')).toBe(true)
  expect(isHourlyAutomation(' mesures  du Jour ')).toBe(true)
  expect(isHourlyAutomation('Mesures')).toBe(false)
  expect(isHourlyAutomation('Pesées')).toBe(false)
  expect(isHourlyAutomation(null)).toBe(false)
})

// Lundi 21 décembre, 7 h 30 à Paris : « Mesures du jour » a envoyé à 7 h 05, « Mesures », qui porte
// les nuits, dimanche à 8 h. La nuit de samedi à dimanche peut manquer : le Bilan attend.
test('le Bilan attend un envoi d’après minuit qui porte les nuits, pas seulement « Mesures du jour »', () => {
  const now = new Date('2026-12-21T06:30:00Z')
  const health = (lastSyncAt: string | null, lastNightsSyncAt?: string | null): HealthInput => ({
    daily: [],
    nights: [],
    workouts: [],
    lastSyncAt,
    ...(lastNightsSyncAt === undefined ? {} : { lastNightsSyncAt }),
  })

  expect(waitsForWatch(health('2026-12-21T06:05:00Z', '2026-12-20T07:00:00Z'), now)).toBe(true)
  // « Mesures » est passée depuis minuit : plus d'attente.
  expect(waitsForWatch(health('2026-12-21T06:05:00Z', '2026-12-21T06:05:00Z'), now)).toBe(false)
  // Rien depuis minuit, de quelque sorte : la règle d'avant.
  expect(waitsForWatch(health('2026-12-20T22:50:00Z', '2026-12-20T22:50:00Z'), now)).toBe(true)
  // « Mesures » muette depuis plus de 48 h, ou jamais reçue : les nuits ne retiennent plus le Bilan.
  expect(waitsForWatch(health('2026-12-21T06:05:00Z', '2026-12-19T05:00:00Z'), now)).toBe(false)
  expect(waitsForWatch(health('2026-12-21T06:05:00Z', null), now)).toBe(false)
  // Sans le dernier envoi des nuits (données lues ailleurs que pour le Bilan) : celui de toute sorte.
  expect(waitsForWatch(health('2026-12-21T06:05:00Z'), now)).toBe(false)
  expect(waitsForWatch(health('2026-12-20T19:00:00Z'), now)).toBe(true)
  // Jamais synchronisée, ou pas de données de la montre : rien à attendre.
  expect(waitsForWatch(health(null, null), now)).toBe(false)
  expect(waitsForWatch(undefined, now)).toBe(false)
})
