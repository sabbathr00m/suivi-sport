import { formatInTimeZone } from 'date-fns-tz'
import { formatDayMonth, formatHours, weekdayName } from '../format.js'
import { SHORT_NIGHT_HOURS, SLEEP_TARGET_HOURS, type HealthNight } from './health.js'
import type { DayValue } from './series.js'
import { addDays, daysBetween, TIME_ZONE } from './week.js'

/** Objectif de sommeil par nuit (conception, §8.4), en heures : celui des signaux du bilan. */
export { SLEEP_TARGET_HOURS }

/** Une nuit de la montre, datée du jour du réveil, avec ses phases et ses heures quand elles sont connues. */
export type SleepNight = HealthNight & {
  deepH: number | null
  coreH: number | null
  remH: number | null
  awakeH: number | null
  /** Heure d'endormissement (ISO). */
  start: string | null
  /** Heure de réveil (ISO). */
  end: string | null
}

export type StageKey = 'eveil' | 'paradoxal' | 'leger' | 'profond'

const round = (value: number, digits: number) => Number(value.toFixed(digits))

function nightsBetween(nights: SleepNight[], from: string, to: string): Map<string, SleepNight> {
  const byNight = new Map<string, SleepNight>()
  for (const night of nights) if (night.night >= from && night.night <= to) byNight.set(night.night, night)
  return byNight
}

/** Durée de sommeil par nuit du `from` au `to` inclus ; `null` pour une nuit sans mesure. */
export function nightSeries(nights: SleepNight[], from: string, to: string): DayValue[] {
  const byNight = nightsBetween(nights, from, to)
  const series: DayValue[] = []
  for (let day = from; day <= to; day = addDays(day, 1)) series.push({ day, value: byNight.get(day)?.asleepH ?? null })
  return series
}

/** Moyenne et nuits courtes (moins de 6 h) d'une période. */
export function sleepWeek(
  nights: SleepNight[],
  from: string,
  to: string,
): { averageHours: number | null; nightsMeasured: number; shortNights: number } {
  const hours = [...nightsBetween(nights, from, to).values()].map((night) => night.asleepH)
  return {
    averageHours: hours.length > 0 ? round(hours.reduce((total, value) => total + value, 0) / hours.length, 2) : null,
    nightsMeasured: hours.length,
    shortNights: hours.filter((value) => value < SHORT_NIGHT_HOURS).length,
  }
}

/** Phases d'une nuit, dans l'ordre éveil, paradoxal, léger, profond ; `null` si l'une manque. */
export function stagesOf(night: SleepNight): { key: StageKey; minutes: number; share: number }[] | null {
  const parts: [StageKey, number | null][] = [
    ['eveil', night.awakeH],
    ['paradoxal', night.remH],
    ['leger', night.coreH],
    ['profond', night.deepH],
  ]
  if (parts.some(([, hours]) => hours === null)) return null
  const minutes = parts.map(([key, hours]) => ({ key, minutes: Math.round((hours ?? 0) * 60) }))
  const total = minutes.reduce((sum, part) => sum + part.minutes, 0)
  if (total === 0) return null
  return minutes.map((part) => ({ ...part, share: part.minutes / total }))
}

const DAY_MINUTES = 24 * 60

/** Heure moyenne `HH:MM` à Paris, en moyenne circulaire : 23:40 et 00:20 donnent 00:00. */
export function meanClock(times: (string | null)[]): string | null {
  const minutes = times.flatMap((time) => {
    if (!time) return []
    const [hours, mins] = formatInTimeZone(new Date(time), TIME_ZONE, 'HH:mm').split(':').map(Number)
    return [hours * 60 + mins]
  })
  if (minutes.length === 0) return null
  const angles = minutes.map((value) => (value / DAY_MINUTES) * 2 * Math.PI)
  const sin = angles.reduce((total, angle) => total + Math.sin(angle), 0) / angles.length
  const cos = angles.reduce((total, angle) => total + Math.cos(angle), 0) / angles.length
  const mean = ((Math.atan2(sin, cos) / (2 * Math.PI)) * DAY_MINUTES + DAY_MINUTES) % DAY_MINUTES
  const rounded = Math.round(mean) % DAY_MINUTES
  return `${String(Math.floor(rounded / 60)).padStart(2, '0')}:${String(rounded % 60).padStart(2, '0')}`
}

/**
 * Phrase de synthèse du détail Sommeil : la moyenne face à l'objectif de 7 h, puis les nuits
 * courtes (nommées par leur jour sur une semaine, datées au-delà) ; `null` sans nuit.
 */
export function sleepSummary(nights: SleepNight[], from: string, to: string): { title: string; sentence: string } | null {
  const { averageHours } = sleepWeek(nights, from, to)
  if (averageHours === null) return null

  const minutes = Math.round(averageHours * 60)
  const target = SLEEP_TARGET_HOURS * 60
  const [title, position] =
    minutes > target
      ? ['Au-dessus de votre objectif', 'au-dessus de']
      : minutes === target
        ? ['À votre objectif', 'à']
        : minutes >= SHORT_NIGHT_HOURS * 60
          ? ['Sous votre objectif', 'sous']
          : ['Nuits courtes', 'sous']

  const short = [...nightsBetween(nights, from, to).values()].filter((night) => night.asleepH < SHORT_NIGHT_HOURS)
  let shortText: string
  if (short.length === 0) shortText = 'Aucune nuit sous 6 h.'
  else if (short.length > 1) shortText = `${short.length} nuits sous 6 h.`
  else {
    const day = short[0].night
    shortText =
      daysBetween(from, to) < 7
        ? `Une seule nuit sous 6 h, ${weekdayName(day)}.`
        : `Une seule nuit sous 6 h, le ${formatDayMonth(day)}.`
  }

  return {
    title,
    sentence: `Vous dormez en moyenne ${formatHours(averageHours)}, ${position} l’objectif de ${SLEEP_TARGET_HOURS} h. ${shortText}`,
  }
}
