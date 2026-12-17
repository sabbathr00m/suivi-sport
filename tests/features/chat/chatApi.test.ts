// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest'

// Le vrai client Supabase, branché sur un faux serveur : seul le réseau est simulé.
vi.mock('../../../src/lib/supabase', async () => ({
  supabase: (await import('../fakePostgrest')).backend.client,
}))

import { fetchExerciseContext } from '../../../src/features/chat/chatApi'
import { backend } from '../fakePostgrest'

const exercise = (id: string, slug: string, name: string, equipment: string, alternatives: string[] = []) => ({
  id,
  slug,
  name,
  muscle_group: 'Quadriceps',
  equipment,
  alternative_slugs: alternatives,
})

const exercises = [
  exercise('ex-goblet', 'squat-goblet', 'Goblet squat', 'Haltère', ['presse-cuisses', 'squat-bulgare']),
  exercise('ex-presse', 'presse-cuisses', 'Presse à cuisses', 'Machine'),
  exercise('ex-bulgare', 'squat-bulgare', 'Squat bulgare', 'Haltère'),
  exercise('ex-poulie', 'extension-poulie', 'Extension à la poulie', 'Poulie'),
]

beforeEach(() => {
  Object.assign(backend.tables, {
    exercises,
    profile: [{ available_equipment: ['Haltère', 'Poids du corps'] }],
  })
  backend.requests.length = 0
  backend.failing.clear()
})

const alternatives = async (exerciseId: string) =>
  (await fetchExerciseContext(exerciseId))?.alternatives.map((option) => option.slug)

// Programme maison (lot 2, 17/12/2026) : le chat ne propose que ce que Brayan peut faire chez lui.
test('les remplaçants proposés au chat ne sortent pas du matériel de Brayan', async () => {
  expect(await alternatives('ex-goblet')).toEqual(['squat-bulgare'])
  const read = backend.requests.find((url) => url.pathname.endsWith('/profile'))
  expect(read?.searchParams.get('select')).toBe('available_equipment')
})

test('sans matériel renseigné, ou sans profil, tout le catalogue reste permis', async () => {
  backend.tables.profile = [{ available_equipment: null }]
  expect(await alternatives('ex-goblet')).toEqual(['presse-cuisses', 'squat-bulgare', 'extension-poulie'])

  backend.tables.profile = []
  expect(await alternatives('ex-goblet')).toEqual(['presse-cuisses', 'squat-bulgare', 'extension-poulie'])
})

test('une lecture du profil en échec fait échouer le contexte, comme celle du catalogue', async () => {
  backend.failing.add('profile')

  await expect(fetchExerciseContext('ex-goblet')).rejects.toMatchObject({ message: 'Panne simulée' })
})
