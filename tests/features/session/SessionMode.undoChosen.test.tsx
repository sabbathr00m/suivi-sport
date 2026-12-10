import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'

// « Annuler » sur la dernière série prévue d'un exercice choisi hors de l'ordre (machine prise) :
// cette série fait oublier l'exercice choisi, mais l'annuler aussitôt ramène le mode séance sur lui,
// et non sur le premier exercice pas encore fait, où la série refaite sur la même machine
// s'enregistrerait (relecture finale du 05/12, SESSION-1) ; sauf si un autre exercice a été choisi
// entre-temps (témoin). La vraie coquille, le vrai journal et le vrai mode séance, comme
// SessionMode.relaunch.test.tsx : seul le réseau est simulé, par une base en mémoire.

type Slot = { day: string; programDayId: string; exerciseId: string; setNumber: number }
type Values = { loadKg: number | null; reps: number }

const api = vi.hoisted(() => ({
  fetchNextProgramDay: vi.fn(),
  fetchProgramDay: vi.fn(),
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
const programDay = {
  id: 'd1',
  name: 'Bas du corps A',
  weekday: 1,
  versionCreatedAt: '2026-11-01T10:00:00+00:00',
  exercises: [
    { ...base, exerciseId: 'presse', name: 'Presse à cuisses', position: 1, targetSets: 4, targetReps: 10, targetLoadKg: 40 },
    { ...base, exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12, targetLoadKg: 25 },
    {
      ...base,
      exerciseId: 'planche',
      name: 'Gainage planche',
      position: 3,
      targetSets: 3,
      targetReps: 40,
      targetLoadKg: null,
      unit: 'seconds',
      tracksLoad: false,
      equipment: 'Poids du corps',
    },
  ],
}

const db = new Map<string, Values & { performedAt: string }>()
const slotKey = (exerciseId: string, setNumber: number) => `${exerciseId}#${setNumber}`

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  // Lundi 16 novembre 2026, 19 h à Paris.
  vi.setSystemTime(new Date('2026-11-16T18:00:00Z'))
  localStorage.clear()
  db.clear()
  document.body.style.overflow = ''
  window.history.replaceState(null, '', '#')
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchNextProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDay.mockResolvedValue(programDay)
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

/** Le titre de la carte de l'exercice en cours. */
const heading = () => document.getElementById('exercice-en-cours')?.textContent

/**
 * Une série de presse, puis la presse prise : le leg curl choisi dans « À suivre », et ses trois
 * séries prévues, à trois minutes d'écart (à la même heure, un second toucher passerait pour un
 * double toucher).
 */
async function curlDoneOutOfOrder(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))
  await user.click(await screen.findByRole('button', { name: 'Valider la série 1' }))
  await waitFor(() => expect(db.has('presse#1')).toBe(true))
  await user.click(screen.getByRole('button', { name: /^Leg curl allongé/ }))
  for (const [n, at] of [
    [1, '18:03'],
    [2, '18:06'],
    [3, '18:09'],
  ] as const) {
    vi.setSystemTime(new Date(`2026-11-16T${at}:00Z`))
    await user.click(screen.getByRole('button', { name: `Valider la série ${n}` }))
  }
  await waitFor(() => expect(db.has('curl#3')).toBe(true))
  // Dernière série prévue : la presse redevient l'exercice en cours, comme prévu.
  expect(heading()).toBe('Presse à cuisses')
}

test('« Annuler » sur la dernière série du leg curl, choisi hors de l’ordre : le mode séance revient sur le leg curl, où la série refaite s’enregistre', async () => {
  const user = userEvent.setup()
  render(<App />)
  await curlDoneOutOfOrder(user)

  // Encore devant le leg curl : la troisième série était une erreur, on l'annule aussitôt.
  vi.setSystemTime(new Date('2026-11-16T18:09:04Z'))
  await user.click(screen.getByRole('button', { name: 'Annuler' }))
  await waitFor(() => expect(db.has('curl#3')).toBe(false))

  // La série à refaire est celle du leg curl : c'est elle que « Valider » doit enregistrer.
  expect(heading()).toBe('Leg curl allongé')
  expect(screen.getByRole('button', { name: /^Valider la série/ })).toHaveTextContent('Valider la série 3')

  // Refaite deux minutes plus tard sur la même machine, elle arrive sur le leg curl, pas sur la presse.
  vi.setSystemTime(new Date('2026-11-16T18:11:00Z'))
  await user.click(screen.getByRole('button', { name: 'Valider la série 3' }))
  await waitFor(() => expect([...db.keys()].sort()).toEqual(['curl#1', 'curl#2', 'curl#3', 'presse#1']))
})

test('témoin : un autre exercice choisi dans « À suivre » avant « Annuler » reste l’exercice en cours', async () => {
  const user = userEvent.setup()
  render(<App />)
  await curlDoneOutOfOrder(user)

  // La presse est toujours prise : le gainage choisi dans « À suivre », le bandeau encore affiché.
  await user.click(screen.getByRole('button', { name: /^Gainage planche/ }))
  expect(heading()).toBe('Gainage planche')

  // Puis la troisième série du leg curl annulée : la série part, l'exercice choisi reste.
  vi.setSystemTime(new Date('2026-11-16T18:09:10Z'))
  await user.click(screen.getByRole('button', { name: 'Annuler' }))
  await waitFor(() => expect(db.has('curl#3')).toBe(false))

  expect(heading()).toBe('Gainage planche')
  expect(screen.getByRole('button', { name: /^Valider la série/ })).toHaveTextContent('Valider la série 1')
  expect(localStorage.getItem('suivi-sport:exercice-choisi:2026-11-16')).toBe('planche')
})
