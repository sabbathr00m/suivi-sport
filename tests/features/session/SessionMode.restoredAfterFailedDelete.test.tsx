import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'

// Revue finale du 05/12 (journal-3), à travers l'interface : la vraie coquille, le vrai journal
// partagé et le vrai mode séance ; seul le réseau est simulé. La série 2 est corrigée (requête qui
// traîne), puis supprimée ; le réseau tombe, la correction puis la suppression échouent, et la série
// revient. Elle revenait cochée « faite », sans « Renvoyer », et le retour du réseau ne l'envoyait
// pas : elle doit se montrer « non synchronisée », comptée en attente, et repartir sans geste.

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
// Aujourd'hui lit le journal partagé comme le vrai, et le relit en redevenant visible.
vi.mock('../../../src/features/today/TodayPage', async () => {
  const { useSessionLog } = await import('../../../src/features/session/useSessionLog')
  const { useRefreshOnReturn } = await import('../../../src/navigation/useRefreshOnReturn')
  return {
    TodayPage: ({ date, visible = true, nav }: { date: Date; visible?: boolean; nav: { startSession(): void } }) => {
      const log = useSessionLog(date)
      useRefreshOnReturn(visible, log.reload)
      return (
        <button type="button" onClick={nav.startSession}>
          Commencer la séance
        </button>
      )
    },
  }
})
vi.mock('../../../src/features/browse/BrowsePage', () => ({ BrowsePage: () => null }))
vi.mock('../../../src/features/review/ReviewPage', () => ({ ReviewPage: () => null }))
vi.mock('../../../src/features/chat/ChatPanel', () => ({ ChatPanel: () => null }))

import App from '../../../src/App'

const base = { unit: 'reps', tracksLoad: true, equipment: 'Machine', note: null, targetLoadKg: null }
const programDay = {
  id: 'd1',
  name: 'Bas du corps A',
  weekday: 1,
  versionCreatedAt: '2026-11-01T10:00:00+00:00',
  exercises: [
    { ...base, exerciseId: 'presse', name: 'Presse à cuisses', position: 1, targetSets: 4, targetReps: 10 },
    { ...base, exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12 },
  ],
}

/** La base simulée : une série par exercice et par numéro. */
const db = new Map<string, Values>()
const slotKey = (exerciseId: string, setNumber: number) => `${exerciseId}#${setNumber}`
/** Le réseau de la salle : coupé, toute requête échoue (« Load failed »). */
let online = true

function failIfOffline() {
  if (!online) throw new TypeError('Load failed')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  // Lundi 16 novembre 2026, 19 h à Paris.
  vi.setSystemTime(new Date('2026-11-16T18:00:00Z'))
  online = true
  localStorage.clear()
  db.clear()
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
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    failIfOffline()
    db.set(slotKey(input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps })
  })
  api.deleteSet.mockImplementation(async (input: Slot) => {
    failIfOffline()
    db.delete(slotKey(input.exerciseId, input.setNumber))
  })
  api.markSessionDone.mockResolvedValue(undefined)
  api.markSessionPartial.mockResolvedValue(undefined)
  return () => vi.useRealTimers()
})

test('revenue après une suppression ratée, la série dont la correction a échoué se montre « non synchronisée », avec « Renvoyer », et part au retour du réseau', async () => {
  db.set(slotKey('presse', 1), { loadKg: 40, reps: 10 })
  db.set(slotKey('presse', 2), { loadKg: 40, reps: 10 })
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))

  // Pastille 2, 8 répétitions, « Enregistrer » : la requête traîne.
  let failCorrection: () => void = () => {}
  api.saveSet.mockImplementationOnce(
    () => new Promise<void>((_, reject) => (failCorrection = () => reject(new TypeError('Load failed')))),
  )
  await user.click(await screen.findByRole('button', { name: 'Série 2, faite' }))
  const sheet = within(screen.getByRole('dialog', { name: 'Série 2' }))
  await user.click(sheet.getByRole('button', { name: 'Diminuer les répétitions' }))
  await user.click(sheet.getByRole('button', { name: 'Diminuer les répétitions' }))
  expect(sheet.getByRole('button', { name: 'Répétitions : 8 rép.' })).toBeVisible()
  await user.click(sheet.getByRole('button', { name: 'Enregistrer' }))

  // Aussitôt, pastille 2 de nouveau, « Supprimer la série ».
  await user.click(await screen.findByRole('button', { name: 'Série 2, faite' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Série 2' })).getByRole('button', { name: 'Supprimer la série' }))

  // Le réseau tombe : la correction échoue, puis la suppression.
  online = false
  await act(async () => {
    failCorrection()
  })
  expect(await screen.findByText('La série n’a pas été supprimée. Vérifiez le réseau, puis réessayez.')).toBeVisible()

  // La série 2 est revenue, et sa correction n'est pas en base : l'écran le dit, et propose de la renvoyer.
  expect(screen.getByRole('button', { name: 'Série 2, non synchronisée' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Série 2, faite' })).not.toBeInTheDocument()
  expect(screen.getByText(/1 série en attente/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Renvoyer' })).toBeVisible()
  expect(db.get(slotKey('presse', 2))).toEqual({ loadKg: 40, reps: 10 })

  // Le réseau revient : ce qui attend repart, sans geste.
  online = true
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(db.get(slotKey('presse', 2))).toEqual({ loadKg: 40, reps: 8 }))
  expect(await screen.findByRole('button', { name: 'Série 2, faite' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Renvoyer' })).not.toBeInTheDocument()
})
