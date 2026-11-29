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
    exercises: program.flatMap((row) => row.program_exercises.map(({ exercises }) => exercises)),
  })
})

test('au-delà de 1000 séries sur six semaines, le bilan voit les séances les plus récentes', async () => {
  const { data } = await fetchReviewData(TODAY)

  const mondayExercise = data.exercises.find((exercise) => exercise.slug === 'jour1-ex0')
  expect(mondayExercise?.entries.at(-1)).toMatchObject({ day: '2026-12-14', load: 35 })
})

test('les données de la montre et la dernière synchronisation non vide sont lues', async () => {
  Object.assign(backend.tables, {
    health_daily: [{ day: '2026-12-20', metric: 'steps', value: 9000 }],
    health_sleep: [{ night: '2026-12-20', asleep_h: 7.5 }],
    health_workouts: [{ kind: 'Outdoor Walk', started_at: '2026-12-20T10:00:00+00:00', duration_s: 3600 }],
    health_syncs: [{ received_at: '2026-12-21T05:12:00+00:00', days: 3 }],
  })

  const { data } = await fetchReviewData(TODAY)

  expect(data.health).toEqual({
    daily: [{ day: '2026-12-20', metric: 'steps', value: 9000 }],
    nights: [{ night: '2026-12-20', asleepH: 7.5 }],
    workouts: [{ kind: 'Outdoor Walk', startedAt: '2026-12-20T10:00:00+00:00', durationS: 3600 }],
    lastSyncAt: '2026-12-21T05:12:00.000Z',
  })
})
