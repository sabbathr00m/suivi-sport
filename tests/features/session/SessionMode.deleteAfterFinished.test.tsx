import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'

// Relecture du 05/12, témoin à travers l'interface : la séance terminée (carte « Séance terminée »,
// plus de bouton « Valider »), un exercice fait se rouvre encore dans « À suivre », et sa dernière
// série se supprime par sa feuille : le leg curl, puis la presse. C'est le chemin des deux
// suppressions dont useSessionLog.partialWithOtherDeletion suit le statut. La vraie coquille et le
// vrai mode séance ; seul le réseau est simulé.

type Slot = { day: string; programDayId: string; exerciseId: string; setNumber: number }
type Values = { loadKg: number | null; reps: number }

const api = vi.hoisted(() => ({
  fetchNextProgramDay: vi.fn(),
  fetchProgramDay: vi.fn(),
  fetchProgramDayById: vi.fn(),
  fetchSetsOfDay: vi.fn(),
  fetchLoadHistory: vi.fn(),
  saveSet: vi.fn(),
  markSessionDone: vi.fn(),
  deleteSet: vi.fn(),
  markSessionPartial: vi.fn(),
}))

vi.mock('../../../src/features/session/sessionApi', () => api)
vi.mock('../../../src/features/auth/useSession', () => ({
  useSession: () => ({ session: { user: { id: 'u1', email: 'moi@example.com' } } as unknown as Session, loading: false }),
}))
vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
vi.mock('../../../src/features/today/TodayPage', () => ({
  TodayPage: ({ nav }: { nav: { startSession(): void } }) => (
    <button type="button" onClick={nav.startSession}>
      Commencer la séance
    </button>
  ),
}))
vi.mock('../../../src/features/browse/BrowsePage', () => ({ BrowsePage: () => null }))
vi.mock('../../../src/features/review/ReviewPage', () => ({ ReviewPage: () => null }))
vi.mock('../../../src/features/chat/ChatPanel', () => ({ ChatPanel: () => null }))

import App from '../../../src/App'

const base = { unit: 'reps', tracksLoad: true, equipment: 'Machine', note: null }
const presse = { exerciseId: 'presse', name: 'Presse à cuisses', position: 1, targetSets: 4, targetReps: 10 }
const curl = { exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12 }
const programDay = {
  id: 'd1',
  name: 'Bas du corps A',
  weekday: 1,
  versionCreatedAt: '2026-11-01T10:00:00+00:00',
  exercises: [
    { ...base, ...presse, targetLoadKg: 40 },
    { ...base, ...curl, targetLoadKg: 25 },
  ],
}

/** La base simulée : une série par exercice et par numéro. */
const db = new Map<string, Values & { performedAt: string }>()
const slotKey = (exerciseId: string, setNumber: number) => `${exerciseId}#${setNumber}`

function put(exerciseId: string, count: number, loadKg: number, reps: number, performedAt: string) {
  for (let setNumber = 1; setNumber <= count; setNumber++) {
    db.set(slotKey(exerciseId, setNumber), { loadKg, reps, performedAt })
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  // Lundi 16 novembre 2026, 19 h à Paris.
  vi.setSystemTime(new Date('2026-11-16T18:00:00Z'))
  localStorage.clear()
  db.clear()
  document.body.style.overflow = ''
  window.history.replaceState(null, '', '#')
  Object.values(api).forEach((fn) => fn.mockReset())
  // Presse 4 sur 4 et leg curl 2 sur 3 déjà en base.
  put('presse', 4, 40, 10, '2026-11-16T17:30:00Z')
  put('curl', 2, 25, 12, '2026-11-16T17:50:00Z')
  api.fetchNextProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDayById.mockResolvedValue(programDay)
  api.fetchSetsOfDay.mockImplementation(async () =>
    [...db.entries()].map(([key, values]) => {
      const [exerciseId, setNumber] = key.split('#')
      return { exerciseId, setNumber: Number(setNumber), ...values }
    }),
  )
  api.fetchLoadHistory.mockResolvedValue({})
  api.saveSet.mockImplementation(async (input: Slot & Values) =>
    db.set(slotKey(input.exerciseId, input.setNumber), {
      loadKg: input.loadKg,
      reps: input.reps,
      performedAt: new Date().toISOString(),
    }),
  )
  api.deleteSet.mockImplementation(async (input: Slot) => db.delete(slotKey(input.exerciseId, input.setNumber)))
  api.markSessionDone.mockResolvedValue(undefined)
  api.markSessionPartial.mockResolvedValue(undefined)
  return () => vi.useRealTimers()
})

/** Rouvre un exercice fait dans « À suivre », touche sa dernière série, et la supprime par sa feuille. */
async function deleteLastFromNext(user: ReturnType<typeof userEvent.setup>, name: RegExp, setNumber: number) {
  await user.click(screen.getByRole('button', { name }))
  const series = within(screen.getByRole('list', { name: 'Séries' }))
  await user.click(series.getByRole('button', { name: `Série ${setNumber}, faite` }))
  await user.click(await screen.findByRole('button', { name: 'Supprimer la série' }))
}

test('témoin : séance terminée, la dernière série du leg curl, puis la 4e de la presse, se suppriment depuis « À suivre » et la feuille de la série', async () => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))

  // La 3e série de leg curl termine la séance : plus de bouton « Valider ».
  await user.click(await screen.findByRole('button', { name: 'Valider la série 3' }))
  await waitFor(() => expect(api.markSessionDone).toHaveBeenCalled())
  expect(await screen.findByRole('heading', { name: 'Séance terminée' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Valider la série/ })).toBeNull()

  // Le leg curl rouvert dans « À suivre », sa 3e série touchée : « Supprimer la série ».
  await deleteLastFromNext(user, /^Leg curl allongé, fait/, 3)
  await waitFor(() =>
    expect(api.deleteSet).toHaveBeenCalledWith(expect.objectContaining({ exerciseId: 'curl', setNumber: 3 })),
  )

  // La presse rouverte dans « À suivre », sa 4e série touchée : « Supprimer la série ».
  await deleteLastFromNext(user, /^Presse à cuisses, fait/, 4)
  await waitFor(() =>
    expect(api.deleteSet).toHaveBeenCalledWith(expect.objectContaining({ exerciseId: 'presse', setNumber: 4 })),
  )
  expect([...db.keys()].sort()).toEqual(['curl#1', 'curl#2', 'presse#1', 'presse#2', 'presse#3'])
})
