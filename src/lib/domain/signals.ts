import { healthSignals, type HealthInput } from './health.js'
import type { LoadHistoryEntry } from './progression.js'
import { lastCompleteWeek, mondayOf, programStart, weekTarget } from './schedule.js'
import { addDays, daysBetween } from './week.js'
import { trendPoints, WEIGH_IN_TOLERANCE_DAYS, weightTrend, type DayPoint } from './weight.js'

// Spec §9 : le calcul est déterministe, l'IA ne fait qu'interpréter ce qui sort d'ici.
// Les fenêtres du bilan suivent sa semaine : la dernière semaine complète, du lundi au dimanche
// (décision de Brayan du 30/11). La stagnation et le plateau lisent les séances et pesées passées.

/**
 * Stagnation : même charge sur 3 séances consécutives, sans les valider, et sans gagner de
 * répétitions au total (double progression, lot 2 du 17/12/2026 : rester à la même charge en
 * gagnant des répétitions, c'est progresser).
 */
export const STAGNATION_SESSIONS = 3
/** Une stagnation n'est signalée que si sa dernière séance date de moins de 2 semaines. */
export const STAGNATION_MAX_AGE_DAYS = 14

/**
 * Haltère au maximum (relecture du 17/12/2026) : à la charge la plus lourde de l'haltère, la
 * charge ne peut plus monter. Deux séances validées à cette charge, la dernière comprise : la
 * première à tempo normal, la seconde avec la descente lente que l'écran demande ensuite. Le bilan
 * peut alors proposer du volume.
 */
export const MAX_VALIDATED_SESSIONS = 2

/** Déficit protéines : cible manquée au moins 3 jours sur les 7 derniers. */
export const PROTEIN_WINDOW_DAYS = 7
export const PROTEIN_MISSED_DAYS = 3

/** Assiduité : séances réalisées / attendues sur les deux dernières semaines complètes ; faible sous 75 %. */
export const ADHERENCE_WINDOW_DAYS = 14
export const ADHERENCE_MIN_RATE = 0.75

/**
 * Tendance pondérale sur 3 semaines de poids du matin, lissés sur 7 jours : au moins 4 points (une
 * pesée par semaine en donnait 4 ; une par jour en donne une vingtaine, 11/12/2026).
 */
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
export type ExerciseHistory = {
  slug: string
  name: string
  entries: LoadHistoryEntry[]
  /**
   * Charge la plus lourde de l'haltère, pour un exercice à l'haltère unique dont on connaît les
   * charges possibles ; absente sinon.
   */
  maxLoadKg?: number
  /**
   * Une séance à cette charge a été validée, face à la cible de sa propre version, sur l'historique
   * de l'écran de séance (plus long que les six semaines du bilan) : l'écran montre alors la
   * consigne de tempo.
   */
  maxValidated?: boolean
}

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
  /** Poids du matin, un par jour, anciennes pesées hebdomadaires comprises (11/12/2026). */
  weighIns: DayPoint[]
  /** Données de la montre ; sans elles, aucun signal santé. */
  health?: HealthInput
}

export type Signal =
  | {
      kind: 'stagnation'
      detail: {
        slug: string
        exercise: string
        loadKg: number
        sessions: number
        since: string
        /**
         * La série est à la charge la plus lourde de l'haltère, déjà validée avant elle : la
         * descente lente demandée ensuite fait d'abord perdre des répétitions.
         */
        atDumbbellMax?: boolean
      }
    }
  | {
      kind: 'dumbbell_max'
      detail: {
        slug: string
        exercise: string
        loadKg: number
        /** Séances validées à cette charge, la dernière comprise. */
        validatedSessions: number
        /** Répétitions de toutes les séries de la dernière séance, quand on les connaît. */
        totalReps?: number
      }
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
  'dumbbell_max',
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
    ...input.exercises.flatMap((exercise) => dumbbellMax(exercise, input.today)),
    ...proteinDeficit(input),
    ...lowAdherence(input),
    ...weightPlateau(input),
    // Les signaux santé portent sur la semaine du bilan, comme ses chiffres.
    ...(input.health ? healthSignals(input.health, lastCompleteWeek(input.today).from, lastCompleteWeek(input.today).to) : []),
  ]
}

/** Validée face à la cible de sa propre version quand on la connaît, sinon face à celle d'aujourd'hui. */
const validated = (entry: LoadHistoryEntry) => entry.validatedThen ?? entry.allRepsCompleted

function stagnation(exercise: ExerciseHistory, today: string): Signal[] {
  const past = exercise.entries
    .filter((entry) => entry.day < today)
    .sort((a, b) => a.day.localeCompare(b.day))
  const last = past.at(-1)
  if (!last || daysBetween(last.day, today) > STAGNATION_MAX_AGE_DAYS) return []

  // Série finale de séances à la même charge, aucune validée. Une séance validée face à la cible
  // de sa propre version l'arrête, même si une hausse de volume l'a relevée depuis.
  let start = past.length
  while (start > 0 && past[start - 1].load === last.load && !validated(past[start - 1])) {
    start--
  }
  const streak = past.length - start
  if (streak < STAGNATION_SESSIONS) return []

  // Double progression : des répétitions gagnées sur les trois dernières séances ne sont pas une
  // stagnation. Le total de la dernière se compare à celui de la première des trois, pas au début
  // de la série : un gain ancien ne couvre pas un plateau qui dure. Sans le total de chacune des
  // trois, la règle d'avant s'applique.
  const totals = past.slice(-STAGNATION_SESSIONS).map((entry) => entry.totalReps)
  if (totals.every((total) => total !== undefined) && totals[totals.length - 1] > totals[0]) return []

  // À la charge la plus lourde de l'haltère, déjà validée : la descente lente fait baisser les
  // répétitions, et une charge plus basse l'effacerait de l'écran. Le bilan le sait.
  const max = exercise.maxLoadKg
  const atDumbbellMax =
    max !== undefined &&
    last.load >= max &&
    (exercise.maxValidated === true || past.slice(0, start).some((entry) => entry.load >= max && validated(entry)))

  return [
    {
      kind: 'stagnation',
      detail: {
        slug: exercise.slug,
        exercise: exercise.name,
        loadKg: last.load,
        sessions: streak,
        since: past[start].day,
        ...(atDumbbellMax ? { atDumbbellMax: true } : {}),
      },
    },
  ]
}

/**
 * Haltère au maximum : la dernière séance est à la charge la plus lourde de l'haltère et validée,
 * et au moins MAX_VALIDATED_SESSIONS séances l'ont été à cette charge. Validée s'entend ici face à
 * la cible d'aujourd'hui (`allRepsCompleted`) : après une hausse de volume, il faut de nouveau deux
 * séances validées avant d'en proposer une autre.
 */
function dumbbellMax(exercise: ExerciseHistory, today: string): Signal[] {
  const max = exercise.maxLoadKg
  if (max === undefined) return []
  const past = exercise.entries
    .filter((entry) => entry.day < today)
    .sort((a, b) => a.day.localeCompare(b.day))
  const last = past.at(-1)
  if (!last || daysBetween(last.day, today) > STAGNATION_MAX_AGE_DAYS) return []
  if (last.load < max || !last.allRepsCompleted) return []

  const validated = past.filter((entry) => entry.load >= max && entry.allRepsCompleted).length
  if (validated < MAX_VALIDATED_SESSIONS) return []

  return [
    {
      kind: 'dumbbell_max',
      detail: {
        slug: exercise.slug,
        exercise: exercise.name,
        loadKg: last.load,
        validatedSessions: validated,
        ...(last.totalReps === undefined ? {} : { totalReps: last.totalReps }),
      },
    },
  ]
}

function proteinDeficit({ today, nutrition, proteinTargetG }: SignalInput): Signal[] {
  // La semaine du bilan.
  const { from, to } = lastCompleteWeek(today)
  // Un jour sans aucune saisie (un écart déclaré seul, par exemple) n'est pas une donnée.
  const logged = nutrition.filter(
    (record) => record.day >= from && record.day <= to && (record.proteinG > 0 || record.targetMet),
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

/**
 * Assiduité sur les deux dernières semaines complètes (lundi–dimanche) : les séances se font
 * n'importe quel jour, seul leur nombre compte face aux objectifs des deux semaines.
 */
function lowAdherence({ today, sessions, programWeekdays }: SignalInput): Signal[] {
  const start = programStart(sessions)
  const thisMonday = mondayOf(today)
  const windowStart = addDays(thisMonday, -ADHERENCE_WINDOW_DAYS)
  const windowEnd = addDays(thisMonday, -1)
  // Moins de deux semaines complètes de programme : la mesure n'a pas encore de sens.
  if (start === null || start > windowStart) return []

  const count = programWeekdays.length
  const planned = weekTarget(start, count, windowStart, today) + weekTarget(start, count, addDays(windowStart, 7), today)
  if (planned === 0) return []

  const done = doneDays(sessions, windowStart, windowEnd)
  // Des séances en plus une semaine ne rattrapent rien au-delà : on plafonne à 100 %.
  const rate = Math.min(1, done / planned)
  if (rate >= ADHERENCE_MIN_RATE) return []

  return [{ kind: 'low_adherence', detail: { done, planned, rate, windowDays: ADHERENCE_WINDOW_DAYS } }]
}

/**
 * Tendance du poids du matin en kg par semaine, ou `null` sans assez de pesées : la garde du
 * plateau, au moins PLATEAU_MIN_WEIGH_INS points sur au moins PLATEAU_MIN_SPAN_DAYS jours, qui rend
 * vrai le « sur 3 semaines » affiché. Avec une pesée du matin par jour, deux matins de suite
 * donneraient sinon l'écart d'un jour multiplié par 7 (relecture du 11/12/2026).
 */
export function morningTrend(points: DayPoint[]): number | null {
  const used = trendPoints(points, PLATEAU_WEEKS)
  if (used.length < PLATEAU_MIN_WEIGH_INS) return null
  if (daysBetween(used[0].day, used[used.length - 1].day) < PLATEAU_MIN_SPAN_DAYS) return null
  return weightTrend(points, PLATEAU_WEEKS)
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
