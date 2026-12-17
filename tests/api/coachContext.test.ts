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
  morningWeights: [
    { day: '2026-11-30', kg: 92.4 },
    { day: '2026-11-23', kg: 93 },
    { day: '2026-11-16', kg: 93.4 },
    { day: '2026-11-09', kg: 94.1 },
  ],
  eveningWeights: [],
  waists: [
    { day: '2026-11-30', cm: 101 },
    { day: '2026-11-23', cm: 102 },
    { day: '2026-11-16', cm: 102.5 },
    { day: '2026-11-09', cm: 103 },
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
  watch: {
    steps: [8000, 8400, 7900, 8600, 8100, 8200],
    sleepHours: [7, 6.5, 7.5, 6, 7, 7.2, 7.1],
    restingHr: [61, 60, 62],
    hrv: [],
    // La journée en cours, partielle : son dernier envoi est arrivé à 14 h 05 (« Mesures du jour »).
    today: {
      at: '2026-12-02T13:05:00.000Z',
      values: { steps: 4210, distance_km: 3.14, exercise_min: 12, stand_hours: 6, flights: 3, resting_hr: 57, hrv: 45 },
    },
    lastSyncAt: '2026-12-02T13:40:00.000Z',
  },
  lastReview: { weekOf: '2026-11-23', commentary: ['Trois séances sur quatre.', 'Protéines à 112 g de moyenne.'] },
  pendingProposals: [{ kind: 'load', target: 'presse-cuisses', change: { loadKg: 36 } }],
  equipment: { available: ['Haltère', 'Poids du corps'], dumbbellLoads: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20] },
}

const empty: CoachSnapshot = {
  today: '2026-12-02',
  profile: { heightCm: null, proteinTargetG: 120, weeklyLossTargetKg: null, quickMeals: [] },
  nutrition: [],
  morningWeights: [],
  eveningWeights: [],
  waists: [],
  sessions: [],
  firstSessionDay: null,
  todaySets: [],
  program: null,
  watch: { steps: [], sleepHours: [], restingHr: [], hrv: [], today: null, lastSyncAt: null },
  lastReview: null,
  pendingProposals: [],
  equipment: { available: null, dumbbellLoads: [] },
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

// Deux pesées par jour (11/12/2026) : le poids du matin fait foi, sa tendance se lit sur la moyenne
// glissante de 7 jours ; deux pesées brutes ne font pas une évolution, le poids varie d'un jour à l'autre.
test('le poids du matin et le tour de taille vont du plus récent au plus ancien, avec la tendance lissée', () => {
  const text = describeCoach(snapshot)

  expect(text).toContain(
    '- Poids du matin (la première pesée de la balance avant midi, ou la dernière saisie à la main de la matinée), le plus récent d’abord : lun. 30 nov. 92,4 kg ; lun. 23 nov. 93 kg ; lun. 16 nov. 93,4 kg ; lun. 9 nov. 94,1 kg.',
  )
  expect(text).toContain('- Tendance du poids du matin : −0,5 kg par semaine sur 3 semaines (moyenne glissante sur 7 jours).')
  expect(text).not.toContain('Évolution du poids')
  expect(text).not.toContain('Poids du soir')
  expect(text).toContain(
    '- Tour de taille, le plus récent d’abord : lun. 30 nov. 101 cm ; lun. 23 nov. 102 cm ; lun. 16 nov. 102,5 cm ; lun. 9 nov. 103 cm.',
  )
  expect(text).toContain('- Évolution du tour de taille : −2 cm en 21 jours.')
})

test('le poids du soir est donné pour information, et n’entre jamais dans la tendance', () => {
  const text = describeCoach({
    ...snapshot,
    eveningWeights: [
      { day: '2026-12-01', kg: 95.5 },
      { day: '2026-11-30', kg: 93.2 },
    ],
  })

  expect(text).toContain(
    '- Poids du soir, pour information (il varie avec les repas et la journée) : mar. 1 déc. 95,5 kg ; lun. 30 nov. 93,2 kg.',
  )
  expect(text).toContain('- Tendance du poids du matin : −0,5 kg par semaine sur 3 semaines')
})

/** Quarante matins, du ven. 23 octobre au mar. 1er décembre : 100 g de moins chaque jour. */
const mornings = Array.from({ length: 40 }, (_, index) => ({
  day: new Date(Date.UTC(2026, 11, 1 - index)).toISOString().slice(0, 10),
  kg: Math.round((92.1 + index / 10) * 10) / 10,
}))

test('quatorze matins sont listés au plus, et la tendance lit toute la fenêtre', () => {
  const text = describeCoach({ ...snapshot, morningWeights: mornings })
  const line = text.split('\n').find((candidate) => candidate.startsWith('- Poids du matin (')) ?? ''

  expect(line.split(' ; ')).toHaveLength(14)
  expect(line).toContain('le plus récent d’abord : mar. 1 déc. 92,1 kg ; lun. 30 nov. 92,2 kg ;')
  expect(line).toMatch(/ ; mer\. 18 nov\. 93,4 kg\.$/)
  // Sur les seuls matins listés, la moyenne glissante, incomplète au début, donnerait −0,5.
  expect(text).toContain('- Tendance du poids du matin : −0,7 kg par semaine sur 3 semaines (moyenne glissante sur 7 jours).')
})

test('une seule pesée du matin ne fait pas une tendance', () => {
  const text = describeCoach({ ...snapshot, morningWeights: [{ day: '2026-11-30', kg: 92.4 }] })

  expect(text).toContain('le plus récent d’abord : lun. 30 nov. 92,4 kg.')
  expect(text).not.toContain('Tendance du poids')
})

test('deux matins de suite après un trou ne font pas une tendance (relecture du 11/12/2026)', () => {
  const text = describeCoach({
    ...snapshot,
    morningWeights: [
      { day: '2026-11-30', kg: 92.6 },
      { day: '2026-11-29', kg: 92 },
      { day: '2026-10-20', kg: 94 },
    ],
  })

  expect(text).not.toContain('Tendance du poids')
})

test('sans pesée du matin, les soirs sont donnés seuls, sans tendance', () => {
  const text = describeCoach({ ...snapshot, morningWeights: [], eveningWeights: [{ day: '2026-12-01', kg: 93.5 }] })

  expect(text).toContain('- Poids du matin : aucun sur la période.')
  expect(text).toContain('- Poids du soir, pour information (il varie avec les repas et la journée) : mar. 1 déc. 93,5 kg.')
  expect(text).not.toContain('Tendance du poids')
  expect(text).not.toContain('Pesées : aucune')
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

// « Mesures du jour » envoie la journée en cours toutes les heures (11/12/2026) : le coach la reçoit à
// part, partielle et datée, pour ne jamais la prendre pour une journée finie.
test('la journée en cours suit les 7 jours précédents, partielle et datée de son dernier envoi', () => {
  const lines = describeCoach(snapshot).split('\n')
  const week = lines.findIndex((line) => line.startsWith('- Montre, 7 jours précédents'))

  expect(lines[week + 1]).toBe(
    '- Montre, aujourd’hui (journée en cours, chiffres partiels reçus à 14 h 05) : 4210 pas, distance 3,1 km, 12 min d’exercice, 6 heures debout, 3 étages montés, fréquence cardiaque au repos 57 bpm (provisoire), variabilité cardiaque 45 ms (provisoire).',
  )
})

test('la journée en cours : au singulier jusqu’à 1, et une mesure pas encore reçue est omise', () => {
  const text = describeCoach({
    ...snapshot,
    watch: { ...snapshot.watch, today: { at: '2026-12-02T13:05:00.000Z', values: { steps: 0, stand_hours: 1, flights: 1 } } },
  })

  expect(text).toContain('chiffres partiels reçus à 14 h 05) : 0 pas, 1 heure debout, 1 étage monté.')
})

test('rien reçu de la journée en cours : le coach sait de quand date le dernier envoi', () => {
  const describe = (lastSyncAt: string) => describeCoach({ ...snapshot, watch: { ...snapshot.watch, today: null, lastSyncAt } })
  const head = '- Montre, aujourd’hui : rien reçu de la journée en cours pour l’instant ; dernier envoi reçu'

  expect(describe('2026-12-01T21:10:00.000Z')).toContain(`${head} hier à 22 h 10.`)
  expect(describe('2026-11-28T15:24:00.000Z')).toContain(`${head} le sam. 28 nov. à 16 h 24.`)
  expect(describe('2026-12-02T06:30:00.000Z')).toContain(`${head} aujourd’hui à 7 h 30.`)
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
  expect(text).toContain('Pesées : aucune sur les 6 dernières semaines.')
  expect(text).toContain('Tour de taille : aucun sur les 6 dernières semaines.')
  expect(text).toContain('Séances de programme : aucune enregistrée.')
  expect(text).toContain('Montre : aucune donnée sur les 7 jours précédents.')
  expect(text).toContain('Montre, aujourd’hui : rien reçu, aucun envoi de la montre pour l’instant.')
  expect(text).toContain('Dernier bilan : aucun pour l’instant.')
  expect(text).not.toMatch(/NaN|undefined|null/)
})

// Programme maison (lot 2, 17/12/2026) : le coach sait avec quel matériel Brayan s'entraîne.
test('le matériel de Brayan et les charges de son haltère sont donnés', () => {
  expect(describeCoach(snapshot)).toContain(
    '- Matériel : Haltère, Poids du corps ; charges de l’haltère : 2 à 20 kg (2, 4, 6, 8, 10, 12, 14, 16, 18, 20).',
  )
})

test('sans liste de matériel, aucune ligne « Matériel »', () => {
  const text = describeCoach(empty)

  expect(text).not.toContain('Matériel')
  expect(text).not.toContain('haltère')
})

test('le matériel sans charges connues, ou les charges seules, sont dits tels quels', () => {
  expect(
    describeCoach({ ...snapshot, equipment: { available: ['Haltère', 'Poids du corps'], dumbbellLoads: [] } }),
  ).toContain('- Matériel : Haltère, Poids du corps.')
  const loadsOnly = describeCoach({ ...snapshot, equipment: { available: null, dumbbellLoads: [2.5, 5, 7.5] } })
  // Avec des décimales, la virgule ne sépare plus les charges.
  expect(loadsOnly).toContain('- Charges de l’haltère : 2,5 à 7,5 kg (2,5 ; 5 ; 7,5).')
  expect(loadsOnly).not.toContain('Matériel')
})

test('la consigne d’une ligne du programme (tempo, côté) est donnée au coach', () => {
  const program = snapshot.program!
  const withNote: CoachSnapshot = {
    ...snapshot,
    program: {
      ...program,
      days: [
        {
          name: 'Bas du corps A',
          exercises: [
            {
              name: 'Goblet squat',
              sets: 3,
              repsMin: 12,
              repsMax: 20,
              unit: 'reps',
              tracksLoad: true,
              lastLoadKg: 9,
              note: 'Lentes, descente en 3 s',
            },
          ],
        },
      ],
    },
  }

  expect(describeCoach(withNote)).toContain(
    'Bas du corps A : Goblet squat 3 × 12-20 (Lentes, descente en 3 s), dernière charge 9 kg.',
  )
})
