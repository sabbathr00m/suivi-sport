// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest'

// Le vrai client Supabase, branché sur un faux serveur : seul le réseau est simulé.
vi.mock('../../../src/lib/supabase', async () => ({
  supabase: (await import('../fakePostgrest')).backend.client,
}))

import { deleteSet, saveSet } from '../../../src/features/session/sessionApi'
import { backend } from '../fakePostgrest'

// La séance de chaque jour est gardée en mémoire après sa première recherche (une seule création,
// même pour deux séries coup sur coup) : chaque test prend son propre jour.

/** Recherches de la séance reçues par le faux serveur depuis le dernier effacement. */
const sessionLookups = () => backend.requests.filter((url) => url.pathname.endsWith('/sessions'))

const set = (day: string, setNumber: number) => ({ day, programDayId: 'd1', exerciseId: 'presse', setNumber, loadKg: 40, reps: 10 })

beforeEach(() => {
  backend.tables.sessions = [{ id: 's1', status: 'partial' }]
  backend.tables.session_sets = []
  backend.failing.clear()
  backend.requests.length = 0
})

test('M3 : après l’annulation de la seule série, la série suivante ne vise plus la séance supprimée', async () => {
  await saveSet(set('2026-12-01', 1))

  // La seule série annulée : la séance restée vide est supprimée avec elle.
  await deleteSet({ day: '2026-12-01', programDayId: 'd1', exerciseId: 'presse', setNumber: 1 })
  backend.tables.sessions = [{ id: 's2', status: 'partial' }]
  backend.requests.length = 0

  await saveSet(set('2026-12-01', 2))

  expect(sessionLookups().length).toBeGreaterThan(0)
})

test('M3 : une série refusée par la base fait chercher la séance à nouveau au prochain essai', async () => {
  await saveSet(set('2026-12-02', 1))
  // La séance a disparu entre-temps (annulée depuis un autre écran) : la base refuse la série.
  backend.failing.add('session_sets')
  await expect(saveSet(set('2026-12-02', 2))).rejects.toBeDefined()
  backend.failing.delete('session_sets')
  backend.tables.sessions = [{ id: 's2', status: 'partial' }]
  backend.requests.length = 0

  await saveSet(set('2026-12-02', 2))

  expect(sessionLookups().length).toBeGreaterThan(0)
})

test('témoin : deux séries de suite ne cherchent la séance qu’une fois', async () => {
  await saveSet(set('2026-12-03', 1))
  backend.requests.length = 0

  await saveSet(set('2026-12-03', 2))

  expect(sessionLookups()).toHaveLength(0)
})
