// Extensions explicites : ce module est aussi chargé par la fonction serveur, en ESM natif.
import type { SessionRecord } from './signals.js'
import { addDays, daysBetween, isoWeekday } from './week.js'

/**
 * Montée en charge du programme (docs/programme-muscu-4j.md) en séances par semaine (conception du
 * 30/11, « séance suivante »), comptée en semaines depuis celle de la première séance : 2 en
 * semaines 1 et 2, 3 en semaines 3 et 4, puis tout le programme. Les séances s'enchaînent dans
 * l'ordre du programme, n'importe quel jour.
 */
export const WEEKLY_TARGETS: readonly { throughWeek: number; sessions: number }[] = [
  { throughWeek: 2, sessions: 2 },
  { throughWeek: 4, sessions: 3 },
]

/** Séances attendues la semaine n° `week` du programme ; jamais plus que le programme n'en compte. */
export function weeklyTarget(week: number, programDayCount: number): number {
  const step = WEEKLY_TARGETS.find((candidate) => week <= candidate.throughWeek)
  return Math.min(step?.sessions ?? programDayCount, programDayCount)
}

/** Lundi de la semaine (lundi–dimanche) qui contient `day`. */
export function mondayOf(day: string): string {
  return addDays(day, 1 - isoWeekday(day))
}

/**
 * Séances attendues la semaine qui commence le lundi `monday`. Rien n'est attendu une semaine finie
 * avant la première séance ; avant toute séance, la semaine en cours vaut la semaine 1.
 */
export function weekTarget(start: string | null, programDayCount: number, monday: string, today: string): number {
  if (start === null) return monday === mondayOf(today) ? weeklyTarget(1, programDayCount) : 0
  if (addDays(monday, 6) < start) return 0
  return weeklyTarget(programWeekOf(start, monday), programDayCount)
}

/**
 * La dernière semaine complète (lundi–dimanche) avant `today` : la semaine du bilan. Les séances se
 * font n'importe quel jour ; seule une semaine entière se compare à son objectif (décision de
 * Brayan du 30/11, après relecture).
 */
export function lastCompleteWeek(today: string): { from: string; to: string } {
  const monday = mondayOf(today)
  return { from: addDays(monday, -7), to: addDays(monday, -1) }
}

/**
 * Une séance, avec le rang de sa séance de programme dans l'ordre (le `weekday` de son jour). Sans
 * rang, la séance se retrouve par son identifiant parmi les jours du programme actif.
 */
export type OrderedSession = SessionRecord & { programDayOrder?: number | null }

/**
 * Séance de programme à faire `today` : celle commencée aujourd'hui, sinon celle qui suit, dans
 * l'ordre du programme, la dernière séance faite ou commencée ; la première quand il n'y en a pas.
 * Les séances déclarées manquées ne comptent pas. Le rang d'une séance passée décide, pas son
 * identifiant : il survit aux nouvelles versions du programme. `chosenId` : la séance choisie à la
 * main pour `today`, qui passe avant la suivante tant que rien n'est commencé ce jour-là.
 */
export function nextProgramDay<T extends { id: string; weekday: number }>(
  days: T[],
  sessions: OrderedSession[],
  today: string,
  chosenId: string | null = null,
): T | null {
  const ordered = [...days].sort((a, b) => a.weekday - b.weekday)
  if (ordered.length === 0) return null
  const rankOf = (session: OrderedSession) =>
    session.programDayOrder ?? ordered.find((day) => day.id === session.programDayId)?.weekday ?? null
  const counted = sessions.filter((session) => session.programDayId !== null && session.status !== 'skipped')

  const started = counted.find((session) => session.day === today)
  if (started) {
    const same =
      ordered.find((day) => day.id === started.programDayId) ?? ordered.find((day) => day.weekday === rankOf(started))
    if (same) return same
  }

  const chosen = chosenId === null ? undefined : ordered.find((day) => day.id === chosenId)
  if (chosen) return chosen

  const last = counted
    .filter((session) => session.day < today)
    .sort((a, b) => a.day.localeCompare(b.day))
    .at(-1)
  const rank = last ? rankOf(last) : null
  if (rank === null) return ordered[0]
  return ordered.find((day) => day.weekday > rank) ?? ordered[0]
}

/** Première séance de programme (faite ou déclarée manquée), ou `null` avant de commencer. */
export function programStart(sessions: SessionRecord[]): string | null {
  const days = sessions.filter((session) => session.programDayId !== null).map((session) => session.day)
  return days.length > 0 ? days.sort()[0] : null
}

/** Semaine du programme qui contient `day`, comptée depuis le lundi de la première séance ; 1 avant de commencer. */
export function programWeekOf(start: string | null, day: string): number {
  if (start === null) return 1
  return Math.max(1, Math.floor(daysBetween(mondayOf(start), day) / 7) + 1)
}
