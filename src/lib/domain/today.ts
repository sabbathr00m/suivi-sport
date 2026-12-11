import {
  formatCount,
  formatDayMonth,
  formatHours,
  formatMinutes,
  formatNumber,
  formatTimeOfDay,
  weekdayName,
} from '../format.js'
import { DUMBBELL_EQUIPMENT } from './progression.js'
import type { Recovery } from './recovery.js'
import { addDays, daysBetween, parisDay } from './week.js'

// Ce que dit Aujourd'hui (conception, §8.2) : état de la séance, titre-phrase, pastilles et cartes
// conditionnelles. Tout est calculé ici, sans appel au modèle.

export type SessionStatus = 'en-cours' | 'terminee' | 'arretee' | 'premiere' | 'a-faire' | 'repos'

export type TodayExercise = {
  name: string
  targetSets: number
  lastLoad: number | null
  suggestedLoad: number | null
  equipment: string
}

export type TodayInput = {
  today: string
  /**
   * Objectif de la semaine atteint (conception du 30/11, « séance suivante ») : les séances se font
   * n'importe quel jour, tant que l'objectif n'est pas atteint.
   */
  targetReached: boolean
  /** Séance de programme du jour : celle commencée aujourd'hui, sinon la suivante dans l'ordre. */
  programDayName: string | null
  exercises: TodayExercise[]
  setsLogged: number
  exercisesDone: number
  exercisesTotal: number
  sessionStatus: 'done' | 'partial' | 'skipped' | null
  endedEarly: boolean
  anySessionEver: boolean
  /** Séance qui suit celle d'aujourd'hui une fois faite ; sinon, la séance du jour elle-même. */
  nextSession: { name: string; exerciseCount: number } | null
  recovery: Recovery
  proteinG: number
  stepsToday: number | null
}

const capitalize = (text: string) => (text ? `${text[0].toUpperCase()}${text.slice(1)}` : text)
const lowerFirst = (text: string) => (text ? `${text[0].toLowerCase()}${text.slice(1)}` : text)
const exercises = (count: number) => `${count} ${count <= 1 ? 'exercice' : 'exercices'}`

/** « Bas du corps A » → « bas du corps » : sans la variante, en minuscule. */
export function sessionLabel(name: string): string {
  const base = name.replace(/\s[A-Z]$/, '')
  return base ? `${base[0].toLowerCase()}${base.slice(1)}` : base
}

/** « aujourd’hui », « demain », « hier », sinon le jour de la semaine. */
export function dayWord(day: string, today: string): string {
  const gap = daysBetween(today, day)
  if (gap === 0) return 'aujourd’hui'
  if (gap === 1) return 'demain'
  if (gap === -1) return 'hier'
  return weekdayName(day)
}

export function sessionStatusOf(input: TodayInput): SessionStatus {
  if (input.sessionStatus === 'done') return 'terminee'
  if (input.setsLogged > 0) return input.endedEarly ? 'arretee' : 'en-cours'
  // Une séance « manquée » (ligne ancienne, l'assistant n'en déclare plus) se fait comme une autre.
  if (!input.anySessionEver) return 'premiere'
  return input.targetReached ? 'repos' : 'a-faire'
}

const FIRST_TIME = 'La première fois, prenez des charges confortables : l’app proposera ensuite la progression.'
const NOTHING_PLANNED = 'Aucune séance au programme.'

/** « Prochaine séance : bas du corps B. » ; `null` sans programme. Aucun jour : n'importe lequel convient. */
export function nextSessionSentence(next: { name: string } | null): string | null {
  return next ? `Prochaine séance\u00a0: ${lowerFirst(next.name)}.` : null
}

function nextSessionText(input: TodayInput): string {
  return nextSessionSentence(input.nextSession) ?? NOTHING_PLANNED
}

/** La progression la plus notable : le premier exercice dont la charge proposée monte. */
function progressionText(list: TodayExercise[]): string | null {
  const exercise = list.find(
    (candidate) =>
      candidate.suggestedLoad !== null && candidate.lastLoad !== null && candidate.suggestedLoad > candidate.lastLoad,
  )
  if (!exercise || exercise.suggestedLoad === null) return null
  const unit = exercise.equipment === DUMBBELL_EQUIPMENT ? 'kg par haltère' : 'kg'
  return `${capitalize(exercise.name)} : ${formatNumber(exercise.suggestedLoad)} ${unit} proposés, vous avez validé vos ${exercise.targetSets} séries la dernière fois.`
}

function recoveryText(recovery: Recovery): string {
  const parts: string[] = []
  if (recovery.reasons.includes('nuit-courte') && recovery.lastNightH !== null) {
    parts.push(`nuit de ${formatHours(recovery.lastNightH)}`)
  }
  const { restingHr, hrv } = recovery
  if (recovery.reasons.includes('repos-haut') && restingHr.recent !== null && restingHr.usual !== null) {
    parts.push(`fréquence au repos à ${formatNumber(restingHr.recent, 0)} bpm contre ${formatNumber(restingHr.usual, 0)} d’habitude`)
  }
  if (recovery.reasons.includes('variabilite-basse') && hrv.recent !== null && hrv.usual !== null) {
    parts.push(`variabilité à ${formatNumber(hrv.recent, 0)} ms contre ${formatNumber(hrv.usual, 0)} d’habitude`)
  }
  return `${capitalize(parts.join(', '))}.`
}

export function headline(input: TodayInput): { title: string; subtitle: string } {
  switch (sessionStatusOf(input)) {
    case 'en-cours':
      return {
        title: 'Séance en cours',
        subtitle: `${exercises(input.exercisesDone)} sur ${input.exercisesTotal}. Reprenez où vous en étiez.`,
      }
    case 'terminee':
      return {
        title: 'Séance terminée',
        subtitle: `${input.setsLogged} ${input.setsLogged <= 1 ? 'série enregistrée' : 'séries enregistrées'}.`,
      }
    case 'arretee':
      return { title: 'Séance arrêtée', subtitle: `${exercises(input.exercisesDone)} sur ${input.exercisesTotal}.` }
    case 'premiere': {
      if (!input.programDayName) return { title: 'Première séance', subtitle: NOTHING_PLANNED }
      // Le jour même : les exercices chargés ; sinon, le compte du programme.
      const count = input.exercises.length > 0 ? input.exercises.length : (input.nextSession?.exerciseCount ?? 0)
      return {
        // Une espace insécable avant le deux-points : il ne passe jamais seul en début de ligne.
        title: `Première séance\u00a0: ${lowerFirst(input.programDayName)}`,
        subtitle: `${exercises(count)}. ${FIRST_TIME}`,
      }
    }
    case 'a-faire': {
      if (!input.programDayName) return { title: 'Prochaine séance', subtitle: NOTHING_PLANNED }
      const progression = progressionText(input.exercises)
      return {
        title: `Prochaine séance\u00a0: ${lowerFirst(input.programDayName ?? '')}`,
        subtitle: progression
          ? `${exercises(input.exercises.length)}. ${progression}`
          : `${exercises(input.exercises.length)}.`,
      }
    }
    case 'repos':
      if (input.recovery.state === 'moins-bonne') {
        return { title: 'Récupération moins bonne', subtitle: recoveryText(input.recovery) }
      }
      return { title: 'Objectif de la semaine atteint', subtitle: nextSessionText(input) }
  }
}

export function chipValues(input: TodayInput): Record<'seance' | 'proteines' | 'sommeil' | 'recuperation' | 'pas', string> {
  const status = sessionStatusOf(input)
  const seance = (() => {
    switch (status) {
      case 'en-cours':
        return `${input.exercisesDone} sur ${input.exercisesTotal}`
      case 'terminee':
        return 'Faite'
      case 'arretee':
        return 'Arrêtée'
      case 'a-faire':
        return 'À faire'
      case 'repos':
        return 'Repos'
      case 'premiere':
        return 'À faire'
    }
  })()
  const { recovery } = input
  return {
    seance,
    proteines: `${formatNumber(input.proteinG)} g`,
    sommeil: recovery.lastNightH === null ? '—' : formatHours(recovery.lastNightH),
    recuperation: recovery.state === 'bonne' ? 'Bonne' : recovery.state === 'moins-bonne' ? 'Moins bonne' : '—',
    pas: input.stepsToday === null ? '—' : formatCount(input.stepsToday),
  }
}

/** Étapes de « Pour bien démarrer » ; la carte disparaît quand toutes sont faites. */
export function startSteps(counts: {
  quickMeals: number
  measurements: number
  sessions: number
}): { id: 'repas' | 'pesee' | 'seance'; done: boolean }[] {
  return [
    { id: 'repas', done: counts.quickMeals > 0 },
    { id: 'pesee', done: counts.measurements > 0 },
    { id: 'seance', done: counts.sessions > 0 },
  ]
}

/** Jours sans pesée (ou sans tour de taille) au-delà desquels le rappel hebdomadaire apparaît. */
export const WEIGH_IN_DUE_DAYS = 7

export function weighInDue(lastWeighIn: string | null, today: string): boolean {
  return lastWeighIn === null || daysBetween(lastWeighIn, today) >= WEIGH_IN_DUE_DAYS
}

/** « aujourd’hui » quand la pesée est due, sinon le jour une semaine après la dernière : « jeudi 3 décembre ». */
export function nextWeighInLabel(lastWeighIn: string | null, today: string): string {
  if (lastWeighIn === null || weighInDue(lastWeighIn, today)) return 'aujourd’hui'
  const next = addDays(lastWeighIn, WEIGH_IN_DUE_DAYS)
  return daysBetween(today, next) === 1 ? 'demain' : `${weekdayName(next)} ${formatDayMonth(next)}`
}

/**
 * Le rappel de la semaine (11/12/2026) : la pesée, ou le tour de taille seul quand la balance
 * envoie déjà le poids par Apple Santé.
 */
export type WeeklyMeasure = 'pesee' | 'tour-de-taille'

/** La balance envoie le poids par Apple Santé : une pesée en est arrivée depuis moins de 7 jours. */
export function scaleSendsWeight(lastScaleDay: string | null, today: string): boolean {
  return lastScaleDay !== null && daysBetween(lastScaleDay, today) < WEIGH_IN_DUE_DAYS
}

type WeeklyInput = {
  today: string
  /** Jour de la dernière pesée du matin. */
  lastWeighIn: string | null
  /** Jour du dernier tour de taille. */
  lastWaist: string | null
  /** Jour de la dernière pesée venue de la balance. */
  lastScaleDay: string | null
}

/**
 * Ce que rappelle Aujourd'hui (11/12/2026) : quand la balance envoie le poids, le tour de taille
 * seul, s'il date de 7 jours ; sinon la pesée de la semaine, dès que le poids ou le tour de taille
 * date de 7 jours. Rien quand tout est à jour.
 */
export function weeklyMeasureDue(input: WeeklyInput): WeeklyMeasure | null {
  const { today, lastWeighIn, lastWaist, lastScaleDay } = input
  if (scaleSendsWeight(lastScaleDay, today)) {
    return weighInDue(lastWaist, today) ? 'tour-de-taille' : null
  }
  return weighInDue(lastWeighIn, today) || weighInDue(lastWaist, today) ? 'pesee' : null
}

/**
 * Ligne du bas de Corps : « Prochain tour de taille : … » quand la balance envoie le poids,
 * sinon « Prochaine pesée : … », d'après le plus ancien du poids et du tour de taille.
 */
export function nextMeasureLine(input: WeeklyInput): string {
  const { today, lastWeighIn, lastWaist, lastScaleDay } = input
  if (scaleSendsWeight(lastScaleDay, today)) {
    return `Prochain tour de taille : ${nextWeighInLabel(lastWaist, today)}`
  }
  const older =
    lastWeighIn === null || lastWaist === null ? null : lastWeighIn < lastWaist ? lastWeighIn : lastWaist
  return `Prochaine pesée : ${nextWeighInLabel(older, today)}`
}

/**
 * Carte « Bilan de la semaine » : le bilan s'établit à l'ouverture de l'onglet Bilan, la carte
 * ne fait que l'annoncer (spec principale, §12).
 */
export function reviewCardOf(input: {
  today: string
  firstReviewOn: string | null
  established: boolean
  pendingProposals: number
  hasData: boolean
}): { kind: 'a-ouvrir' } | { kind: 'a-decider'; count: number } | null {
  if (input.pendingProposals > 0) return { kind: 'a-decider', count: input.pendingProposals }
  if (input.established || !input.hasData) return null
  if (input.firstReviewOn === null || input.today < input.firstReviewOn) return null
  return { kind: 'a-ouvrir' }
}

/** Phrase de la carte Protéines. */
export function proteinRemaining(total: number, target: number): string {
  const missing = target - total
  return missing > 0 ? `Encore ${formatNumber(missing)} g pour la cible.` : 'Cible atteinte.'
}

/** Écart sous lequel la nuit est dite dans la moyenne, en minutes. */
const SAME_NIGHT_MINUTES = 5

/** La nuit dernière face à la moyenne des 7 nuits d'avant ; `null` s'il manque l'une ou l'autre. */
export function sleepComparison(lastNightH: number | null, weekAverageH: number | null): string | null {
  if (lastNightH === null || weekAverageH === null) return null
  const average = formatHours(weekAverageH)
  const gap = Math.round((lastNightH - weekAverageH) * 60)
  if (Math.abs(gap) < SAME_NIGHT_MINUTES) return `Dans votre moyenne de la semaine (${average}).`
  return `${formatMinutes(Math.abs(gap))} de ${gap < 0 ? 'moins' : 'plus'} que votre moyenne de la semaine (${average}).`
}

/** Phrase de la carte Récupération : les chiffres qui expliquent l'état (conception, §9.3). */
export function recoverySentence(recovery: Recovery): string {
  if (recovery.state === 'inconnue') return 'Pas assez de données.'
  if (recovery.state === 'moins-bonne') return recoveryText(recovery)
  const { restingHr, hrv } = recovery
  const parts: string[] = []
  if (restingHr.recent !== null && restingHr.usual !== null) {
    parts.push(`fréquence au repos ${formatNumber(restingHr.recent, 0)} bpm`)
  }
  if (hrv.recent !== null && hrv.usual !== null) parts.push(`variabilité ${formatNumber(hrv.recent, 0)} ms`)
  if (parts.length > 0) return `${capitalize(parts.join(' et '))}, dans vos habitudes.`
  // « Bonne » sans habitude du cœur : seule la nuit est connue.
  return `Nuit de ${formatHours(recovery.lastNightH ?? 0)}. L’habitude du cœur demande deux semaines de mesures.`
}

/**
 * État de la montre : « Montre synchronisée aujourd’hui à 8 h 12 », l'heure écrite comme partout
 * dans l'app, carte Pas comprise (11/12/2026).
 */
export function syncLineOf(lastSyncAt: string | null, today: string): string {
  if (lastSyncAt === null) return 'Montre pas encore synchronisée'
  const day = parisDay(new Date(lastSyncAt))
  const when = day === today ? 'aujourd’hui' : day === addDays(today, -1) ? 'hier' : `le ${formatDayMonth(day)}`
  return `Montre synchronisée ${when} à ${formatTimeOfDay(lastSyncAt)}`
}

/** Délai pendant lequel l'app rouvre directement le mode séance après la dernière série. */
export const SESSION_RESUME_HOURS = 2

export function shouldOpenSession(input: {
  setsLogged: number
  complete: boolean
  ended: boolean
  lastSetAt: string | null
  now: Date
}): boolean {
  if (input.setsLogged === 0 || input.complete || input.ended || input.lastSetAt === null) return false
  return input.now.getTime() - Date.parse(input.lastSetAt) < SESSION_RESUME_HOURS * 3_600_000
}
