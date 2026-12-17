// @vitest-environment node
import { beforeEach, expect, test } from 'vitest'
import { reviewStoreFrom } from '../../api/_lib/reviewStore'
import { fakeDatabase } from './fakeDatabase'

const TODAY = '2026-12-21'

/** Faux PostgREST : les filtres ne sont pas appliqués, chaque table ne contient que ce qui y répond. */
const backend = fakeDatabase()

const exercises = [
  { id: 'goblet', slug: 'squat-goblet', name: 'Goblet squat', muscle_group: 'Quadriceps', equipment: 'Haltère', alternative_slugs: ['squat-bulgare'], tracks_load: true, unit: 'reps' },
  { id: 'bulgare', slug: 'squat-bulgare', name: 'Squat bulgare', muscle_group: 'Quadriceps', equipment: 'Haltère', alternative_slugs: [], tracks_load: true, unit: 'reps' },
  { id: 'pompes', slug: 'pompes', name: 'Pompes', muscle_group: 'Pectoraux', equipment: 'Poids du corps', alternative_slugs: [], tracks_load: false, unit: 'reps' },
]

const base = {
  program_versions: [{ id: 'v2', created_at: '2026-12-17T08:00:00Z' }],
  exercises,
  sessions: [{ session_date: '2026-12-18' }],
  proposals: [],
  program_days: [
    {
      program_exercises: [
        { exercise_id: 'goblet', target_sets: 4, target_reps_max: 12 },
        { exercise_id: 'pompes', target_sets: 4, target_reps_max: 15 },
      ],
    },
  ],
  session_sets: [{ exercise_id: 'goblet', load_kg: 8, sessions: { session_date: '2026-12-18' } }],
}

beforeEach(() =>
  backend.seed({
    ...base,
    profile: [{ protein_target_g: 120, dumbbell_loads: [6, 2, 4, 8], available_equipment: ['Haltère', 'Poids du corps'] }],
  }),
)

const loadContext = () => reviewStoreFrom(backend.client).loadContext(TODAY)

// Programme maison (lot 2, 17/12/2026) : les garde-fous du bilan lisent le matériel de Brayan en base.
test('les garde-fous reçoivent le matériel, les charges de l’haltère et le matériel de chaque exercice', async () => {
  const { guard } = await loadContext()

  expect(guard.dumbbellLoads).toEqual([2, 4, 6, 8])
  expect(guard.availableEquipment).toEqual(['Haltère', 'Poids du corps'])
  expect(guard.program).toEqual([
    {
      slug: 'squat-goblet',
      name: 'Goblet squat',
      muscleGroup: 'Quadriceps',
      equipment: 'Haltère',
      tracksLoad: true,
      unit: 'reps',
      targetSets: 4,
      targetReps: 12,
      lastLoadKg: 8,
    },
    {
      slug: 'pompes',
      name: 'Pompes',
      muscleGroup: 'Pectoraux',
      equipment: 'Poids du corps',
      tracksLoad: false,
      unit: 'reps',
      targetSets: 4,
      targetReps: 15,
      lastLoadKg: null,
    },
  ])
  const read = backend.requests.find((url) => url.pathname.endsWith('/profile'))
  expect(read?.searchParams.get('select')).toContain('dumbbell_loads')
  expect(read?.searchParams.get('select')).toContain('available_equipment')
})

test('sans matériel renseigné, rien n’est filtré et l’haltère n’a pas de charges connues', async () => {
  backend.seed({ ...base, profile: [{ protein_target_g: 120, dumbbell_loads: [], available_equipment: null }] })

  const { guard } = await loadContext()

  expect(guard.dumbbellLoads).toEqual([])
  expect(guard.availableEquipment).toBeNull()
})
