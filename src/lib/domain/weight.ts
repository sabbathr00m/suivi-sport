import { addDays, daysBetween, isoWeekday, parisDay, parisHour } from './week.js'

export type DayPoint = { day: string; value: number }

/**
 * Des pesées espacées (une par semaine jusqu'au 11/12/2026) : une pesée décalée d'un jour ou
 * deux doit rester dans une fenêtre de N semaines. Trois jours de marge.
 */
export const WEIGH_IN_TOLERANCE_DAYS = 3

/** D'où vient une pesée horodatée : la balance, par Apple Santé, ou une saisie à la main. */
export type WeighInSource = 'sante' | 'manuel'

/** Demi-journée d'une pesée, à l'heure de Paris. */
export type WeighInSlot = 'matin' | 'soir'

/** Avant midi, heure de Paris : pesée du matin (décision du 11/12/2026). */
export const MORNING_UNTIL_HOUR = 12

/**
 * Pesée horodatée (11/12/2026) : la balance via Apple Santé, ou une saisie à la main. `at` est un
 * instant ISO (UTC) ; le jour et la demi-journée de Paris sont calculés une fois, par `weighInOf`.
 */
export type WeighIn = {
  at: string
  kg: number
  source: WeighInSource
  day: string
  slot: WeighInSlot
}

/** Une pesée lue ou saisie, avec son jour et sa demi-journée de Paris. */
export function weighInOf(sample: { at: string; kg: number; source: WeighInSource }): WeighIn {
  const instant = new Date(sample.at)
  return {
    at: instant.toISOString(),
    kg: sample.kg,
    source: sample.source,
    day: parisDay(instant),
    slot: parisHour(instant) < MORNING_UNTIL_HOUR ? 'matin' : 'soir',
  }
}

/**
 * Vrai si `candidate` fait foi plutôt que `known`, dans la même demi-journée. Sans saisie, la
 * première pesée de la balance (au lever, ou en rentrant), plus comparable d'un jour à l'autre.
 * Une saisie à la main l'emporte, la dernière faisant foi, comme « une nouvelle saisie remplace
 * la précédente » : elle corrige aussi une pesée d'invité de la même demi-journée ; après midi,
 * une saisie compte comme pesée du soir.
 */
function preferred(candidate: WeighIn, known: WeighIn): boolean {
  if (candidate.source !== known.source) return candidate.source === 'manuel'
  if (candidate.source === 'manuel') return candidate.at > known.at
  return candidate.at < known.at
}

/**
 * La pesée qui fait foi de chaque jour pour une demi-journée : une valeur par jour, triée par
 * jour croissant. L'ordre des pesées reçues ne compte pas.
 */
export function dailyWeighIns(weighIns: WeighIn[], slot: WeighInSlot): DayPoint[] {
  const byDay = new Map<string, WeighIn>()
  for (const weighIn of weighIns) {
    if (weighIn.slot !== slot) continue
    const known = byDay.get(weighIn.day)
    if (known === undefined || preferred(weighIn, known)) byDay.set(weighIn.day, weighIn)
  }
  return [...byDay.values()]
    .map((weighIn) => ({ day: weighIn.day, value: weighIn.kg }))
    .sort((a, b) => a.day.localeCompare(b.day))
}

/**
 * Une valeur par jour, triée par jour croissant : celle de `first` pour un jour qu'elle couvre,
 * sinon la dernière de `fallback`. Un `null` de `first` efface le jour : une saisie de
 * mensurations remplace celles du jour, même laissées vides (11/12/2026).
 */
export function mergeByDay(
  first: { day: string; value: number | null }[],
  fallback: DayPoint[],
): DayPoint[] {
  const byDay = new Map<string, number | null>()
  for (const point of fallback) byDay.set(point.day, point.value)
  for (const point of first) byDay.set(point.day, point.value)
  return [...byDay.entries()]
    .flatMap(([day, value]) => (value === null ? [] : [{ day, value }]))
    .sort((a, b) => a.day.localeCompare(b.day))
}

/**
 * Poids du matin de chaque jour : la série que lisent la tendance, le bilan, le plateau et le
 * coach. Les anciennes pesées hebdomadaires sans heure (table measurements, jusqu'au 11/12/2026)
 * comptent comme pesées du matin ; un jour qui a les deux garde la pesée horodatée.
 */
export function morningWeighIns(weighIns: WeighIn[], weekly: DayPoint[]): DayPoint[] {
  return mergeByDay(dailyWeighIns(weighIns, 'matin'), weekly)
}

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
 * Mini-courbe du poids dans Parcourir : un point par semaine (du lundi au dimanche), la moyenne
 * glissante sur 7 jours au dernier jour pesé de la semaine, les `count` dernières semaines. Avec une
 * pesée par semaine, ce sont les pesées elles-mêmes (moins de 7 jours d'écart : leur moyenne, comme
 * la courbe de l'écran Corps) ; avec une pesée du matin par jour, la moyenne de chaque semaine, sans
 * l'écart d'un jour à l'autre (conception, décision 7, 11/12/2026).
 */
export function weeklyPoints(points: DayPoint[], count: number): DayPoint[] {
  const byWeek = new Map<string, DayPoint>()
  for (const point of movingAverage(points, 7)) byWeek.set(addDays(point.day, 1 - isoWeekday(point.day)), point)
  return [...byWeek.values()].slice(-count)
}

/**
 * Points sur lesquels porte la tendance : la moyenne glissante 7 jours, limitée aux
 * `overWeeks` semaines qui précèdent la dernière pesée (marge comprise). Avec une pesée du
 * matin par jour, la moyenne glissante lisse les écarts d'un jour à l'autre ; avec une pesée
 * par semaine, elle est la pesée elle-même et 3 semaines donnent 4 pesées.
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
