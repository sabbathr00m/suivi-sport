import { useCallback, useEffect, useState } from 'react'
import { healthStats } from '../../lib/domain/health'
import { DAY_ACTIVITY_METRICS, type HealthMetric } from '../../lib/domain/healthMetrics'
import { dailySeries, lastDayWith, meanOf } from '../../lib/domain/series'
import type { SessionRecord } from '../../lib/domain/signals'
import { nightSeries } from '../../lib/domain/sleep'
import { dayWord } from '../../lib/domain/today'
import { weekProgress, type WeekDayState } from '../../lib/domain/training'
import { addDays, parisDay } from '../../lib/domain/week'
import { weeklyPoints, type DayPoint } from '../../lib/domain/weight'
import { formatCount, formatHours, formatNumber, formatShortDay, formatSigned } from '../../lib/format'
import { WEEKDAY_LETTERS } from '../../ui/weekdays'
import type { HealthData } from '../health/healthApi'
import { useHealth } from '../health/useHealth'
import { useMeasurements } from '../measurements/useMeasurements'
import { useNutritionDay } from '../nutrition/useNutritionDay'
import type { ProgramDaySummary } from '../session/sessionApi'
import { useProgram } from '../session/useProgram'

const DASH = '—'
/** Espace insécable : un nombre et son unité restent sur la même ligne. */
const NBSP = ' '

/** Ce qu'affiche Parcourir (conception, §8.4) : six tuiles et les autres mesures de la montre. */
export type BrowseModel = {
  training: { value: string; sub: string; week: { weekday: number; letter: string; state: WeekDayState }[] }
  body: { value: string | null; sub: string; points: number[] }
  /** Un jour sans saisie, une nuit ou une journée sans mesure : `null`, un vide dans la tuile. */
  protein: { value: string; sub: string; grams: (number | null)[]; max: number }
  sleep: { value: string; sub: string; points: (number | null)[]; max: number }
  activity: { value: string; points: (number | null)[]; max: number }
  heart: { value: string; points: number[] }
  others: { distance: string; exercise: string; stand: string; flights: string; vo2max: string; hrv: string }
}

export type BrowseSources = {
  today: string
  program: { days: ProgramDaySummary[]; sessions: SessionRecord[] }
  health: HealthData | null
  /** `loaded` faux : la journée de repas n'a pas encore été lue ; absent, elle l'a été. */
  nutrition: { target: number; week: { day: string; grams: number | null; met: boolean }[]; loaded?: boolean }
  measurements: { lastWeighIn: DayPoint | null; trendKgPerWeek: number | null; weighIns: DayPoint[] }
}

const valuesOf = (series: { value: number | null }[]) => series.map((entry) => entry.value)
const measured = (series: { value: number | null }[]) => series.flatMap((entry) => (entry.value === null ? [] : [entry.value]))

/** Sur combien des 7 dernières nuits porte la moyenne : une nuit sans mesure n'est jamais comptée. */
function nightsLabel(count: number): string {
  if (count === 0) return 'aucune nuit mesurée sur 7'
  if (count === 1) return 'une seule nuit mesurée sur 7'
  return count === 7 ? `moyenne des 7${NBSP}nuits` : `moyenne de ${count}${NBSP}nuits sur 7`
}

export function buildBrowseModel({ today, program, health, nutrition, measurements }: BrowseSources): BrowseModel {
  const week = weekProgress(program.sessions, [...new Set(program.days.map((day) => day.weekday))], today)
  const daily = health?.daily ?? []
  const nights = nightSeries(health?.nights ?? [], addDays(today, -6), today)
  const input = health ? { ...health, workouts: [] } : null
  // La semaine glissante qui finit aujourd'hui, comme les détails en « 7 jours ».
  const lastWeek = input && healthStats(input, addDays(today, -6), today)
  // La journée en cours peut ne pas être encore arrivée (avant le premier envoi du jour) : les chiffres
  // « du jour » sont ceux de la dernière journée reçue cette semaine, nommée (« hier », « samedi »).
  const activityDay = lastDayWith(daily, DAY_ACTIVITY_METRICS, addDays(today, -6), today)
  const dayValue = (metric: HealthMetric) =>
    daily.filter((entry) => entry.day === activityDay && entry.metric === metric).at(-1)?.value ?? null

  const { lastWeighIn, trendKgPerWeek } = measurements
  const distance = dayValue('distance_km')
  const exercise = dayValue('exercise_min')
  const stand = dayValue('stand_hours')
  const flights = dayValue('flights')
  const vo2 = lastWeek?.vo2max ?? null
  const sleepAverage = lastWeek?.sleep.averageHours ?? null
  // Les pas d'une journée en cours ne sont pas finis : la moyenne, comme celle du détail, s'arrête à hier.
  const steps = meanOf(dailySeries(daily, 'steps', addDays(today, -6), addDays(today, -1)))
  const restingHr = lastWeek?.restingHr.averageBpm ?? null
  const hrv = lastWeek?.hrv.averageMs ?? null
  const grams = nutrition.week.map((day) => day.grams)
  const stepDays = dailySeries(daily, 'steps', addDays(today, -6), today)

  return {
    training: {
      value: program.days.length === 0 ? DASH : `${week.done} sur ${week.planned}`,
      sub: 'séances cette semaine',
      week: week.days.map(({ weekday, state }) => ({ weekday, letter: WEEKDAY_LETTERS[weekday - 1], state })),
    },
    body: lastWeighIn
      ? {
          value: `${formatNumber(lastWeighIn.value, 1)}${NBSP}kg`,
          sub:
            trendKgPerWeek === null
              ? `pesée du ${formatShortDay(lastWeighIn.day)}`
              : `${formatSigned(trendKgPerWeek)}${NBSP}kg par semaine`,
          // Huit semaines, une moyenne par semaine : pas l'écart d'un jour à l'autre des pesées du matin.
          points: weeklyPoints(measurements.weighIns, 8).map((point) => point.value),
        }
      : { value: null, sub: 'Pas encore de pesée', points: [] },
    // Une journée pas encore lue (après minuit, hors réseau) n'a ni cible ni semaine : rien n'est
    // compté, plutôt que « 1 sur 7 » à la cible de 0 g.
    protein:
      nutrition.loaded === false
        ? { value: DASH, sub: 'jours à la cible', grams: [], max: 0 }
        : {
            value: `${nutrition.week.filter((day) => day.met).length} sur ${nutrition.week.length}`,
            sub: `jours à la cible de ${formatNumber(nutrition.target)}${NBSP}g`,
            grams,
            max: Math.max(nutrition.target, ...measured(nutrition.week.map((day) => ({ value: day.grams })))),
          },
    sleep: {
      value: sleepAverage === null ? DASH : formatHours(sleepAverage),
      sub: nightsLabel(nights.filter((entry) => entry.value !== null).length),
      points: valuesOf(nights),
      max: Math.max(9, ...measured(nights)),
    },
    activity: {
      value: steps === null ? DASH : formatCount(steps),
      points: valuesOf(stepDays),
      max: Math.max(8000, ...measured(stepDays)),
    },
    heart: {
      value: restingHr === null ? DASH : `${formatNumber(restingHr, 0)}${NBSP}bpm`,
      points: measured(dailySeries(daily, 'resting_hr', addDays(today, -13), today)),
    },
    others: {
      distance:
        distance === null || activityDay === null
          ? DASH
          : `${formatNumber(distance, 1)}${NBSP}km ${dayWord(activityDay, today)}`,
      exercise: exercise === null ? DASH : `${formatNumber(exercise, 0)}${NBSP}min`,
      stand: stand === null ? DASH : `${formatNumber(stand, 0)}${NBSP}h`,
      flights: flights === null ? DASH : formatNumber(flights, 0),
      vo2max:
        vo2?.last == null
          ? DASH
          : vo2.delta8Weeks === null
            ? formatNumber(vo2.last, 1)
            : `${formatNumber(vo2.last, 1)} · ${formatSigned(vo2.delta8Weeks, 1)} en 8${NBSP}sem.`,
      hrv: hrv === null ? DASH : `${formatNumber(hrv, 0)}${NBSP}ms`,
    },
  }
}

/**
 * Les sources de Parcourir ; `model` est `null` jusqu'à la fin de leur première lecture.
 * `retry` les relit toutes, sans effacer l'écran.
 */
export function useBrowseModel(date: Date, visible = true): { model: BrowseModel | null; retry(): void } {
  const today = parisDay(date)
  const health = useHealth(date, visible)
  const program = useProgram()
  const nutrition = useNutritionDay(date)
  const measurements = useMeasurements(date, visible)

  const { reload: reloadHealth } = health
  const { reload: reloadProgram } = program
  const { retry: retryNutrition } = nutrition
  const { reload: reloadMeasurements } = measurements
  const retry = useCallback(() => {
    reloadHealth()
    reloadProgram()
    retryNutrition()
    reloadMeasurements()
  }, [reloadHealth, reloadProgram, retryNutrition, reloadMeasurements])

  const allLoaded = [health, program, nutrition, measurements].every((source) => !source.loading)
  // Après la première lecture, une relecture garde l'écran tel quel.
  const [booted, setBooted] = useState(false)
  useEffect(() => {
    if (allLoaded) setBooted(true)
  }, [allLoaded])

  if (!booted && !allLoaded) return { model: null, retry }
  return {
    retry,
    model: buildBrowseModel({
      today,
      program: { days: program.days, sessions: program.sessions },
      health: health.data,
      nutrition: { target: nutrition.target, week: nutrition.week, loaded: nutrition.loaded },
      measurements: {
        lastWeighIn: measurements.lastWeighIn,
        trendKgPerWeek: measurements.trendKgPerWeek,
        weighIns: measurements.weighIns,
      },
    }),
  }
}
