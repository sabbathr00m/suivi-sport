import { CUMULATIVE_METRICS, type HealthMetric } from '../../src/lib/domain/healthMetrics.js'

/**
 * Adaptateur Health Auto Export : transforme le JSON de l'app iOS en lignes de notre modèle.
 * Module pur (aucune entrée-sortie). Lecture tolérante : une entrée invalide est sautée,
 * le reste passe. Les calories, le tracé GPS et les données médicales ne sont jamais lus.
 * Le poids arrive pesée par pesée, avec son heure (11/12/2026).
 */

export type DailyRow = { day: string; metric: HealthMetric; value: number }
export type SleepRow = {
  night: string
  asleepH: number
  deepH: number | null
  coreH: number | null
  remH: number | null
  awakeH: number | null
  inBedH: number | null
  sleepStart: string | null
  sleepEnd: string | null
}
export type WorkoutRow = {
  externalId: string
  kind: string
  startedAt: string
  endedAt: string
  durationS: number
  avgHr: number | null
  maxHr: number | null
  distanceKm: number | null
}
/** Une pesée de la balance, à son instant (ISO, UTC). */
export type WeighInSample = { measuredAt: string; weightKg: number }
export type HealthBatch = {
  daily: DailyRow[]
  nights: SleepRow[]
  workouts: WorkoutRow[]
  /** Pesées horodatées : une par instant, triées. */
  weighIns: WeighInSample[]
  /** Noms des mesures reçues mais écartées, uniques et triés. */
  ignored: string[]
}

/**
 * Liste blanche : nom JSON de Health Auto Export (snake_case) → notre mesure. Le nom de la
 * récupération cardio est incertain dans la documentation : on accepte les deux.
 */
export const HAE_METRIC_NAMES: Record<string, HealthMetric> = {
  step_count: 'steps',
  resting_heart_rate: 'resting_hr',
  heart_rate_variability: 'hrv',
  vo2_max: 'vo2max',
  walking_running_distance: 'distance_km',
  flights_climbed: 'flights',
  apple_exercise_time: 'exercise_min',
  apple_stand_hour: 'stand_hours',
  cardio_recovery: 'hr_recovery',
  heart_rate_recovery_one_minute: 'hr_recovery',
}

/**
 * Pesées (11/12/2026) : nom non documenté, le snake_case de « Weight & Body Mass » ; les deux
 * formes sont acceptées. Elles arrivent par une automatisation à part, « Summarize Data »
 * désactivé, pour que chaque pesée garde son heure.
 */
const HAE_WEIGHT_NAMES = ['weight_body_mass', 'body_mass']
const KG_PER_UNIT: Record<string, number> = { kg: 1, lb: 0.45359237 }
/**
 * Au-delà, ce n'est pas une pesée. La base refuse aussi plus de 500 kg (0008_pesees) : sans ce
 * filtre, une seule valeur aberrante ferait échouer l'écriture des pesées et la réponse (502), à
 * chaque envoi qui la contient. C'est aussi la borne du bilan (schemas.ts).
 */
const MAX_WEIGHT_KG = 500

const MAX_NIGHT_HOURS = 24
const MAX_IGNORED = 50
const MAX_IGNORED_LENGTH = 80

const KM_PER_UNIT: Record<string, number> = { km: 1, m: 0.001, mi: 1.609344 }

type Obj = Record<string, unknown>

const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const round2 = (value: number) => Math.round(value * 100) / 100
const round3 = (value: number) => Math.round(value * 1000) / 1000

/** Nombre fini et positif ou nul, sinon `null`. */
function quantity(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

const DATE_PATTERN = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-])(\d{2})(\d{2})$/

/** « 2026-11-28 23:52:00 +0100 » → jour local et instant ISO ; `null` si illisible. */
export function haeDate(text: string): { day: string; iso: string } | null {
  const match = DATE_PATTERN.exec(typeof text === 'string' ? text.trim() : '')
  if (!match) return null
  const [, day, time, sign, offsetHours, offsetMinutes] = match
  const iso = `${day}T${time}${sign}${offsetHours}:${offsetMinutes}`
  if (Number.isNaN(Date.parse(iso))) return null
  return { day, iso }
}

const dateOf = (value: unknown) => (typeof value === 'string' ? haeDate(value) : null)

/** Distance en kilomètres (3 décimales), `null` si la quantité ou l'unité est inutilisable. */
function toKilometres(qty: unknown, units: unknown): number | null {
  const amount = quantity(qty)
  const factor = typeof units === 'string' && Object.hasOwn(KM_PER_UNIT, units) ? KM_PER_UNIT[units] : undefined
  if (amount === null || factor === undefined) return null
  const km = round3(amount * factor)
  return Number.isFinite(km) ? km : null
}

function readSleep(entry: unknown): SleepRow | null {
  if (!isObject(entry)) return null
  const asleepH = quantity(entry.totalSleep)
  if (asleepH === null || asleepH <= 0) return null
  const start = dateOf(entry.sleepStart)
  const end = dateOf(entry.sleepEnd)
  const night = (end ?? dateOf(entry.date))?.day
  if (!night) return null
  const row: SleepRow = {
    night,
    asleepH,
    deepH: quantity(entry.deep),
    coreH: quantity(entry.core),
    remH: quantity(entry.rem),
    awakeH: quantity(entry.awake),
    inBedH: quantity(entry.inBed),
    sleepStart: start?.iso ?? null,
    sleepEnd: end?.iso ?? null,
  }
  // Contrainte de la base : aucune durée ne dépasse 24 h.
  const hours = [row.asleepH, row.deepH, row.coreH, row.remH, row.awakeH, row.inBedH]
  return hours.some((value) => value !== null && value > MAX_NIGHT_HOURS) ? null : row
}

function readWorkout(entry: unknown): WorkoutRow | null {
  if (!isObject(entry)) return null
  const start = dateOf(entry.start)
  const end = dateOf(entry.end)
  const duration = quantity(entry.duration)
  const durationS = duration === null ? null : Math.round(duration)
  if (typeof entry.id !== 'string' || entry.id === '') return null
  if (typeof entry.name !== 'string' || !start || !end || durationS === null) return null
  if (Date.parse(end.iso) < Date.parse(start.iso)) return null

  const heartRate = isObject(entry.heartRate) ? entry.heartRate : {}
  const qtyOf = (value: unknown) => (isObject(value) ? quantity(value.qty) : null)
  const distance = isObject(entry.distance) ? entry.distance : {}

  return {
    externalId: entry.id,
    kind: entry.name,
    startedAt: start.iso,
    endedAt: end.iso,
    durationS,
    avgHr: qtyOf(heartRate.avg) ?? qtyOf(entry.avgHeartRate),
    maxHr: qtyOf(heartRate.max) ?? qtyOf(entry.maxHeartRate),
    distanceKm: toKilometres(distance.qty, distance.units),
  }
}

/** Plusieurs valeurs pour un même jour : maximum pour un cumul, moyenne sinon. */
function mergeDaily(values: Map<string, number[]>): DailyRow[] {
  const rows: DailyRow[] = []
  for (const [key, list] of values) {
    const [day, metric] = key.split('|') as [string, HealthMetric]
    const value = CUMULATIVE_METRICS.includes(metric)
      ? Math.max(...list)
      : round3(list.reduce((sum, item) => sum + item, 0) / list.length)
    rows.push({ day, metric, value })
  }
  return rows
}

/** `null` si le corps n'a pas la forme `{ data: { metrics?, workouts? } }`. */
export function fromHealthAutoExport(payload: unknown): HealthBatch | null {
  if (!isObject(payload) || !isObject(payload.data)) return null
  const { metrics, workouts } = payload.data

  const dailyValues = new Map<string, number[]>()
  const nights = new Map<string, SleepRow>()
  const weighIns = new Map<string, WeighInSample>()
  const ignored = new Set<string>()

  for (const metric of Array.isArray(metrics) ? metrics : []) {
    if (!isObject(metric) || typeof metric.name !== 'string') continue
    const entries = Array.isArray(metric.data) ? metric.data : []

    if (metric.name === 'sleep_analysis') {
      for (const entry of entries) {
        // Export par segments (Summarize Data désactivé) : pas de totalSleep, une phase dans `value`.
        if (isObject(entry) && typeof entry.totalSleep !== 'number' && 'value' in entry) {
          ignored.add('sleep_analysis (non résumé)')
          continue
        }
        const night = readSleep(entry)
        if (!night) continue
        // Une nuit par date (iPhone et montre) : on garde la plus longue.
        const known = nights.get(night.night)
        if (!known || night.asleepH > known.asleepH) nights.set(night.night, night)
      }
      continue
    }

    // Avant la liste blanche, qui ne connaît pas le poids : sinon il finirait dans ignored.
    if (HAE_WEIGHT_NAMES.includes(metric.name)) {
      const units = typeof metric.units === 'string' ? metric.units : ''
      const factor = Object.hasOwn(KG_PER_UNIT, units) ? KG_PER_UNIT[units] : undefined
      if (factor === undefined) {
        ignored.add(`${metric.name} (${String(metric.units)})`)
        continue
      }
      for (const entry of entries) {
        if (!isObject(entry)) continue
        const when = dateOf(entry.date)
        const qty = quantity(entry.qty)
        if (!when || qty === null) continue
        // Daté exactement 00:00:00 : un résumé par jour, la moyenne des pesées du jour, refusée.
        if (when.iso.slice(11, 19) === '00:00:00') {
          ignored.add(`${metric.name} (résumé par jour)`)
          continue
        }
        const weightKg = round2(qty * factor)
        if (!(weightKg > 0 && weightKg <= MAX_WEIGHT_KG)) continue
        // Une pesée par instant, la dernière l'emporte, comme les entraînements : deux lignes de
        // même clé dans un même upsert feraient échouer Postgres.
        const measuredAt = new Date(when.iso).toISOString()
        weighIns.set(measuredAt, { measuredAt, weightKg })
      }
      continue
    }

    const ours = Object.hasOwn(HAE_METRIC_NAMES, metric.name) ? HAE_METRIC_NAMES[metric.name] : undefined
    if (!ours) {
      ignored.add(metric.name)
      continue
    }
    if (ours === 'distance_km' && !(typeof metric.units === 'string' && Object.hasOwn(KM_PER_UNIT, metric.units))) {
      ignored.add(`${metric.name} (${String(metric.units)})`)
      continue
    }

    // Pas de garde « non résumé » ici, contrairement au sommeil et au poids : rien ne garantit que
    // Health Auto Export date ses résumés à 00:00:00, et une erreur couperait toutes les données de
    // la montre. L'automatisation des pesées ne doit envoyer que le poids (consigne du 11/12/2026).
    for (const entry of entries) {
      if (!isObject(entry)) continue
      const when = dateOf(entry.date)
      const qty = quantity(entry.qty)
      if (!when || qty === null) continue
      const value = ours === 'distance_km' ? toKilometres(qty, metric.units) : qty
      if (value === null) continue
      const key = `${when.day}|${ours}`
      dailyValues.set(key, [...(dailyValues.get(key) ?? []), value])
    }
  }

  // Un identifiant par envoi (clé unique en base) : le dernier l'emporte.
  const workoutsById = new Map<string, WorkoutRow>()
  for (const entry of Array.isArray(workouts) ? workouts : []) {
    const workout = readWorkout(entry)
    if (workout) workoutsById.set(workout.externalId, workout)
  }

  return {
    daily: mergeDaily(dailyValues),
    nights: [...nights.values()],
    workouts: [...workoutsById.values()],
    weighIns: [...weighIns.values()].sort((a, b) => a.measuredAt.localeCompare(b.measuredAt)),
    ignored: [...ignored].sort().slice(0, MAX_IGNORED).map((name) => name.slice(0, MAX_IGNORED_LENGTH)),
  }
}
