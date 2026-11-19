import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const auth = vi.hoisted(() => ({ signInWithOtp: vi.fn() }))

vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth } }))

import { LoginPage } from '../../../src/features/auth/LoginPage'

beforeEach(() => {
  auth.signInWithOtp.mockReset()
})

async function submit(email: string) {
  const user = userEvent.setup()
  render(<LoginPage />)
  await user.type(screen.getByLabelText('Adresse e-mail'), email)
  await user.click(screen.getByRole('button', { name: 'Recevoir le lien' }))
}

test('envoie un lien magique sans créer de compte et confirme l envoi', async () => {
  auth.signInWithOtp.mockResolvedValue({ error: null })

  await submit('moi@example.com')

  expect(auth.signInWithOtp).toHaveBeenCalledWith({
    email: 'moi@example.com',
    options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
  })
  expect(await screen.findByRole('status')).toHaveTextContent('moi@example.com')
})

test('affiche une erreur si l envoi échoue', async () => {
  auth.signInWithOtp.mockResolvedValue({ error: { message: 'Signups not allowed for otp' } })

  await submit('autre@example.com')

  expect(await screen.findByRole('alert')).toHaveTextContent('Connexion impossible')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})
