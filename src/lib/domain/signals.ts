import { healthSignals, type HealthInput } from './health.js'
import type { LoadHistoryEntry } from './progression.js'
import { addDays, daysBetween, isoWeekday } from './week.js'
import { trendPoints, WEIGH_IN_TOLERANCE_DAYS, weightTrend, type DayPoint } from './weight.js'

// Spec §9 : le calcul est déterministe, l'IA ne fait qu'interpréter ce qui sort d'ici.
// Toutes les fenêtres se terminent la veille de `today` : la journée en cours n'est pas finie.

/** Stagnation : même charge sur 3 séances consécutives, sans les valider. */
export const STAGNATION_SESSIONS = 3
/** Une stagnation n'est signalée que si sa dernière séance date de moins de 2 semaines. */
export const STAGNATION_MAX_AGE_DAYS = 14

/** Déficit protéines : cible manquée au moins 3 jours sur les 7 derniers. */
export const PROTEIN_WINDOW_DAYS = 7
export const PROTEIN_MISSED_DAYS = 3

/** Assiduité : séances réalisées / prévues sur 14 jours glissants ; faible sous 75 %. */
export const ADHERENCE_WINDOW_DAYS = 14
export const ADHERENCE_MIN_RATE = 0.75

/**
 * Montée en charge du programme (docs/programme-muscu-4j.md), comptée en semaines depuis
 * la première séance : semaines 1–2 lundi et mercredi, 3–4 lundi, mercredi et jeudi,
 * puis tous les jours du programme.
 */
export const RAMP_UP: readonly { throughWeek: number; weekdays: readonly number[] }[] = [
  { throughWeek: 2, weekdays: [1, 3] },
  { throughWeek: 4, weekdays: [1, 3, 4] },
]

/** Tendance pondérale sur 3 semaines : avec une pesée par semaine, 4 pesées. */
export const PLATEAU_WEEKS = 3
export const PLATEAU_MIN_WEIGH_INS = 4
export const PLATEAU_MIN_SPAN_DAYS = PLATEAU_WEEKS * 7 - WEIGH_IN_TOLERANCE_DAYS
/** Au-delà, la dernière pesée est trop vieille pour parler de la situation actuelle. */
export const PLATEAU_MAX_AGE_DAYS = 10
/** En deçà d'une perte de 0,1 kg par semaine, le poids ne baisse plus. */
export const PLATEAU_MAX_LOSS_KG_PER_WEEK = 0.1

export type SessionRecord = {
  day: string
  /** `null` pour une séance hors programme, exclue de l'assiduité. */
  programDayId: string | null
  status: 'done' | 'partial' | 'skipped'
}

/** Séances passées d'un exercice à charge, en ordre chronologique. */
export type ExerciseHistory = { slug: string; name: string; entries: LoadHistoryEntry[] }

export type NutritionRecord = {
  day: string
  proteinG: number
  targetMet: boolean
  deviationDeclared: boolean
}

export type SignalInput = {
  /** Jour de référence à Paris, `yyyy-MM-dd`. */
  today: string
  /** Jours de la semaine (1 = lundi) du programme actif. */
  programWeekdays: number[]
  proteinTargetG: number
  sessions: SessionRecord[]
  exercises: ExerciseHistory[]
  nutrition: NutritionRecord[]
  weighIns: DayPoint[]
  /** Données de la montre ; sans elles, aucun signal santé. */
  health?: HealthInput
}

export type Signal =
  | {
      kind: 'stagnation'
      detail: { slug: string; exercise: string; loadKg: number; sessions: number; since: string }
    }
  | {
      kind: 'protein_deficit'
      detail: {
        missedDays: number
        loggedDays: number
        windowDays: number
        averageProteinG: number
        targetG: number
      }
    }
  | {
      kind: 'low_adherence'
      detail: { done: number; planned: number; rate: number; windowDays: number }
    }
  | {
      kind: 'weight_plateau'
      detail: { slopeKgPerWeek: number; weighIns: number; from: string; to: string }
    }
  | { kind: 'low_steps'; detail: { averagePerDay: number; daysMeasured: number; target: number } }
  | { kind: 'short_sleep'; detail: { averageHours: number; nightsMeasured: number; shortNights: number } }
  | { kind: 'resting_hr_up'; detail: { averageBpm: number; baselineBpm: number } }
  | { kind: 'hrv_down'; detail: { averageMs: number; baselineMs: number } }

export type SignalKind = Signal['kind']

/** Signaux qui déclenchent un bilan avec propositions. */
export const TRIGGER_SIGNALS: readonly SignalKind[] = [
  'stagnation',
  'protein_deficit',
  'low_adherence',
  'weight_plateau',
]
/** Signaux de récupération : ils nuancent le bilan sans le déclencher seuls. */
export const RECOVERY_SIGNALS: readonly SignalKind[] = ['short_sleep', 'resting_hr_up', 'hrv_down']

const round = (value: number, digits: number) => Number(value.toFixed(digits))

export function detectSignals(input: SignalInput): Signal[] {
  return [
    ...input.exercises.flatMap((exercise) => stagnation(exercise, input.today)),
    ...proteinDeficit(input),
    ...lowAdherence(input),
    ...weightPlateau(input),
    ...(input.health ? healthSignals(input.health, addDays(input.today, -7), addDays(input.today, -1)) : []),
  ]
}

function stagnation(exercise: ExerciseHistory, today: string): Signal[] {
  const past = exercise.entries
    .filter((entry) => entry.day < today)
    .sort((a, b) => a.day.localeCompare(b.day))
  const last = past.at(-1)
  if (!last || daysBetween(last.day, today) > STAGNATION_MAX_AGE_DAYS) return []

  // Série finale de séances à la même charge, aucune validée.
  let start = past.length
  while (
    start > 0 &&
    past[start - 1].load === last.load &&
    !past[start - 1].allRepsCompleted
  ) {
    start--
  }
  const streak = past.length - start
  if (streak < STAGNATION_SESSIONS) return []

  return [
    {
      kind: 'stagnation',
      detail: {
        slug: exercise.slug,
        exercise: exercise.name,
        loadKg: last.load,
        sessions: streak,
        since: past[start].day,
      },
    },
  ]
}

function proteinDeficit({ today, nutrition, proteinTargetG }: SignalInput): Signal[] {
  const from = addDays(today, -PROTEIN_WINDOW_DAYS)
  // Un jour sans aucune saisie (un écart déclaré seul, par exemple) n'est pas une donnée.
  const logged = nutrition.filter(
    (record) => record.day >= from && record.day < today && (record.proteinG > 0 || record.targetMet),
  )
  const missed = logged.filter((record) => !record.targetMet)
  if (missed.length < PROTEIN_MISSED_DAYS) return []

  const average = logged.reduce((total, record) => total + record.proteinG, 0) / logged.length
  return [
    {
      kind: 'protein_deficit',
      detail: {
        missedDays: missed.length,
        loggedDays: logged.length,
        windowDays: PROTEIN_WINDOW_DAYS,
        averageProteinG: round(average, 1),
        targetG: proteinTargetG,
      },
    },
  ]
}

/** Jours prévus la semaine n° `week` du programme, montée en charge comprise. */
function plannedWeekdays(week: number, programWeekdays: number[]): number[] {
  const step = RAMP_UP.find((candidate) => week <= candidate.throughWeek)
  return step ? programWeekdays.filter((day) => step.weekdays.includes(day)) : programWeekdays
}

/** Première séance de programme (faite ou déclarée manquée), ou `null` avant de commencer. */
function programStart(sessions: SessionRecord[]): string | null {
  const days = sessions.filter((session) => session.programDayId !== null).map((session) => session.day)
  return days.length > 0 ? days.sort()[0] : null
}

/**
 * Séances prévues du `from` au `to` inclus : jours du programme, montée en charge comptée
 * depuis la semaine de la première séance. Rien n'est prévu avant cette première séance.
 */
export function plannedDays(
  sessions: SessionRecord[],
  programWeekdays: number[],
  from: string,
  to: string,
): number {
  const start = programStart(sessions)
  if (start === null) return 0

  const firstMonday = addDays(start, 1 - isoWeekday(start))
  let planned = 0
  for (let day = from > start ? from : start; day <= to; day = addDays(day, 1)) {
    const week = Math.floor(daysBetween(firstMonday, day) / 7) + 1
    if (plannedWeekdays(week, programWeekdays).includes(isoWeekday(day))) planned++
  }
  return planned
}

/** Jours avec une séance de programme faite, même en partie, du `from` au `to` inclus. */
export function doneDays(sessions: SessionRecord[], from: string, to: string): number {
  return new Set(
    sessions
      .filter(
        (session) =>
          session.programDayId !== null &&
          session.status !== 'skipped' &&
          session.day >= from &&
          session.day <= to,
      )
      .map((session) => session.day),
  ).size
}

function lowAdherence({ today, sessions, programWeekdays }: SignalInput): Signal[] {
  const start = programStart(sessions)
  const windowStart = addDays(today, -ADHERENCE_WINDOW_DAYS)
  // Moins de 14 jours de programme : la mesure sur 14 jours n'a pas encore de sens.
  if (start === null || start > windowStart) return []

  const yesterday = addDays(today, -1)
  const planned = plannedDays(sessions, programWeekdays, windowStart, yesterday)
  if (planned === 0) return []

  const done = doneDays(sessions, windowStart, yesterday)
  // Une séance déplacée d'un jour reste une séance faite : on plafonne à 100 %.
  const rate = Math.min(1, done / planned)
  if (rate >= ADHERENCE_MIN_RATE) return []

  return [{ kind: 'low_adherence', detail: { done, planned, rate, windowDays: ADHERENCE_WINDOW_DAYS } }]
}

function weightPlateau({ today, weighIns }: SignalInput): Signal[] {
  const known = weighIns.filter((point) => point.day <= today)
  const used = trendPoints(known, PLATEAU_WEEKS)
  if (used.length < PLATEAU_MIN_WEIGH_INS) return []

  const from = used[0].day
  const to = used[used.length - 1].day
  if (daysBetween(from, to) < PLATEAU_MIN_SPAN_DAYS) return []
  if (daysBetween(to, today) > PLATEAU_MAX_AGE_DAYS) return []

  const slope = weightTrend(known, PLATEAU_WEEKS)
  if (slope <= -PLATEAU_MAX_LOSS_KG_PER_WEEK) return []

  return [
    {
      kind: 'weight_plateau',
      detail: { slopeKgPerWeek: round(slope, 2), weighIns: used.length, from, to },
    },
  ]
}
