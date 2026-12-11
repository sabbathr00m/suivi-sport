import { formatHourMinute, formatNumber, formatSigned } from '../../src/lib/format.js'
import { inMealOrder } from '../../src/lib/domain/protein.js'
import { mondayOf, programWeekOf, weekTarget } from '../../src/lib/domain/schedule.js'
import { addDays, daysBetween } from '../../src/lib/domain/week.js'
import type { Proposal } from './schemas.js'

export type Meal = { label: string; grams: number }
/** Repas saisi : son heure de Paris « HH:MM », notée depuis le 11/12/2026, peut manquer (heure des repas). */
export type MealEntry = Meal & { time?: string }

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/** Proposition du bilan, sans son raisonnement : ce qui attend la décision de Brayan. */
export type PendingProposal = DistributiveOmit<Proposal, 'rationale'>

/**
 * Données de Brayan lues en base pour le coach, au moment de la question. Les listes ne
 * contiennent que ce qui existe : un jour sans saisie n'y figure pas.
 */
export type CoachSnapshot = {
  /** Jour de Paris de la question, `yyyy-MM-dd`. */
  today: string
  profile: {
    heightCm: number | null
    proteinTargetG: number
    weeklyLossTargetKg: number | null
    quickMeals: Meal[]
  }
  /** Journées de protéines des 7 jours précédents et d'aujourd'hui, dans l'ordre des jours. */
  nutrition: { day: string; proteinG: number; targetMet: boolean; deviation: boolean; entries: MealEntry[] }[]
  /** Dernières pesées, de la plus récente à la plus ancienne. */
  measurements: { day: string; weightKg: number; waistCm: number }[]
  /** Dernières séances de programme, de la plus récente à la plus ancienne. */
  sessions: { day: string; name: string | null; status: 'done' | 'partial' | 'skipped' }[]
  /** Première séance de programme : elle fixe la semaine du programme, donc l'objectif de séances. */
  firstSessionDay: string | null
  /** Séries enregistrées aujourd'hui, par exercice, dans l'ordre où elles ont été faites. */
  todaySets: { exercise: string; unit: 'reps' | 'seconds'; sets: { loadKg: number | null; reps: number }[] }[]
  /** Programme actif, ses séances dans l'ordre, ou `null` s'il est introuvable. */
  program: {
    since: string
    days: {
      name: string
      exercises: {
        name: string
        sets: number
        repsMin: number
        repsMax: number
        unit: 'reps' | 'seconds'
        tracksLoad: boolean
        /** Charge de la dernière séance de l'exercice, ou `null` s'il n'en a aucune. */
        lastLoadKg: number | null
      }[]
    }[]
  } | null
  /** Mesures de la montre des 7 jours précédents : une valeur par jour (ou par nuit) mesuré. */
  watch: { steps: number[]; sleepHours: number[]; restingHr: number[]; hrv: number[] }
  lastReview: { weekOf: string; commentary: string[] } | null
  pendingProposals: PendingProposal[]
}

/** Jours précédant la question que le coach voit en détail. */
export const COACH_WINDOW_DAYS = 7

const STATUS_LABELS = { done: 'faite', partial: 'commencée', skipped: 'manquée' } as const

const fr = (value: number, digits = 1) => formatNumber(value, digits)

function dateFormat(options: Intl.DateTimeFormatOptions) {
  const format = new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: 'UTC' })
  return (day: string) => format.format(new Date(`${day}T12:00:00Z`))
}

/** « mer. 25 nov. » */
const shortDay = dateFormat({ weekday: 'short', day: 'numeric', month: 'short' })
/** « mercredi 2 décembre 2026 » */
const longDay = dateFormat({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length

/** Une journée compte comme saisie dès qu'elle a des protéines ou sa cible atteinte, comme dans les signaux. */
const isLogged = (day: { proteinG: number; targetMet: boolean }) => day.proteinG > 0 || day.targetMet

function describeProfile({ profile }: CoachSnapshot): string[] {
  const parts = [
    ...(profile.heightCm === null ? [] : [`${fr(profile.heightCm)} cm`]),
    `cible de protéines ${fr(profile.proteinTargetG, 0)} g par jour`,
    ...(profile.weeklyLossTargetKg === null
      ? []
      : [`perte de poids visée ${fr(profile.weeklyLossTargetKg, 2)} kg par semaine`]),
  ]
  const meals = profile.quickMeals.map((meal) => `${meal.label} ${fr(meal.grams)} g`)
  return [
    `- Profil : ${parts.join(' ; ')}.`,
    `- Repas récurrents : ${meals.length === 0 ? 'aucun' : meals.join(', ')}.`,
  ]
}

function describeToday({ today, nutrition, profile }: CoachSnapshot): string {
  const current = nutrition.find((day) => day.day === today)
  const target = `${fr(profile.proteinTargetG, 0)} g`
  if (!current || !isLogged(current)) {
    const deviation = current?.deviation ? ' ; écart déclaré' : ''
    return `- Protéines aujourd’hui : rien de saisi, pour une cible de ${target}${deviation}.`
  }
  // Dans l'ordre de la journée, chacun avec son heure. Un jour où des repas en ont une, ceux qui n'en
  // ont pas le disent : le modèle ne leur en invente pas (heure des repas, 11/12/2026).
  const timed = current.entries.some((meal) => meal.time !== undefined)
  const meals = inMealOrder(current.entries).map(({ entry: meal }) => {
    const time = meal.time !== undefined ? ` à ${formatHourMinute(meal.time)}` : timed ? ' sans heure notée' : ''
    return `${meal.label} ${fr(meal.grams)} g${time}`
  })
  const detail = meals.length === 0 ? '' : ` (${meals.join(', ')})`
  const deviation = current.deviation ? ' ; écart déclaré' : ''
  return `- Protéines aujourd’hui : ${fr(current.proteinG)} g sur ${target}${detail}${deviation}.`
}

function describePreviousDays({ today, nutrition }: CoachSnapshot): string {
  const days = Array.from({ length: COACH_WINDOW_DAYS }, (_, index) =>
    addDays(today, index - COACH_WINDOW_DAYS),
  )
  const records = days.map((day) => nutrition.find((record) => record.day === day))
  const logged = records.filter(
    (record): record is CoachSnapshot['nutrition'][number] => record !== undefined && isLogged(record),
  )
  const head = '- Protéines des 7 jours précédents : '
  if (records.every((record) => record === undefined)) return `${head}aucun jour saisi.`

  const met = logged.filter((record) => record.targetMet).length
  const plural = (count: number) => (count > 1 ? 's' : '')
  const average = logged.length === 0 ? 0 : mean(logged.map((record) => record.proteinG))
  const summary =
    logged.length === 0
      ? 'aucun jour saisi.'
      : `${logged.length} jour${plural(logged.length)} saisi${plural(logged.length)}, ${fr(average, 0)} g en moyenne, cible atteinte ${met} jour${plural(met)}.`
  const detail = days.map((day, index) => {
    const record = records[index]
    if (!record) return `${shortDay(day)} rien`
    if (!isLogged(record)) return `${shortDay(day)} ${record.deviation ? 'écart déclaré' : 'rien'}`
    return `${shortDay(day)} ${fr(record.proteinG)} g${record.deviation ? ', écart déclaré' : ''}`
  })
  return `${head}${summary} Détail : ${detail.join(' ; ')}.`
}

function describeMeasurements({ measurements }: CoachSnapshot): string[] {
  if (measurements.length === 0) return ['- Pesées : aucune enregistrée.']
  const items = measurements.map(
    (measurement, index) =>
      `${shortDay(measurement.day)} ${fr(measurement.weightKg)} kg et ${fr(measurement.waistCm)} cm${
        index === 0 ? ' de tour de taille' : ''
      }`,
  )
  const lines = [`- Pesées, la plus récente d’abord : ${items.join(' ; ')}.`]
  if (measurements.length > 1) {
    const latest = measurements[0]
    const oldest = measurements[measurements.length - 1]
    lines.push(
      `- Évolution : ${formatSigned(latest.weightKg - oldest.weightKg, 1)} kg et ${formatSigned(
        latest.waistCm - oldest.waistCm,
        1,
      )} cm en ${daysBetween(oldest.day, latest.day)} jours.`,
    )
  }
  return lines
}

/**
 * Séances récentes, puis celles de la semaine face à son objectif (séance suivante, 30/11/2026) :
 * les séances se font n'importe quel jour, seul leur nombre compte.
 */
function describeSessions({ today, sessions, firstSessionDay, program }: CoachSnapshot): string[] {
  const items = sessions.map(
    (session) => `${shortDay(session.day)} ${session.name ?? 'séance'}, ${STATUS_LABELS[session.status]}`,
  )
  const lines = [
    sessions.length === 0
      ? '- Séances de programme : aucune enregistrée.'
      : `- Séances de programme récentes, la plus récente d’abord : ${items.join(' ; ')}.`,
  ]
  const monday = mondayOf(today)
  const done = sessions.filter((session) => session.day >= monday && session.status !== 'skipped').length
  const plural = done > 1 ? 's' : ''
  if (program) {
    const target = weekTarget(firstSessionDay, program.days.length, monday, today)
    lines.push(
      `- Cette semaine (semaine ${programWeekOf(firstSessionDay, today)} du programme) : ${done} séance${plural} faite${plural}, pour un objectif de ${target}.`,
    )
  } else if (sessions.length > 0) {
    lines.push(`- Depuis lundi : ${done} séance${plural}.`)
  }
  return lines
}

function describeTodaySets({ todaySets }: CoachSnapshot): string {
  if (todaySets.length === 0) return '- Séries d’aujourd’hui : aucune.'
  const exercises = todaySets.map(({ exercise, unit, sets }) => {
    const done = sets.map(({ loadKg, reps }) => {
      const amount = unit === 'seconds' ? `${reps} s` : `${reps}`
      return loadKg === null ? amount : `${fr(loadKg)} kg × ${amount}`
    })
    return `${exercise} ${done.join(', ')}`
  })
  return `- Séries d’aujourd’hui : ${exercises.join(' ; ')}.`
}

function describeProgram({ program }: CoachSnapshot): string[] {
  if (!program) return ['- Programme : introuvable.']
  return [
    `- Programme actif depuis le ${shortDay(program.since)} :`,
    ...program.days.map((day) => {
      const exercises = day.exercises.map((exercise) => {
        const reps = exercise.repsMin === exercise.repsMax ? `${exercise.repsMax}` : `${exercise.repsMin}-${exercise.repsMax}`
        const unit = exercise.unit === 'seconds' ? ' s' : ''
        const load = !exercise.tracksLoad
          ? 'sans charge'
          : exercise.lastLoadKg === null
            ? 'aucune charge notée'
            : `dernière charge ${fr(exercise.lastLoadKg)} kg`
        return `${exercise.name} ${exercise.sets} × ${reps}${unit}, ${load}`
      })
      return `  - ${day.name} : ${exercises.join(' ; ')}.`
    }),
  ]
}

function describeWatch({ watch }: CoachSnapshot): string {
  const { steps, sleepHours, restingHr, hrv } = watch
  if ([steps, sleepHours, restingHr, hrv].every((values) => values.length === 0)) {
    return '- Montre : aucune donnée sur les 7 jours précédents.'
  }
  const count = (values: number[], unit: string) => `${values.length} ${unit}${values.length > 1 ? 's' : ''}`
  const parts = [
    steps.length === 0
      ? 'pas non mesurés'
      : `${fr(mean(steps), 0)} pas par jour en moyenne (${count(steps, 'jour')} mesuré${steps.length > 1 ? 's' : ''})`,
    sleepHours.length === 0
      ? 'sommeil non mesuré'
      : `${fr(mean(sleepHours), 1)} h de sommeil par nuit (${count(sleepHours, 'nuit')})`,
    restingHr.length === 0
      ? 'fréquence cardiaque au repos non mesurée'
      : `fréquence cardiaque au repos ${fr(mean(restingHr), 0)} bpm (${count(restingHr, 'jour')})`,
    hrv.length === 0 ? 'variabilité cardiaque non mesurée' : `variabilité cardiaque ${fr(mean(hrv), 0)} ms (${count(hrv, 'jour')})`,
  ]
  return `- Montre, 7 jours précédents : ${parts.join(' ; ')}.`
}

function describeProposal(proposal: PendingProposal): string {
  switch (proposal.kind) {
    case 'load':
      return `charge de ${proposal.target} à ${fr(proposal.change.loadKg)} kg`
    case 'volume':
      return `${proposal.target} en ${proposal.change.sets} × ${proposal.change.reps}`
    case 'protein_target':
      return `cible de protéines à ${proposal.change.grams} g`
    case 'exercise_swap':
      return `remplacer ${proposal.target} par ${proposal.change.replacementSlug}`
  }
}

function describeReviews({ lastReview, pendingProposals }: CoachSnapshot): string[] {
  const lines = [
    lastReview
      ? `- Dernier bilan, semaine du ${shortDay(lastReview.weekOf)} : ${lastReview.commentary
          .map((sentence) => `« ${sentence} »`)
          .join(' ')}`
      : '- Dernier bilan : aucun pour l’instant.',
  ]
  if (pendingProposals.length > 0) {
    lines.push(`- Propositions du bilan en attente de sa décision : ${pendingProposals.map(describeProposal).join(' ; ')}.`)
  }
  return lines
}

/**
 * Résumé des données de Brayan pour le coach : des faits chiffrés, rien d'interprété. Ce qui
 * manque est dit comme tel, pour que le modèle ne l'invente pas.
 */
export function describeCoach(snapshot: CoachSnapshot): string {
  return [
    `Données de Brayan, lues dans l’app le ${longDay(snapshot.today)} :`,
    ...describeProfile(snapshot),
    describeToday(snapshot),
    describePreviousDays(snapshot),
    ...describeMeasurements(snapshot),
    ...describeSessions(snapshot),
    describeTodaySets(snapshot),
    ...describeProgram(snapshot),
    describeWatch(snapshot),
    ...describeReviews(snapshot),
  ].join('\n')
}
