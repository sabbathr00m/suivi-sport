import { expect, test } from 'vitest'
import {
  detectSignals,
  morningTrend,
  TRIGGER_SIGNALS,
  type ExerciseHistory,
  type NutritionRecord,
  type SessionRecord,
  type SignalInput,
} from '../../src/lib/domain/signals'
import { addDays } from '../../src/lib/domain/week'

// Lundi 21 décembre 2026. Les fenêtres se terminent la veille, dimanche 20.
const TODAY = '2026-12-21'

const input = (overrides: Partial<SignalInput> = {}): SignalInput => ({
  today: TODAY,
  programWeekdays: [1, 2, 3, 4],
  proteinTargetG: 120,
  sessions: [],
  exercises: [],
  nutrition: [],
  weighIns: [],
  ...overrides,
})

const kinds = (overrides: Partial<SignalInput>) => detectSignals(input(overrides)).map((s) => s.kind)

const presse = (...entries: [day: string, load: number, validated: boolean][]): ExerciseHistory => ({
  slug: 'presse-cuisses',
  name: 'Presse à cuisses',
  entries: entries.map(([day, load, allRepsCompleted]) => ({ day, load, allRepsCompleted })),
})

const done = (day: string): SessionRecord => ({ day, programDayId: 'jour', status: 'done' })

const eaten = (day: string, proteinG: number): NutritionRecord => ({
  day,
  proteinG,
  targetMet: proteinG >= 120,
  deviationDeclared: false,
})

// --- Stagnation : même charge 3 séances de suite sans valider (règle « dès 1 séance ») ---

test('stagnation détectée après trois séances à charge identique', () => {
  const signals = detectSignals(
    input({
      exercises: [
        presse(['2026-11-30', 40, false], ['2026-12-07', 40, false], ['2026-12-14', 40, false]),
      ],
    }),
  )

  expect(signals).toEqual([
    {
      kind: 'stagnation',
      detail: {
        slug: 'presse-cuisses',
        exercise: 'Presse à cuisses',
        loadKg: 40,
        sessions: 3,
        since: '2026-11-30',
      },
    },
  ])
})

test('pas de stagnation si la charge a augmenté sur l une des trois', () => {
  expect(
    kinds({
      exercises: [
        presse(['2026-11-30', 40, false], ['2026-12-07', 42.5, false], ['2026-12-14', 42.5, false]),
      ],
    }),
  ).toEqual([])
})

test('pas de stagnation avec moins de trois séances', () => {
  expect(kinds({ exercises: [presse(['2026-12-07', 40, false], ['2026-12-14', 40, false])] })).toEqual(
    [],
  )
})

test('pas de stagnation quand la dernière séance est validée : la charge va monter', () => {
  expect(
    kinds({
      exercises: [
        presse(['2026-11-30', 40, false], ['2026-12-07', 40, false], ['2026-12-14', 40, true]),
      ],
    }),
  ).toEqual([])
})

test('une stagnation ancienne n est plus signalée', () => {
  expect(
    kinds({
      exercises: [
        presse(['2026-11-16', 40, false], ['2026-11-23', 40, false], ['2026-11-30', 40, false]),
      ],
    }),
  ).toEqual([])
})

// Double progression (lot 2, 17/12/2026) : rester à la même charge en gagnant des répétitions
// n'est pas une stagnation.
const goblet = (...entries: [day: string, totalReps: number | undefined][]): ExerciseHistory => ({
  slug: 'squat-goblet',
  name: 'Goblet squat',
  entries: entries.map(([day, totalReps]) => ({
    day,
    load: 12,
    allRepsCompleted: false,
    ...(totalReps === undefined ? {} : { totalReps }),
  })),
})

test('trois séances à la même charge en gagnant des répétitions : pas de stagnation', () => {
  expect(
    kinds({ exercises: [goblet(['2026-11-30', 30], ['2026-12-07', 31], ['2026-12-14', 33])] }),
  ).toEqual([])
})

test('trois séances à la même charge sans gagner de répétitions : stagnation', () => {
  expect(
    detectSignals(input({ exercises: [goblet(['2026-11-30', 30], ['2026-12-07', 30], ['2026-12-14', 29])] })),
  ).toEqual([
    {
      kind: 'stagnation',
      detail: { slug: 'squat-goblet', exercise: 'Goblet squat', loadKg: 12, sessions: 3, since: '2026-11-30' },
    },
  ])
})

test('la dernière séance au même total que la première de la série : stagnation', () => {
  expect(
    kinds({ exercises: [goblet(['2026-11-30', 30], ['2026-12-07', 34], ['2026-12-14', 30])] }),
  ).toEqual(['stagnation'])
})

test('un gain ancien ne couvre pas un plateau : les trois dernières séances comptent', () => {
  expect(
    detectSignals(
      input({
        exercises: [
          goblet(['2026-11-16', 30], ['2026-11-23', 34], ['2026-11-30', 34], ['2026-12-07', 34], ['2026-12-14', 34]),
        ],
      }),
    ),
  ).toEqual([
    {
      kind: 'stagnation',
      detail: { slug: 'squat-goblet', exercise: 'Goblet squat', loadKg: 12, sessions: 5, since: '2026-11-16' },
    },
  ])
})

test('un gain sur les trois dernières séances d une longue série : pas de stagnation', () => {
  expect(
    kinds({ exercises: [goblet(['2026-11-23', 30], ['2026-11-30', 30], ['2026-12-07', 30], ['2026-12-14', 31])] }),
  ).toEqual([])
})

test('une séance de la série sans total de répétitions : la règle d avant s applique', () => {
  expect(
    kinds({ exercises: [goblet(['2026-11-30', 30], ['2026-12-07', undefined], ['2026-12-14', 33])] }),
  ).toEqual(['stagnation'])
})

test('la séance du jour n entre pas dans le calcul', () => {
  expect(
    kinds({
      exercises: [
        presse(['2026-12-07', 40, false], ['2026-12-14', 40, false], ['2026-12-21', 40, false]),
      ],
    }),
  ).toEqual([])
})

// --- Déficit protéines : cible manquée au moins 3 jours sur les 7 derniers ---

const week = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']

test('déficit protéines détecté à trois jours manqués sur sept', () => {
  const grams = [125, 90, 90, 90, 125, 125, 125]

  const signals = detectSignals(input({ nutrition: week.map((day, i) => eaten(day, grams[i])) }))

  expect(signals).toEqual([
    {
      kind: 'protein_deficit',
      detail: { missedDays: 3, loggedDays: 7, windowDays: 7, averageProteinG: 110, targetG: 120 },
    },
  ])
})

test('pas de déficit à deux jours manqués', () => {
  const grams = [125, 90, 90, 125, 125, 125, 125]

  expect(kinds({ nutrition: week.map((day, i) => eaten(day, grams[i])) })).toEqual([])
})

test('un écart déclaré sans rien de saisi ne compte pas comme un jour manqué', () => {
  const nutrition = [
    eaten('2026-12-15', 90),
    eaten('2026-12-16', 90),
    { day: '2026-12-17', proteinG: 0, targetMet: false, deviationDeclared: true },
  ]

  expect(kinds({ nutrition })).toEqual([])
})

test('un jour manqué hors des sept derniers jours est ignoré', () => {
  const nutrition = [eaten('2026-12-13', 90), eaten('2026-12-15', 90), eaten('2026-12-16', 90)]

  expect(kinds({ nutrition })).toEqual([])
})

// --- Assiduité : séances réalisées / attendues sur les deux dernières semaines complètes ---

// Programme commencé le 5 octobre : la montée en charge est finie depuis longtemps.
const longAgo = done('2026-10-05')

test('assiduité faible détectée sous le seuil sur quatorze jours', () => {
  // Du 7 au 20 décembre, 8 séances prévues (lundi à jeudi) ; 5 faites.
  const sessions = [longAgo, ...['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-14', '2026-12-16'].map(done)]

  expect(detectSignals(input({ sessions }))).toEqual([
    { kind: 'low_adherence', detail: { done: 5, planned: 8, rate: 0.625, windowDays: 14 } },
  ])
})

test('pas d assiduité faible à six séances sur huit', () => {
  const sessions = [
    longAgo,
    ...['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-14', '2026-12-16', '2026-12-17'].map(done),
  ]

  expect(kinds({ sessions })).toEqual([])
})

test('la montée en charge du programme réduit les séances prévues', () => {
  // Début le 30 novembre : objectif de 2 séances en semaine 2, de 3 en semaine 3.
  // Attendues du 7 au 20 décembre : 2 + 3 = 5. Faites : 4, soit 80 %.
  const sessions = ['2026-11-30', '2026-12-07', '2026-12-09', '2026-12-14', '2026-12-16'].map(done)

  expect(kinds({ sessions })).toEqual([])
})

test('une séance déclarée manquée ou hors programme ne compte pas comme réalisée', () => {
  const sessions: SessionRecord[] = [
    longAgo,
    ...['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-14', '2026-12-16'].map(done),
    { day: '2026-12-17', programDayId: 'jour', status: 'skipped' },
    { day: '2026-12-19', programDayId: null, status: 'done' },
  ]

  expect(detectSignals(input({ sessions }))).toEqual([
    { kind: 'low_adherence', detail: { done: 5, planned: 8, rate: 0.625, windowDays: 14 } },
  ])
})

test('avant quatorze jours de programme, l assiduité n est pas encore mesurée', () => {
  expect(kinds({ sessions: [done('2026-12-14')] })).toEqual([])
})

// --- Tendance pondérale : pente des pesées hebdomadaires sur 3 semaines ---

const weighIns = (...values: number[]) =>
  ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21']
    .slice(-values.length)
    .map((day, i) => ({ day, value: values[i] }))

test('plateau pondéral détecté sur trois semaines de pente plate', () => {
  const signals = detectSignals(input({ weighIns: weighIns(90, 90.1, 89.9, 90) }))

  expect(signals).toEqual([
    {
      kind: 'weight_plateau',
      detail: {
        slopeKgPerWeek: expect.closeTo(-0.02, 6),
        weighIns: 4,
        from: '2026-11-30',
        to: '2026-12-21',
      },
    },
  ])
})

test('pas de plateau quand le poids baisse', () => {
  expect(kinds({ weighIns: weighIns(90, 89.6, 89.2, 88.8) })).toEqual([])
})

test('une prise de poids sur trois semaines est signalée avec sa pente', () => {
  const [signal] = detectSignals(input({ weighIns: weighIns(90, 90.3, 90.6, 90.9) }))

  expect(signal).toEqual({
    kind: 'weight_plateau',
    detail: expect.objectContaining({ slopeKgPerWeek: expect.closeTo(0.3, 6) }),
  })
})

test('pas de plateau avec moins de quatre pesées sur trois semaines', () => {
  expect(kinds({ weighIns: weighIns(90, 90, 90) })).toEqual([])
})

test('pas de plateau si la dernière pesée est trop ancienne', () => {
  const old = ['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07'].map((day) => ({ day, value: 90 }))

  expect(kinds({ weighIns: old })).toEqual([])
})

// Une pesée du matin par jour (11/12/2026) : même règle, sur la moyenne glissante de 7 jours.
const daily = (count: number, valueOf: (i: number) => number) =>
  Array.from({ length: count }, (_, i) => ({ day: addDays('2026-11-21', i), value: valueOf(i) }))

test('une pesée du matin par jour, stable sur trois semaines : plateau, sur une vingtaine de points', () => {
  // Du 21 novembre au 20 décembre, 90 kg à 0,3 kg près d'un jour à l'autre.
  const signals = detectSignals(input({ weighIns: daily(30, (i) => (i % 2 === 0 ? 90.3 : 89.7)) }))

  expect(signals).toEqual([
    {
      kind: 'weight_plateau',
      detail: { slopeKgPerWeek: expect.any(Number), weighIns: 25, from: '2026-11-26', to: '2026-12-20' },
    },
  ])
})

test('une pesée du matin par jour, en baisse de 0,5 kg par semaine : pas de plateau', () => {
  const losing = daily(30, (i) => 92 - (i * 0.5) / 7 + (i % 2 === 0 ? 0.3 : -0.3))

  expect(kinds({ weighIns: losing })).toEqual([])
})

// --- Ensemble ---

test('aucun signal sur un historique vide', () => {
  expect(detectSignals(input())).toEqual([])
})

// --- Signaux santé de la période du bilan ---

test('detectSignals ajoute les signaux santé de la période du bilan', () => {
  const daily = [0, 1, 2, 3, 4].map((i) => ({
    day: `2026-12-${14 + i}`,
    metric: 'steps' as const,
    value: 5000,
  }))

  expect(detectSignals(input({ health: { daily, nights: [], workouts: [], lastSyncAt: null } }))).toContainEqual({
    kind: 'low_steps',
    detail: { averagePerDay: 5000, daysMeasured: 5, target: 8000 },
  })
})

test('l assiduité porte sur les deux dernières semaines complètes, pas sur la semaine en cours', () => {
  // Jeudi 24 décembre : les semaines du 7 et du 14 comptent (8 attendues, 5 faites) ; les trois
  // séances de la semaine en cours n'y entrent pas.
  const sessions = [
    longAgo,
    ...['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-14', '2026-12-16'].map(done),
    ...['2026-12-21', '2026-12-22', '2026-12-23'].map(done),
  ]

  expect(detectSignals(input({ today: '2026-12-24', sessions }))).toEqual([
    { kind: 'low_adherence', detail: { done: 5, planned: 8, rate: 0.625, windowDays: 14 } },
  ])
})

test('des séances faites n importe quel jour comptent pour l assiduité', () => {
  // Quatre séances par semaine, du mercredi au samedi : aucune n'est un « jour prévu » d'avant.
  const sessions = [
    longAgo,
    ...['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'].map(done),
  ]

  expect(kinds({ sessions })).toEqual([])
})

test('les protéines du bilan portent sur la dernière semaine complète, pas la semaine en cours', () => {
  // Jeudi 24 décembre : la semaine du 14 au 20 est à la cible ; les trois jours ratés de la semaine
  // en cours sont pour le bilan suivant.
  const lastWeek = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']
  const nutrition = [...lastWeek.map((day) => eaten(day, 125)), ...['2026-12-21', '2026-12-22', '2026-12-23'].map((day) => eaten(day, 90))]

  expect(kinds({ today: '2026-12-24', nutrition })).toEqual([])
})

// Relecture du 11/12/2026 : la tendance affichée a la garde du plateau, au moins 4 matins sur au
// moins 18 jours ; avec une pesée par jour, deux matins de suite ne font pas « +4,2 kg par semaine ».
test('morningTrend : pas de tendance sur deux matins de suite après un trou', () => {
  expect(
    morningTrend([
      { day: '2026-10-01', value: 84 },
      { day: '2026-12-19', value: 82 },
      { day: '2026-12-20', value: 82.6 },
    ]),
  ).toBeNull()
})

test('morningTrend : quatre pesées hebdomadaires sur trois semaines, ou 18 jours de matins', () => {
  const weekly = [0, 7, 14, 21].map((offset, index) => ({ day: addDays('2026-11-30', offset), value: 90 - index * 0.5 }))
  expect(morningTrend(weekly)).toBeCloseTo(-0.5, 10)

  const daily = (days: number) =>
    Array.from({ length: days }, (_, index) => ({ day: addDays('2026-12-01', index), value: 90 - index * 0.1 }))
  expect(morningTrend(daily(18))).toBeNull()
  expect(morningTrend(daily(19))).toBeLessThan(0)
})


// --- Haltère au maximum (relecture du 17/12/2026) : la charge ne monte plus, le volume prend le relais ---

const atNine = (
  ...entries: [day: string, load: number, validated: boolean, totalReps?: number][]
): ExerciseHistory => ({
  slug: 'squat-goblet',
  name: 'Goblet squat',
  maxLoadKg: 9,
  entries: entries.map(([day, load, allRepsCompleted, totalReps]) => ({
    day,
    load,
    allRepsCompleted,
    ...(totalReps === undefined ? {} : { totalReps }),
  })),
})

test('deux séances validées à la charge la plus lourde de l’haltère, la dernière comprise : signal', () => {
  const signals = detectSignals(
    input({ exercises: [atNine(['2026-12-03', 9, true, 60], ['2026-12-10', 9, false, 48], ['2026-12-17', 9, true, 62])] }),
  )

  expect(signals).toEqual([
    {
      kind: 'dumbbell_max',
      detail: { slug: 'squat-goblet', exercise: 'Goblet squat', loadKg: 9, validatedSessions: 2, totalReps: 62 },
    },
  ])
})

test('haltère au maximum : une seule séance validée, ou la dernière manquée, ou sous le maximum : rien', () => {
  expect(kinds({ exercises: [atNine(['2026-12-10', 9, false], ['2026-12-17', 9, true])] })).toEqual([])
  expect(kinds({ exercises: [atNine(['2026-12-03', 9, true], ['2026-12-10', 9, true], ['2026-12-17', 9, false])] })).toEqual([])
  expect(kinds({ exercises: [atNine(['2026-12-10', 7, true], ['2026-12-17', 7, true])] })).toEqual([])
  // Charges de l’haltère inconnues, ou autre matériel : pas de maximum.
  const unknown = { ...atNine(['2026-12-10', 9, true], ['2026-12-17', 9, true]), maxLoadKg: undefined }
  expect(kinds({ exercises: [unknown] })).toEqual([])
})

test('haltère au maximum : une dernière séance de plus de deux semaines n’est plus signalée', () => {
  expect(kinds({ exercises: [atNine(['2026-11-26', 9, true], ['2026-12-03', 9, true])] })).toEqual([])
})

test('le signal « haltère au maximum » déclenche les propositions du bilan', () => {
  expect(TRIGGER_SIGNALS).toContain('dumbbell_max')
})

test('une stagnation au maximum de l’haltère, déjà validé, le dit au bilan', () => {
  const signals = detectSignals(
    input({
      exercises: [
        atNine(
          ['2026-11-26', 9, true, 60],
          ['2026-12-03', 9, false, 45],
          ['2026-12-10', 9, false, 47],
          ['2026-12-17', 9, false, 45],
        ),
      ],
    }),
  )

  expect(signals).toEqual([
    {
      kind: 'stagnation',
      detail: {
        slug: 'squat-goblet',
        exercise: 'Goblet squat',
        loadKg: 9,
        sessions: 3,
        since: '2026-12-03',
        atDumbbellMax: true,
      },
    },
  ])
})

test('une stagnation au maximum jamais validé reste une stagnation ordinaire', () => {
  const signals = detectSignals(
    input({ exercises: [atNine(['2026-12-03', 9, false, 45], ['2026-12-10', 9, false, 44], ['2026-12-17', 9, false, 45])] }),
  )

  expect(signals).toMatchObject([{ kind: 'stagnation', detail: { loadKg: 9, sessions: 3 } }])
  expect(signals[0].kind === 'stagnation' && signals[0].detail.atDumbbellMax).toBeFalsy()
})

// Une hausse de volume relève la cible d’aujourd’hui : une séance validée sous sa propre version le
// reste (validatedThen), dans la série comme pour la mention « au maximum » (relecture du 17/12/2026).
const raisedAtNine = (
  ...entries: [day: string, validatedThen: boolean, totalReps: number][]
): ExerciseHistory => ({
  slug: 'squat-goblet',
  name: 'Goblet squat',
  maxLoadKg: 9,
  entries: entries.map(([day, validatedThen, totalReps]) => ({
    day,
    load: 9,
    allRepsCompleted: false,
    validatedThen,
    totalReps,
  })),
})

test('après une hausse de volume, les séances validées sous l’ancienne cible ne font pas une stagnation', () => {
  // Validées à 3 × 20, puis la cible passe à 3 × 25 : deux séances depuis, sans la valider.
  expect(
    kinds({ exercises: [raisedAtNine(['2026-11-30', true, 60], ['2026-12-07', true, 60], ['2026-12-14', false, 60], ['2026-12-17', false, 59])] }),
  ).toEqual([])
})

test('après une hausse de volume, une stagnation au maximum garde sa mention', () => {
  const signals = detectSignals(
    input({
      exercises: [
        raisedAtNine(
          ['2026-11-23', true, 60],
          ['2026-11-30', true, 60],
          ['2026-12-07', false, 60],
          ['2026-12-14', false, 58],
          ['2026-12-17', false, 60],
        ),
      ],
    }),
  )

  expect(signals).toEqual([
    {
      kind: 'stagnation',
      detail: {
        slug: 'squat-goblet',
        exercise: 'Goblet squat',
        loadKg: 9,
        sessions: 3,
        since: '2026-12-07',
        atDumbbellMax: true,
      },
    },
  ])
})

test('le maximum validé avant les six semaines du bilan garde la mention « au maximum »', () => {
  // La séance validée est sortie de la fenêtre ; l’historique plus long le dit (maxValidated).
  const plateau = { ...atNine(['2026-12-03', 9, false, 48], ['2026-12-10', 9, false, 47], ['2026-12-17', 9, false, 48]), maxValidated: true }

  expect(detectSignals(input({ exercises: [plateau] }))).toMatchObject([
    { kind: 'stagnation', detail: { loadKg: 9, sessions: 3, atDumbbellMax: true } },
  ])
})
