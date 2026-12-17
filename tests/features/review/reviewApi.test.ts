// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest'

// Le vrai client Supabase, branché sur un faux serveur : seul le réseau est simulé.
vi.mock('../../../src/lib/supabase', async () => ({
  supabase: (await import('../fakePostgrest')).backend.client,
}))

import { fetchReviewData } from '../../../src/features/review/reviewApi'
import { backend } from '../fakePostgrest'

// Bilan du lundi 21 décembre 2026 : six semaines lues, depuis le lundi 9 novembre.
const TODAY = '2026-12-21'
const day = (week: number, weekday: number) =>
  new Date(Date.UTC(2026, 10, 9 + 7 * week + weekday)).toISOString().slice(0, 10)

// Un gros programme : quatre jours de dix exercices, cinq séries chacun.
const program = [0, 1, 2, 3].map((weekday) => ({
  weekday: weekday + 1,
  program_versions: { is_active: true },
  program_exercises: Array.from({ length: 10 }, (_, index) => ({
    target_sets: 5,
    target_reps_max: 10,
    exercises: { id: `jour${weekday + 1}-ex${index}`, slug: `jour${weekday + 1}-ex${index}`, name: `Exercice ${index}`, tracks_load: true },
  })),
}))

// 6 semaines × 4 séances × 10 exercices × 5 séries = 1200 séries, dans l'ordre chronologique.
const sixWeeksOfSets = Array.from({ length: 6 }, (_, week) =>
  program.flatMap(({ weekday, program_exercises }) =>
    program_exercises.flatMap(({ exercises }, index) =>
      [1, 2, 3, 4, 5].map((set) => ({
        exercise_id: exercises.id,
        load_kg: 30 + week,
        reps: 10,
        performed_at: `${day(week, weekday - 1)}T17:${String(index * 5 + set).padStart(2, '0')}:00+00:00`,
        sessions: { session_date: day(week, weekday - 1) },
      })),
    ),
  ),
).flat()

beforeEach(() => {
  Object.assign(backend.tables, {
    profile: [{ protein_target_g: 120 }],
    program_days: program,
    sessions: [],
    session_sets: sixWeeksOfSets,
    nutrition_days: [],
    measurements: [],
    weigh_ins: [],
    tape_measurements: [],
    exercises: program.flatMap((row) => row.program_exercises.map(({ exercises }) => exercises)),
  })
  backend.requests.length = 0
})

test('au-delà de 1000 séries sur six semaines, le bilan voit les séances les plus récentes', async () => {
  const { data } = await fetchReviewData(TODAY)

  const mondayExercise = data.exercises.find((exercise) => exercise.slug === 'jour1-ex0')
  expect(mondayExercise?.entries.at(-1)).toMatchObject({ day: '2026-12-14', load: 35 })
})

test('un exercice présent deux jours n’entre qu’une fois dans le bilan (rowing du programme maison)', async () => {
  const rowing = { id: 'rowing', slug: 'rowing-un-bras', name: 'Rowing un bras', tracks_load: true }
  const line = { target_sets: 4, target_reps_max: 12, exercises: rowing }
  backend.tables.program_days = [
    { weekday: 2, program_versions: { is_active: true }, program_exercises: [line] },
    { weekday: 4, program_versions: { is_active: true }, program_exercises: [line] },
  ]

  const { data } = await fetchReviewData(TODAY)

  expect(data.exercises.map((exercise) => exercise.slug)).toEqual(['rowing-un-bras'])
})

test('un exercice à l’haltère unique porte la charge la plus lourde de l’haltère ; les autres, non', async () => {
  const goblet = { id: 'goblet', slug: 'squat-goblet', name: 'Goblet squat', tracks_load: true, equipment: 'Haltère' }
  const presse = { id: 'presse', slug: 'presse-cuisses', name: 'Presse à cuisses', tracks_load: true, equipment: 'Machine' }
  backend.tables.profile = [{ protein_target_g: 120, dumbbell_loads: ['1.00', '3.00', '5.00', '7.00', '9.00'] }]
  backend.tables.program_days = [
    {
      weekday: 1,
      program_versions: { is_active: true },
      program_exercises: [
        { target_sets: 3, target_reps_max: 20, exercises: goblet },
        { target_sets: 3, target_reps_max: 10, exercises: presse },
      ],
    },
  ]

  const { data } = await fetchReviewData(TODAY)

  expect(data.exercises.find((exercise) => exercise.slug === 'squat-goblet')?.maxLoadKg).toBe(9)
  expect(data.exercises.find((exercise) => exercise.slug === 'presse-cuisses')).not.toHaveProperty('maxLoadKg')

  // Charges de l’haltère inconnues : pas de maximum.
  backend.tables.profile = [{ protein_target_g: 120, dumbbell_loads: [] }]
  const { data: unknown } = await fetchReviewData(TODAY)
  expect(unknown.exercises.find((exercise) => exercise.slug === 'squat-goblet')).not.toHaveProperty('maxLoadKg')
})

test('le bilan juge chaque séance face à la cible de sa version, et lit plus loin les séances au maximum', async () => {
  const goblet = { id: 'goblet', slug: 'squat-goblet', name: 'Goblet squat', tracks_load: true, equipment: 'Haltère' }
  backend.tables.profile = [{ protein_target_g: 120, dumbbell_loads: [1, 3, 5, 7, 9] }]
  // Aujourd’hui 3 × 25 ; la séance du 14 décembre était sous la version d’avant, à 3 × 20.
  backend.tables.program_days = [
    { weekday: 1, program_versions: { is_active: true }, program_exercises: [{ target_sets: 3, target_reps_max: 25, exercises: goblet }] },
  ]
  backend.tables.session_sets = [1, 2, 3].map((set) => ({
    exercise_id: 'goblet',
    load_kg: 9,
    reps: 20,
    performed_at: `2026-12-14T17:0${set}:00+00:00`,
    sessions: { session_date: '2026-12-14', program_day_id: 'jour-v2' },
  }))
  backend.tables.program_exercises = [
    { program_day_id: 'jour-v2', exercise_id: 'goblet', target_sets: 3, target_reps_max: 20 },
  ]

  try {
    const { data } = await fetchReviewData(TODAY)

    const exercise = data.exercises.find((candidate) => candidate.slug === 'squat-goblet')
    expect(exercise?.entries).toMatchObject([{ day: '2026-12-14', load: 9, allRepsCompleted: false, validatedThen: true }])
    expect(exercise?.maxValidated).toBe(true)
    // Les séances au maximum se lisent sans la borne des six semaines, à la charge la plus lourde.
    const atMax = backend.requests.find(
      (url) => url.pathname.endsWith('/session_sets') && url.searchParams.get('load_kg') === 'gte.9',
    )
    expect(atMax?.searchParams.get('sessions.session_date')).toBe(`lt.${TODAY}`)
    expect(backend.requests.find((url) => url.pathname.endsWith('/program_exercises'))?.searchParams.get('program_day_id')).toBe(
      'in.(jour-v2)',
    )
  } finally {
    backend.tables.program_exercises = []
  }
})

test('les données de la montre et la dernière synchronisation non vide sont lues', async () => {
  Object.assign(backend.tables, {
    health_daily: [{ day: '2026-12-20', metric: 'steps', value: 9000 }],
    health_sleep: [{ night: '2026-12-20', asleep_h: 7.5 }],
    health_workouts: [{ kind: 'Outdoor Walk', started_at: '2026-12-20T10:00:00+00:00', duration_s: 3600 }],
    health_syncs: [{ received_at: '2026-12-21T05:12:00+00:00', automation: 'Mesures', days: 3 }],
  })

  const { data } = await fetchReviewData(TODAY)

  expect(data.health).toEqual({
    daily: [{ day: '2026-12-20', metric: 'steps', value: 9000 }],
    nights: [{ night: '2026-12-20', asleepH: 7.5 }],
    workouts: [{ kind: 'Outdoor Walk', startedAt: '2026-12-20T10:00:00+00:00', durationS: 3600 }],
    lastSyncAt: '2026-12-21T05:12:00.000Z',
    lastNightsSyncAt: '2026-12-21T05:12:00.000Z',
  })
})

test('le dernier envoi qui porte les nuits est le plus récent hors « Mesures du jour »', async () => {
  // Lundi : « Mesures du jour » à 5 h 05 et 6 h 05 (Paris), « Mesures » la veille à 8 h.
  Object.assign(backend.tables, {
    health_daily: [],
    health_sleep: [],
    health_workouts: [],
    health_syncs: [
      { received_at: '2026-12-20T07:00:00+00:00', automation: 'Mesures', days: 7 },
      { received_at: '2026-12-21T04:05:00+00:00', automation: 'Mesures du jour', days: 2 },
      { received_at: '2026-12-21T05:05:00+00:00', automation: 'Mesures du jour', days: 2 },
    ],
  })

  const { data } = await fetchReviewData(TODAY)

  expect(data.health?.lastSyncAt).toBe('2026-12-21T05:05:00.000Z')
  expect(data.health?.lastNightsSyncAt).toBe('2026-12-20T07:00:00.000Z')
  // Les envois vides restent écartés par le serveur ; les cent derniers suffisent.
  const syncs = backend.requests.find((url) => url.pathname.endsWith('/health_syncs'))
  expect(syncs?.searchParams.get('days')).toBe('gt.0')
  expect(syncs?.searchParams.get('select')).toBe('received_at,automation')
  expect(syncs?.searchParams.get('limit')).toBe('100')
})

test('un envoi sans nom d’automatisation porte les nuits ; aucun hors « Mesures du jour » : aucun', async () => {
  Object.assign(backend.tables, {
    health_daily: [],
    health_sleep: [],
    health_workouts: [],
    health_syncs: [{ received_at: '2026-12-20T07:00:00+00:00', automation: null, days: 7 }],
  })
  expect((await fetchReviewData(TODAY)).data.health?.lastNightsSyncAt).toBe('2026-12-20T07:00:00.000Z')

  backend.tables.health_syncs = [{ received_at: '2026-12-21T05:05:00+00:00', automation: 'Mesures du jour', days: 2 }]
  expect((await fetchReviewData(TODAY)).data.health?.lastNightsSyncAt).toBeNull()
})

// Deux pesées par jour (11/12/2026) : le bilan lit le poids du matin de chaque jour.
test('le bilan lit le poids du matin, anciennes pesées hebdomadaires comprises ; un soir n’y entre pas', async () => {
  Object.assign(backend.tables, {
    measurements: [{ measured_on: '2026-12-07', weight_kg: 92, waist_cm: 100 }],
    weigh_ins: [
      { measured_at: '2026-12-14T06:05:00+00:00', weight_kg: 91.4, source: 'sante' },
      { measured_at: '2026-12-14T06:40:00+00:00', weight_kg: 91.1, source: 'sante' },
      { measured_at: '2026-12-14T18:30:00+00:00', weight_kg: 92.3, source: 'sante' },
      // Une saisie à la main l'emporte sur la balance dans sa demi-journée.
      { measured_at: '2026-12-15T06:10:00+00:00', weight_kg: 91.2, source: 'sante' },
      { measured_at: '2026-12-15T07:30:00+00:00', weight_kg: 91, source: 'manuel' },
    ],
  })

  const { data } = await fetchReviewData(TODAY)

  expect(data.weighIns).toEqual([
    { day: '2026-12-07', value: 92 },
    { day: '2026-12-14', value: 91.4 },
    { day: '2026-12-15', value: 91 },
  ])
  // Six semaines, depuis minuit à Paris, les plus récentes d'abord.
  const read = backend.requests.find((url) => url.pathname.endsWith('/weigh_ins'))
  expect(read?.searchParams.get('measured_at')).toBe('gte.2026-11-08T23:00:00.000Z')
  expect(read?.searchParams.get('order')).toBe('measured_at.desc')
})

test('les tours de taille saisis sans poids complètent les anciens ; le même jour, la saisie l’emporte', async () => {
  Object.assign(backend.tables, {
    measurements: [
      { measured_on: '2026-12-07', weight_kg: 92, waist_cm: 100 },
      { measured_on: '2026-12-14', weight_kg: 91.5, waist_cm: 99.5 },
    ],
    tape_measurements: [
      { measured_on: '2026-12-14', waist_cm: 99 },
      { measured_on: '2026-12-18', waist_cm: 98.5 },
    ],
  })

  const { data } = await fetchReviewData(TODAY)

  expect(data.waists).toEqual([
    { day: '2026-12-07', value: 100 },
    { day: '2026-12-14', value: 99 },
    { day: '2026-12-18', value: 98.5 },
  ])
  expect(data.weighIns).toEqual([
    { day: '2026-12-07', value: 92 },
    { day: '2026-12-14', value: 91.5 },
  ])
})
