// Extensions explicites, comme le reste du domaine (une partie est chargée par la fonction serveur).
import { BASELINE_DAYS, BASELINE_MIN_VALUES, median, type HealthDay } from './health.js'
import type { HealthMetric } from './healthMetrics.js'
import { addDays, isoWeekday } from './week.js'

/** Valeur d'un jour, `null` quand la mesure manque : un jour manquant n'est jamais un zéro. */
export type DayValue = { day: string; value: number | null }

const round = (value: number, digits: number) => Number(value.toFixed(digits))

/** Un élément par jour du `from` au `to` inclus ; deux valeurs le même jour : la dernière fait foi. */
export function dailySeries(daily: HealthDay[], metric: HealthMetric, from: string, to: string): DayValue[] {
  const byDay = new Map<string, number>()
  for (const entry of daily) {
    if (entry.metric === metric && entry.day >= from && entry.day <= to) byDay.set(entry.day, entry.value)
  }
  const series: DayValue[] = []
  for (let day = from; day <= to; day = addDays(day, 1)) series.push({ day, value: byDay.get(day) ?? null })
  return series
}

/**
 * Mesures espacées (pesées, tours de taille, charges) jour par jour, du `from` au `to` inclus :
 * `null` les jours sans mesure ; deux mesures le même jour, la dernière fait foi.
 */
export function seriesOf(points: { day: string; value: number }[], from: string, to: string): DayValue[] {
  const byDay = new Map<string, number>()
  for (const point of points) if (point.day >= from && point.day <= to) byDay.set(point.day, point.value)
  const series: DayValue[] = []
  for (let day = from; day <= to; day = addDays(day, 1)) series.push({ day, value: byDay.get(day) ?? null })
  return series
}

/**
 * Le jour le plus récent, du `from` au `to` inclus, qui porte l'une des `metrics` ; `null` s'il
 * n'y en a aucun. La journée en cours peut ne pas être encore arrivée (avant le premier envoi du
 * jour) : « le jour » est celui-là.
 */
export function lastDayWith(daily: HealthDay[], metrics: readonly HealthMetric[], from: string, to: string): string | null {
  let last: string | null = null
  for (const entry of daily) {
    if (!metrics.includes(entry.metric) || entry.day < from || entry.day > to) continue
    if (last === null || entry.day > last) last = entry.day
  }
  return last
}

/** Moyenne des jours mesurés ; `null` sans aucun jour mesuré. */
export function meanOf(series: DayValue[]): number | null {
  const values = series.flatMap((entry) => (entry.value === null ? [] : [entry.value]))
  return values.length > 0 ? values.reduce((total, value) => total + value, 0) / values.length : null
}

/** Moyennes par semaine (lundi en `weekOf`), dans l'ordre de la série. */
export function weeklyMeans(series: DayValue[]): { weekOf: string; value: number | null }[] {
  const weeks = new Map<string, DayValue[]>()
  for (const entry of series) {
    const weekOf = addDays(entry.day, 1 - isoWeekday(entry.day))
    weeks.set(weekOf, [...(weeks.get(weekOf) ?? []), entry])
  }
  return [...weeks].map(([weekOf, entries]) => ({ weekOf, value: meanOf(entries) }))
}

/**
 * Habitude d'une mesure : médiane des 28 jours qui précèdent `before`, à partir de 14 valeurs,
 * arrondie au dixième (mêmes règles que la référence du bilan).
 */
export function baselineAt(daily: HealthDay[], metric: HealthMetric, before: string): number | null {
  const values = dailySeries(daily, metric, addDays(before, -BASELINE_DAYS), addDays(before, -1)).flatMap((entry) =>
    entry.value === null ? [] : [entry.value],
  )
  return values.length >= BASELINE_MIN_VALUES ? round(median(values), 1) : null
}
