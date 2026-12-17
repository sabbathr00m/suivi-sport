import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'
import type { ReviewState } from '../../../src/features/review/useWeeklyReview'
import type { SessionLog } from '../../../src/features/session/types'

// La coquille garde ses écrans montés, cachés : le mode séance sous les onglets, les onglets sous le
// mode séance. Une feuille ouverte dans un écran qui se cache se ferme, sinon elle laisse figée la
// page affichée à sa place (relecture du 05/12). Les vrais écrans et la vraie feuille (Sheet) ;
// seules leurs données sont simulées.

const data = vi.hoisted(() => ({ log: null as unknown as SessionLog, endSession: vi.fn() }))

vi.mock('../../../src/features/auth/useSession', () => ({
  useSession: () => ({ session: { user: { id: 'u1', email: 'moi@example.com' } } as unknown as Session, loading: false }),
}))
vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
vi.mock('../../../src/features/session/useSessionLog', () => ({ useSessionLog: () => data.log }))
vi.mock('../../../src/features/today/useTodayModel', () => ({
  useTodayModel: () => ({
    model: {},
    incomplete: false,
    retry: () => {},
    addMeal: () => {},
    programDay: null,
    quickMeals: [],
    saveQuickMeals: () => {},
    saveMeasurement: async () => true,
    retryPending: async () => {},
  }),
}))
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
// Bilan sans aucune saisie : il propose la première pesée.
vi.mock('../../../src/features/review/useWeeklyReview', () => ({
  useWeeklyReview: (): ReviewState => ({
    loading: false,
    error: false,
    reload: () => {},
    empty: true,
    firstReviewOn: null,
    stats: null,
    weekWeighIn: null,
    signals: [],
    names: {},
    repSpans: {},
    proposals: [],
    generating: false,
    generationError: null,
    weekPassed: false,
    retryGeneration: () => {},
    commentary: [],
    established: false,
    sync: 'never',
    waitingForSync: false,
    establishNow: () => {},
    accept: async () => {},
    refuse: async () => {},
  }),
}))
vi.mock('../../../src/features/measurements/useMeasurements', () => ({
  useMeasurements: () => ({
    loading: false,
    error: null,
    measurements: [],
    weighIns: [],
    lastWeighIn: null,
    trendKgPerWeek: null,
    waist: { lastCm: null, deltaCm4Weeks: null },
    save: async () => true,
    reload: () => {},
  }),
}))
vi.mock('../../../src/features/browse/BrowsePage', () => ({ BrowsePage: () => null }))
vi.mock('../../../src/features/chat/ChatPanel', () => ({ ChatPanel: () => null }))

import App from '../../../src/App'

const CONFIRMATION = 'Terminer la séance maintenant ? Les séries non faites resteront à faire.'

const exercise = { unit: 'reps', tracksLoad: true, equipment: 'Machine', note: null, lastLoad: 40, suggestedLoad: null } as const

beforeEach(() => {
  window.history.replaceState(null, '', '#')
  localStorage.clear()
  document.body.style.overflow = ''
  data.endSession.mockReset()
  // Une série de presse faite, sans heure : le lancement ne rouvre pas le mode séance.
  data.log = {
    loading: false,
    error: false,
    reload: () => {},
    day: {
      id: 'd1',
      name: 'Bas du corps A',
      weekday: 1,
      exercises: [
        { ...exercise, exerciseId: 'presse', name: 'Presse à cuisses', position: 1, targetSets: 4, targetReps: 10 },
        { ...exercise, exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12 },
      ],
    },
    sets: [{ key: 'k1', exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, sync: 'synced' }],
    logSet: async () => {},
    retryFailed: async () => {},
    updateSet: async () => {},
    deleteLastSet: async () => {},
    deleteError: null,
    ended: false,
    endSession: data.endSession,
    lastSetAt: null,
    queuedElsewhere: 0,
    earlierSent: 0,
  }
})

/** Le mode séance ouvert depuis Aujourd'hui, puis quitté par son bouton « Retour ». */
async function openThenLeaveSession(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Commencer la séance' }))
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))
}

test('le geste retour du système, la feuille « Série 1 » ouverte : Aujourd’hui n’est pas figé', async () => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Commencer la séance' }))
  await user.click(screen.getByRole('button', { name: 'Série 1, faite' }))
  expect(document.body.style.overflow).toBe('hidden')

  // Le bord gauche de l'écran : un popstate, sans passer par le bouton « Retour » du mode séance.
  await act(async () => window.history.back())
  await waitFor(() => expect(screen.getByRole('button', { name: 'Commencer la séance' })).toBeVisible())

  expect(document.body.style.overflow).toBe('')
  expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument()
  // Rouvert, le mode séance ne remontre pas la feuille.
  await user.click(screen.getByRole('button', { name: 'Commencer la séance' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('une feuille d’Aujourd’hui ouverte quand le geste avant rouvre le mode séance ne fige pas la séance', async () => {
  const user = userEvent.setup()
  render(<App />)
  await openThenLeaveSession(user)
  await user.click(await screen.findByRole('button', { name: 'Créer mes repas' }))
  expect(screen.getByRole('dialog', { name: 'Repas récurrents' })).toBeVisible()

  // Le bord droit de l'écran : le mode séance, encore dans l'historique.
  await act(async () => window.history.forward())
  await waitFor(() => expect(screen.getByRole('button', { name: 'Valider la série 2' })).toBeVisible())

  expect(document.body.style.overflow).toBe('')
  expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument()
})

test('la première pesée du Bilan ouverte quand le geste avant rouvre le mode séance ne fige pas la séance', async () => {
  const user = userEvent.setup()
  render(<App />)
  await openThenLeaveSession(user)
  await user.click(await screen.findByRole('button', { name: 'Bilan' }))
  await user.click(screen.getByRole('button', { name: 'Faire ma première pesée' }))
  expect(screen.getByRole('dialog', { name: 'Nouvelle mesure' })).toBeVisible()

  await act(async () => window.history.forward())
  await waitFor(() => expect(screen.getByRole('button', { name: 'Valider la série 2' })).toBeVisible())

  expect(document.body.style.overflow).toBe('')
  expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument()
})

test('après « Terminer », le mode séance rouvert propose « Terminer la séance », pas la confirmation', async () => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Commencer la séance' }))
  await user.click(screen.getByRole('button', { name: 'Terminer la séance' }))
  await user.click(screen.getByRole('button', { name: 'Terminer' }))
  expect(data.endSession).toHaveBeenCalledTimes(1)

  // « Reprendre la séance » sur Aujourd'hui.
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))

  expect(screen.getByRole('button', { name: 'Terminer la séance' })).toBeVisible()
  expect(screen.queryByText(CONFIRMATION)).not.toBeInTheDocument()
})

test('quitté par le geste retour pendant la confirmation de fin, le mode séance rouvert ne la montre plus', async () => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Commencer la séance' }))
  await user.click(screen.getByRole('button', { name: 'Terminer la séance' }))

  await act(async () => window.history.back())
  await user.click(await screen.findByRole('button', { name: 'Commencer la séance' }))

  expect(screen.getByRole('button', { name: 'Terminer la séance' })).toBeVisible()
  expect(screen.queryByText(CONFIRMATION)).not.toBeInTheDocument()
  expect(data.endSession).not.toHaveBeenCalled()
})
