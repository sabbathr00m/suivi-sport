import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const auth = vi.hoisted(() => ({ signInWithOtp: vi.fn(), verifyOtp: vi.fn() }))

vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth } }))

import { LoginPage } from '../../../src/features/auth/LoginPage'

type User = ReturnType<typeof userEvent.setup>

beforeEach(() => {
  auth.signInWithOtp.mockReset()
  auth.verifyOtp.mockReset()
  auth.signInWithOtp.mockResolvedValue({ error: null })
  auth.verifyOtp.mockResolvedValue({ data: { session: {}, user: {} }, error: null })
})

async function submit(email: string): Promise<User> {
  const user = userEvent.setup()
  render(<LoginPage />)
  await user.type(screen.getByLabelText('Adresse e-mail'), email)
  await user.click(screen.getByRole('button', { name: 'Recevoir le lien' }))
  return user
}

async function enterCode(user: User, code: string) {
  const field = await screen.findByLabelText('Code reçu par e-mail')
  if (code) await user.type(field, code)
  await user.click(screen.getByRole('button', { name: 'Se connecter' }))
}

test('envoie un lien magique sans créer de compte et confirme l envoi', async () => {
  await submit('moi@example.com')

  expect(auth.signInWithOtp).toHaveBeenCalledWith({
    email: 'moi@example.com',
    options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
  })
  expect(await screen.findByRole('status')).toHaveTextContent('moi@example.com')
})

test('affiche une erreur si l adresse est refusée', async () => {
  auth.signInWithOtp.mockResolvedValue({
    error: { status: 422, code: 'otp_disabled', message: 'Signups not allowed for otp' },
  })

  await submit('autre@example.com')

  expect(await screen.findByRole('alert')).toHaveTextContent(/adresse/)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Code reçu par e-mail')).not.toBeInTheDocument()
})

test('distingue un réseau coupé d une adresse refusée', async () => {
  auth.signInWithOtp.mockResolvedValue({ error: { status: 0, message: 'Failed to fetch' } })

  await submit('moi@example.com')

  expect(await screen.findByRole('alert')).toHaveTextContent(/réseau/)
})

test('signale une demande trop rapprochée sans masquer le code déjà reçu', async () => {
  const user = await submit('moi@example.com')
  await screen.findByLabelText('Code reçu par e-mail')
  auth.signInWithOtp.mockResolvedValue({
    error: { status: 429, code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' },
  })

  await user.click(screen.getByRole('button', { name: 'Recevoir le lien' }))

  expect(await screen.findByRole('alert')).toHaveTextContent(/Trop de demandes/)
  expect(screen.getByLabelText('Code reçu par e-mail')).toBeInTheDocument()
})

test('après l envoi, connecte avec le code reçu par e-mail', async () => {
  const user = userEvent.setup()
  render(<LoginPage />)
  expect(screen.queryByLabelText('Code reçu par e-mail')).not.toBeInTheDocument()

  await user.type(screen.getByLabelText('Adresse e-mail'), 'moi@example.com')
  await user.click(screen.getByRole('button', { name: 'Recevoir le lien' }))
  await enterCode(user, ' 123 456 ')

  expect(auth.verifyOtp).toHaveBeenCalledWith({
    email: 'moi@example.com',
    token: '123456',
    type: 'email',
  })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('vérifie le code avec l adresse à laquelle il a été envoyé', async () => {
  const user = await submit('moi@example.com')
  const emailField = screen.getByLabelText('Adresse e-mail')
  await user.clear(emailField)
  await user.type(emailField, 'autre@example.com')

  await enterCode(user, '123456')

  expect(auth.verifyOtp).toHaveBeenCalledWith(
    expect.objectContaining({ email: 'moi@example.com' }),
  )
})

test.each(['', '12', 'abc123'])(
  'refuse un code mal formé (%s) sans appeler le serveur',
  async (code) => {
    const user = await submit('moi@example.com')

    await enterCode(user, code)

    expect(screen.getByRole('alert')).toHaveTextContent(/chiffres/)
    expect(auth.verifyOtp).not.toHaveBeenCalled()
  },
)

test('signale un code invalide ou expiré et permet de réessayer', async () => {
  auth.verifyOtp.mockResolvedValue({
    data: { session: null, user: null },
    error: { status: 403, code: 'otp_expired', message: 'Token has expired or is invalid' },
  })
  const user = await submit('moi@example.com')

  await enterCode(user, '123456')

  expect(await screen.findByRole('alert')).toHaveTextContent(/invalide ou expiré/)
  expect(screen.getByRole('button', { name: 'Se connecter' })).toBeEnabled()
})

test('distingue un réseau coupé d un code refusé', async () => {
  auth.verifyOtp.mockResolvedValue({
    data: { session: null, user: null },
    error: { status: 0, message: 'Failed to fetch' },
  })
  const user = await submit('moi@example.com')

  await enterCode(user, '123456')

  expect(await screen.findByRole('alert')).toHaveTextContent(/réseau/)
})
