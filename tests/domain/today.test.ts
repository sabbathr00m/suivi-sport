import { expect, test } from 'vitest'
import type { Recovery } from '../../src/lib/domain/recovery'
import {
  chipValues,
  dayWord,
  headline,
  nextMeasureLine,
  proteinRemaining,
  recoverySentence,
  reviewCardOf,
  scaleSendsWeight,
  sessionLabel,
  sessionStatusOf,
  shouldOpenSession,
  sleepComparison,
  startSteps,
  syncLineOf,
  nextWeighInLabel,
  weeklyMeasureDue,
  weighInDue,
  type TodayExercise,
  type TodayInput,
} from '../../src/lib/domain/today'

const goodRecovery: Recovery = {
  state: 'bonne',
  lastNightH: 6 + 40 / 60,
  restingHr: { recent: 56, usual: 57 },
  hrv: { recent: 44, usual: 46 },
  reasons: [],
}
const unknownRecovery: Recovery = {
  state: 'inconnue',
  lastNightH: null,
  restingHr: { recent: null, usual: null },
  hrv: { recent: null, usual: null },
  reasons: [],
}

const EXERCISES: TodayExercise[] = [
  { name: 'Presse à cuisses', targetSets: 4, lastLoad: 80, suggestedLoad: 82.5, equipment: 'Machine' },
  { name: 'Leg curl allongé', targetSets: 3, lastLoad: 35, suggestedLoad: null, equipment: 'Machine' },
  { name: 'Fentes marchées haltères', targetSets: 3, lastLoad: 12, suggestedLoad: null, equipment: 'Haltères' },
  { name: 'Mollets debout', targetSets: 3, lastLoad: 37.5, suggestedLoad: 40, equipment: 'Machine' },
  { name: 'Gainage planche', targetSets: 3, lastLoad: null, suggestedLoad: null, equipment: 'Poids du corps' },
]

// Lundi 30 novembre, objectif de la semaine pas atteint, séance pas commencée (maquette 4:2).
const plannedMonday: TodayInput = {
  today: '2026-11-30',
  targetReached: false,
  programDayName: 'Bas du corps A',
  exercises: EXERCISES,
  setsLogged: 0,
  exercisesDone: 0,
  exercisesTotal: 5,
  sessionStatus: null,
  endedEarly: false,
  anySessionEver: true,
  nextSession: { name: 'Bas du corps B', exerciseCount: 5 },
  recovery: goodRecovery,
  proteinG: 64,
  stepsToday: 5250,
}

// Samedi 28 novembre, objectif de la semaine atteint : repos.
const restDay: TodayInput = {
  ...plannedMonday,
  today: '2026-11-28',
  targetReached: true,
  exercises: [],
  exercisesTotal: 0,
  nextSession: { name: 'Bas du corps A', exerciseCount: 5 },
}

test('séance en cours', () => {
  expect(headline({ ...plannedMonday, setsLogged: 6, exercisesDone: 2 })).toEqual({
    title: 'Séance en cours',
    subtitle: '2 exercices sur 5. Reprenez où vous en étiez.',
  })
  expect(headline({ ...plannedMonday, setsLogged: 2, exercisesDone: 1 }).subtitle).toBe(
    '1 exercice sur 5. Reprenez où vous en étiez.',
  )
})

test('la séance suivante, avec la progression la plus notable', () => {
  expect(headline(plannedMonday)).toEqual({
    title: 'Prochaine séance\u00a0: bas du corps A',
    subtitle: '5 exercices. Presse à cuisses : 82,5 kg proposés, vous avez validé vos 4 séries la dernière fois.',
  })
})

test('aux haltères, la charge proposée est celle d’un haltère', () => {
  const dumbbells = EXERCISES.map((exercise) =>
    exercise.equipment === 'Haltères' ? { ...exercise, suggestedLoad: 14.5 } : { ...exercise, suggestedLoad: null },
  )
  expect(headline({ ...plannedMonday, exercises: dumbbells }).subtitle).toBe(
    '5 exercices. Fentes marchées haltères : 14,5 kg par haltère proposés, vous avez validé vos 3 séries la dernière fois.',
  )
})

test('sans progression, le nombre d’exercices seul', () => {
  const flat = EXERCISES.map((exercise) => ({ ...exercise, suggestedLoad: null }))
  expect(headline({ ...plannedMonday, exercises: flat }).subtitle).toBe('5 exercices.')
})

test('première séance\u00a0: la première du programme, n’importe quel jour', () => {
  const first = { ...plannedMonday, anySessionEver: false }
  expect(sessionStatusOf(first)).toBe('premiere')
  expect(headline(first)).toEqual({
    title: 'Première séance\u00a0: bas du corps A',
    subtitle: '5 exercices. La première fois, prenez des charges confortables : l’app proposera ensuite la progression.',
  })
  // Un mardi comme un lundi.
  expect(headline({ ...first, today: '2026-12-01' }).title).toBe('Première séance\u00a0: bas du corps A')
  // Programme vide.
  expect(headline({ ...first, programDayName: null, exercises: [] })).toEqual({
    title: 'Première séance',
    subtitle: 'Aucune séance au programme.',
  })
})

test('le statut suit l’objectif de la semaine, jamais le jour', () => {
  const saturday = { ...plannedMonday, today: '2026-12-05' }
  expect(sessionStatusOf(saturday)).toBe('a-faire')
  expect(sessionStatusOf({ ...saturday, targetReached: true })).toBe('repos')
})

test('séance arrêtée ou terminée ; une ancienne séance « manquée » est à faire', () => {
  expect(headline({ ...plannedMonday, setsLogged: 9, exercisesDone: 3, endedEarly: true })).toEqual({
    title: 'Séance arrêtée',
    subtitle: '3 exercices sur 5.',
  })
  // L'assistant ne déclare plus de séance manquée : seule une ligne ancienne peut en porter l'état.
  expect(sessionStatusOf({ ...plannedMonday, sessionStatus: 'skipped' })).toBe('a-faire')
  expect(headline({ ...plannedMonday, sessionStatus: 'done', setsLogged: 16 })).toEqual({
    title: 'Séance terminée',
    subtitle: '16 séries enregistrées.',
  })
})

test('une séance terminée prime sur des séries en cours', () => {
  expect(sessionStatusOf({ ...plannedMonday, sessionStatus: 'done', setsLogged: 16 })).toBe('terminee')
})

test('repos et récupération moins bonne', () => {
  const tired: Recovery = {
    state: 'moins-bonne',
    lastNightH: 5 + 40 / 60,
    restingHr: { recent: 62, usual: 56 },
    hrv: { recent: 44, usual: 46 },
    reasons: ['nuit-courte', 'repos-haut'],
  }
  expect(headline({ ...restDay, recovery: tired })).toEqual({
    title: 'Récupération moins bonne',
    subtitle: 'Nuit de 5 h 40, fréquence au repos à 62 bpm contre 56 d’habitude.',
  })
})

test('objectif de la semaine atteint', () => {
  expect(headline(restDay)).toEqual({ title: 'Objectif de la semaine atteint', subtitle: 'Prochaine séance\u00a0: bas du corps A.' })
})

test('libellé de séance et mot du jour', () => {
  expect(sessionLabel('Haut du corps B')).toBe('haut du corps')
  expect(dayWord('2026-11-30', '2026-11-30')).toBe('aujourd’hui')
  expect(dayWord('2026-12-01', '2026-11-30')).toBe('demain')
  expect(dayWord('2026-12-03', '2026-11-30')).toBe('jeudi')
  expect(dayWord('2026-11-29', '2026-11-30')).toBe('hier')
  expect(dayWord('2026-11-28', '2026-11-30')).toBe('samedi')
})

test('pastilles', () => {
  expect(chipValues(plannedMonday)).toEqual({
    seance: 'À faire',
    proteines: '64 g',
    sommeil: '6 h 40',
    recuperation: 'Bonne',
    pas: '5 250',
  })
  expect(chipValues({ ...plannedMonday, recovery: unknownRecovery, stepsToday: null })).toMatchObject({
    sommeil: '—',
    recuperation: '—',
    pas: '—',
  })
  expect(chipValues({ ...plannedMonday, setsLogged: 4, exercisesDone: 1 }).seance).toBe('1 sur 5')
  expect(chipValues({ ...restDay, today: '2026-11-29', anySessionEver: false }).seance).toBe('À faire')
  expect(chipValues(restDay).seance).toBe('Repos')
})

test('étapes pour bien démarrer', () => {
  expect(startSteps({ quickMeals: 0, measurements: 1, sessions: 0 })).toEqual([
    { id: 'repas', done: false },
    { id: 'pesee', done: true },
    { id: 'seance', done: false },
  ])
})

test('pesée due après 7 jours', () => {
  expect(weighInDue('2026-11-24', '2026-11-30')).toBe(false)
  expect(weighInDue('2026-11-23', '2026-11-30')).toBe(true)
  expect(weighInDue(null, '2026-11-30')).toBe(true)
})

test('prochaine pesée : aujourd’hui quand elle est due, sinon une semaine après la dernière', () => {
  expect(nextWeighInLabel('2026-11-23', '2026-11-30')).toBe('aujourd’hui')
  expect(nextWeighInLabel(null, '2026-11-30')).toBe('aujourd’hui')
  expect(nextWeighInLabel('2026-11-24', '2026-11-30')).toBe('demain')
  expect(nextWeighInLabel('2026-11-26', '2026-11-30')).toBe('jeudi 3 décembre')
  expect(nextWeighInLabel('2026-11-30', '2026-11-30')).toBe('lundi 7 décembre')
})

test('la balance envoie le poids quand une pesée d’Apple Santé date de moins de 7 jours', () => {
  expect(scaleSendsWeight('2026-11-24', '2026-11-30')).toBe(true)
  expect(scaleSendsWeight('2026-11-23', '2026-11-30')).toBe(false)
  expect(scaleSendsWeight(null, '2026-11-30')).toBe(false)
})

test('rappel de la semaine : le tour de taille seul quand la balance envoie le poids', () => {
  const today = '2026-11-30'
  // Balance récente, tour de taille vieux de 7 jours : il ne reste que lui.
  expect(
    weeklyMeasureDue({ today, lastWeighIn: today, lastWaist: '2026-11-23', lastScaleDay: today }),
  ).toBe('tour-de-taille')
  // Balance récente, tour de taille de 3 jours : rien à rappeler.
  expect(
    weeklyMeasureDue({ today, lastWeighIn: today, lastWaist: '2026-11-27', lastScaleDay: '2026-11-29' }),
  ).toBeNull()
  // Sans balance, poids récent mais tour de taille vieux : la pesée de la semaine.
  expect(
    weeklyMeasureDue({ today, lastWeighIn: '2026-11-29', lastWaist: '2026-11-20', lastScaleDay: null }),
  ).toBe('pesee')
  expect(weeklyMeasureDue({ today, lastWeighIn: null, lastWaist: null, lastScaleDay: null })).toBe('pesee')
  expect(
    weeklyMeasureDue({ today, lastWeighIn: '2026-11-28', lastWaist: '2026-11-28', lastScaleDay: null }),
  ).toBeNull()
  // Balance muette depuis 7 jours : la pesée revient.
  expect(
    weeklyMeasureDue({ today, lastWeighIn: '2026-11-23', lastWaist: '2026-11-27', lastScaleDay: '2026-11-23' }),
  ).toBe('pesee')
})

test('prochaine mesure : le tour de taille avec la balance, sinon la plus ancienne du poids et du tour de taille', () => {
  const today = '2026-11-30'
  expect(
    nextMeasureLine({ today, lastWeighIn: today, lastWaist: '2026-11-24', lastScaleDay: today }),
  ).toBe('Prochain tour de taille : demain')
  expect(
    nextMeasureLine({ today, lastWeighIn: '2026-11-28', lastWaist: '2026-11-26', lastScaleDay: null }),
  ).toBe('Prochaine pesée : jeudi 3 décembre')
  expect(nextMeasureLine({ today, lastWeighIn: '2026-11-28', lastWaist: null, lastScaleDay: null })).toBe(
    'Prochaine pesée : aujourd’hui',
  )
})

test('carte du bilan', () => {
  const base = { today: '2026-12-07', firstReviewOn: '2026-12-07', established: false, pendingProposals: 0, hasData: true }
  expect(reviewCardOf(base)).toEqual({ kind: 'a-ouvrir' })
  expect(reviewCardOf({ ...base, established: true, pendingProposals: 2 })).toEqual({ kind: 'a-decider', count: 2 })
  expect(reviewCardOf({ ...base, established: true })).toBeNull()
  expect(reviewCardOf({ ...base, today: '2026-12-03' })).toBeNull()
  expect(reviewCardOf({ ...base, hasData: false })).toBeNull()
})

test('les protéines qui manquent pour la cible', () => {
  expect(proteinRemaining(64, 120)).toBe('Encore 56 g pour la cible.')
  expect(proteinRemaining(120, 120)).toBe('Cible atteinte.')
  expect(proteinRemaining(130.5, 120)).toBe('Cible atteinte.')
})

test('la nuit comparée à la moyenne de la semaine', () => {
  expect(sleepComparison(6 + 40 / 60, 7.25)).toBe('35 min de moins que votre moyenne de la semaine (7 h 15).')
  expect(sleepComparison(8.5, 7.25)).toBe('1 h 15 de plus que votre moyenne de la semaine (7 h 15).')
  expect(sleepComparison(7.3, 7.25)).toBe('Dans votre moyenne de la semaine (7 h 15).')
  expect(sleepComparison(null, 7.25)).toBeNull()
  expect(sleepComparison(7, null)).toBeNull()
})

test('la phrase de récupération donne les chiffres', () => {
  expect(recoverySentence(goodRecovery)).toBe('Fréquence au repos 56 bpm et variabilité 44 ms, dans vos habitudes.')
  expect(
    recoverySentence({
      state: 'moins-bonne',
      lastNightH: 5 + 40 / 60,
      restingHr: { recent: 62, usual: 56 },
      hrv: { recent: 44, usual: 46 },
      reasons: ['nuit-courte', 'repos-haut'],
    }),
  ).toBe('Nuit de 5 h 40, fréquence au repos à 62 bpm contre 56 d’habitude.')
  expect(recoverySentence(unknownRecovery)).toBe('Pas assez de données.')
  expect(
    recoverySentence({ ...goodRecovery, restingHr: { recent: 56, usual: null }, hrv: { recent: null, usual: null } }),
  ).toBe('Nuit de 6 h 40. L’habitude du cœur demande deux semaines de mesures.')
})

// L'heure s'écrit comme partout dans l'app, « 8 h 12 », espaces insécables compris (11/12/2026).
test('la ligne de synchronisation de la montre', () => {
  expect(syncLineOf('2026-11-30T07:12:00.000Z', '2026-11-30')).toBe('Montre synchronisée aujourd’hui à 8 h 12')
  expect(syncLineOf('2026-11-29T18:27:00.000Z', '2026-11-30')).toBe('Montre synchronisée hier à 19 h 27')
  expect(syncLineOf('2026-11-25T06:30:00.000Z', '2026-11-30')).toBe('Montre synchronisée le 25 novembre à 7 h 30')
  expect(syncLineOf(null, '2026-11-30')).toBe('Montre pas encore synchronisée')
})

test('ouverture directe en mode séance pendant 2 heures', () => {
  const input = {
    setsLogged: 3,
    complete: false,
    ended: false,
    lastSetAt: '2026-11-30T18:10:00Z',
    now: new Date('2026-11-30T19:30:00Z'),
  }
  expect(shouldOpenSession(input)).toBe(true)
  expect(shouldOpenSession({ ...input, now: new Date('2026-11-30T20:15:00Z') })).toBe(false)
  expect(shouldOpenSession({ ...input, ended: true })).toBe(false)
  expect(shouldOpenSession({ ...input, complete: true })).toBe(false)
  expect(shouldOpenSession({ ...input, setsLogged: 0 })).toBe(false)
})

test('programme vidé après des séances : pas de titre cassé', () => {
  expect(headline({ ...plannedMonday, programDayName: null, exercises: [] })).toEqual({
    title: 'Prochaine séance',
    subtitle: 'Aucune séance au programme.',
  })
})
