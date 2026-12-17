// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest'

// Le vrai client Supabase, branché sur un faux serveur : seul le réseau est simulé.
vi.mock('../../../src/lib/supabase', async () => ({
  supabase: (await import('../fakePostgrest')).backend.client,
}))

import {
  deleteSet,
  fetchDumbbellLoads,
  fetchLoadHistory,
  fetchNextProgramDay,
  fetchProgramDay,
  fetchProgramDays,
  fetchSessions,
  fetchSetsOfDay,
  fetchTrainingHistory,
  markSessionPartial,
} from '../../../src/features/session/sessionApi'
import { backend, MAX_ROWS } from '../fakePostgrest'

const EXERCISES = ['presse', 'leg-curl', 'leg-extension', 'fentes', 'mollets', 'abducteurs']
const targets = Object.fromEntries(EXERCISES.map((id) => [id, { targetSets: 4, targetReps: 10 }]))

/** Lundi de la semaine `week`, la semaine 0 étant celle du 1er décembre 2025. */
const monday = (week: number) => new Date(Date.UTC(2025, 11, 1 + 7 * week)).toISOString().slice(0, 10)

// Un an de lundis : six exercices, quatre séries chacun, une charge qui prend 0,5 kg par
// semaine pour distinguer chaque séance. 52 × 24 = 1248 séries, dans l'ordre chronologique.
const aYearOfSets = Array.from({ length: 52 }, (_, week) =>
  EXERCISES.flatMap((exerciseId, index) =>
    [1, 2, 3, 4].map((set) => ({
      exercise_id: exerciseId,
      load_kg: 20 + week * 0.5,
      reps: 10,
      performed_at: `${monday(week)}T17:${String(index * 4 + set).padStart(2, '0')}:00+00:00`,
      sessions: { session_date: monday(week) },
    })),
  ),
).flat()

beforeEach(() => {
  backend.tables.session_sets = aYearOfSets
  backend.requests.length = 0
})

test('au-delà de 1000 séries en base, la dernière charge reste celle de la dernière séance', async () => {
  const history = await fetchLoadHistory(targets, '2026-11-30')

  expect(history.presse.at(-1)).toMatchObject({ day: '2026-11-23', load: 45.5 })
})

test('la lecture de l historique est bornée par l application, pas seulement par le serveur', async () => {
  await fetchLoadHistory(targets, '2026-11-30')

  const limit = backend.requests.findLast((url) => url.pathname.endsWith('/session_sets'))?.searchParams.get('limit')
  expect(limit).not.toBeNull()
  expect(Number(limit)).toBeLessThanOrEqual(MAX_ROWS)
})

test('fetchProgramDays lit les jours de la version active, avec leur nombre d’exercices', async () => {
  backend.tables.program_days = [
    {
      id: 'd1',
      weekday: 1,
      name: 'Bas du corps A',
      program_versions: { is_active: true },
      program_exercises: [{ id: 'a' }, { id: 'b' }],
    },
    { id: 'd3', weekday: 3, name: 'Bas du corps B', program_versions: { is_active: true }, program_exercises: [{ id: 'c' }] },
  ]

  expect(await fetchProgramDays()).toEqual([
    { id: 'd1', weekday: 1, name: 'Bas du corps A', exerciseCount: 2 },
    { id: 'd3', weekday: 3, name: 'Bas du corps B', exerciseCount: 1 },
  ])
  expect(backend.requests.at(-1)?.searchParams.get('program_versions.is_active')).toBe('eq.true')
})

test('fetchSessions lit date, jour de programme, son rang dans l’ordre et statut', async () => {
  backend.tables.sessions = [
    { session_date: '2026-11-30', program_day_id: 'd1', status: 'done', program_days: { weekday: 1 } },
    { session_date: '2026-12-01', program_day_id: null, status: 'partial', program_days: null },
  ]

  expect(await fetchSessions()).toEqual([
    { day: '2026-11-30', programDayId: 'd1', status: 'done', programDayOrder: 1 },
    { day: '2026-12-01', programDayId: null, status: 'partial', programDayOrder: null },
  ])
  expect(backend.requests.at(-1)?.searchParams.get('select')).toContain('program_days(weekday)')
})

test('fetchNextProgramDay lit la séance suivante de l’ordre, pas celle du jour de la semaine', async () => {
  const day = (id: string, weekday: number, name: string) => ({
    id,
    weekday,
    name,
    program_versions: { is_active: true, created_at: '2026-11-01T00:00:00+00:00' },
    program_exercises: [],
  })
  backend.tables.program_days = [
    day('d1', 1, 'Bas du corps A'),
    day('d2', 2, 'Haut du corps A'),
    day('d3', 3, 'Bas du corps B'),
    day('d4', 4, 'Haut du corps B'),
  ]
  backend.tables.sessions = [{ session_date: '2026-11-30', program_day_id: 'd1', status: 'done', program_days: { weekday: 1 } }]

  // Vendredi 4 décembre : aucune séance n'est attachée au vendredi ; après le bas du corps A, le haut du corps A.
  // Le faux serveur n'applique pas les filtres : la lecture par identifiant lui renvoie les quatre jours,
  // que le client refuse. Seule compte ici la séance demandée.
  await fetchNextProgramDay('2026-12-04').catch(() => null)

  const byId = backend.requests.filter((request) => request.pathname.endsWith('/program_days') && request.searchParams.has('id'))
  expect(byId.map((request) => request.searchParams.get('id'))).toEqual(['eq.d2'])
  // Plus aucune lecture par jour de semaine.
  expect(backend.requests.some((request) => request.searchParams.has('weekday'))).toBe(false)
})

test('fetchProgramDay lit le matériel de chaque exercice', async () => {
  backend.tables.program_days = [
    {
      id: 'd1',
      name: 'Bas du corps A',
      weekday: 1,
      program_versions: { is_active: true, created_at: '2026-11-01T00:00:00+00:00' },
      program_exercises: [
        {
          position: 1,
          target_sets: 3,
          target_reps_max: 10,
          note: 'Par jambe',
          target_load_kg: null,
          exercises: { id: 'fentes', name: 'Fentes marchées haltères', unit: 'reps', tracks_load: true, equipment: 'Haltères' },
        },
      ],
    },
  ]

  const day = await fetchProgramDay(1)

  expect(day?.exercises[0]).toMatchObject({ exerciseId: 'fentes', equipment: 'Haltères' })
  expect(backend.requests.at(-1)?.searchParams.get('select')).toContain('equipment')
})

test('fetchSetsOfDay lit l’heure de chaque série', async () => {
  backend.tables.session_sets = [
    {
      exercise_id: 'presse',
      set_number: 1,
      load_kg: 40,
      reps: 10,
      performed_at: '2026-11-30T17:40:00+00:00',
      sessions: { session_date: '2026-11-30' },
    },
  ]

  expect(await fetchSetsOfDay('2026-11-30')).toEqual([
    { exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, performedAt: '2026-11-30T17:40:00+00:00' },
  ])
})

test('deleteSet filtre sur la séance, l’exercice et le numéro', async () => {
  backend.tables.sessions = [{ id: 's1' }]

  await deleteSet({ day: '2026-11-30', programDayId: 'd1', exerciseId: 'presse', setNumber: 2 })

  const lookup = backend.requests.find((url) => url.pathname.endsWith('/sessions'))!
  expect(lookup.searchParams.get('session_date')).toBe('eq.2026-11-30')
  expect(lookup.searchParams.get('program_day_id')).toBe('eq.d1')
  const removal = backend.requests.find((url) => url.pathname.endsWith('/session_sets') && url.searchParams.has('exercise_id'))!
  expect(removal.pathname).toMatch(/session_sets$/)
  expect(removal.searchParams.get('session_id')).toBe('eq.s1')
  expect(removal.searchParams.get('exercise_id')).toBe('eq.presse')
  expect(removal.searchParams.get('set_number')).toBe('eq.2')
})

test('deleteSet sans séance en base ne supprime rien', async () => {
  backend.tables.sessions = []

  await deleteSet({ day: '2026-11-30', programDayId: 'd1', exerciseId: 'presse', setNumber: 2 })

  expect(backend.requests.some((url) => url.pathname.endsWith('/session_sets'))).toBe(false)
})

test('markSessionPartial ne repasse en partielle qu’une séance terminée', async () => {
  await markSessionPartial({ day: '2026-11-30', programDayId: 'd1' })

  const request = backend.requests.at(-1)!
  expect(request.pathname).toMatch(/sessions$/)
  expect(request.searchParams.get('session_date')).toBe('eq.2026-11-30')
  expect(request.searchParams.get('program_day_id')).toBe('eq.d1')
  expect(request.searchParams.get('status')).toBe('eq.done')
})

test('fetchTrainingHistory lit les séries depuis une date, avec le nom et le matériel de l’exercice', async () => {
  backend.tables.session_sets = [
    {
      exercise_id: 'presse',
      load_kg: 82.5,
      reps: 10,
      performed_at: '2026-11-23T17:01:00+00:00',
      sessions: { session_date: '2026-11-23' },
      exercises: { name: 'Presse à cuisses', equipment: 'Machine' },
    },
    {
      exercise_id: 'fentes',
      load_kg: 12,
      reps: 8,
      performed_at: '2026-11-25T17:20:00+00:00',
      sessions: { session_date: '2026-11-25' },
      exercises: { name: 'Fentes marchées haltères', equipment: 'Haltères' },
    },
  ]

  const history = await fetchTrainingHistory('2026-10-12')

  expect(history.sets).toEqual([
    { exerciseId: 'presse', sessionDate: '2026-11-23', loadKg: 82.5, reps: 10, performedAt: '2026-11-23T17:01:00+00:00' },
    { exerciseId: 'fentes', sessionDate: '2026-11-25', loadKg: 12, reps: 8, performedAt: '2026-11-25T17:20:00+00:00' },
  ])
  expect(history.names).toEqual({ presse: 'Presse à cuisses', fentes: 'Fentes marchées haltères' })
  expect(history.equipment).toEqual({ presse: 'Machine', fentes: 'Haltères' })
  const request = backend.requests.at(-1)!
  expect(request.searchParams.get('sessions.session_date')).toBe('gte.2026-10-12')
  expect(request.searchParams.get('select')).toContain('exercises(name,equipment)')
})

test('fetchTrainingHistory lit au-delà de 1000 séries, page par page', async () => {
  backend.tables.session_sets = aYearOfSets.map((row) => ({
    ...row,
    exercises: { name: row.exercise_id, equipment: 'Machine' },
  }))

  const history = await fetchTrainingHistory('2025-12-01')

  expect(history.sets).toHaveLength(aYearOfSets.length)
  expect(history.sets.at(-1)).toMatchObject({ sessionDate: monday(51) })
})

test('deleteSet : la dernière série partie, la séance restée vide part aussi', async () => {
  backend.tables.sessions = [{ id: 's1' }]
  backend.tables.session_sets = []

  await deleteSet({ day: '2026-11-30', programDayId: 'd1', exerciseId: 'presse', setNumber: 1 })

  // Une séance sans série ne compte ni comme faite, ni dans l'ordre du programme.
  const removal = backend.requests.find((url) => url.pathname.endsWith('/sessions') && url.searchParams.get('id') === 'eq.s1')
  expect(removal).toBeDefined()
  // Une séance déclarée manquée n'a jamais de série : elle reste.
  expect(removal?.searchParams.get('status')).toBe('neq.skipped')
})

test('deleteSet : il reste des séries, la séance reste', async () => {
  backend.tables.sessions = [{ id: 's1' }]
  backend.tables.session_sets = [{ id: 'x' }]

  await deleteSet({ day: '2026-11-30', programDayId: 'd1', exerciseId: 'presse', setNumber: 1 })

  expect(backend.requests.some((url) => url.pathname.endsWith('/sessions') && url.searchParams.has('id'))).toBe(false)
})

const homeDay = (warmup: unknown, cooldown: unknown) => ({
  id: 'd1',
  name: 'Bas du corps A',
  weekday: 1,
  warmup,
  cooldown,
  program_versions: { is_active: true, created_at: '2026-12-20T00:00:00+00:00' },
  program_exercises: [
    {
      position: 1,
      target_sets: 4,
      target_reps_min: 8,
      target_reps_max: 12,
      note: null,
      target_load_kg: null,
      exercises: { id: 'e1', slug: 'squat-goblet', name: 'Goblet squat', unit: 'reps', tracks_load: true, equipment: 'Haltère' },
    },
  ],
})

test('le jour du programme porte son échauffement, son retour au calme, la fourchette et la fiche', async () => {
  const warmup = { minutes: 5, steps: [{ label: 'Jumping jacks', dose: '1 min', guide: null }] }
  backend.tables.program_days = [homeDay(warmup, { minutes: 0, steps: [] })]

  const day = await fetchProgramDay(1)

  expect(day).toMatchObject({ warmup, cooldown: null })
  expect(day?.exercises[0]).toMatchObject({ exerciseId: 'e1', slug: 'squat-goblet', targetRepsMin: 8, targetReps: 12 })
  const select = backend.requests.at(-1)?.searchParams.get('select') ?? ''
  expect(select).toContain('warmup')
  expect(select).toContain('cooldown')
  expect(select).toContain('target_reps_min')
  expect(select).toContain('slug')
})

test('un jour sans échauffement en base (programme de la salle) n’en a pas', async () => {
  backend.tables.program_days = [homeDay(null, null)]

  expect(await fetchProgramDay(1)).toMatchObject({ warmup: null, cooldown: null })
})

test('fetchDumbbellLoads lit les charges de l’haltère, en ordre croissant', async () => {
  backend.tables.profile = [{ dumbbell_loads: [12, 2, 4.5, 20] }]

  expect(await fetchDumbbellLoads()).toEqual([2, 4.5, 12, 20])
  expect(backend.requests.at(-1)?.pathname).toMatch(/profile$/)
})

test('sans profil en base, l’haltère n’a pas de charges connues', async () => {
  backend.tables.profile = []

  expect(await fetchDumbbellLoads()).toEqual([])
})

test('la séance suivante porte les charges de l’haltère', async () => {
  backend.tables.program_days = [homeDay(null, null)]
  backend.tables.sessions = []
  backend.tables.profile = [{ dumbbell_loads: [4, 2] }]

  const day = await fetchNextProgramDay('2026-12-21')

  expect(day?.dumbbellLoads).toEqual([2, 4])
})

test('une lecture des charges de l’haltère en panne fait échouer la séance suivante', async () => {
  backend.tables.program_days = [homeDay(null, null)]
  backend.tables.sessions = []
  backend.failing.add('profile')

  try {
    await expect(fetchNextProgramDay('2026-12-21')).rejects.toBeTruthy()
  } finally {
    backend.failing.delete('profile')
  }
})

test('l’historique de la séance compte aussi les exercices au poids du corps, à charge nulle', async () => {
  backend.tables.session_sets = [45, 45, 45].map((reps, index) => ({
    exercise_id: 'planche',
    load_kg: null,
    reps,
    performed_at: `2026-12-14T17:0${index}:00+00:00`,
    sessions: { session_date: '2026-12-14' },
  }))

  const history = await fetchLoadHistory({ planche: { targetSets: 3, targetReps: 45 } }, '2026-12-17')

  expect(history.planche).toMatchObject([{ day: '2026-12-14', load: 0, allRepsCompleted: true, totalReps: 135 }])
})

test('une séance validée sous la cible de sa version le reste après une hausse de volume', async () => {
  // Validée à 3 × 20 sous la version d’alors ; la version d’aujourd’hui demande 3 × 25.
  backend.tables.session_sets = [20, 20, 20].map((reps, index) => ({
    exercise_id: 'squat-goblet',
    load_kg: 9,
    reps,
    performed_at: `2026-12-14T17:0${index}:00+00:00`,
    sessions: { session_date: '2026-12-14', program_day_id: 'jour-v2', program_days: null },
  }))
  backend.tables.program_exercises = [
    { program_day_id: 'jour-v2', exercise_id: 'squat-goblet', target_sets: 3, target_reps_max: 20 },
    { program_day_id: 'jour-v3', exercise_id: 'squat-goblet', target_sets: 3, target_reps_max: 25 },
  ]

  try {
    const history = await fetchLoadHistory({ 'squat-goblet': { targetSets: 3, targetReps: 25 } }, '2026-12-17')

    expect(history['squat-goblet']).toMatchObject([
      { day: '2026-12-14', load: 9, allRepsCompleted: false, validatedThen: true, totalReps: 60 },
    ])
    expect(
      backend.requests.find((url) => url.pathname.endsWith('/program_exercises'))?.searchParams.get('exercise_id'),
    ).toBe('in.(squat-goblet)')
  } finally {
    backend.tables.program_exercises = []
  }
})
