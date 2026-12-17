import { expect, test } from 'vitest'
import { COACH_SHEET } from '../../../api/_lib/expertise'
import { containsMedicalAdvice, mentionsCalories, mentionsPainOrInjury } from '../../../api/_lib/guards'
import { coachDraft, EXPLANATIONS, vo2maxShown, type StatTopic } from '../../../src/features/explain/explanations'
import {
  BASELINE_DAYS,
  BASELINE_MIN_VALUES,
  HRV_DROP_RATIO,
  RESTING_HR_RISE_BPM,
  SHORT_NIGHT_HOURS,
  SHORT_NIGHTS,
  SLEEP_TARGET_HOURS,
  STEPS_TARGET,
  VO2MAX_DELTA_DAYS,
} from '../../../src/lib/domain/health'
import { LOAD_INCREMENT_KG } from '../../../src/lib/domain/progression'
import { PROTEIN_FLOOR_G, PROTEIN_WEEK_DAYS } from '../../../src/lib/domain/protein'
import { RECENT_DAYS } from '../../../src/lib/domain/recovery'
import { WEEKLY_TARGETS } from '../../../src/lib/domain/schedule'
import {
  ADHERENCE_MIN_RATE,
  ADHERENCE_WINDOW_DAYS,
  PLATEAU_MAX_LOSS_KG_PER_WEEK,
  PLATEAU_WEEKS,
  PROTEIN_MISSED_DAYS,
  STAGNATION_SESSIONS,
} from '../../../src/lib/domain/signals'
import { WAIST_DELTA_DAYS } from '../../../src/lib/domain/weeklyReview'
import { formatCount, formatNumber, formatSigned } from '../../../src/lib/format'

// Explication de chaque chiffre (item 8, 11/12/2026) : des textes exacts, courts, sans avis
// médical ni calories, qui citent les seuils de l'app tels que le code les applique.

const topics = Object.keys(EXPLANATIONS) as StatTopic[]

/** Les trois parties d'une explication, à la suite, comme dans la feuille. */
/** Les trois paragraphes d'un sujet tels qu'écrits, espaces insécables comprises. */
const rawTextOf = (topic: StatTopic) => {
  const { what, reading, levers } = EXPLANATIONS[topic]
  return `${what} ${reading} ${levers}`
}

/** Les mêmes, espaces insécables lues comme des espaces : pour comparer aux constantes de l'app. */
const textOf = (topic: StatTopic) => rawTextOf(topic).replaceAll('\u00a0', ' ')

/** Tous les textes d'un sujet, titre et question compris. */
const allTextsOf = (topic: StatTopic) => Object.values(EXPLANATIONS[topic])

// Un chiffre affiché long et réaliste, comme ceux du détail Sommeil.
const LONG_FIGURE =
  'nuit du 27 au 28 novembre, 7 h 55 endormi (éveil 12 min, paradoxal 1 h 22, léger 4 h 02, profond 1 h 04), coucher 23 h 40, lever 6 h 50, du 31 octobre au 29 novembre'

test('les 19 chiffres de l’app ont chacun un titre, trois parties et une question pour le coach', () => {
  expect(topics).toEqual([
    'seances-semaine',
    'charges',
    'proteines-jour',
    'proteines-semaine',
    'sommeil',
    'phases-sommeil',
    'horaires-sommeil',
    'recuperation',
    'frequence-repos',
    'variabilite',
    'vo2max',
    'pas',
    'distance',
    'minutes-exercice',
    'heures-debout',
    'etages',
    'poids',
    'tour-de-taille',
    'mensurations',
  ])
  for (const topic of topics) {
    const { label, what, reading, levers, question } = EXPLANATIONS[topic]
    expect(label, topic).not.toBe('')
    for (const part of [what, reading, levers]) expect(part, topic).toMatch(/^\S.*\.$/)
    // Comme les textes de l'app : une espace simple avant le point d'interrogation.
    expect(question, topic).toMatch(/^\S.* \?$/)
  }
})

test('chaque explication tient en 3 à 5 phrases', () => {
  for (const topic of topics) {
    const sentences = textOf(topic).split(/(?<=[.!?])\s+/)
    expect(sentences.length, topic).toBeGreaterThanOrEqual(3)
    expect(sentences.length, topic).toBeLessThanOrEqual(5)
  }
})

test('aucun texte ne parle de soin, de calories ni de douleur, comme le veulent les garde-fous du serveur', () => {
  for (const topic of topics) {
    for (const text of allTextsOf(topic)) {
      expect(containsMedicalAdvice(text), `${topic} : ${text}`).toBe(false)
      expect(mentionsCalories(text), `${topic} : ${text}`).toBe(false)
      expect(mentionsPainOrInjury(text), `${topic} : ${text}`).toBe(false)
    }
  }
})

test('la question proposée reprend le chiffre affiché, puis la question du sujet', () => {
  expect(coachDraft('vo2max', '41,2 ml/kg/min, +0,8 en 8 semaines')).toBe(
    'Forme cardio (VO2 max) : 41,2 ml/kg/min, +0,8 en 8 semaines. Comment faire progresser ma VO2 max ?',
  )
  // Un point final du chiffre n'est pas doublé.
  expect(coachDraft('distance', ' 4,2 km aujourd’hui. ')).toBe(
    'Distance : 4,2 km aujourd’hui. Comment ajouter de la marche à mes trajets ?',
  )
})

test('sans chiffre affiché, la question seule', () => {
  expect(coachDraft('variabilite', null)).toBe(EXPLANATIONS.variabilite.question)
  expect(coachDraft('variabilite', '  ')).toBe(EXPLANATIONS.variabilite.question)
})

test('aucune question proposée ne fait répondre le renvoi santé du serveur, et toutes tiennent dans un message', () => {
  for (const topic of topics) {
    for (const draft of [coachDraft(topic, null), coachDraft(topic, LONG_FIGURE)]) {
      // Un mot de douleur ferait répondre « consultez » au lieu du coach (api/chat.ts).
      expect(mentionsPainOrInjury(draft), draft).toBe(false)
      // Le serveur refuse un message de plus de 1 000 caractères.
      expect(draft.length, topic).toBeLessThanOrEqual(1000)
    }
  }
})

test('les questions sur l’activité et le cœur parlent d’habitudes : ni perte de gras, ni dépense, ni santé', () => {
  // Une dépense chiffrée ou un « je ne pose pas de diagnostic » remplacerait toute la réponse du
  // coach par une réponse toute faite (api/chat.ts) : ces questions n'y invitent pas.
  for (const topic of ['pas', 'distance', 'minutes-exercice', 'heures-debout', 'etages', 'frequence-repos', 'variabilite', 'vo2max'] as const) {
    expect(EXPLANATIONS[topic].question, topic).not.toMatch(/gras|dépens|brûl|santé|cœur|médec/i)
  }
})

test('la VO2 max transmise au coach : la dernière mesure, et l’écart sur 8 semaines quand il est connu', () => {
  expect(vo2maxShown(41.2, 0.8)).toBe('41,2\u00a0ml/kg/min, +0,8 en 8\u00a0semaines')
  expect(vo2maxShown(41.2, -0.6)).toBe('41,2\u00a0ml/kg/min, −0,6 en 8\u00a0semaines')
  expect(vo2maxShown(40, null)).toBe('40\u00a0ml/kg/min')
})

test('un nombre et son unité ne se séparent jamais en fin de ligne', () => {
  // L'app joint les unités par une espace insécable (formatHourMinute, formatCount) : les textes aussi.
  const split = /\d (?:h|bpm|%|kg|g|cm|ms|minutes|mètres|jours|semaines|nuits|heures)(?![\p{L}\d])/u
  for (const topic of Object.keys(EXPLANATIONS) as StatTopic[]) {
    expect(rawTextOf(topic), topic).not.toMatch(split)
  }
  expect(rawTextOf('recuperation')).toContain('nuit de moins de 6\u00a0h, fréquence au repos d’au moins 5\u00a0bpm')
})

test('Charges et Protéines du jour disent les mêmes règles que la fiche du coach', () => {
  const { levers } = EXPLANATIONS.charges
  // La charge bouge aussi par un ajustement du bilan, accepté par Brayan, et peut redescendre.
  expect(levers).toContain('sauf si vous acceptez un ajustement proposé par le bilan')
  expect(levers).toContain('proposer de redescendre un peu pour repartir')
  // Double progression du programme maison (17/12/2026) : le palier de l'haltère, ou 2,5 kg.
  expect(levers).toContain('Elle passe au palier suivant dès qu’une séance est validée, toutes ses séries au haut de la fourchette')
  expect(COACH_SHEET).toContain('dès qu’une séance est validée, c’est-à-dire toutes ses séries au haut de la fourchette, la charge passe au palier suivant')
  expect(COACH_SHEET).toContain(`le palier est de ${formatNumber(LOAD_INCREMENT_KG)} kg`)
  expect(levers).toContain('Trois séances de suite à la même charge, sans valider ni gagner de répétitions')
  expect(COACH_SHEET).toContain(
    'Stagnation : trois séances de suite à la même charge, sans valider et sans gagner de répétitions au total ; on redescend',
  )
  // La cible de protéines ne passe jamais sous le plancher.
  expect(textOf('proteines-jour')).toContain(`plancher de ${PROTEIN_FLOOR_G} g : votre cible ne descend jamais en dessous`)
  expect(COACH_SHEET).toContain(`elle ne descend jamais sous ${PROTEIN_FLOOR_G} g`)
})

test('le poids du matin suit la règle des deux pesées par jour', () => {
  expect(EXPLANATIONS.poids.what).toBe(
    'Votre poids du matin : la première pesée de la balance avant midi, ou votre dernière saisie à la main de la matinée ; celui du soir, souvent plus haut après les repas et les boissons, s’affiche pour information.',
  )
})

test('les seuils de la montre cités suivent les constantes de l’app', () => {
  expect(rawTextOf('pas')).toContain(`${formatCount(STEPS_TARGET)} pas par jour`)
  expect(textOf('sommeil')).toContain(`${SLEEP_TARGET_HOURS} h par nuit`)
  expect(textOf('sommeil')).toContain(`une nuit sous ${SHORT_NIGHT_HOURS} h compte comme courte`)
  expect(textOf('sommeil')).toContain(`une moyenne sous ${SLEEP_TARGET_HOURS} h ou ${SHORT_NIGHTS} nuits courtes`)
  expect(textOf('recuperation')).toContain(`des ${RECENT_DAYS} derniers jours`)
  expect(textOf('recuperation')).toContain(`la médiane des ${BASELINE_DAYS} jours`)
  expect(textOf('recuperation')).toContain(`nuit de moins de ${SHORT_NIGHT_HOURS} h`)
  expect(textOf('recuperation')).toContain(`d’au moins ${RESTING_HR_RISE_BPM} bpm au-dessus`)
  expect(textOf('recuperation')).toContain(`à ${Math.round(HRV_DROP_RATIO * 100)} % de l’habitude ou moins`)
  expect(textOf('frequence-repos')).toContain(`la médiane des ${BASELINE_DAYS} jours`)
  expect(textOf('frequence-repos')).toContain(`${RESTING_HR_RISE_BPM} bpm ou plus au-dessus`)
  // L'habitude demande 14 valeurs : deux semaines de mesures.
  expect(BASELINE_MIN_VALUES).toBe(14)
  expect(textOf('frequence-repos')).toContain('deux semaines de mesures')
  expect(textOf('variabilite')).toContain(`la médiane des ${BASELINE_DAYS} jours`)
  expect(textOf('variabilite')).toContain(`${Math.round(HRV_DROP_RATIO * 100)} % de l’habitude ou moins`)
  expect(textOf('vo2max')).toContain(`l’écart sur ${VO2MAX_DELTA_DAYS / 7} semaines`)
})

test('les seuils de l’entraînement, des protéines et du corps cités suivent les constantes de l’app', () => {
  const [first, second] = WEEKLY_TARGETS
  expect(WEEKLY_TARGETS).toHaveLength(2)
  expect(textOf('seances-semaine')).toContain(
    `${first.sessions} séances en semaines 1 et ${first.throughWeek}, ${second.sessions} en semaines ${first.throughWeek + 1} et ${second.throughWeek}`,
  )
  expect(textOf('seances-semaine')).toContain(`moins de ${Math.round(ADHERENCE_MIN_RATE * 100)} % des séances prévues`)
  expect(ADHERENCE_WINDOW_DAYS).toBe(14)
  expect(textOf('seances-semaine')).toContain('sur deux semaines complètes')
  expect(textOf('charges')).toContain(`la charge possible juste au-dessus pour votre haltère, ${formatNumber(LOAD_INCREMENT_KG)} kg de plus sinon`)
  expect(STAGNATION_SESSIONS).toBe(3)
  expect(textOf('charges')).toContain('Trois séances de suite à la même charge')
  expect(textOf('proteines-semaine')).toContain(`les ${PROTEIN_WEEK_DAYS} derniers jours`)
  expect(textOf('proteines-semaine')).toContain(`Dès ${PROTEIN_MISSED_DAYS} jours sous la cible`)
  expect(textOf('poids')).toContain(`sur ${PLATEAU_WEEKS} semaines`)
  expect(textOf('poids')).toContain(`au-dessus de ${formatSigned(-PLATEAU_MAX_LOSS_KG_PER_WEEK, 1)} kg par semaine`)
  expect(textOf('tour-de-taille')).toContain(`l’écart se lit sur ${WAIST_DELTA_DAYS / 7} semaines`)
})
