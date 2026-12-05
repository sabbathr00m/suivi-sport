import { StrictMode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'

// La coquille, avec le vrai journal de séance, le vrai contrôle de lancement et le vrai mode
// séance : seul le réseau est simulé, par une base en mémoire. Contrôle du 03/12 : plusieurs
// copies du journal réécrivaient la même file (P1), et le mode séance repartait de zéro à chaque
// retour (M1).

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
// Montages d'Aujourd'hui : rester monté sous le mode séance, c'est ne rien relire à son retour.
const today = vi.hoisted(() => ({ mounts: 0 }))

vi.mock('../../../src/features/session/sessionApi', () => api)
vi.mock('../../../src/features/auth/useSession', () => ({
  useSession: () => ({ session: { user: { id: 'u1', email: 'moi@example.com' } } as unknown as Session, loading: false }),
}))
vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
// Aujourd'hui lit le journal comme le vrai, et le relit en redevenant visible.
vi.mock('../../../src/features/today/TodayPage', async () => {
  const { useEffect } = await import('react')
  const { useSessionLog } = await import('../../../src/features/session/useSessionLog')
  const { useRefreshOnReturn } = await import('../../../src/navigation/useRefreshOnReturn')
  return {
    TodayPage: ({ date, visible = true, nav }: { date: Date; visible?: boolean; nav: { startSession(): void } }) => {
      const log = useSessionLog(date)
      useRefreshOnReturn(visible, log.reload)
      useEffect(() => {
        today.mounts += 1
      }, [])
      return (
        <div>
          <p>Aujourd’hui : {log.sets.length} séries</p>
          <button type="button" onClick={nav.startSession}>
            Commencer la séance
          </button>
        </div>
      )
    },
  }
})
vi.mock('../../../src/features/browse/BrowsePage', () => ({ BrowsePage: () => null }))
vi.mock('../../../src/features/review/ReviewPage', () => ({ ReviewPage: () => null }))
vi.mock('../../../src/features/chat/ChatPanel', () => ({ ChatPanel: () => null }))

import App from '../../../src/App'

// Lundi 16 novembre 2026, 19 h à Paris.
const QUEUE = 'suivi-sport:series-non-synchronisees:2026-11-16'

const base = { unit: 'reps', tracksLoad: true, equipment: 'Machine', note: null }
const programDay = {
  id: 'd1',
  name: 'Bas du corps A',
  weekday: 1,
  versionCreatedAt: '2026-11-01T10:00:00+00:00',
  exercises: [
    { ...base, exerciseId: 'presse', name: 'Presse à cuisses', position: 1, targetSets: 4, targetReps: 10, targetLoadKg: 40 },
    { ...base, exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12, targetLoadKg: 25 },
  ],
}

const db = new Map<string, Values>()
const slotKey = (exerciseId: string, setNumber: number) => `${exerciseId}#${setNumber}`
const writeToDb = (input: Slot & Values) => db.set(slotKey(input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps })

/** Séries gardées sur l'appareil, comme les trouverait l'app relancée. */
const queued = () => JSON.parse(localStorage.getItem(QUEUE) ?? '[]') as { setNumber: number }[]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-16T18:00:00Z'))
  localStorage.clear()
  db.clear()
  today.mounts = 0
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
  api.saveSet.mockImplementation(async (input: Slot & Values) => writeToDb(input))
  api.deleteSet.mockImplementation(async (input: Slot) => db.delete(slotKey(input.exerciseId, input.setNumber)))
  api.markSessionDone.mockResolvedValue(undefined)
  api.markSessionPartial.mockResolvedValue(undefined)
  return () => vi.useRealTimers()
})

test('Aujourd’hui, le contrôle de lancement et le mode séance lisent une seule fois le journal du jour', async () => {
  const user = userEvent.setup()
  render(<App />)

  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))

  expect(await screen.findByRole('button', { name: 'Valider la série 1' })).toBeVisible()
  expect(api.fetchSetsOfDay).toHaveBeenCalledTimes(1)
})

test('P1 : une série validée dans le mode séance reste sur l’iPhone quand un ancien renvoi répond', async () => {
  // Une série restée sur l'iPhone d'avant : elle repart au lancement, sur le réseau lent de la salle.
  localStorage.setItem(QUEUE, JSON.stringify([{ exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, programDayId: 'd1' }]))
  let open: () => void = () => {}
  const slow = new Promise<void>((resolve) => (open = resolve))
  let calls = 0
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    calls += 1
    if (calls === 1) await slow
    // Plus de réseau du tout : la série 2 ne part pas.
    if (input.setNumber === 2) throw new Error('Failed to fetch')
    writeToDb(input)
  })
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(calls).toBeGreaterThanOrEqual(1))

  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))
  await user.click(await screen.findByRole('button', { name: 'Valider la série 2' }))
  expect(queued()).toContainEqual(expect.objectContaining({ setNumber: 2 }))

  // L'ancien renvoi répond enfin.
  await act(async () => open())
  await waitFor(() => expect(db.has('presse#1')).toBe(true))

  // Si iOS ferme l'app maintenant, la série 2 doit être encore sur l'iPhone.
  expect(queued()).toContainEqual(expect.objectContaining({ setNumber: 2 }))
})

test('M1 : en revenant dans le mode séance, les réglages restent, même sans réseau', async () => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))
  await user.click(await screen.findByRole('button', { name: 'Augmenter la charge' }))
  expect(screen.getByRole('button', { name: 'Charge : 42,5 kg' })).toBeVisible()

  // Le réseau tombe, puis aller-retour par Aujourd'hui, qui relit la journée en redevenant visible.
  api.fetchNextProgramDay.mockRejectedValue(new Error('Failed to fetch'))
  api.fetchSetsOfDay.mockRejectedValue(new Error('Failed to fetch'))
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))

  expect(await screen.findByRole('button', { name: 'Charge : 42,5 kg' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Valider la série 1' })).toBeVisible()
  expect(screen.queryByText(/Chargement impossible/)).not.toBeInTheDocument()
  expect(today.mounts).toBe(1)
})

test('M1 : même en mode strict (effets lancés deux fois), le mode séance garde ses réglages', async () => {
  const user = userEvent.setup()
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))
  await user.click(await screen.findByRole('button', { name: 'Augmenter la charge' }))
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))
  await waitFor(() => expect(db.get('presse#1')).toEqual({ loadKg: 42.5, reps: 10 }))

  api.fetchNextProgramDay.mockRejectedValue(new Error('Failed to fetch'))
  api.fetchSetsOfDay.mockRejectedValue(new Error('Failed to fetch'))
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))
  expect(await screen.findByText('Aujourd’hui : 1 séries')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Commencer la séance' }))

  expect(await screen.findByRole('button', { name: 'Valider la série 2' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Charge : 42,5 kg' })).toBeVisible()
  expect(queued()).toEqual([])
})

test('relancée par iOS pendant le repos, l’app reprend sur l’exercice choisi dans « À suivre »', async () => {
  // La base date chaque série : au lancement, une séance en cours rouvre le mode séance.
  api.fetchSetsOfDay.mockImplementation(async () =>
    [...db.entries()].map(([key, values]) => {
      const [exerciseId, setNumber] = key.split('#')
      return { exerciseId, setNumber: Number(setNumber), ...values, performedAt: new Date().toISOString() }
    }),
  )
  const user = userEvent.setup()
  const first = render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))
  // Machine prise : Leg curl choisi dans « À suivre », deux séries sur trois, à trois minutes d'écart.
  await user.click(await screen.findByRole('button', { name: /^Leg curl allongé/ }))
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))
  vi.setSystemTime(new Date('2026-11-16T18:03:00Z'))
  await user.click(screen.getByRole('button', { name: 'Valider la série 2' }))
  await waitFor(() => expect(db.has('curl#2')).toBe(true))

  // iOS ferme l'app pendant le repos ; elle repart de son adresse de départ.
  first.unmount()
  window.history.replaceState(null, '', '#')
  vi.setSystemTime(new Date('2026-11-16T18:06:00Z'))
  render(<App />)

  expect(await screen.findByRole('heading', { level: 2, name: 'Leg curl allongé' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Valider la série 3' })).toBeVisible()
})
