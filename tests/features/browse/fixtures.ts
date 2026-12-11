import type { HealthData } from '../../../src/features/health/healthApi'
import type { HealthDay } from '../../../src/lib/domain/health'
import type { SleepNight } from '../../../src/lib/domain/sleep'
import { addDays } from '../../../src/lib/domain/week'

/** Dimanche 29 novembre 2026, 10 h à Paris : la semaine des maquettes, du 23 au 29. */
export const TODAY = '2026-11-29'
export const DATE = new Date('2026-11-29T09:00:00Z')

const before = (days: number) => addDays(TODAY, -days)

export const night = (day: string, asleepH: number, extra: Partial<SleepNight> = {}): SleepNight => ({
  night: day,
  asleepH,
  deepH: null,
  coreH: null,
  remH: null,
  awakeH: null,
  // Couché à 23 h 40, levé à 6 h 50, heure de Paris.
  start: `${addDays(day, -1)}T22:40:00Z`,
  end: `${day}T05:50:00Z`,
  ...extra,
})

/**
 * La montre de la maquette : 7 450 pas par jour (3 000 aujourd'hui, journée en cours), 57 bpm
 * au repos sur 7 jours pour une habitude de 56, 44 ms de variabilité pour 46, VO2 max 41,2
 * (+0,8 en 8 semaines), sept nuits d'une moyenne de 7 h 03 dont une de 5 h 50, jeudi.
 */
export function watchData(overrides: Partial<HealthData> = {}): HealthData {
  const daily: HealthDay[] = []
  for (let offset = 40; offset >= 0; offset--) {
    const day = before(offset)
    daily.push({ day, metric: 'resting_hr', value: offset <= 6 ? 57 : 56 })
    daily.push({ day, metric: 'hrv', value: offset <= 6 ? 44 : 46 })
    daily.push({ day, metric: 'steps', value: offset === 0 ? 3000 : 7450 })
  }
  daily.push(
    { day: TODAY, metric: 'distance_km', value: 4.2 },
    { day: TODAY, metric: 'exercise_min', value: 22 },
    { day: TODAY, metric: 'stand_hours', value: 9 },
    { day: TODAY, metric: 'flights', value: 6 },
    { day: '2026-10-04', metric: 'vo2max', value: 40.4 },
    { day: TODAY, metric: 'vo2max', value: 41.2 },
  )
  const nights = [
    ...[7.2, 6.8, 7.5, 5.83, 7.4, 7.92].map((hours, index) => night(`2026-11-${23 + index}`, hours)),
    night(TODAY, 6.67, { awakeH: 0.2, remH: 1.37, coreH: 4.03, deepH: 1.07 }),
  ]
  return {
    daily,
    nights,
    lastSyncAt: '2026-11-29T07:12:00.000Z',
    // Hier, renvoyé ce matin à 6 h 40 ; aujourd'hui, partiel, envoyé à 8 h 12.
    stepsReceivedAt: { '2026-11-28': '2026-11-29T05:40:00.000Z', [TODAY]: '2026-11-29T07:12:00.000Z' },
    ...overrides,
  }
}

/**
 * La montre n'a pas encore envoyé la journée en cours : distance, minutes d'exercice, heures
 * debout et étages s'arrêtent à hier (comme avant le premier envoi du jour de « Mesures du jour »).
 */
export function lateWatch(): HealthData {
  const data = watchData()
  const activity = new Set(['distance_km', 'exercise_min', 'stand_hours', 'flights'])
  return {
    ...data,
    daily: data.daily.map((entry) =>
      entry.day === TODAY && activity.has(entry.metric) ? { ...entry, day: before(1) } : entry,
    ),
  }
}

/** La montre s'est tue il y a plus de 14 jours : rien sur la semaine en cours. */
export function silentWatch(): HealthData {
  const old = watchData()
  return {
    daily: old.daily.filter((entry) => entry.day < before(20)),
    nights: [],
    lastSyncAt: '2026-11-08T07:12:00.000Z',
    stepsReceivedAt: {},
  }
}
