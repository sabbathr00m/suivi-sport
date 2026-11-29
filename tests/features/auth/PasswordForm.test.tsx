import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const auth = vi.hoisted(() => ({ updateUser: vi.fn() }))

vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth } }))

import { PasswordForm } from '../../../src/features/auth/PasswordForm'

beforeEach(() => {
  auth.updateUser.mockReset()
  auth.updateUser.mockResolvedValue({ data: { user: {} }, error: null })
})

async function submit(password: string, confirmation = password) {
  const user = userEvent.setup()
  render(<PasswordForm email="moi@example.com" />)
  if (password) await user.type(screen.getByLabelText('Nouveau mot de passe'), password)
  if (confirmation) await user.type(screen.getByLabelText('Confirmation'), confirmation)
  await user.click(screen.getByRole('button', { name: 'Enregistrer le mot de passe' }))
}

test('enregistre le nouveau mot de passe et vide les champs', async () => {
  await submit('un mot de passe solide')

  expect(auth.updateUser).toHaveBeenCalledWith({ password: 'un mot de passe solide' })
  expect(await screen.findByRole('status')).toHaveTextContent('Mot de passe enregistré')
  expect(screen.getByLabelText('Nouveau mot de passe')).toHaveValue('')
  expect(screen.getByLabelText('Confirmation')).toHaveValue('')
})

test('rattache le mot de passe au compte pour le gestionnaire de mots de passe', () => {
  render(<PasswordForm email="moi@example.com" />)

  expect(screen.getByLabelText('Compte')).toHaveValue('moi@example.com')
})

test('refuse un mot de passe de moins de 12 caractères', async () => {
  await submit('trop court')

  expect(screen.getByRole('alert')).toHaveTextContent(/12 caractères/)
  expect(auth.updateUser).not.toHaveBeenCalled()
})

test('refuse deux saisies différentes', async () => {
  await submit('un mot de passe solide', 'un autre mot de passe')

  expect(screen.getByRole('alert')).toHaveTextContent(/identiques/)
  expect(auth.updateUser).not.toHaveBeenCalled()
})

test('signale un mot de passe jugé trop faible par Supabase', async () => {
  auth.updateUser.mockResolvedValue({
    data: { user: null },
    error: { status: 422, code: 'weak_password', message: 'Password is known to be weak' },
  })

  await submit('un mot de passe solide')

  expect(await screen.findByRole('alert')).toHaveTextContent(/trop faible/)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('distingue un réseau coupé d un refus', async () => {
  auth.updateUser.mockResolvedValue({
    data: { user: null },
    error: { status: 0, message: 'Failed to fetch' },
  })

  await submit('un mot de passe solide')

  expect(await screen.findByRole('alert')).toHaveTextContent(/réseau/)
})
