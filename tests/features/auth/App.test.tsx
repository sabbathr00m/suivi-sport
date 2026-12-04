import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
  value: { session: null as Session | null, loading: false },
}))
const signOut = vi.hoisted(() => vi.fn())
// Séance du jour lue au lancement, pour rouvrir le mode séance s'il le faut.
const sessionLog = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))

vi.mock('../../../src/features/auth/useSession', () => ({ useSession: () => state.value }))
vi.mock('../../../src/features/session/useSessionLog', () => ({ useSessionLog: () => sessionLog.value }))
vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth: { signOut } } }))
// Les écrans ont leurs propres tests : ici, seule la coquille compte.
vi.mock('../../../src/features/session/SessionMode', () => ({ SessionMode: () => <p>Mode séance</p> }))
vi.mock('../../../src/features/today/TodayPage', () => ({
  TodayPage: ({ nav }: { nav: { openProfile(): void } }) => (
    <div>
      <p>Écran Aujourd’hui</p>
      <button type="button" onClick={nav.openProfile}>
        Profil
      </button>
    </div>
  ),
}))
vi.mock('../../../src/features/measurements/BodyDetail', () => ({
  BodyDetail: ({ backLabel }: { backLabel: string }) => <p>Détail Corps, retour vers {backLabel}</p>,
}))
vi.mock('../../../src/features/nutrition/ProteinDetail', () => ({
  ProteinDetail: ({ backLabel }: { backLabel: string }) => <p>Détail Protéines, retour vers {backLabel}</p>,
}))
vi.mock('../../../src/features/browse/TrainingDetail', () => ({
  TrainingDetail: ({ backLabel }: { backLabel: string }) => <p>Détail Entraînement, retour vers {backLabel}</p>,
}))
vi.mock('../../../src/features/review/ReviewPage', () => ({
  ReviewPage: ({ active, onDiscuss }: { active: boolean; onDiscuss(context: unknown): void }) => (
    <div>
      <p>Écran Bilan</p>
      <p>{active ? 'Bilan affiché' : 'Bilan caché'}</p>
      <button
        type="button"
        onClick={() =>
          onDiscuss({
            kind: 'proposal',
            proposalId: 'p1',
            proposalKind: 'load',
            title: 'Charge de travail · Presse à cuisses : 36 kg',
            rationale: 'Trois séances à 40 kg sans valider.',
          })
        }
      >
        Discuter de la proposition
      </button>
    </div>
  ),
}))
// L'assistant a ses propres tests : ici, seul compte ce que l'app lui confie.
vi.mock('../../../src/features/chat/ChatPanel', () => ({
  ChatPanel: ({ title, context }: { title: string; context: { title?: string } }) => (
    <div role="dialog" aria-label={title}>
      {context.title}
    </div>
  ),
}))
vi.mock('../../../src/features/browse/BrowsePage', () => ({ BrowsePage: () => <p>Écran Parcourir</p> }))
vi.mock('../../../src/features/browse/SleepDetail', () => ({
  SleepDetail: ({ backLabel }: { backLabel: string }) => <p>Détail Sommeil, retour vers {backLabel}</p>,
}))
vi.mock('../../../src/features/browse/ActivityDetail', () => ({ ActivityDetail: () => <p>Détail Activité</p> }))
vi.mock('../../../src/features/browse/HeartDetail', () => ({ HeartDetail: () => <p>Détail Cœur</p> }))

import App from '../../../src/App'

const signedIn = () =>
  ({ user: { id: 'u1', email: 'moi@example.com' } }) as unknown as Session

const noSession = { loading: false, error: false, day: null, sets: [], ended: false, lastSetAt: null }

/** Séance du lundi commencée : 3 séries de presse sur 4, la dernière il y a 30 minutes. */
const startedSession = (ended: boolean) => ({
  ...noSession,
  ended,
  day: { id: 'd1', name: 'Bas du corps A', weekday: 1, exercises: [{ exerciseId: 'presse', targetSets: 4 }] },
  sets: [1, 2, 3].map((n) => ({ key: `k${n}`, exerciseId: 'presse', setNumber: n, loadKg: 40, reps: 10, sync: 'synced' })),
  lastSetAt: new Date(Date.now() - 30 * 60_000).toISOString(),
})

beforeEach(() => {
  signOut.mockReset()
  window.history.replaceState(null, '', '#')
  sessionLog.value = noSession
})

test('affiche la page de connexion quand la session est nulle', () => {
  state.value = { session: null, loading: false }

  render(<App />)

  expect(screen.getByRole('button', { name: 'Se connecter' })).toBeInTheDocument()
})

test('n affiche ni connexion ni application pendant le chargement', () => {
  state.value = { session: null, loading: true }

  render(<App />)

  expect(screen.queryByRole('button', { name: 'Se connecter' })).not.toBeInTheDocument()
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
})

test('affiche les trois onglets quand une session existe', () => {
  state.value = { session: signedIn(), loading: false }

  render(<App />)

  const tabs = within(screen.getByRole('navigation', { name: 'Sections' })).getAllByRole('button')
  expect(tabs.map((tab) => tab.textContent)).toEqual(['Aujourd’hui', 'Parcourir', 'Bilan'])
  expect(tabs[0]).toHaveAttribute('aria-current', 'page')
  expect(screen.queryByRole('button', { name: 'Se connecter' })).not.toBeInTheDocument()
})

test('le profil propose de définir le mot de passe du compte connecté', async () => {
  const user = userEvent.setup()
  state.value = { session: signedIn(), loading: false }

  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Profil' }))

  expect(within(screen.getByRole('dialog', { name: 'Profil' })).getByLabelText('Compte')).toHaveValue('moi@example.com')
})

test('la déconnexion demande une confirmation', async () => {
  const user = userEvent.setup()
  state.value = { session: signedIn(), loading: false }

  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Profil' }))
  await user.click(screen.getByRole('button', { name: 'Se déconnecter' }))
  expect(signOut).not.toHaveBeenCalled()
  expect(screen.getByText('Se déconnecter de ce compte ?')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Se déconnecter' }))
  expect(signOut).toHaveBeenCalledTimes(1)
})

test('changer d’onglet affiche l’écran de cet onglet', async () => {
  const user = userEvent.setup()
  state.value = { session: signedIn(), loading: false }

  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Bilan' }))

  expect(screen.getByText('Écran Bilan')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Bilan' })).toHaveAttribute('aria-current', 'page')
})

test('au lancement, une séance en cours rouvre le mode séance', async () => {
  state.value = { session: signedIn(), loading: false }
  sessionLog.value = startedSession(false)

  render(<App />)

  await waitFor(() => expect(window.location.hash).toBe('#seance'))
  expect(screen.getByText('Mode séance')).toBeInTheDocument()
})

test('une séance arrêtée ne rouvre pas le mode séance', async () => {
  state.value = { session: signedIn(), loading: false }
  sessionLog.value = startedSession(true)

  render(<App />)

  expect(await screen.findByText('Écran Aujourd’hui')).toBeInTheDocument()
  expect(window.location.hash).not.toBe('#seance')
})

test('le mode séance s’affiche en plein écran, sans barre d’onglets', () => {
  state.value = { session: signedIn(), loading: false }
  window.history.replaceState(null, '', '#seance')

  render(<App />)

  expect(screen.getByText('Mode séance')).toBeVisible()
  expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument()
  // Les onglets restent montés dessous, cachés : en revenir ne les recharge pas.
  expect(screen.getByText('Écran Aujourd’hui')).not.toBeVisible()
})

test('un détail s’ouvre dans son onglet, son retour porte le nom de l’onglet', () => {
  state.value = { session: signedIn(), loading: false }
  window.history.replaceState(null, '', '#parcourir/sommeil')

  render(<App />)

  expect(screen.getByText('Détail Sommeil, retour vers Parcourir')).toBeVisible()
  // La page de l'onglet reste montée dessous, cachée.
  expect(screen.getByText('Écran Parcourir')).not.toBeVisible()
  expect(screen.getByRole('navigation', { name: 'Sections' })).toBeInTheDocument()
})

test('ouvert depuis Aujourd’hui, le détail ramène à Aujourd’hui', () => {
  state.value = { session: signedIn(), loading: false }
  window.history.replaceState(null, '', '#aujourdhui/sommeil')

  render(<App />)

  expect(screen.getByText('Détail Sommeil, retour vers Aujourd’hui')).toBeVisible()
})

test.each([
  ['#parcourir/corps', 'Détail Corps, retour vers Parcourir'],
  ['#parcourir/entrainement', 'Détail Entraînement, retour vers Parcourir'],
  ['#aujourdhui/proteines', 'Détail Protéines, retour vers Aujourd’hui'],
])('%s ouvre son détail', (hash, text) => {
  state.value = { session: signedIn(), loading: false }
  window.history.replaceState(null, '', hash)

  render(<App />)

  expect(screen.getByText(text)).toBeVisible()
})

test('le Bilan ne lit son analyse qu’une fois l’onglet affiché', async () => {
  const user = userEvent.setup()
  state.value = { session: signedIn(), loading: false }

  render(<App />)
  expect(screen.getByText('Bilan caché')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Bilan' }))

  expect(screen.getByText('Bilan affiché')).toBeVisible()
})

test('en discuter, depuis le Bilan, ouvre l’assistant sur la proposition', async () => {
  const user = userEvent.setup()
  state.value = { session: signedIn(), loading: false }

  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Bilan' }))
  await user.click(screen.getByRole('button', { name: 'Discuter de la proposition' }))

  expect(screen.getByRole('dialog', { name: 'En discuter' })).toHaveTextContent('Charge de travail · Presse à cuisses : 36 kg')
})
