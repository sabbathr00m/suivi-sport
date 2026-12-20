import { useCallback, useEffect, useState } from 'react'
import type { Bar } from '../../charts/BarChart'
import { loadUnitOf } from '../../lib/domain/progression'
import { PROTEIN_FLOOR_G } from '../../lib/domain/protein'
import { recoveryOf, type Recovery } from '../../lib/domain/recovery'
import { nextProgramDay, programStart, type OrderedSession } from '../../lib/domain/schedule'
import { readDayChoice, writeDayChoice } from '../session/dayChoice'
import { dailySeries, meanOf } from '../../lib/domain/series'
import { sleepWeek, stagesOf, type StageKey } from '../../lib/domain/sleep'
import {
  chipValues,
  headline,
  nextSessionSentence,
  proteinRemaining,
  recoverySentence,
  reviewCardOf,
  sessionStatusOf,
  sleepComparison,
  startSteps as startStepsOf,
  syncLineOf,
  weeklyMeasureDue,
  type SessionStatus,
  type TodayInput,
  type WeeklyMeasure,
} from '../../lib/domain/today'
import { sessionProgress, weekProgress, type WeekDayState } from '../../lib/domain/training'
import { addDays, isoWeekday, parisDay } from '../../lib/domain/week'
import { FIRST_REVIEW_AFTER_DAYS } from '../../lib/domain/weeklyReview'
import type { DayPoint } from '../../lib/domain/weight'
import { formatCount, formatDayLong, formatDayMonth, formatMinutes, formatNumber, formatSigned, formatTimeOfDay, formatWeekRange, weekdayName } from '../../lib/format'
import type { HealthData } from '../health/healthApi'
import { useHealth } from '../health/useHealth'
import type { Measurement } from '../measurements/measurementsApi'
import { useMeasurements } from '../measurements/useMeasurements'
import { fetchFirstNutritionDay, type Meal } from '../nutrition/nutritionApi'
import { useNutritionDay } from '../nutrition/useNutritionDay'
import { useReviewStatus } from '../review/useReviewStatus'
import { repsRange } from '../session/exerciseText'
import type { ProgramDaySummary } from '../session/sessionApi'
import type { ProgramDay, ProgramExercise } from '../session/types'
import { useProgram } from '../session/useProgram'
import { useSessionLog } from '../session/useSessionLog'

export { PROTEIN_FLOOR_G }

export type { WeekDayState }

/** Ce qu'affiche l'onglet Aujourd'hui (conception, §8.2), tout calculé, prêt à afficher. */
export type TodayModel = {
  /** « Lundi 30 novembre ». */
  dateLabel: string
  chips: Record<'seance' | 'proteines' | 'sommeil' | 'recuperation' | 'pas', string>
  headline: { title: string; subtitle: string }
  status: SessionStatus
  /** Carte Séance, ou Semaine une fois l'objectif de la semaine atteint ; `null` sans programme. */
  session: {
    card: 'seance' | 'semaine'
    /** Séance du jour (« Bas du corps A ») : celle commencée aujourd'hui, sinon la suivante dans l'ordre. */
    name: string
    action: { label: string; kind: 'principal' | 'secondaire' } | null
    week: { weekday: number; letter: string; state: WeekDayState }[]
    doneCount: number
    plannedCount: number
    exercises: { name: string; target: string; load: string; note: string }[]
    next: string | null
    /**
     * Les autres séances du programme, à choisir à la place de celle proposée tant que rien n'est
     * commencé aujourd'hui (20/12/2026) ; vide sinon.
     */
    choices: { id: string; name: string }[]
  } | null
  protein: {
    total: number
    target: number
    floor: typeof PROTEIN_FLOOR_G
    quickMeals: Meal[]
    remaining: string
    /** Le dernier changement n'a pas été enregistré : la carte le dit (revue finale). */
    saveFailed: boolean
    /** La journée a été lue : avant, la carte grise ses ajouts, qui seraient refusés. */
    loaded: boolean
  }
  sleep: {
    /** « Cette nuit », ou la dernière nuit reçue, datée : « Nuit du 27 au 28 novembre ». */
    title: string
    hours: number | null
    stages: { key: StageKey; label: string; minutes: number; display: string }[] | null
    comparison: string | null
  }
  recovery: Recovery & { sentence: string }
  /**
   * Les pas du jour, ou ceux d'hier quand la montre n'a pas encore envoyé la journée. `asOf` : heure de
   * l'envoi qui les a apportés (« 14 h 05 ») quand la journée montrée n'est pas finie en base, sinon `null`.
   */
  steps: { value: number | null; when: 'aujourd’hui' | 'hier'; asOf: string | null; bars: Bar[]; average: number | null }
  /** Séries pas encore en base (celles d'un jour précédent comprises) : à renvoyer. */
  pendingSets: number
  /** « Pour bien démarrer » ; `null` une fois les trois étapes faites. */
  startSteps: { id: 'repas' | 'pesee' | 'seance'; done: boolean }[] | null
  /** Aide de l'étape « Faire votre première séance » : « Bas du corps A, 5 exercices ». */
  nextSessionHint: string | null
  /** Le rappel de la semaine est affiché. */
  weighInDue: boolean
  /** La pesée, ou le tour de taille seul quand la balance envoie déjà le poids (11/12/2026). */
  weighInKind: WeeklyMeasure
  reviewCard: ReturnType<typeof reviewCardOf>
  /** « Montre synchronisée aujourd’hui à 8 h 12 ». */
  syncLine: string
  /** Une source n'a pas pu être lue : le reste s'affiche, avec de quoi réessayer. */
  incomplete: boolean
}

/** Tout ce que lit Aujourd'hui, déjà chargé. */
export type TodaySources = {
  today: string
  /** Séance choisie à la main pour aujourd'hui, ou `null`. */
  chosenDayId?: string | null
  program: { days: ProgramDaySummary[]; sessions: OrderedSession[] }
  /**
   * Séance du jour (exercices, charges), séries enregistrées aujourd'hui, arrêt de la séance, séries
   * d'un jour précédent restées sur l'appareil.
   */
  log: {
    day: ProgramDay | null
    sets: { exerciseId: string; sync?: 'synced' | 'pending' | 'failed' }[]
    ended?: boolean
    queuedElsewhere?: number
  }
  health: HealthData | null
  /** `loaded` absent : la journée est lue. */
  nutrition: { total: number; target: number; met: boolean; quickMeals: Meal[]; saveFailed?: boolean; loaded?: boolean }
  /**
   * `lastWeighIn` : dernière pesée du matin. Facultatifs (11/12/2026) : jour de la dernière pesée,
   * matin ou soir ; du dernier tour de taille ; de la dernière pesée venue de la balance.
   */
  measurements: {
    count: number
    lastWeighIn: DayPoint | null
    firstDay?: string | null
    lastWeighInDay?: string | null
    lastWaistDay?: string | null
    lastScaleDay?: string | null
  }
  review: { established: boolean; pendingProposals: number; error: boolean }
  firstNutritionDay: string | null
  incomplete?: boolean
}

const LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const STAGE_LABEL: Record<StageKey, string> = {
  eveil: 'Éveil',
  paradoxal: 'Paradoxal',
  leger: 'Léger',
  profond: 'Profond',
}

const lowerFirst = (text: string) => (text ? `${text[0].toLowerCase()}${text.slice(1)}` : text)

/** « 4 × 10 », « 3 × 40 s », « 3 × 10 par jambe », « 4 × 8-12 ». */
function targetOf(exercise: ProgramExercise): string {
  const unit = exercise.unit === 'seconds' ? ' s' : ''
  const note = exercise.note?.trim() ?? ''
  // « Secondes » ne fait que répéter l'unité.
  const extra = note && !(exercise.unit === 'seconds' && /^secondes?$/i.test(note)) ? ` ${lowerFirst(note)}` : ''
  return `${exercise.targetSets} × ${repsRange(exercise, '-')}${unit}${extra}`
}

/** Charge proposée et ce qui la justifie : « 82,5 kg » et « +2,5 kg ». */
function loadOf(exercise: ProgramExercise): { load: string; note: string } {
  if (!exercise.tracksLoad) return { load: 'poids du corps', note: '' }
  const unit = loadUnitOf(exercise.equipment)
  const { lastLoad, suggestedLoad } = exercise
  if (suggestedLoad !== null) {
    const load = `${formatNumber(suggestedLoad)} ${unit}`
    if (lastLoad === null) return { load, note: 'charge proposée' }
    const gap = suggestedLoad - lastLoad
    return { load, note: gap === 0 ? 'comme la dernière fois' : `${formatSigned(gap)} kg` }
  }
  if (lastLoad !== null) return { load: `${formatNumber(lastLoad)} ${unit}`, note: 'comme la dernière fois' }
  return { load: '—', note: 'première fois' }
}

function actionOf(status: SessionStatus): NonNullable<TodayModel['session']>['action'] {
  switch (status) {
    case 'a-faire':
    case 'premiere':
      return { label: 'Commencer la séance', kind: 'principal' }
    case 'en-cours':
    case 'arretee':
      return { label: 'Reprendre la séance', kind: 'principal' }
    case 'terminee':
      return { label: 'Revoir la séance', kind: 'secondaire' }
    case 'repos':
      // L'objectif de la semaine est atteint : une séance de plus reste possible.
      return { label: 'Faire une séance en plus', kind: 'secondaire' }
  }
}

export function buildTodayModel(sources: TodaySources): TodayModel {
  const { today, program, log, health, nutrition, measurements, review, chosenDayId = null } = sources
  const { days, sessions } = program
  const programWeekdays = [...new Set(days.map((day) => day.weekday))]
  // La séance du jour : celle commencée aujourd'hui, sinon la suivante dans l'ordre du programme,
  // n'importe quel jour (conception du 30/11, « séance suivante »).
  const current = nextProgramDay(days, sessions, today, chosenDayId)
  const todayRecord = sessions.find((session) => session.day === today && session.programDayId !== null) ?? null
  const todayRecorded = todayRecord !== null && todayRecord.status !== 'skipped'
  const exercises = log.day?.exercises ?? []
  const progress = sessionProgress(exercises, log.sets)

  // Le titre et les exercices montrent la même séance : celle du journal, lu après l'envoi des
  // séries restées sur l'appareil ; avant qu'il soit lu, la séance suivante selon les séances.
  const todaysName = log.day?.name ?? current?.name ?? null

  // La séance d'après : une fois celle d'aujourd'hui enregistrée, celle qui la suit.
  const following = todayRecorded ? nextProgramDay(days, sessions, addDays(today, 1)) : current
  const nextSession = following ? { name: following.name, exerciseCount: following.exerciseCount } : null

  // Semaine : celle de Parcourir, où aujourd'hui compte dès la première série, même locale.
  const thisWeek = weekProgress(sessions, programWeekdays, today)
  const doneCount = thisWeek.done + (log.sets.length > 0 && !todayRecorded ? 1 : 0)

  const daily = health?.daily ?? []
  const nights = health?.nights ?? []
  const recovery = recoveryOf(daily, nights, today)
  const stepsSeries = dailySeries(daily, 'steps', addDays(today, -6), today)
  // Sans pas aujourd'hui (avant le premier envoi du jour), ceux d'hier, nommés.
  const stepsOfToday = stepsSeries.at(-1)?.value ?? null
  const stepsOfYesterday = stepsSeries.at(-2)?.value ?? null
  const stepsShown = stepsOfToday ?? stepsOfYesterday
  const stepsWhen = stepsOfToday === null && stepsOfYesterday !== null ? ('hier' as const) : ('aujourd’hui' as const)
  // L'heure n'est donnée que pour une journée encore partielle : aujourd'hui, ou hier tant que rien ne
  // l'a renvoyée depuis minuit. Un envoi d'après minuit a porté hier en entier (11/12/2026).
  const stepsDay = stepsWhen === 'hier' ? addDays(today, -1) : today
  const stepsAt = stepsShown === null ? null : (health?.stepsReceivedAt[stepsDay] ?? null)
  const stepsAsOf = stepsAt !== null && parisDay(new Date(stepsAt)) === stepsDay ? formatTimeOfDay(stepsAt) : null

  const input: TodayInput = {
    today,
    targetReached: thisWeek.planned > 0 && thisWeek.done >= thisWeek.planned,
    programDayName: todaysName,
    exercises: exercises.map((exercise) => ({
      name: exercise.name,
      targetSets: exercise.targetSets,
      lastLoad: exercise.lastLoad,
      suggestedLoad: exercise.suggestedLoad,
      equipment: exercise.equipment,
    })),
    setsLogged: log.sets.length,
    exercisesDone: progress.done,
    exercisesTotal: progress.total,
    // Toutes les séries prévues sont là : la séance est terminée, même avant la relecture des séances.
    sessionStatus: progress.complete ? 'done' : (todayRecord?.status ?? null),
    // « Terminer la séance » avant la fin : la séance est arrêtée, Aujourd'hui propose de la reprendre.
    endedEarly: log.ended ?? false,
    anySessionEver: sessions.length > 0,
    nextSession,
    recovery,
    proteinG: nutrition.total,
    stepsToday: stepsShown,
  }
  const status = sessionStatusOf(input)

  // Les 7 jours de la semaine ; aujourd'hui se coche dès qu'il compte dans le décompte : une séance
  // enregistrée, ou des séries, même seulement sur l'appareil (revue du 30/11).
  const doneToday = todayRecorded || log.sets.length > 0 || status === 'terminee'
  const week = thisWeek.days.map(({ weekday, day, state }) => ({
    weekday,
    letter: LETTERS[weekday - 1],
    state: day === today ? (doneToday ? ('faite' as const) : ('aujourdhui' as const)) : state,
  }))

  // L'objectif atteint, la carte Semaine ; sinon, la carte de la séance du jour, n'importe quel jour.
  const weekCard = status === 'repos'
  const session: TodayModel['session'] =
    days.length === 0
      ? null
      : {
          card: weekCard ? 'semaine' : 'seance',
          name: todaysName ?? '',
          action: actionOf(status),
          week,
          doneCount,
          plannedCount: thisWeek.planned,
          exercises: weekCard ? [] : exercises.map((exercise) => ({ name: exercise.name, target: targetOf(exercise), ...loadOf(exercise) })),
          next: nextSessionSentence(nextSession),
          choices:
            todayRecorded || log.sets.length > 0
              ? []
              : [...days]
                  .sort((a, b) => a.weekday - b.weekday)
                  .filter((day) => day.id !== (log.day?.id ?? current?.id))
                  .map((day) => ({ id: day.id, name: day.name })),
        }

  // La nuit qui vient de finir ; sinon, la dernière reçue depuis deux jours, datée. La récupération
  // ne lit que la première.
  const recentNights = nights.filter((night) => night.night >= addDays(today, -2) && night.night <= today)
  const lastNight =
    recentNights.find((night) => night.night === today) ??
    recentNights.reduce<(typeof nights)[number] | null>((latest, night) => (latest === null || night.night > latest.night ? night : latest), null)
  const sleepTitle =
    lastNight === null || lastNight.night === today ? 'Cette nuit' : `Nuit ${formatWeekRange(addDays(lastNight.night, -1), lastNight.night)}`
  const stages =
    (lastNight && stagesOf(lastNight))?.map((part) => ({
      key: part.key,
      label: STAGE_LABEL[part.key],
      minutes: part.minutes,
      display: formatMinutes(part.minutes),
    })) ?? null

  const average = meanOf(stepsSeries.slice(0, -1))
  const bars: Bar[] = stepsSeries.map(({ day, value }) => ({
    key: day,
    label: LETTERS[isoWeekday(day) - 1],
    value,
    // La journée en cours n'est pas finie : sa colonne passe en retrait.
    muted: day === today,
    display: value === null ? 'pas de mesure' : `${formatCount(value)} pas`,
    detail: `${weekdayName(day)} ${formatDayMonth(day)}`,
  }))

  const steps = startStepsOf({
    quickMeals: nutrition.quickMeals.length,
    measurements: measurements.count,
    sessions: sessions.length + (log.sets.length > 0 && todayRecord === null ? 1 : 0),
  })
  const startSteps = steps.every((step) => step.done) ? null : steps
  const pendingWeighInStep = startSteps?.some((step) => step.id === 'pesee' && !step.done) ?? false

  // La pesée de la semaine, ou le tour de taille seul quand la balance envoie déjà le poids
  // (11/12/2026). Jours absents : le tour de taille venait avec le poids, chaque semaine.
  // Absent seulement : `null` dit qu'aucune pesée n'est enregistrée, même si une saisie en échec
  // s'affiche (relecture du 11/12/2026).
  const lastWeighInDay =
    measurements.lastWeighInDay === undefined ? (measurements.lastWeighIn?.day ?? null) : measurements.lastWeighInDay
  const weeklyMeasure = weeklyMeasureDue({
    today,
    lastWeighIn: lastWeighInDay,
    lastWaist: measurements.lastWaistDay === undefined ? lastWeighInDay : measurements.lastWaistDay,
    lastScaleDay: measurements.lastScaleDay ?? null,
  })

  const firstEntry =
    [
      programStart(sessions),
      sources.firstNutritionDay,
      measurements.firstDay === undefined ? (measurements.lastWeighIn?.day ?? null) : measurements.firstDay,
    ]
      .filter((day): day is string => day !== null)
      .sort()[0] ?? null

  return {
    dateLabel: formatDayLong(today),
    // Une journée de repas pas encore lue n'a pas de total : la pastille dit « — », comme la carte.
    chips: { ...chipValues(input), ...(nutrition.loaded === false ? { proteines: '—' } : {}) },
    headline: headline(input),
    status,
    session,
    protein: {
      total: nutrition.total,
      target: nutrition.target,
      floor: PROTEIN_FLOOR_G,
      quickMeals: nutrition.quickMeals,
      // Une journée pas encore lue (après minuit, hors réseau) n'a pas de cible : rien n'est dit
      // atteint, comme la tuile de Parcourir.
      remaining: nutrition.loaded === false ? 'Protéines du jour pas encore lues.' : proteinRemaining(nutrition.total, nutrition.target),
      saveFailed: nutrition.saveFailed ?? false,
      loaded: nutrition.loaded ?? true,
    },
    sleep: {
      title: sleepTitle,
      hours: lastNight?.asleepH ?? null,
      stages,
      // La nuit montrée face aux sept nuits d'avant elle.
      comparison: lastNight
        ? sleepComparison(lastNight.asleepH, sleepWeek(nights, addDays(lastNight.night, -7), addDays(lastNight.night, -1)).averageHours)
        : null,
    },
    recovery: { ...recovery, sentence: recoverySentence(recovery) },
    steps: { value: stepsShown, when: stepsWhen, asOf: stepsAsOf, bars, average: average === null ? null : Math.round(average) },
    pendingSets: log.sets.filter((set) => set.sync === 'failed').length + (log.queuedElsewhere ?? 0),
    startSteps,
    nextSessionHint: current
      ? `${current.name}, ${current.exerciseCount} ${current.exerciseCount > 1 ? 'exercices' : 'exercice'}`
      : null,
    // La carte « Pour bien démarrer » propose déjà la première pesée.
    weighInDue: weeklyMeasure !== null && !pendingWeighInStep,
    weighInKind: weeklyMeasure ?? 'pesee',
    reviewCard: review.error
      ? null
      : reviewCardOf({
          today,
          firstReviewOn: firstEntry === null ? null : addDays(firstEntry, FIRST_REVIEW_AFTER_DAYS),
          established: review.established,
          pendingProposals: review.pendingProposals,
          hasData: firstEntry !== null,
        }),
    syncLine: syncLineOf(health?.lastSyncAt ?? null, today),
    incomplete: sources.incomplete ?? false,
  }
}

export type TodayState = {
  /** `null` tant qu'une source n'a pas fini sa première lecture : la page montre des squelettes. */
  model: TodayModel | null
  incomplete: boolean
  /** Relit toutes les sources, sans effacer ce qui est affiché. */
  retry(): void
  /** Faux si le repas est refusé : la journée n'est pas encore lue. */
  addMeal(meal: Meal): boolean
  /** Jour du programme d'aujourd'hui, pour le contexte de l'assistant. */
  programDay: { id: string; name: string } | null
  /** Remplace la séance du jour par une autre du programme, tant que rien n'est commencé. */
  chooseSession(programDayId: string): void
  /** Ce qu'il faut aux feuilles « Repas récurrents » et « Nouvelle mesure » ouvertes depuis Aujourd'hui. */
  quickMeals: Meal[]
  saveQuickMeals(meals: Meal[]): boolean
  saveMeasurement(entry: Omit<Measurement, 'measuredOn'>): Promise<boolean>
  /** « Renvoyer » : les séries pas encore en base, celles d'un jour précédent comprises. */
  retryPending(): Promise<void>
}

export function useTodayModel(date: Date, visible = true): TodayState {
  const today = parisDay(date)
  const log = useSessionLog(date)
  const health = useHealth(date, visible)
  const nutrition = useNutritionDay(date)
  const measurements = useMeasurements(date, visible)
  const program = useProgram()
  const review = useReviewStatus(date)

  const [first, setFirst] = useState<{ day: string | null; loading: boolean; error: boolean }>({
    day: null,
    loading: true,
    error: false,
  })
  const [attempt, setAttempt] = useState(0)
  const [chosenDayId, setChosenDayId] = useState(() => readDayChoice(today))
  if (chosenDayId !== readDayChoice(today)) setChosenDayId(readDayChoice(today))

  useEffect(() => {
    let active = true
    fetchFirstNutritionDay().then(
      (day) => {
        if (active) setFirst({ day, loading: false, error: false })
      },
      () => {
        if (active) setFirst((current) => ({ ...current, loading: false, error: true }))
      },
    )
    return () => {
      active = false
    }
  }, [attempt])

  const allLoaded = [log, health, nutrition, measurements, program, review, first].every((source) => !source.loading)
  // Après la première lecture, une relecture garde l'écran tel quel.
  const [booted, setBooted] = useState(false)
  useEffect(() => {
    if (allLoaded) setBooted(true)
  }, [allLoaded])

  const incomplete =
    log.error ||
    health.error ||
    nutrition.loadFailed ||
    measurements.error !== null ||
    program.error ||
    review.error ||
    first.error

  const { reload: reloadLog } = log
  const { reload: reloadHealth } = health
  const { retry: retryNutrition } = nutrition
  const { reload: reloadMeasurements } = measurements
  const { reload: reloadProgram } = program
  const { reload: reloadReview } = review

  // Des séries d'un jour précédent viennent de partir : les séances en base ont changé, et la séance
  // suivante avec elles (revue du 30/11).
  useEffect(() => {
    if (log.earlierSent > 0) reloadProgram()
  }, [log.earlierSent, reloadProgram])

  const retry = useCallback(() => {
    reloadLog()
    reloadHealth()
    retryNutrition()
    reloadMeasurements()
    reloadProgram()
    reloadReview()
    setAttempt((count) => count + 1)
  }, [reloadLog, reloadHealth, retryNutrition, reloadMeasurements, reloadProgram, reloadReview])

  const chooseSession = useCallback(
    (programDayId: string) => {
      writeDayChoice(today, programDayId)
      setChosenDayId(programDayId)
      // Le journal relit la séance du jour : exercices, charges et mode séance suivent.
      reloadLog()
    },
    [today, reloadLog],
  )

  const model =
    booted || allLoaded
      ? buildTodayModel({
          today,
          chosenDayId,
          program: { days: program.days, sessions: program.sessions },
          log: { day: log.day, sets: log.sets, ended: log.ended, queuedElsewhere: log.queuedElsewhere },
          health: health.data,
          nutrition: {
            total: nutrition.total,
            target: nutrition.target,
            met: nutrition.met,
            quickMeals: nutrition.quickMeals,
            saveFailed: nutrition.saveFailed,
            loaded: nutrition.loaded,
          },
          measurements: {
            count: measurements.count,
            lastWeighIn: measurements.lastWeighIn,
            firstDay: measurements.firstDay,
            lastWeighInDay: measurements.lastWeighInDay,
            lastWaistDay: measurements.lastWaistDay,
            lastScaleDay: measurements.lastScaleDay,
          },
          review: { established: review.established, pendingProposals: review.pendingProposals, error: review.error },
          firstNutritionDay: first.day,
          incomplete,
        })
      : null

  return {
    model,
    incomplete,
    retry,
    addMeal: nutrition.addMeal,
    programDay: log.day ? { id: log.day.id, name: log.day.name } : null,
    // Les feuilles ouvertes depuis Aujourd'hui enregistrent par la journée : l'écran suit à l'instant.
    quickMeals: nutrition.quickMeals,
    saveQuickMeals: nutrition.saveQuickMeals,
    saveMeasurement: measurements.save,
    retryPending: log.retryFailed,
    chooseSession,
  }
}
