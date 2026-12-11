// Extensions explicites : ce module est aussi chargé par la fonction serveur, en ESM natif.
import type { HealthMetric } from './healthMetrics.js'
import type { Signal } from './signals.js'
import { addDays, daysBetween, parisDay } from './week.js'

// Chiffres et signaux tirés des données de la montre. Comme pour le reste du bilan, le calcul
// est déterministe : le modèle ne fait qu'interpréter. La période va de `from` à `to` inclus.

/** Objectif quotidien de pas, et jours mesurés minimum pour en parler. */
export const STEPS_TARGET = 8000
export const MIN_MEASURED_DAYS = 5

/** Sommeil : moyenne visée, seuil d'une nuit courte, nuits courtes qui suffisent à signaler. */
export const SLEEP_TARGET_HOURS = 7
export const SHORT_NIGHT_HOURS = 6
export const SHORT_NIGHTS = 3

/** Types d'activité gardés dans le résumé, et longueur maximale de leur nom. */
export const MAX_WORKOUT_KINDS = 20
export const MAX_WORKOUT_KIND_LENGTH = 80

/** Référence : médiane des 28 jours qui précèdent la période, d'au moins 14 valeurs. */
export const BASELINE_DAYS = 28
export const BASELINE_MIN_VALUES = 14
/** Fréquence au repos en hausse à partir de +5 bpm ; variabilité en baisse à partir de −20 %. */
export const RESTING_HR_RISE_BPM = 5
export const HRV_DROP_RATIO = 0.8

/** Forme cardio : écart avec la valeur d'il y a 8 semaines, à une semaine près. */
export const VO2MAX_DELTA_DAYS = 56
export const VO2MAX_TOLERANCE_DAYS = 7

/** Synchronisation : au-delà de 48 h elle est en retard, au-delà de 14 jours arrêtée. */
export const SYNC_WAIT_MAX_HOURS = 48
export const SYNC_STOPPED_DAYS = 14

export type HealthDay = { day: string; metric: HealthMetric; value: number }
export type HealthNight = { night: string; asleepH: number }
export type HealthWorkout = { kind: string; startedAt: string; durationS: number }
export type HealthInput = {
  daily: HealthDay[]
  nights: HealthNight[]
  workouts: HealthWorkout[]
  lastSyncAt: string | null
  /**
   * Dernier envoi non vide qui peut porter les nuits : tout envoi sauf ceux de « Mesures du jour ».
   * Lu pour l'attente du Bilan seulement ; absent, c'est celui de `lastSyncAt`.
   */
  lastNightsSyncAt?: string | null
}

export type HealthStats = {
  steps: { averagePerDay: number | null; daysMeasured: number; daysAtTarget: number; target: number }
  sleep: { averageHours: number | null; nightsMeasured: number; shortNights: number }
  restingHr: { averageBpm: number | null; daysMeasured: number; baselineBpm: number | null }
  hrv: { averageMs: number | null; daysMeasured: number; baselineMs: number | null }
  vo2max: { last: number | null; delta8Weeks: number | null }
  workouts: { kind: string; count: number; minutes: number }[]
  missingDays: number
  lastSyncAt: string | null
}

const round = (value: number, digits: number) => Number(value.toFixed(digits))

const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Valeurs d'une mesure du `from` au `to` inclus, une par jour (la plus récente saisie). */
function dailyValues(health: HealthInput, metric: HealthMetric, from: string, to: string): number[] {
  const byDay = new Map<string, number>()
  for (const entry of health.daily) {
    if (entry.metric === metric && entry.day >= from && entry.day <= to) byDay.set(entry.day, entry.value)
  }
  return [...byDay.values()]
}

/** Moyenne des jours mesurés de la période, et référence des 28 jours précédents. */
function vital(health: HealthInput, metric: HealthMetric, from: string, to: string) {
  const values = dailyValues(health, metric, from, to)
  const before = dailyValues(health, metric, addDays(from, -BASELINE_DAYS), addDays(from, -1))
  return {
    average: values.length > 0 ? round(mean(values), 1) : null,
    daysMeasured: values.length,
    baseline: before.length >= BASELINE_MIN_VALUES ? round(median(before), 1) : null,
  }
}

function compute(health: HealthInput, from: string, to: string): Omit<HealthStats, 'lastSyncAt'> {
  const steps = dailyValues(health, 'steps', from, to)
  const restingHr = vital(health, 'resting_hr', from, to)
  const hrv = vital(health, 'hrv', from, to)

  const nights = new Map<string, number>()
  for (const night of health.nights) {
    if (night.night >= from && night.night <= to) nights.set(night.night, night.asleepH)
  }
  const sleep = [...nights.values()]

  const vo2 = health.daily
    .filter((entry) => entry.metric === 'vo2max' && entry.day <= to)
    .sort((a, b) => a.day.localeCompare(b.day))
  const last = vo2.at(-1) ?? null
  let earlier: HealthDay | null = null
  if (last) {
    const target = addDays(last.day, -VO2MAX_DELTA_DAYS)
    for (const entry of vo2) {
      const gap = Math.abs(daysBetween(entry.day, target))
      if (gap <= VO2MAX_TOLERANCE_DAYS && (!earlier || gap < Math.abs(daysBetween(earlier.day, target)))) {
        earlier = entry
      }
    }
  }

  const grouped = new Map<string, { count: number; seconds: number }>()
  for (const workout of health.workouts) {
    const day = parisDay(new Date(workout.startedAt))
    if (day < from || day > to) continue
    // Un type aberrant ne doit pas faire refuser tout le bilan : nom tronqué, nombre de types borné.
    const kind = workout.kind.slice(0, MAX_WORKOUT_KIND_LENGTH)
    const group = grouped.get(kind) ?? { count: 0, seconds: 0 }
    group.count++
    group.seconds += workout.durationS
    grouped.set(kind, group)
  }

  return {
    steps: {
      averagePerDay: steps.length > 0 ? round(mean(steps), 0) : null,
      daysMeasured: steps.length,
      daysAtTarget: steps.filter((value) => value >= STEPS_TARGET).length,
      target: STEPS_TARGET,
    },
    sleep: {
      averageHours: sleep.length > 0 ? round(mean(sleep), 2) : null,
      nightsMeasured: sleep.length,
      shortNights: sleep.filter((hours) => hours < SHORT_NIGHT_HOURS).length,
    },
    restingHr: { averageBpm: restingHr.average, daysMeasured: restingHr.daysMeasured, baselineBpm: restingHr.baseline },
    hrv: { averageMs: hrv.average, daysMeasured: hrv.daysMeasured, baselineMs: hrv.baseline },
    vo2max: {
      last: last?.value ?? null,
      delta8Weeks: last && earlier ? round(last.value - earlier.value, 1) : null,
    },
    workouts: [...grouped]
      .map(([kind, { count, seconds }]) => ({ kind, count, minutes: Math.round(seconds / 60) }))
      .sort((a, b) => b.minutes - a.minutes || a.kind.localeCompare(b.kind))
      .slice(0, MAX_WORKOUT_KINDS),
    missingDays: daysBetween(from, to) + 1 - steps.length,
  }
}

/** `null` tant qu'aucune synchronisation n'a eu lieu. */
export function healthStats(health: HealthInput, from: string, to: string): HealthStats | null {
  if (health.lastSyncAt === null) return null
  return { ...compute(health, from, to), lastSyncAt: health.lastSyncAt }
}

export function healthSignals(health: HealthInput, from: string, to: string): Signal[] {
  const { steps, sleep, restingHr, hrv } = compute(health, from, to)
  const signals: Signal[] = []

  if (
    steps.averagePerDay !== null &&
    steps.daysMeasured >= MIN_MEASURED_DAYS &&
    steps.averagePerDay < STEPS_TARGET
  ) {
    signals.push({
      kind: 'low_steps',
      detail: { averagePerDay: steps.averagePerDay, daysMeasured: steps.daysMeasured, target: STEPS_TARGET },
    })
  }

  if (
    sleep.averageHours !== null &&
    ((sleep.nightsMeasured >= MIN_MEASURED_DAYS && sleep.averageHours < SLEEP_TARGET_HOURS) ||
      sleep.shortNights >= SHORT_NIGHTS)
  ) {
    signals.push({
      kind: 'short_sleep',
      detail: {
        averageHours: sleep.averageHours,
        nightsMeasured: sleep.nightsMeasured,
        shortNights: sleep.shortNights,
      },
    })
  }

  if (
    restingHr.averageBpm !== null &&
    restingHr.baselineBpm !== null &&
    restingHr.daysMeasured >= MIN_MEASURED_DAYS &&
    round(restingHr.averageBpm - restingHr.baselineBpm, 1) >= RESTING_HR_RISE_BPM
  ) {
    signals.push({
      kind: 'resting_hr_up',
      detail: { averageBpm: restingHr.averageBpm, baselineBpm: restingHr.baselineBpm },
    })
  }

  if (
    hrv.averageMs !== null &&
    hrv.baselineMs !== null &&
    hrv.daysMeasured >= MIN_MEASURED_DAYS &&
    hrv.averageMs <= hrv.baselineMs * HRV_DROP_RATIO + 1e-9
  ) {
    signals.push({ kind: 'hrv_down', detail: { averageMs: hrv.averageMs, baselineMs: hrv.baselineMs } })
  }

  return signals
}

export type SyncState = 'never' | 'fresh' | 'waiting' | 'stale' | 'stopped'

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

/** Jours entiers écoulés depuis la dernière synchronisation. */
export function daysSinceSync(lastSyncAt: string, now: Date): number {
  return Math.floor((now.getTime() - new Date(lastSyncAt).getTime()) / DAY_MS)
}

/**
 * `fresh` : synchronisée le jour même à Paris. Sinon `waiting` sous 48 h, `stale` sous 14 jours,
 * `stopped` au-delà. Tout envoi de mesures reçu après minuit porte la veille entière (« Mesures » :
 * les 7 jours précédents ; « Mesures du jour », toutes les heures depuis le 11/12/2026 : la veille et
 * aujourd'hui). `fresh` prouve donc les mesures de la veille complètes. Pas le sommeil : seule
 * « Mesures » le porte, d'où la seconde condition de l'attente du Bilan (waitsForWatch).
 */
export function syncState(lastSyncAt: string | null, now: Date): SyncState {
  if (lastSyncAt === null) return 'never'
  const last = new Date(lastSyncAt)
  if (parisDay(last) === parisDay(now)) return 'fresh'
  if (now.getTime() - last.getTime() < SYNC_WAIT_MAX_HOURS * HOUR_MS) return 'waiting'
  return daysSinceSync(lastSyncAt, now) < SYNC_STOPPED_DAYS ? 'stale' : 'stopped'
}

/**
 * Nom de l'automatisation de Health Auto Export qui envoie la journée en cours toutes les heures
 * (item 7, 11/12/2026). Elle ne porte pas le sommeil : ses envois ne disent rien des nuits.
 */
export const HOURLY_AUTOMATION = 'Mesures du jour'

/** Un envoi de « Mesures du jour » : le nom reçu, sans tenir compte de la casse ni des espaces. */
export function isHourlyAutomation(name: string | null): boolean {
  if (name === null) return false
  return name.trim().replace(/\s+/g, ' ').toLowerCase() === HOURLY_AUTOMATION.toLowerCase()
}

/**
 * Le Bilan attend-il la montre (spec raccord Apple Santé, §9.5, tranché le 11/12/2026) ? Oui tant
 * que rien n'est arrivé depuis minuit, et aussi tant que les nuits n'ont pas été renvoyées depuis
 * minuit : « Mesures du jour » porte la veille entière mais pas la nuit de samedi à dimanche, que
 * seul un autre envoi (« Mesures », les 7 jours précédents) apporte. Chaque attente cesse 48 h après
 * le dernier envoi qui la lèverait (syncState) : le Bilan ne reste jamais bloqué.
 */
export function waitsForWatch(health: HealthInput | undefined, now: Date): boolean {
  if (!health) return false
  const nightsSyncAt = health.lastNightsSyncAt === undefined ? health.lastSyncAt : health.lastNightsSyncAt
  return syncState(health.lastSyncAt, now) === 'waiting' || syncState(nightsSyncAt, now) === 'waiting'
}
