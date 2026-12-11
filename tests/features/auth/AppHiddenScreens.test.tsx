import { StrictMode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'

// La vraie coquille et ses vrais écrans : Aujourd'hui (avec useTodayModel et useHealth), Parcourir
// (avec useBrowseModel) et le mode séance sur le journal partagé. Seuls les modules réseau sont
// simulés ; la vue d'Aujourd'hui est réduite à ses deux boutons, le Bilan et l'assistant sont
// absents. Relecture du 05/12 : cachés, Aujourd'hui et Parcourir ne relisent plus six mois de
// mesures de la montre à chaque retour dans l'app, mais une fois en redevenant visibles (X1) ; un
// écran caché mais gardé monté ferme ses feuilles (F1).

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

vi.mock('../../../src/features/session/sessionApi', () => api)
vi.mock('../../../src/features/health/healthApi', () => health)
vi.mock('../../../src/features/nutrition/nutritionApi', () => nutri)
vi.mock('../../../src/features/measurements/measurementsApi', () => measures)
vi.mock('../../../src/features/review/reviewApi', () => review)
vi.mock('../../../src/features/auth/useSession', () => ({
  useSession: () => ({ session: { user: { id: 'u1', email: 'moi@example.com' } } as unknown as Session, loading: false }),
}))
vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
// La page d'Aujourd'hui, son modèle et sa feuille des repas récurrents restent les vrais.
vi.mock('../../../src/features/today/TodayView', () => ({
  TodayView: ({ actions }: { actions: { startSession(): void; openQuickMeals(): void } }) => (
    <div>
      <button type="button" onClick={actions.startSession}>
        Commencer la séance
      </button>
      <button type="button" onClick={actions.openQuickMeals}>
        Créer mes repas
      </button>
    </div>
  ),
}))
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

const db = new Map<string, { loadKg: number | null; reps: number }>()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  // Lundi 16 novembre 2026, 19 h à Paris.
  vi.setSystemTime(new Date('2026-11-16T18:00:00Z'))
  localStorage.clear()
  document.body.style.overflow = ''
  window.history.replaceState(null, '', '#')
  ;[api, nutri, measures, review].forEach((group) => Object.values(group).forEach((fn) => fn.mockReset()))
  health.fetchHealth.mockReset()
  api.fetchNextProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDay.mockResolvedValue(programDay)
  db.clear()
  api.fetchSetsOfDay.mockImplementation(async () =>
    [...db.entries()].map(([key, values]) => {
      const [exerciseId, setNumber] = key.split('#')
      return { exerciseId, setNumber: Number(setNumber), ...values }
    }),
  )
  api.fetchLoadHistory.mockResolvedValue({})
  api.saveSet.mockImplementation(
    async (input: { exerciseId: string; setNumber: number; loadKg: number | null; reps: number }) =>
      db.set(`${input.exerciseId}#${input.setNumber}`, { loadKg: input.loadKg, reps: input.reps }),
  )
  api.deleteSet.mockImplementation(async (input: { exerciseId: string; setNumber: number }) =>
    db.delete(`${input.exerciseId}#${input.setNumber}`),
  )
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
  return () => vi.useRealTimers()
})

/** Retour dans l'app (l'iPhone déverrouillé) : la page redevient visible. */
const resume = async () => {
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

/** Lectures de la montre pendant le mode séance, puis à chaque retour sur Aujourd'hui et sur Parcourir. */
async function scenario() {
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))
  await screen.findByRole('button', { name: 'Valider la série 1' })
  await waitFor(() => expect(health.fetchHealth).toHaveBeenCalled())
  health.fetchHealth.mockClear()

  // Trois déverrouillages entre deux séries.
  for (let i = 0; i < 3; i++) await resume()
  const duringSession = health.fetchHealth.mock.calls.length

  // Retour à Aujourd'hui par le bouton de l'en-tête : une seule lecture, fraîche (Aujourd'hui relit
  // en redevenant visible).
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))
  await screen.findByRole('button', { name: 'Créer mes repas' })
  await act(async () => {})
  const onLeaving = health.fetchHealth.mock.calls.map((call) => call[1] ?? null)
  health.fetchHealth.mockClear()

  // Un déverrouillage sur Aujourd'hui : Aujourd'hui relit, Parcourir, caché, ne relit pas.
  await resume()
  const resumeOnToday = health.fetchHealth.mock.calls.length
  health.fetchHealth.mockClear()

  // Parcourir affiché : une lecture en redevenant visible ; un déverrouillage là : seul Parcourir relit.
  await user.click(screen.getByRole('button', { name: 'Parcourir' }))
  await act(async () => {})
  const onBrowseReturn = health.fetchHealth.mock.calls.length
  health.fetchHealth.mockClear()
  await resume()
  const resumeOnBrowse = health.fetchHealth.mock.calls.length

  return { duringSession, onLeaving, resumeOnToday, onBrowseReturn, resumeOnBrowse }
}

test('X1 : cachés, Aujourd’hui et Parcourir ne relisent pas les mesures de la montre à chaque retour dans l’app ; chacun les relit une fois en redevenant visible', async () => {
  render(<App />)

  const counts = await scenario()

  expect(counts).toEqual({ duringSession: 0, onLeaving: [{ fresh: true }], resumeOnToday: 1, onBrowseReturn: 1, resumeOnBrowse: 1 })
})

test('X1 : même en mode strict (effets lancés deux fois), les mêmes lectures des mesures de la montre', async () => {
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  )

  const counts = await scenario()

  expect(counts).toEqual({ duringSession: 0, onLeaving: [{ fresh: true }], resumeOnToday: 1, onBrowseReturn: 1, resumeOnBrowse: 1 })
})

// Les pesées arrivent d'Apple Santé pendant que l'app dort (11/12/2026) : Aujourd'hui et Parcourir
// les relisent au retour dans l'app, mais seulement affichés, comme la montre.
test('X1 : les pesées suivent la même règle, cachés Aujourd’hui et Parcourir ne les relisent pas au retour dans l’app ; chacun les relit une fois en redevenant visible', async () => {
  render(<App />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))
  await screen.findByRole('button', { name: 'Valider la série 1' })
  await waitFor(() => expect(measures.fetchWeighIns).toHaveBeenCalled())
  measures.fetchWeighIns.mockClear()
  const reads = () => measures.fetchWeighIns.mock.calls.length

  // Trois déverrouillages entre deux séries.
  for (let i = 0; i < 3; i++) await resume()
  const duringSession = reads()

  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))
  await screen.findByRole('button', { name: 'Créer mes repas' })
  await act(async () => {})
  const onLeaving = reads()
  measures.fetchWeighIns.mockClear()

  await resume()
  const resumeOnToday = reads()
  measures.fetchWeighIns.mockClear()

  await user.click(screen.getByRole('button', { name: 'Parcourir' }))
  await act(async () => {})
  const onBrowseReturn = reads()
  measures.fetchWeighIns.mockClear()
  await resume()
  const resumeOnBrowse = reads()

  expect({ duringSession, onLeaving, resumeOnToday, onBrowseReturn, resumeOnBrowse }).toEqual({
    duringSession: 0,
    onLeaving: 1,
    resumeOnToday: 1,
    onBrowseReturn: 1,
    resumeOnBrowse: 1,
  })
})

test('F1 : en mode strict, la feuille ouverte d’Aujourd’hui se ferme quand le geste avant rouvre le mode séance, et ne revient pas au retour', async () => {
  const user = userEvent.setup()
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))
  await screen.findByRole('button', { name: 'Valider la série 1' })
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))
  await user.click(await screen.findByRole('button', { name: 'Créer mes repas' }))
  expect(screen.getByRole('dialog', { name: 'Repas récurrents' })).toBeVisible()
  expect(document.body.style.overflow).toBe('hidden')

  // Le bord droit de l'écran : le mode séance, encore dans l'historique.
  await act(async () => window.history.forward())
  await waitFor(() => expect(screen.getByRole('button', { name: 'Valider la série 1' })).toBeVisible())
  expect(document.body.style.overflow).toBe('')
  expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument()

  // De nouveau le geste retour : Aujourd'hui répond, sans feuille restée ouverte.
  await act(async () => window.history.back())
  await waitFor(() => expect(screen.getByRole('button', { name: 'Créer mes repas' })).toBeVisible())
  expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument()
  expect(document.body.style.overflow).toBe('')
})

test('F1 : en mode strict, avec le vrai journal, le geste retour depuis la feuille « Série 1 » ne fige pas Aujourd’hui, et le mode séance rouvert ne la remontre pas', async () => {
  const user = userEvent.setup()
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))
  await user.click(await screen.findByRole('button', { name: 'Valider la série 1' }))
  await user.click(await screen.findByRole('button', { name: 'Série 1, faite' }))
  expect(screen.getByRole('dialog', { name: 'Série 1' })).toBeVisible()
  expect(document.body.style.overflow).toBe('hidden')

  // Le bord gauche de l'écran : un popstate, sans passer par le bouton « Retour » du mode séance.
  await act(async () => window.history.back())
  await waitFor(() => expect(screen.getByRole('button', { name: 'Créer mes repas' })).toBeVisible())
  expect(document.body.style.overflow).toBe('')
  expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument()

  // Échap sur Aujourd'hui ne ferme rien de caché, et le mode séance rouvert ne remontre pas la feuille.
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'Commencer la séance' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Valider la série 2' })).toBeVisible())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
