// @vitest-environment node
import { expect, test } from 'vitest'
import { describeCoach, type CoachSnapshot } from '../../api/_lib/coachContext'

/** Mercredi 2 décembre 2026 : la semaine a commencé le lundi 30 novembre. */
const snapshot: CoachSnapshot = {
  today: '2026-12-02',
  profile: {
    heightCm: 180,
    proteinTargetG: 120,
    weeklyLossTargetKg: 0.5,
    quickMeals: [
      { label: 'Skyr', grams: 20 },
      { label: 'Shaker', grams: 25 },
    ],
  },
  nutrition: [
    { day: '2026-11-25', proteinG: 110, targetMet: false, deviation: false, entries: [] },
    { day: '2026-11-26', proteinG: 125, targetMet: true, deviation: false, entries: [] },
    { day: '2026-11-28', proteinG: 0, targetMet: false, deviation: true, entries: [] },
    { day: '2026-11-29', proteinG: 95, targetMet: false, deviation: false, entries: [] },
    { day: '2026-11-30', proteinG: 130, targetMet: true, deviation: false, entries: [] },
    { day: '2026-12-01', proteinG: 100, targetMet: false, deviation: false, entries: [] },
    {
      day: '2026-12-02',
      proteinG: 65,
      targetMet: false,
      deviation: false,
      entries: [
        { label: 'Skyr', grams: 20 },
        { label: 'Poulet', grams: 45 },
      ],
    },
  ],
  measurements: [
    { day: '2026-11-30', weightKg: 92.4, waistCm: 101 },
    { day: '2026-11-23', weightKg: 93, waistCm: 102 },
    { day: '2026-11-16', weightKg: 93.4, waistCm: 102.5 },
    { day: '2026-11-09', weightKg: 94.1, waistCm: 103 },
  ],
  sessions: [
    { day: '2026-11-30', name: 'Bas du corps A', status: 'done' },
    { day: '2026-11-27', name: 'Haut du corps B', status: 'partial' },
  ],
  // Lundi 16 novembre : le mercredi 2 décembre tombe en semaine 3 du programme.
  firstSessionDay: '2026-11-16',
  todaySets: [
    { exercise: 'Presse à cuisses', unit: 'reps', sets: [{ loadKg: 40, reps: 10 }, { loadKg: 42.5, reps: 8 }] },
    { exercise: 'Gainage', unit: 'seconds', sets: [{ loadKg: null, reps: 45 }] },
  ],
  program: {
    since: '2026-11-29',
    days: [
      {
        name: 'Bas du corps A',
        exercises: [
          { name: 'Presse à cuisses', sets: 3, repsMin: 8, repsMax: 10, unit: 'reps', tracksLoad: true, lastLoadKg: 40 },
          { name: 'Fentes', sets: 3, repsMin: 10, repsMax: 10, unit: 'reps', tracksLoad: true, lastLoadKg: null },
          { name: 'Gainage', sets: 3, repsMin: 30, repsMax: 45, unit: 'seconds', tracksLoad: false, lastLoadKg: null },
        ],
      },
      ...['Haut du corps A', 'Bas du corps B', 'Haut du corps B'].map((name) => ({
        name,
        exercises: [
          { name: 'Rowing', sets: 3, repsMin: 8, repsMax: 10, unit: 'reps' as const, tracksLoad: true, lastLoadKg: 30 },
        ],
      })),
    ],
  },
  watch: { steps: [8000, 8400, 7900, 8600, 8100, 8200], sleepHours: [7, 6.5, 7.5, 6, 7, 7.2, 7.1], restingHr: [61, 60, 62], hrv: [] },
  lastReview: { weekOf: '2026-11-23', commentary: ['Trois séances sur quatre.', 'Protéines à 112 g de moyenne.'] },
  pendingProposals: [{ kind: 'load', target: 'presse-cuisses', change: { loadKg: 36 } }],
}

const empty: CoachSnapshot = {
  today: '2026-12-02',
  profile: { heightCm: null, proteinTargetG: 120, weeklyLossTargetKg: null, quickMeals: [] },
  nutrition: [],
  measurements: [],
  sessions: [],
  firstSessionDay: null,
  todaySets: [],
  program: null,
  watch: { steps: [], sleepHours: [], restingHr: [], hrv: [] },
  lastReview: null,
  pendingProposals: [],
}

test('la moyenne des protéines ne compte que les jours saisis, ni les jours vides ni un écart sans saisie', () => {
  expect(describeCoach(snapshot)).toContain(
    'Protéines des 7 jours précédents : 5 jours saisis, 112 g en moyenne, cible atteinte 2 jours.',
  )
})

test('chaque jour précédent est détaillé, un jour sans saisie et un écart compris', () => {
  expect(describeCoach(snapshot)).toContain(
    'Détail : mer. 25 nov. 110 g ; jeu. 26 nov. 125 g ; ven. 27 nov. rien ; sam. 28 nov. écart déclaré ; dim. 29 nov. 95 g ; lun. 30 nov. 130 g ; mar. 1 déc. 100 g.',
  )
})

test('le jour en cours est donné à part, avec ses repas', () => {
  expect(describeCoach(snapshot)).toContain('Protéines aujourd’hui : 65 g sur 120 g (Skyr 20 g, Poulet 45 g).')
})

// Heure des repas (11/12/2026) : les repas du jour dans l'ordre de la journée, chacun avec son heure.
function withTodayMeals(proteinG: number, entries: CoachSnapshot['nutrition'][number]['entries']): CoachSnapshot {
  return {
    ...snapshot,
    nutrition: snapshot.nutrition.map((day) => (day.day === snapshot.today ? { ...day, proteinG, entries } : day)),
  }
}

test('les repas du jour vont dans l’ordre de la journée, chacun avec son heure', () => {
  const text = describeCoach(
    withTodayMeals(65, [
      { label: 'Poulet', grams: 45, time: '12:30' },
      { label: 'Skyr', grams: 20, time: '08:15' },
    ]),
  )

  expect(text).toContain('Protéines aujourd’hui : 65 g sur 120 g (Skyr 20 g à 8\u00a0h\u00a015, Poulet 45 g à 12\u00a0h\u00a030).')
})

test('un jour où des repas n’ont pas d’heure le dit, sans en inventer', () => {
  const text = describeCoach(
    withTodayMeals(70, [
      { label: 'Poulet', grams: 25, time: '12:30' },
      { label: 'Omelette', grams: 25 },
      { label: 'Skyr', grams: 20, time: '08:15' },
    ]),
  )

  expect(text).toContain(
    'Protéines aujourd’hui : 70 g sur 120 g (Omelette 25 g sans heure notée, Skyr 20 g à 8\u00a0h\u00a015, Poulet 25 g à 12\u00a0h\u00a030).',
  )
  expect(text).not.toMatch(/undefined/)
})

test('les pesées vont de la plus récente à la plus ancienne, avec l évolution sur la période', () => {
  const text = describeCoach(snapshot)

  expect(text).toContain(
    'Pesées, la plus récente d’abord : lun. 30 nov. 92,4 kg et 101 cm de tour de taille ; lun. 23 nov. 93 kg et 102 cm ; lun. 16 nov. 93,4 kg et 102,5 cm ; lun. 9 nov. 94,1 kg et 103 cm.',
  )
  expect(text).toContain('Évolution : −1,7 kg et −2 cm en 21 jours.')
})

test('les séances de la semaine se comptent depuis lundi, face à l objectif de la semaine du programme', () => {
  const text = describeCoach(snapshot)

  expect(text).toContain('lun. 30 nov. Bas du corps A, faite ; ven. 27 nov. Haut du corps B, commencée.')
  expect(text).toContain('Cette semaine (semaine 3 du programme) : 1 séance faite, pour un objectif de 3.')
})

test('avant la première séance, l objectif est celui de la semaine 1', () => {
  const text = describeCoach({ ...snapshot, sessions: [], firstSessionDay: null })

  expect(text).toContain('Séances de programme : aucune enregistrée.')
  expect(text).toContain('Cette semaine (semaine 1 du programme) : 0 séance faite, pour un objectif de 2.')
})

test('les séries du jour sont données par exercice, en secondes pour un gainage sans charge', () => {
  expect(describeCoach(snapshot)).toContain(
    'Séries d’aujourd’hui : Presse à cuisses 40 kg × 10, 42,5 kg × 8 ; Gainage 45 s.',
  )
  expect(describeCoach(empty)).toContain('Séries d’aujourd’hui : aucune.')
})

test('chaque exercice du programme donne sa dernière charge, ou dit qu aucune n est notée', () => {
  expect(describeCoach(snapshot)).toContain(
    'Bas du corps A : Presse à cuisses 3 × 8-10, dernière charge 40 kg ; Fentes 3 × 10, aucune charge notée ; Gainage 3 × 30-45 s, sans charge.',
  )
})

test('la montre ne fait la moyenne que des jours mesurés, et dit ce qui manque', () => {
  expect(describeCoach(snapshot)).toContain(
    'Montre, 7 jours précédents : 8200 pas par jour en moyenne (6 jours mesurés) ; 6,9 h de sommeil par nuit (7 nuits) ; fréquence cardiaque au repos 61 bpm (3 jours) ; variabilité cardiaque non mesurée.',
  )
})

test('le profil, les repas récurrents, le dernier bilan et les propositions en attente sont donnés', () => {
  const text = describeCoach(snapshot)

  expect(text).toContain('Profil : 180 cm ; cible de protéines 120 g par jour ; perte de poids visée 0,5 kg par semaine.')
  expect(text).toContain('Repas récurrents : Skyr 20 g, Shaker 25 g.')
  expect(text).toContain('Dernier bilan, semaine du lun. 23 nov. : « Trois séances sur quatre. » « Protéines à 112 g de moyenne. »')
  expect(text).toContain('Propositions du bilan en attente de sa décision : charge de presse-cuisses à 36 kg.')
})

test('sans aucune donnée, chaque rubrique le dit, sans chiffre inventé', () => {
  const text = describeCoach(empty)

  expect(text).toContain('Protéines aujourd’hui : rien de saisi, pour une cible de 120 g.')
  expect(text).toContain('Protéines des 7 jours précédents : aucun jour saisi.')
  expect(text).toContain('Pesées : aucune enregistrée.')
  expect(text).toContain('Séances de programme : aucune enregistrée.')
  expect(text).toContain('Montre : aucune donnée sur les 7 jours précédents.')
  expect(text).toContain('Dernier bilan : aucun pour l’instant.')
  expect(text).not.toMatch(/NaN|undefined|null/)
})
