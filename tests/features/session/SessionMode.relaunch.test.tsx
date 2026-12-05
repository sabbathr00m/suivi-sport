import { StrictMode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'

// La vraie coquille, le vrai journal de séance, le vrai contrôle de lancement et le vrai mode
// séance, comme dans sharedJournal.test.tsx : seul le réseau est simulé, par une base en mémoire.
// Relecture du 05/12 : l'exercice choisi hors de l'ordre est gardé sur l'appareil pour la journée,
// et l'app relancée par iOS reprend sur lui (F4) ; la confirmation de fin ne reste pas ouverte
// après « Terminer » (F2).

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
// Aujourd'hui lit le journal comme le vrai, et le relit en redevenant visible.
vi.mock('../../../src/features/today/TodayPage', async () => {
  const { useSessionLog } = await import('../../../src/features/session/useSessionLog')
  const { useRefreshOnReturn } = await import('../../../src/navigation/useRefreshOnReturn')
  return {
    TodayPage: ({ date, visible = true, nav }: { date: Date; visible?: boolean; nav: { startSession(): void } }) => {
      const log = useSessionLog(date)
      useRefreshOnReturn(visible, log.reload)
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

// La base date chaque série : au lancement, une séance en cours rouvre le mode séance.
const db = new Map<string, Values & { performedAt: string }>()
const slotKey = (exerciseId: string, setNumber: number) => `${exerciseId}#${setNumber}`
const writeToDb = (input: Slot & Values) =>
  db.set(slotKey(input.exerciseId, input.setNumber), {
    loadKg: input.loadKg,
    reps: input.reps,
    performedAt: new Date().toISOString(),
  })

const CONFIRMATION = 'Terminer la séance maintenant ? Les séries non faites resteront à faire.'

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
  api.saveSet.mockImplementation(async (input: Slot & Values) => writeToDb(input))
  api.deleteSet.mockImplementation(async (input: Slot) => db.delete(slotKey(input.exerciseId, input.setNumber)))
  api.markSessionDone.mockResolvedValue(undefined)
  api.markSessionPartial.mockResolvedValue(undefined)
  return () => vi.useRealTimers()
})

/** Le mode séance ouvert depuis Aujourd'hui, et la première série de presse arrivée en base. */
async function startAndLogFirstSet(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))
  await user.click(await screen.findByRole('button', { name: 'Valider la série 1' }))
  await waitFor(() => expect(db.has('presse#1')).toBe(true))
}

/** Le titre de la carte de l'exercice en cours. */
const heading = () => document.getElementById('exercice-en-cours')?.textContent

/** iOS a fermé l'app : elle repart de son adresse de départ, à l'heure `at`. */
async function relaunch(at: string, strict = false) {
  window.history.replaceState(null, '', '#')
  vi.setSystemTime(new Date(at))
  const app = <App />
  render(strict ? <StrictMode>{app}</StrictMode> : app)
  await waitFor(() => expect(screen.getByRole('button', { name: /^Valider la série/ })).toBeVisible())
}

test('F4 : même en mode strict (effets lancés deux fois), l’app relancée par iOS reprend sur l’exercice choisi hors de l’ordre', async () => {
  const user = userEvent.setup()
  const first = render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  await startAndLogFirstSet(user)
  // Machine prise : Leg curl choisi dans « À suivre », une série trois minutes plus tard.
  vi.setSystemTime(new Date('2026-11-16T18:03:00Z'))
  await user.click(screen.getByRole('button', { name: /^Leg curl allongé/ }))
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))
  await waitFor(() => expect(db.has('curl#1')).toBe(true))

  // iOS ferme l'app pendant le repos ; relancée, elle rouvre d'elle-même le mode séance.
  first.unmount()
  await relaunch('2026-11-16T18:06:00Z', true)

  expect(window.location.hash).toBe('#seance')
  expect(heading()).toBe('Leg curl allongé')
  expect(screen.getByRole('button', { name: /^Valider la série/ })).toHaveTextContent('Valider la série 2')
})

test('F4 : après un retour à l’ordre du programme dans « À suivre », l’app relancée reprend sur la presse, pas sur le leg curl', async () => {
  const user = userEvent.setup()
  const first = render(<App />)
  await startAndLogFirstSet(user)
  vi.setSystemTime(new Date('2026-11-16T18:03:00Z'))
  await user.click(screen.getByRole('button', { name: /^Leg curl allongé/ }))
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))
  await waitFor(() => expect(db.has('curl#1')).toBe(true))
  // La machine est libre : retour à la presse.
  await user.click(screen.getByRole('button', { name: /^Presse à cuisses/ }))
  expect(heading()).toBe('Presse à cuisses')

  first.unmount()
  await relaunch('2026-11-16T18:06:00Z')

  expect(heading()).toBe('Presse à cuisses')
})

test('F4 : l’exercice choisi terminé, l’app relancée reprend sur le premier exercice pas encore fait', async () => {
  const user = userEvent.setup()
  const first = render(<App />)
  await startAndLogFirstSet(user)
  await user.click(screen.getByRole('button', { name: /^Leg curl allongé/ }))
  // Les trois séries prévues du leg curl, à trois minutes d'écart : à la même heure, le second
  // toucher passerait pour un double toucher.
  for (const [n, at] of [
    [1, '18:03'],
    [2, '18:06'],
    [3, '18:09'],
  ] as const) {
    vi.setSystemTime(new Date(`2026-11-16T${at}:00Z`))
    await user.click(screen.getByRole('button', { name: `Valider la série ${n}` }))
  }
  await waitFor(() => expect(db.has('curl#3')).toBe(true))
  expect(localStorage.getItem('suivi-sport:exercice-choisi:2026-11-16')).toBeNull()
  expect(heading()).toBe('Presse à cuisses')

  first.unmount()
  await relaunch('2026-11-16T18:12:00Z')

  expect(heading()).toBe('Presse à cuisses')
  expect(screen.getByRole('button', { name: /^Valider la série/ })).toHaveTextContent('Valider la série 2')
})

test('F4 : un exercice choisi tard le lundi ne compte plus après minuit', async () => {
  // 23 h 50 à Paris.
  vi.setSystemTime(new Date('2026-11-16T22:50:00Z'))
  const user = userEvent.setup()
  render(<App />)
  await startAndLogFirstSet(user)
  await user.click(screen.getByRole('button', { name: /^Leg curl allongé/ }))
  expect(heading()).toBe('Leg curl allongé')

  // Mardi, 0 h 10 : l'app revient au premier plan.
  vi.setSystemTime(new Date('2026-11-16T23:10:00Z'))
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  // La base en mémoire ne distingue pas les jours : attendre que le journal du mardi soit lu, puis regarder.
  await waitFor(() => expect(api.fetchSetsOfDay).toHaveBeenLastCalledWith('2026-11-17'))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Valider la série/ })).toBeVisible())

  expect(heading()).toBe('Presse à cuisses')
})

test('F2 : lancée directement en mode séance, sans historique à remonter, la confirmation de fin ne reste pas ouverte après « Terminer »', async () => {
  window.history.replaceState(null, '', '#seance')
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Valider la série 1' }))
  await waitFor(() => expect(db.has('presse#1')).toBe(true))
  await user.click(screen.getByRole('button', { name: 'Terminer la séance' }))
  await user.click(screen.getByRole('button', { name: 'Terminer' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Commencer la séance' })).toBeVisible())

  // « Reprendre la séance » sur Aujourd'hui.
  await user.click(screen.getByRole('button', { name: 'Commencer la séance' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Valider la série 2' })).toBeVisible())

  expect(screen.queryByText(CONFIRMATION)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Terminer la séance' })).toBeVisible()
})
