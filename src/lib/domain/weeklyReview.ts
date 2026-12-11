// Extensions explicites : ce module est aussi chargé par la fonction serveur, en ESM natif.
import { healthStats, type HealthStats } from './health.js'
import { lastCompleteWeek, mondayOf, programStart, weekTarget } from './schedule.js'
import { doneDays, PLATEAU_WEEKS, type SignalInput } from './signals.js'
import { addDays, daysBetween } from './week.js'
import { latestPerDay, trendPoints, weightTrend, type DayPoint } from './weight.js'

/**
 * Période d'un bilan ouvert le jour `today` : la dernière semaine complète, du lundi au dimanche,
 * quel que soit le jour d'ouverture (décision de Brayan du 30/11 : les séances se font n'importe
 * quel jour). Un seul bilan par semaine (spec §12) : `weekOf` est le lundi de la semaine en cours.
 */
export function reviewPeriod(today: string): { from: string; to: string; weekOf: string } {
  return { ...lastCompleteWeek(today), weekOf: mondayOf(today) }
}

/** Chiffres de la période, affichés à Brayan et transmis au modèle en résumé. */
export type WeekStats = {
  from: string
  to: string
  sessions: { done: number; planned: number }
  protein: { daysMet: number; daysLogged: number; targetG: number }
  /** Moyenne et tendance des poids du matin (11/12/2026). */
  weight: { averageKg: number | null; trendKgPerWeek: number | null }
  waist: { lastCm: number | null; deltaCm4Weeks: number | null }
  /** `null` tant que la montre n'a jamais synchronisé. */
  health: HealthStats | null
}

/** Tout ce que le bilan lit : les entrées des signaux, plus les tours de taille. */
export type ReviewData = SignalInput & { waists: DayPoint[] }

/** Le premier bilan attend une semaine de données : avant, il n'y a rien à interpréter. */
export const FIRST_REVIEW_AFTER_DAYS = 7

/** Jour à partir duquel un premier bilan a du sens, ou `null` sans aucune donnée. */
export function firstReviewDay(data: ReviewData): string | null {
  const days = [
    ...data.sessions.map((session) => session.day),
    ...data.nutrition.map((record) => record.day),
    ...data.weighIns.map((point) => point.day),
  ].sort()
  return days.length > 0 ? addDays(days[0], FIRST_REVIEW_AFTER_DAYS) : null
}

/** Spec §9 : le tour de taille se lit en delta sur 4 semaines, à 3 jours près. */
export const WAIST_DELTA_DAYS = 28
const WAIST_TOLERANCE_DAYS = 3

const round = (value: number, digits: number) => Number(value.toFixed(digits))

/** Point le plus proche de `day`, à `tolerance` jours près au plus. */
function closest(points: DayPoint[], day: string, tolerance: number): DayPoint | null {
  let best: DayPoint | null = null
  for (const point of points) {
    const gap = Math.abs(daysBetween(point.day, day))
    if (gap <= tolerance && (!best || gap < Math.abs(daysBetween(best.day, day)))) best = point
  }
  return best
}

/** Dernier tour de taille au plus tard le `to`, et son écart sur 4 semaines. */
export function waistChange(waists: DayPoint[], to: string): WeekStats['waist'] {
  const points = latestPerDay(waists.filter((point) => point.day <= to))
  const last = points.at(-1) ?? null
  const earlier = last && closest(points, addDays(last.day, -WAIST_DELTA_DAYS), WAIST_TOLERANCE_DAYS)
  return {
    lastCm: last?.value ?? null,
    deltaCm4Weeks: last && earlier ? round(last.value - earlier.value, 1) : null,
  }
}

export function weekStats(data: ReviewData): WeekStats {
  const { from, to } = reviewPeriod(data.today)
  const start = programStart(data.sessions)

  // Comme pour les signaux : un jour sans aucune saisie n'est pas une donnée.
  const logged = data.nutrition.filter(
    (record) => record.day >= from && record.day <= to && (record.proteinG > 0 || record.targetMet),
  )

  // data.weighIns est la série du matin, une par jour, anciennes pesées hebdomadaires comprises :
  // la moyenne de la semaine porte sur ses matins (11/12/2026).
  const weighIns = latestPerDay(data.weighIns.filter((point) => point.day <= to))
  const periodWeighIns = weighIns.filter((point) => point.day >= from)
  const averageKg =
    periodWeighIns.length > 0
      ? round(periodWeighIns.reduce((total, point) => total + point.value, 0) / periodWeighIns.length, 1)
      : null
  const trendKgPerWeek =
    trendPoints(weighIns, PLATEAU_WEEKS).length >= 2 ? round(weightTrend(weighIns, PLATEAU_WEEKS), 2) : null

  return {
    from,
    to,
    sessions: {
      done: doneDays(data.sessions, from, to),
      // L'objectif de la semaine analysée ; rien avant la première séance.
      planned: start === null ? 0 : weekTarget(start, data.programWeekdays.length, from, data.today),
    },
    protein: {
      daysMet: logged.filter((record) => record.targetMet).length,
      daysLogged: logged.length,
      targetG: data.proteinTargetG,
    },
    weight: { averageKg, trendKgPerWeek },
    waist: waistChange(data.waists, to),
    health: data.health ? healthStats(data.health, from, to) : null,
  }
}

/** Y a-t-il quoi que ce soit à lire dans la période : séance, protéines, pesée ou montre. */
export function hasData(stats: WeekStats): boolean {
  const { sessions, protein, weight, health } = stats
  return (
    sessions.done > 0 ||
    sessions.planned > 0 ||
    protein.daysLogged > 0 ||
    weight.averageKg !== null ||
    (health !== null &&
      (health.steps.daysMeasured > 0 || health.sleep.nightsMeasured > 0 || health.workouts.length > 0))
  )
}
