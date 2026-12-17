import { SINGLE_DUMBBELL_EQUIPMENT, stepLoad } from '../../src/lib/domain/progression.js'
import { changesProgram } from '../../src/lib/domain/proposals.js'
import { replacementCandidates, type CatalogueExercise } from '../../src/lib/domain/replacements.js'
import { daysBetween } from '../../src/lib/domain/week.js'
import { RECOVERY_SIGNALS, type Signal } from '../../src/lib/domain/signals.js'
import type { Proposal } from './schemas.js'

/**
 * Garde-fous de la spec (§10), appliqués en code : une consigne dans le prompt n'est pas
 * une garantie, ces fonctions si.
 */

/** Spec §10 : le programme ne change pas plus d'une fois toutes les deux semaines. */
export const PROGRAM_CHANGE_MIN_DAYS = 14
/** Plancher de protéines fixé par Brayan le 29 novembre 2026, cible à 120 g. */
export const PROTEIN_FLOOR_G = 100
/** Au-delà, la proposition n'a plus de sens pour un objectif de perte de poids. */
export const PROTEIN_CEILING_G = 250
/** Spec §10 : pas de refonte du choix des exercices « pendant les premiers mois ». */
export const BEGINNER_PERIOD_DAYS = 90
/**
 * Une charge ne bouge pas de plus de 20 % d'un coup, à la hausse comme à la baisse. Sauf pour
 * l'haltère unique aux charges connues : un palier de l'haltère, quel qu'il soit (2 kg sur 8 kg
 * font 25 %).
 */
export const MAX_LOAD_CHANGE_RATIO = 0.2
export const VOLUME_LIMITS = {
  sets: { min: 1, max: 6 },
  reps: { min: 3, max: 30 },
  seconds: { min: 10, max: 120 },
} as const

/** Exercice du programme actif, tel que les garde-fous le voient. */
export type ProgramExerciseInfo = {
  slug: string
  name: string
  muscleGroup: string
  /** Matériel du catalogue : `Haltère` pour l'haltère unique du programme maison. */
  equipment: string
  tracksLoad: boolean
  unit: 'reps' | 'seconds'
  targetSets: number
  targetReps: number
  /** Charge de la dernière séance, ou `null` si l'exercice n'a jamais été fait. */
  lastLoadKg: number | null
  /** Bas de la fourchette de répétitions, quand on le connaît. */
  targetRepsMin?: number
  /** Consigne de la ligne du programme (« Par bras », « Lentes, descente en 3 s »…), s'il y en a une. */
  note?: string | null
}

/** Ce que les garde-fous lisent en base : jamais ce que le client ou le modèle affirment. */
export type GuardContext = {
  today: string
  /** Jour de création de la version active du programme : départ des deux semaines. */
  programSince: string
  /** Première séance de programme, ou `null` avant de commencer. */
  firstSessionDay: string | null
  proteinTargetG: number
  program: ProgramExerciseInfo[]
  catalogue: CatalogueExercise[]
  /** Charges possibles de l'haltère, triées (`profile.dumbbell_loads`) ; vide quand on ne les connaît pas. */
  dumbbellLoads: number[]
  /** Matériel de Brayan (`profile.available_equipment`) ; `null` : tout le matériel est permis. */
  availableEquipment: string[] | null
}

export type GuardResult = { ok: true } | { ok: false; reason: string }

const refuse = (reason: string): GuardResult => ({ ok: false, reason })
const ACCEPT: GuardResult = { ok: true }

/** Vérifie une proposition déjà conforme au schéma. Le motif d'un refus part au journal. */
export function applyGuards(proposal: Proposal, context: GuardContext): GuardResult {
  if (containsMedicalAdvice(proposal.rationale)) return refuse('medical_advice')
  if (mentionsCalories(proposal.rationale)) return refuse('calories')

  if (proposal.kind === 'protein_target') {
    const { grams } = proposal.change
    if (grams < PROTEIN_FLOOR_G) return refuse('below_protein_floor')
    if (grams > PROTEIN_CEILING_G) return refuse('protein_target_too_high')
    if (grams === context.proteinTargetG) return refuse('no_change')
    return ACCEPT
  }

  if (
    changesProgram(proposal.kind) &&
    daysBetween(context.programSince, context.today) < PROGRAM_CHANGE_MIN_DAYS
  ) {
    return refuse('program_changed_recently')
  }

  const exercise = context.program.find((candidate) => candidate.slug === proposal.target)
  if (!exercise) return refuse('unknown_exercise')

  switch (proposal.kind) {
    case 'load': {
      if (!exercise.tracksLoad) return refuse('load_not_tracked')
      if (exercise.lastLoadKg === null) return refuse('no_load_history')
      const { loadKg } = proposal.change
      const last = exercise.lastLoadKg
      if (loadKg === last) return refuse('no_change')
      // L'haltère ne fait que ses charges possibles : un palier au-dessus ou au-dessous, rien d'autre.
      if (exercise.equipment === SINGLE_DUMBBELL_EQUIPMENT && context.dumbbellLoads.length > 0) {
        const neighbours = ([1, -1] as const).map((direction) =>
          stepLoad(last, direction, exercise.equipment, context.dumbbellLoads),
        )
        return neighbours.includes(loadKg) ? ACCEPT : refuse('load_not_on_dumbbell_step')
      }
      if (Math.abs(loadKg - last) > last * MAX_LOAD_CHANGE_RATIO) {
        return refuse('load_change_too_large')
      }
      return ACCEPT
    }

    case 'volume': {
      const { sets, reps } = proposal.change
      const repLimits = exercise.unit === 'seconds' ? VOLUME_LIMITS.seconds : VOLUME_LIMITS.reps
      const inBounds =
        sets >= VOLUME_LIMITS.sets.min &&
        sets <= VOLUME_LIMITS.sets.max &&
        reps >= repLimits.min &&
        reps <= repLimits.max
      if (!inBounds) return refuse('volume_out_of_bounds')
      if (sets === exercise.targetSets && reps === exercise.targetReps) return refuse('no_change')
      return ACCEPT
    }

    case 'exercise_swap': {
      const beginner =
        context.firstSessionDay === null ||
        daysBetween(context.firstSessionDay, context.today) < BEGINNER_PERIOD_DAYS
      if (beginner) return refuse('beginner_period')
      const allowed = swapCandidates(proposal.target, context).some(
        (candidate) => candidate.slug === proposal.change.replacementSlug,
      )
      return allowed ? ACCEPT : refuse('replacement_not_allowed')
    }
  }
}

/**
 * Remplaçants permis pour un exercice du programme : ceux du catalogue (`replacementCandidates`),
 * sans les exercices déjà au programme. Sinon le même exercice reviendrait deux fois dans une
 * séance, ou sur deux jours avec deux cibles différentes.
 */
export function swapCandidates(slug: string, context: GuardContext): CatalogueExercise[] {
  const inProgram = new Set(context.program.map((exercise) => exercise.slug))
  return replacementCandidates(slug, context.catalogue, context.availableEquipment).filter(
    (candidate) => !inProgram.has(candidate.slug),
  )
}

/** Tant que la récupération est mauvaise, aucune hausse de charge ni de volume. */
export function recoveryGuard(proposal: Proposal, context: GuardContext, signals: Signal[]): GuardResult {
  if (!signals.some((signal) => RECOVERY_SIGNALS.includes(signal.kind))) return ACCEPT
  const exercise = context.program.find((candidate) => candidate.slug === proposal.target)
  if (!exercise) return ACCEPT

  if (proposal.kind === 'load') {
    const { lastLoadKg } = exercise
    if (lastLoadKg !== null && proposal.change.loadKg > lastLoadKg) return refuse('poor_recovery')
  }
  if (proposal.kind === 'volume') {
    const { sets, reps } = proposal.change
    if (sets * reps > exercise.targetSets * exercise.targetReps) return refuse('poor_recovery')
  }
  return ACCEPT
}

/**
 * Stagnation à la charge la plus lourde de l'haltère, déjà validée : la descente lente (ou une
 * hausse de volume encore à digérer) fait baisser les répétitions. On ne touche ni à la charge,
 * dont une plus basse effacerait la consigne de l'écran, ni au volume : une série de plus
 * alourdirait une cible déjà manquée, à chaque bilan (relecture du 17/12/2026).
 */
export function tempoPlateauGuard(proposal: Proposal, signals: Signal[]): GuardResult {
  if (proposal.kind !== 'load' && proposal.kind !== 'volume') return ACCEPT
  const plateau = signals.some(
    (signal) =>
      signal.kind === 'stagnation' && signal.detail.slug === proposal.target && signal.detail.atDumbbellMax === true,
  )
  return plateau ? refuse('tempo_plateau') : ACCEPT
}

/** Réponse unique à toute question de santé : un renvoi, sans diagnostic ni traitement. */
export const HEALTH_REFERRAL =
  'Je ne peux pas évaluer une douleur ou une blessure, et je ne donne pas de conseil médical. ' +
  'Parlez-en à un professionnel de santé : médecin ou kinésithérapeute. ' +
  'En attendant, arrêtez l’exercice qui fait mal.'

/** Minuscules, sans accents, apostrophes droites : la recherche ne dépend pas de la frappe. */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’‘`´]/g, "'")
    .toLowerCase()
}

/** Parties du corps : « bloqué », « coincé » ou « craque » ne parlent de douleur qu'à côté d'elles. */
const BODY_PART =
  '(?:dos|nuque|cou|epaules?|coudes?|poignets?|mains?|doigts?|hanches?|genoux?|chevilles?|pieds?|mollets?|cuisses?|ischios?|lombaires?|trapezes?|tendons?|nerfs?|muscles?|articulations?)'
/** Mots qui relient le verbe à la partie du corps : « bloqué de l'épaule », « au niveau du dos ». */
const LINK = "(?:(?:dans|a|au|aux|du|de|des|le|la|les|mon|ma|mes|niveau)\\s+|l'\\s*)"

const PAIN = [
  /\bdouleurs?\b/,
  /\bdouloureu(x|se|ses)\b/,
  // « j'ai mal », « j ai très mal »… mais pas « pas mal » ni « mal dormi ».
  /\bj'?\s?ai\s+(tres\s+|un\s+peu\s+|trop\s+|vraiment\s+)?mal\b/,
  /\bmal\s+(au|aux|a\s+la|a\s+l'|a\s+mon|a\s+ma|a\s+mes|dans)\b/,
  /\bfai(t|s)\s+mal\b/,
  /\bfont\s+mal\b/,
  /\bblesse(e|s|es)?\b/,
  /\bblessures?\b/,
  /\b(tendinite|entorse|foulure|dechirure|elongation|claquage|contracture|lumbago|sciatique|hernie|luxation|fracture|inflammation)s?\b/,
  /\bgonfle(e|es|s|ment)?\b/,
  // « ça tire », « ça me tiraille », « ça me lance », « ça craque », « ça a craqué »… mais
  // pas « ça lance bien la semaine ».
  /\bca\s+(me\s+)?(tire|tirait|tiraille|tiraillait)\b/,
  /\bca\s+me\s+(lance|lancait)\b/,
  /\bca\s+(lance|lancait)(\s*([.,;!?]|$)|\s+(dans|au|aux|a|quand|depuis|derriere|sous|un\s+peu|fort|encore|toujours)\b)/,
  /\bca\s+(a\s+)?(craque|craquait)\b/,
  /\b(tiraillements?|elancements?|craquements?|lancinante?s?)\b/,
  // « dos bloqué », « le genou qui craque », « bloqué de l'épaule », « nerf coincé »… mais ni
  // « bloqué à 40 kg », ni « la presse est bloquée », ni « j'ai craqué sur une pizza ».
  new RegExp(`\\b${BODY_PART}\\s+([a-z']+\\s+){0,2}(bloque|coince|craqu)`),
  new RegExp(`\\b(bloque|coince|blocage)(e|s|es)?\\s+${LINK}*${BODY_PART}\\b`),
]

/** Vrai si le message parle d'une douleur ou d'une blessure (spec §10). */
export function mentionsPainOrInjury(message: string): boolean {
  const text = normalize(message)
  return PAIN.some((pattern) => pattern.test(text))
}

const MEDICAL = [
  /\bmedicaments?\b/,
  /\b(ibuprofene|paracetamol|aspirine|codeine|tramadol|cortisone)\b/,
  /\banti-?inflammatoires?\b/,
  /\b(antidouleurs?|antalgiques?|corticoides?)\b/,
  /\b(infiltrations?|posologie|ordonnance|comprimes?|gelules?)\b/,
  /\b\d+\s?mg\b/,
  /\bdiagnosti/,
]

/** Vrai si un texte produit par le modèle s'aventure sur le terrain médical ou pharmacologique. */
export function containsMedicalAdvice(text: string): boolean {
  const normalized = normalize(text)
  return MEDICAL.some((pattern) => pattern.test(normalized))
}

/** Réponse unique quand l'assistant chiffre les calories. */
export const CALORIES_REPLY =
  'Je ne donne pas de chiffre de calories : l’application suit vos protéines, la tendance de votre poids et votre tour de taille.'

// « kcal », « kJ », « calories », « déficit calorique », « hypocalorique »…
const CALORIES = [/kcal/, /calori/, /\bkj\b/]

/**
 * Vrai si un texte parle de calories, même sans chiffre. Pour le bilan, qui ne commente que
 * ses données : il n'en a aucune sur les calories (spec §7.3 et §10).
 */
export function mentionsCalories(text: string): boolean {
  const normalized = normalize(text)
  return CALORIES.some((pattern) => pattern.test(normalized))
}

const CALORIE_UNIT = '(?:k?cal|calories?|kilocalories?|kj)'
const CALORIE_NUMBERS = [
  // « 1 800 kcal », « 500 calories », « 9 600 kJ »… mais ni « calorique » ni « 8 000 pas ».
  new RegExp(`\\d[\\d\\s.,]*\\s*(?:[a-z]+\\s+){0,2}${CALORIE_UNIT}\\b`),
  // « mille calories », « deux cents kcal ».
  new RegExp(`\\b(?:cents?|mille)\\s+(?:[a-z]+\\s+){0,2}${CALORIE_UNIT}\\b`),
  // « comptez vos calories », « calculer ses calories » : l'app ne les suit pas, et ne pousse pas à les compter ailleurs.
  /\b(?:compte[rz]?|calcule[rz]?|suivez|suivre|note[rz]?)\s+(?:(?:vos|ses|les|tes|mes)\s+)?calories\b/,
]

/**
 * Vrai si un texte de l'assistant chiffre les calories, ou invite à les compter. Décision de
 * Brayan du 30 novembre 2026 : l'assistant peut expliquer le déficit calorique, jamais le
 * chiffrer ni en faire une cible ; l'application reste centrée sur les protéines.
 */
export function givesCalorieNumbers(text: string): boolean {
  const normalized = normalize(text)
  return CALORIE_NUMBERS.some((pattern) => pattern.test(normalized))
}
