// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest'

// Le vrai client Supabase, branché sur un faux serveur : seul le réseau est simulé.
vi.mock('../../../src/lib/supabase', async () => ({
  supabase: (await import('../fakePostgrest')).backend.client,
}))

import { fetchLoadHistory } from '../../../src/features/session/sessionApi'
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

  const limit = backend.requests.at(-1)?.searchParams.get('limit')
  expect(limit).not.toBeNull()
  expect(Number(limit)).toBeLessThanOrEqual(MAX_ROWS)
})
