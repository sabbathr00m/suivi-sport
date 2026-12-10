// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest'

// Relecture du 05/12 : la séance d'un jour passé se juge sur son propre jour de programme, lu par son
// identifiant même quand une proposition acceptée depuis a remplacé sa version (les politiques RLS de
// program_days ne regardent que le propriétaire, pas la version active). Le vrai client Supabase,
// branché sur un faux serveur : seules les requêtes sont vérifiées (le faux serveur n'applique pas
// les filtres).

vi.mock('../../../src/lib/supabase', async () => ({
  supabase: (await import('../fakePostgrest')).backend.client,
}))

import { fetchNextProgramDay, fetchProgramDay, fetchProgramDayById } from '../../../src/features/session/sessionApi'
import { backend } from '../fakePostgrest'

const exercise = (id: string, name: string, position: number, targetSets: number) => ({
  position,
  target_sets: targetSets,
  target_reps_max: 12,
  note: null,
  target_load_kg: null,
  exercises: { id, name, unit: 'reps', tracks_load: true, equipment: 'Machine' },
})

/** Le jour d1 de la version 1, remplacée lundi matin par la version 2. */
const replacedDay = {
  id: 'd1',
  name: 'Bas du corps A',
  weekday: 1,
  program_versions: { is_active: false, created_at: '2026-10-26T10:00:00+00:00' },
  program_exercises: [exercise('curl', 'Leg curl allongé', 2, 3), exercise('presse', 'Presse à cuisses', 1, 4)],
}

beforeEach(() => {
  backend.tables.program_days = [replacedDay]
  backend.tables.sessions = []
  backend.requests.length = 0
})

test('fetchProgramDayById lit un jour d’une version remplacée, par son seul identifiant', async () => {
  const day = await fetchProgramDayById('d1')

  expect(day).toMatchObject({
    id: 'd1',
    exercises: [
      { exerciseId: 'presse', targetSets: 4 },
      { exerciseId: 'curl', targetSets: 3 },
    ],
  })
  const request = backend.requests.at(-1)
  expect(request?.pathname).toMatch(/program_days$/)
  expect(request?.searchParams.get('id')).toBe('eq.d1')
  expect(request?.searchParams.has('program_versions.is_active')).toBe(false)
})

test('témoin : fetchProgramDay, et fetchNextProgramDay sans séance commencée ce jour-là, ne lisent toujours que la version active', async () => {
  const activeDay = { ...replacedDay, program_versions: { ...replacedDay.program_versions, is_active: true } }
  backend.tables.program_days = [activeDay]

  await fetchProgramDay(1)
  expect(backend.requests.at(-1)?.searchParams.get('program_versions.is_active')).toBe('eq.true')

  backend.requests.length = 0
  await fetchNextProgramDay('2026-11-16')
  const byId = backend.requests.filter(
    (request) => request.pathname.endsWith('/program_days') && request.searchParams.has('id'),
  )
  expect(byId).toHaveLength(1)
  expect(byId[0].searchParams.get('program_versions.is_active')).toBe('eq.true')
})

test('fetchNextProgramDay garde le jour de programme de la séance commencée ce jour-là, même d’une version remplacée depuis', async () => {
  // Lundi soir, la version active n'a plus que d1-v2 : la séance de lundi a été commencée sous d1,
  // avant que la proposition soit acceptée.
  backend.tables.program_days = [
    { ...replacedDay, id: 'd1-v2', program_versions: { is_active: true, created_at: '2026-11-16T17:30:00+00:00' } },
  ]
  backend.tables.sessions = [
    { session_date: '2026-11-13', program_day_id: 'd2', status: 'done', program_days: { weekday: 2 } },
    { session_date: '2026-11-16', program_day_id: 'd1', status: 'partial', program_days: { weekday: 1 } },
  ]

  await fetchNextProgramDay('2026-11-16')

  const byId = backend.requests.filter(
    (request) => request.pathname.endsWith('/program_days') && request.searchParams.has('id'),
  )
  expect(byId.map((request) => request.searchParams.get('id'))).toEqual(['eq.d1'])
  expect(byId[0].searchParams.has('program_versions.is_active')).toBe(false)
})
