import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'

// La feuille Profil, démontée par le mode séance, revient sous l'assistant resté ouvert au retour à
// Aujourd'hui : deux feuilles superposées, dont la première ouverte (l'assistant) se ferme la
// première. Une fois les deux fermées, la page doit défiler de nouveau, pas rester figée (relecture
// finale du 05/12, SHELL-1). La vraie coquille, les vraies feuilles (Sheet, ProfileSheet, ChatPanel)
// et le vrai mode séance ; seuls les modules réseau sont simulés. La vue d'Aujourd'hui est réduite à
// ses boutons, comme dans AppHiddenScreens.test.tsx, dont le « Profil » de son en-tête.

const api = vi.hoisted(() => ({
  fetchNextProgramDay: vi.fn(),
  fetchProgramDay: vi.fn(),
  fetchSetsOfDay: vi.fn(),
  fetchLoadHistory: vi.fn(),
  saveSet: vi.fn(),
  markSessionDone: vi.fn(),
  deleteSet: vi.fn(),
  markSessionPartial: vi.fn(),
  fetchProgramDays: vi.fn(),
  fetchSessions: vi.fn(),
  fetchTrainingHistory: vi.fn(),
}))
const health = vi.hoisted(() => ({ fetchHealth: vi.fn(), clearHealthCache: vi.fn(), HEALTH_VIEW_DAYS: 183 }))
const nutri = vi.hoisted(() => ({
  fetchProfile: vi.fn(),
  fetchDay: vi.fn(),
  fetchNutritionRange: vi.fn(),
  fetchFirstNutritionDay: vi.fn(),
  saveDay: vi.fn(),
  saveQuickMeals: vi.fn(),
  declareDeviation: vi.fn(),
}))
const measures = vi.hoisted(() => ({
  fetchMeasurements: vi.fn(),
  fetchWeighIns: vi.fn(),
  saveWeighIn: vi.fn(),
  saveTapeMeasurement: vi.fn(),
}))
const review = vi.hoisted(() => ({ fetchProposals: vi.fn(), fetchReview: vi.fn() }))
const chat = vi.hoisted(() => ({ ask: vi.fn(), fetchExerciseContext: vi.fn(), saveMessages: vi.fn() }))

vi.mock('../../../src/features/session/sessionApi', () => api)
vi.mock('../../../src/features/health/healthApi', () => health)
vi.mock('../../../src/features/nutrition/nutritionApi', () => nutri)
vi.mock('../../../src/features/measurements/measurementsApi', () => measures)
vi.mock('../../../src/features/review/reviewApi', () => review)
vi.mock('../../../src/features/chat/chatApi', () => chat)
vi.mock('../../../src/features/auth/useSession', () => ({
  useSession: () => ({ session: { user: { id: 'u1', email: 'moi@example.com' } } as unknown as Session, loading: false }),
}))
vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn(), updateUser: vi.fn() } } }))
// La page d'Aujourd'hui et son en-tête de chargement restent les vrais ; la vue chargée garde le
// bouton « Profil » de son en-tête et « Commencer la séance ».
vi.mock('../../../src/features/today/TodayView', () => ({
  TodayView: ({ actions }: { actions: { startSession(): void; openProfile(): void } }) => (
    <div>
      <button type="button" aria-label="Profil" onClick={actions.openProfile}>
        Profil
      </button>
      <button type="button" onClick={actions.startSession}>
        Commencer la séance
      </button>
    </div>
  ),
}))
vi.mock('../../../src/features/review/ReviewPage', () => ({ ReviewPage: () => null }))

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

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  // Lundi 16 novembre 2026, 19 h à Paris.
  vi.setSystemTime(new Date('2026-11-16T18:00:00Z'))
  localStorage.clear()
  document.body.style.overflow = ''
  window.history.replaceState(null, '', '#')
  ;[api, nutri, measures, review, chat].forEach((group) => Object.values(group).forEach((fn) => fn.mockReset()))
  health.fetchHealth.mockReset()
  api.fetchNextProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDay.mockResolvedValue(programDay)
  api.fetchSetsOfDay.mockResolvedValue([])
  api.fetchLoadHistory.mockResolvedValue({})
  api.saveSet.mockResolvedValue(undefined)
  api.fetchProgramDays.mockResolvedValue([{ id: 'd1', weekday: 1, name: 'Bas du corps A', exerciseCount: 2 }])
  api.fetchSessions.mockResolvedValue([])
  api.fetchTrainingHistory.mockResolvedValue({ sessions: [], sets: [] })
  health.fetchHealth.mockResolvedValue({ daily: [], nights: [], lastSyncAt: null, stepsReceivedAt: {} })
  nutri.fetchProfile.mockResolvedValue({ proteinTargetG: 120, quickMeals: [] })
  nutri.fetchDay.mockResolvedValue(null)
  nutri.fetchNutritionRange.mockResolvedValue([])
  nutri.fetchFirstNutritionDay.mockResolvedValue(null)
  measures.fetchMeasurements.mockResolvedValue([])
  measures.fetchWeighIns.mockResolvedValue([])
  review.fetchProposals.mockResolvedValue({ pending: [], history: [] })
  review.fetchReview.mockResolvedValue(null)
  chat.fetchExerciseContext.mockResolvedValue(null)
  chat.saveMessages.mockResolvedValue(undefined)
  return () => vi.useRealTimers()
})

/** L'assistant fermé, puis le profil revenu sous lui : la première feuille ouverte d'abord. */
async function closeAssistantThenProfile(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(screen.getByRole('dialog', { name: 'Assistant' })).getByRole('button', { name: 'Fermer' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Profil' })).getByRole('button', { name: 'Fermer' }))
}

test('le profil ouvert, le mode séance rouvert d’un geste avant, l’assistant, puis le geste retour : les deux feuilles fermées, la page défile de nouveau', async () => {
  const user = userEvent.setup()
  render(<App />)

  // Une séance commencée, puis le retour à Aujourd'hui par le bouton de l'en-tête.
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))
  await screen.findByRole('button', { name: 'Valider la série 1' })
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Commencer la séance' })).toBeVisible())

  // Le profil, depuis l'en-tête d'Aujourd'hui.
  await user.click(screen.getByRole('button', { name: 'Profil' }))
  expect(screen.getByRole('dialog', { name: 'Profil' })).toBeVisible()

  // Le bord droit de l'écran : le mode séance, encore dans l'historique. Le profil s'efface.
  await act(async () => window.history.forward())
  await waitFor(() => expect(screen.getByRole('button', { name: 'Valider la série 1' })).toBeVisible())
  expect(screen.queryByRole('dialog', { name: 'Profil' })).not.toBeInTheDocument()

  // L'assistant du mode séance (« Remplacer cet exercice »).
  await user.click(screen.getByRole('button', { name: 'Assistant' }))
  expect(screen.getByRole('dialog', { name: 'Assistant' })).toBeVisible()

  // Le bord gauche de l'écran, pour quitter l'assistant : Aujourd'hui revient, et le profil avec lui,
  // sous l'assistant resté ouvert.
  await act(async () => window.history.back())
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Profil' })).toBeInTheDocument())
  expect(document.body.style.overflow).toBe('hidden')

  await closeAssistantThenProfile(user)

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  // Plus aucune feuille : la page d'Aujourd'hui doit défiler de nouveau.
  expect(document.body.style.overflow).toBe('')
})

test('relancée par iOS en pleine séance : le profil touché pendant le chargement, le mode séance rouvert de lui-même, l’assistant, le geste retour ; les deux feuilles fermées, la page défile de nouveau', async () => {
  // Une série de presse arrivée en base il y a cinq minutes : au lancement, la séance rouvre.
  // Le réseau est lent : chaque lecture des séries du jour attend qu'on la libère.
  let stored: unknown[] | null = null
  const waiting: ((sets: unknown[]) => void)[] = []
  api.fetchSetsOfDay.mockImplementation(() =>
    stored ? Promise.resolve(stored) : new Promise((resolve) => waiting.push(resolve)),
  )
  const answer = (sets: unknown[]) => {
    stored = sets
    waiting.splice(0).forEach((resolve) => resolve(sets))
  }
  const user = userEvent.setup()
  render(<App />)

  // Pendant le chargement de la journée : l'en-tête d'Aujourd'hui, et son bouton « Profil ».
  await user.click(await screen.findByRole('button', { name: 'Profil' }))
  expect(screen.getByRole('dialog', { name: 'Profil' })).toBeVisible()

  // Le journal arrive : le contrôle de lancement rouvre le mode séance.
  await act(async () =>
    answer([{ exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, performedAt: '2026-11-16T17:55:00.000Z' }]),
  )
  await waitFor(() => expect(screen.getByRole('button', { name: 'Valider la série 2' })).toBeVisible())
  expect(window.location.hash).toBe('#seance')

  // L'assistant, puis le bord gauche de l'écran pour le quitter.
  await user.click(screen.getByRole('button', { name: 'Assistant' }))
  await act(async () => window.history.back())
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Profil' })).toBeInTheDocument())
  expect(document.body.style.overflow).toBe('hidden')

  await closeAssistantThenProfile(user)

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(document.body.style.overflow).toBe('')
})
