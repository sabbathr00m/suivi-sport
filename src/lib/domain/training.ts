import type { LoadHistoryEntry } from './progression.js'
import { mondayOf, programStart, weekTarget } from './schedule.js'
import { doneDays, type SessionRecord } from './signals.js'
import { addDays } from './week.js'
import type { DayPoint } from './weight.js'

/** Un jour de la semaine : une séance y a été faite, c'est aujourd'hui, ou rien. Aucun jour n'est « manqué ». */
export type WeekDayState = 'faite' | 'aujourdhui' | 'libre'

export type WeekProgress = {
  /** Les 7 jours de la semaine (lundi–dimanche). */
  days: { weekday: number; day: string; state: WeekDayState }[]
  /** Jours de la semaine avec une séance de programme faite, même en partie. */
  done: number
  /** Objectif de la semaine (conception du 30/11, « séance suivante »). */
  planned: number
}

/**
 * La semaine en cours, pour Aujourd'hui et Parcourir : les séances se font n'importe quel jour ;
 * seul compte leur nombre, face à l'objectif. Avant toute séance, celui de la semaine 1.
 */
export function weekProgress(sessions: SessionRecord[], programWeekdays: number[], today: string): WeekProgress {
  const monday = mondayOf(today)
  const days = Array.from({ length: 7 }, (_, offset) => {
    const day = addDays(monday, offset)
    const done = sessions.some(
      (session) => session.day === day && session.programDayId !== null && session.status !== 'skipped',
    )
    const state: WeekDayState = done ? 'faite' : day === today ? 'aujourdhui' : 'libre'
    return { weekday: offset + 1, day, state }
  })
  return {
    days,
    done: doneDays(sessions, monday, addDays(monday, 6)),
    planned: weekTarget(programStart(sessions), programWeekdays.length, monday, today),
  }
}

// Ce que montrent la carte et le détail Entraînement (conception, §8.5), et l'avancement du
// mode séance. Les graphiques ne font qu'afficher ces points.

/** Semaines du graphique des séances, la semaine en cours comprise. */
export const SESSION_WEEKS = 8

export type WeekSessions = { weekOf: string; done: number; planned: number }

/**
 * Séances faites et attendues par semaine (lundi–dimanche), de la plus ancienne à la semaine en
 * cours, comptée en entier. L'objectif suit la montée en charge ; rien avant la première séance.
 */
export function sessionsPerWeek(
  sessions: SessionRecord[],
  programWeekdays: number[],
  today: string,
  weeks = SESSION_WEEKS,
): WeekSessions[] {
  const currentMonday = mondayOf(today)
  const start = programStart(sessions)
  const result: WeekSessions[] = []
  for (let index = weeks - 1; index >= 0; index--) {
    const weekOf = addDays(currentMonday, -7 * index)
    const sunday = addDays(weekOf, 6)
    result.push({
      weekOf,
      done: doneDays(sessions, weekOf, sunday),
      planned: start === null ? 0 : weekTarget(start, programWeekdays.length, weekOf, today),
    })
  }
  return result
}

/** Charges d'un exercice, une par séance, en points du graphique. */
export function loadPoints(entries: LoadHistoryEntry[]): DayPoint[] {
  return entries.map((entry) => ({ day: entry.day, value: entry.load }))
}

export type SessionProgress = { done: number; total: number; current: string | null; complete: boolean }

/**
 * Avancement de la séance : un exercice est fait quand toutes ses séries prévues le sont.
 * L'exercice en cours est le premier qui ne l'est pas, dans l'ordre du programme.
 */
export function sessionProgress(
  exercises: { exerciseId: string; targetSets: number }[],
  sets: { exerciseId: string }[],
): SessionProgress {
  const counts = new Map<string, number>()
  for (const set of sets) counts.set(set.exerciseId, (counts.get(set.exerciseId) ?? 0) + 1)
  const finished = (exercise: { exerciseId: string; targetSets: number }) =>
    (counts.get(exercise.exerciseId) ?? 0) >= exercise.targetSets

  const done = exercises.filter(finished).length
  return {
    done,
    total: exercises.length,
    current: exercises.find((exercise) => !finished(exercise))?.exerciseId ?? null,
    complete: exercises.length > 0 && done === exercises.length,
  }
}
