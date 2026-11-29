import { render, screen } from '@testing-library/react'
import type { Session } from '@supabase/supabase-js'
import { expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
  value: { session: null as Session | null, loading: false },
}))

vi.mock('../../../src/features/auth/useSession', () => ({ useSession: () => state.value }))
vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))

import App from '../../../src/App'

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

test('affiche l application quand une session existe', () => {
  state.value = { session: { user: { id: 'u1' } } as unknown as Session, loading: false }

  render(<App />)

  expect(screen.getByRole('navigation')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Se connecter' })).not.toBeInTheDocument()
})

test('propose de définir le mot de passe du compte connecté', () => {
  state.value = {
    session: { user: { id: 'u1', email: 'moi@example.com' } } as unknown as Session,
    loading: false,
  }

  render(<App />)

  expect(screen.getByText('Mot de passe', { selector: 'summary' })).toBeInTheDocument()
  expect(screen.getByLabelText('Compte')).toHaveValue('moi@example.com')
})
