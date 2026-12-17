import { formatHourMinute, formatNumber, formatSigned, formatTimeOfDay } from '../../src/lib/format.js'
import type { HealthMetric } from '../../src/lib/domain/healthMetrics.js'
import { inMealOrder } from '../../src/lib/domain/protein.js'
import { mondayOf, programWeekOf, weekTarget } from '../../src/lib/domain/schedule.js'
import { morningTrend, PLATEAU_WEEKS } from '../../src/lib/domain/signals.js'
import { addDays, daysBetween, parisDay } from '../../src/lib/domain/week.js'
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
  /**
   * Poids du matin des 6 dernières semaines, du plus récent au plus ancien (deux pesées par jour,
   * 11/12/2026) : la première pesée de la balance avant midi, ou la dernière saisie à la main de la
   * matinée. Les pesées hebdomadaires d'avant, sans heure, comptent comme pesées du matin.
   */
  morningWeights: { day: string; kg: number }[]
  /** Poids du soir des 7 derniers jours, du plus récent au plus ancien : pour information. */
  eveningWeights: { day: string; kg: number }[]
  /** Derniers tours de taille des 6 dernières semaines, du plus récent au plus ancien. */
  waists: { day: string; cm: number }[]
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
        /** Consigne de la ligne du programme (« Par bras », « Lentes, descente en 3 s »…), s'il y en a une. */
        note?: string | null
      }[]
    }[]
  } | null
  /**
   * Mesures de la montre des 7 jours précédents : une valeur par jour (ou par nuit) mesuré. La journée
   * en cours est à part, partielle (« Mesures du jour », 11/12/2026) : ses valeurs et l'heure ISO du
   * dernier envoi qui la portait, `null` si rien d'aujourd'hui n'est arrivé. `lastSyncAt` : dernier
   * envoi reçu avec des mesures, quel que soit le jour, `null` s'il n'y en a jamais eu.
   */
  watch: {
    steps: number[]
    sleepHours: number[]
    restingHr: number[]
    hrv: number[]
    today: { at: string; values: Partial<Record<WatchTodayMetric, number>> } | null
    lastSyncAt: string | null
  }
  lastReview: { weekOf: string; commentary: string[] } | null
  pendingProposals: PendingProposal[]
  /**
   * Matériel de Brayan (programme maison, 17/12/2026) : `available`, `null` quand il n'est pas
   * renseigné (tout est permis) ; `dumbbellLoads`, les charges possibles de l'haltère, triées, vide
   * quand on ne les connaît pas.
   */
  equipment: { available: string[] | null; dumbbellLoads: number[] }
}

/** Jours précédant la question que le coach voit en détail. */
export const COACH_WINDOW_DAYS = 7

/** Six semaines de pesées : de quoi lisser 7 jours et tenir une tendance de 3 semaines (11/12/2026). */
export const WEIGHT_WINDOW_DAYS = 42

/** Poids du matin listés au coach, les plus récents : la tendance, elle, lit toute la fenêtre. */
const LISTED_MORNINGS = 14

/** Mesures de la journée en cours données au coach, dans l'ordre de sa ligne. */
export const WATCH_TODAY_METRICS = [
  'steps',
  'distance_km',
  'exercise_min',
  'stand_hours',
  'flights',
  'resting_hr',
  'hrv',
] as const satisfies readonly HealthMetric[]

export type WatchTodayMetric = (typeof WATCH_TODAY_METRICS)[number]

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

/**
 * Le poids du matin fait foi (deux pesées par jour, 11/12/2026) ; sa tendance se lit sur la moyenne
 * glissante de 7 jours, comme dans l'app et le bilan, et aucun écart brut d'un jour à l'autre n'est
 * donné. Le soir n'est là que pour information : il n'entre jamais dans la tendance.
 */
function describeWeight({ morningWeights, eveningWeights }: CoachSnapshot): string[] {
  if (morningWeights.length === 0 && eveningWeights.length === 0) {
    return [`- Pesées : aucune sur les ${WEIGHT_WINDOW_DAYS / 7} dernières semaines.`]
  }
  const listed = (weights: { day: string; kg: number }[]) =>
    weights.map((weight) => `${shortDay(weight.day)} ${fr(weight.kg)} kg`).join(' ; ')
  const lines = [
    morningWeights.length === 0
      ? '- Poids du matin : aucun sur la période.'
      : `- Poids du matin (la première pesée de la balance avant midi, ou la dernière saisie à la main de la matinée), le plus récent d’abord : ${listed(morningWeights.slice(0, LISTED_MORNINGS))}.`,
  ]
  const trend = morningTrend(morningWeights.map((weight) => ({ day: weight.day, value: weight.kg })))
  if (trend !== null) {
    lines.push(
      `- Tendance du poids du matin : ${formatSigned(trend, 1)} kg par semaine sur ${PLATEAU_WEEKS} semaines (moyenne glissante sur 7 jours).`,
    )
  }
  if (eveningWeights.length > 0) {
    lines.push(`- Poids du soir, pour information (il varie avec les repas et la journée) : ${listed(eveningWeights)}.`)
  }
  return lines
}

function describeWaists({ waists }: CoachSnapshot): string[] {
  if (waists.length === 0) return [`- Tour de taille : aucun sur les ${WEIGHT_WINDOW_DAYS / 7} dernières semaines.`]
  const items = waists.map((waist) => `${shortDay(waist.day)} ${fr(waist.cm)} cm`)
  const lines = [`- Tour de taille, le plus récent d’abord : ${items.join(' ; ')}.`]
  if (waists.length > 1) {
    const latest = waists[0]
    const oldest = waists[waists.length - 1]
    lines.push(
      `- Évolution du tour de taille : ${formatSigned(latest.cm - oldest.cm, 1)} cm en ${daysBetween(oldest.day, latest.day)} jours.`,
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
        // La consigne de la ligne (tempo, côté, appui) : le coach la répète au lieu d'en inventer une.
        const note = exercise.note ? ` (${exercise.note})` : ''
        return `${exercise.name} ${exercise.sets} × ${reps}${unit}${note}, ${load}`
      })
      return `  - ${day.name} : ${exercises.join(' ; ')}.`
    }),
  ]
}

/** « 2 à 20 kg (2, 4, …, 20) », « 8 kg » pour une seule charge, `null` sans charge connue. */
function describeDumbbellLoads(loads: number[]): string | null {
  if (loads.length === 0) return null
  if (loads.length === 1) return `${fr(loads[0], 2)} kg`
  // Avec des décimales, la virgule française ne peut plus séparer les charges.
  const separator = loads.every(Number.isInteger) ? ', ' : ' ; '
  const listed = loads.map((load) => fr(load, 2)).join(separator)
  return `${fr(loads[0], 2)} à ${fr(loads[loads.length - 1], 2)} kg (${listed})`
}

/**
 * Le matériel de Brayan et les charges possibles de son haltère, en une ligne, ou `null` quand on
 * ne sait rien des deux (programme maison, 17/12/2026). Commune au coach et au bilan.
 */
export function describeEquipment({ available, dumbbellLoads }: CoachSnapshot['equipment']): string | null {
  const loads = describeDumbbellLoads(dumbbellLoads)
  if (available === null) return loads === null ? null : `- Charges de l’haltère : ${loads}.`
  const equipment = available.length === 0 ? 'aucun' : available.join(', ')
  return `- Matériel : ${equipment}${loads === null ? '' : ` ; charges de l’haltère : ${loads}`}.`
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

/** « aujourd’hui à 7 h 30 », « hier à 22 h 10 », « le sam. 28 nov. à 16 h 24 », heure de Paris. */
function receivedWhen(instant: string, today: string): string {
  const day = parisDay(new Date(instant))
  const when = day === today ? 'aujourd’hui' : day === addDays(today, -1) ? 'hier' : `le ${shortDay(day)}`
  return `${when} à ${formatTimeOfDay(instant)}`
}

function describeTodayMetric(metric: WatchTodayMetric, value: number): string {
  const s = Math.round(value) > 1 ? 's' : ''
  switch (metric) {
    case 'steps':
      return `${fr(value, 0)} pas`
    case 'distance_km':
      return `distance ${fr(value, 1)} km`
    case 'exercise_min':
      return `${fr(value, 0)} min d’exercice`
    case 'stand_hours':
      return `${fr(value, 0)} heure${s} debout`
    case 'flights':
      return `${fr(value, 0)} étage${s} monté${s}`
    case 'resting_hr':
      return `fréquence cardiaque au repos ${fr(value, 0)} bpm (provisoire)`
    case 'hrv':
      return `variabilité cardiaque ${fr(value, 0)} ms (provisoire)`
  }
}

/**
 * La journée en cours telle que reçue, partielle et datée, pour que le modèle ne la prenne jamais pour
 * une journée finie (« Mesures du jour », 11/12/2026). Sans elle, l'heure du dernier envoi dit de quand
 * datent les données de la montre.
 */
function describeWatchToday({ watch, today }: CoachSnapshot): string {
  const received = watch.today
  const parts = received
    ? WATCH_TODAY_METRICS.flatMap((metric) => {
        const value = received.values[metric]
        return value === undefined ? [] : [describeTodayMetric(metric, value)]
      })
    : []
  if (received && parts.length > 0) {
    return `- Montre, aujourd’hui (journée en cours, chiffres partiels reçus à ${formatTimeOfDay(received.at)}) : ${parts.join(', ')}.`
  }
  if (watch.lastSyncAt === null) return '- Montre, aujourd’hui : rien reçu, aucun envoi de la montre pour l’instant.'
  return `- Montre, aujourd’hui : rien reçu de la journée en cours pour l’instant ; dernier envoi reçu ${receivedWhen(watch.lastSyncAt, today)}.`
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
  const equipment = describeEquipment(snapshot.equipment)
  return [
    `Données de Brayan, lues dans l’app le ${longDay(snapshot.today)} :`,
    ...describeProfile(snapshot),
    describeToday(snapshot),
    describePreviousDays(snapshot),
    ...describeWeight(snapshot),
    ...describeWaists(snapshot),
    ...describeSessions(snapshot),
    describeTodaySets(snapshot),
    ...(equipment === null ? [] : [equipment]),
    ...describeProgram(snapshot),
    describeWatch(snapshot),
    describeWatchToday(snapshot),
    ...describeReviews(snapshot),
  ].join('\n')
}
