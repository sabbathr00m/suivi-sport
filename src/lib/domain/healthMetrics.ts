/** Mesures quotidiennes qu'Apple Santé alimente dans l'app (spec « Raccord Apple Santé »). */
export const HEALTH_METRICS = [
  'steps',
  'resting_hr',
  'hrv',
  'vo2max',
  'distance_km',
  'flights',
  'exercise_min',
  'stand_hours',
  'hr_recovery',
] as const

export type HealthMetric = (typeof HEALTH_METRICS)[number]

/** Chiffres d'une journée d'activité montrés tels quels, sans interprétation (conception, §8.4). */
export const DAY_ACTIVITY_METRICS: readonly HealthMetric[] = ['distance_km', 'exercise_min', 'stand_hours', 'flights']

/** Cumuls de la journée : de deux sources pour un même jour, on garde la plus grande valeur. */
export const CUMULATIVE_METRICS: readonly HealthMetric[] = [
  'steps',
  'distance_km',
  'flights',
  'exercise_min',
  'stand_hours',
]
