import { addDays, daysBetween } from './week.js'

export type DayPoint = { day: string; value: number }

/**
 * Brayan se pèse une fois par semaine : une pesée décalée d'un jour ou deux doit rester
 * dans une fenêtre de N semaines. Trois jours de marge.
 */
export const WEIGH_IN_TOLERANCE_DAYS = 3

/** Une valeur par jour (la dernière fournie fait foi), triée par jour croissant. */
export function latestPerDay(points: DayPoint[]): DayPoint[] {
  const byDay = new Map<string, number>()
  for (const point of points) byDay.set(point.day, point.value)
  return [...byDay.entries()]
    .map(([day, value]) => ({ day, value }))
    .sort((a, b) => a.day.localeCompare(b.day))
}

/**
 * Moyenne glissante sur `windowDays` jours calendaires finissant à chaque point.
 * Avec moins de données que la fenêtre, la moyenne porte sur les jours disponibles.
 */
export function movingAverage(points: DayPoint[], windowDays: number): DayPoint[] {
  const series = latestPerDay(points)
  return series.map((point) => {
    const from = addDays(point.day, -(windowDays - 1))
    const inWindow = series.filter((other) => other.day >= from && other.day <= point.day)
    const sum = inWindow.reduce((total, other) => total + other.value, 0)
    return { day: point.day, value: sum / inWindow.length }
  })
}

/**
 * Points sur lesquels porte la tendance : la moyenne glissante 7 jours, limitée aux
 * `overWeeks` semaines qui précèdent la dernière pesée (marge comprise). Avec une pesée
 * par semaine, la moyenne est la pesée elle-même et 3 semaines donnent 4 pesées.
 */
export function trendPoints(points: DayPoint[], overWeeks: number): DayPoint[] {
  const smoothed = movingAverage(points, 7)
  if (smoothed.length === 0) return []
  const lastDay = smoothed[smoothed.length - 1].day
  const from = addDays(lastDay, -(overWeeks * 7 + WEIGH_IN_TOLERANCE_DAYS))
  return smoothed.filter((point) => point.day >= from)
}

/**
 * Tendance en kg par semaine (négative en perte) : pente de la droite de régression
 * sur les points de `trendPoints`.
 */
export function weightTrend(points: DayPoint[], overWeeks: number): number {
  const recent = trendPoints(points, overWeeks)
  if (recent.length < 2) return 0

  const xs = recent.map((point) => daysBetween(recent[0].day, point.day))
  const ys = recent.map((point) => point.value)
  const meanX = xs.reduce((a, b) => a + b, 0) / xs.length
  const meanY = ys.reduce((a, b) => a + b, 0) / ys.length
  const variance = xs.reduce((total, x) => total + (x - meanX) ** 2, 0)
  if (variance === 0) return 0

  const covariance = xs.reduce((total, x, i) => total + (x - meanX) * (ys[i] - meanY), 0)
  return (covariance / variance) * 7
}
