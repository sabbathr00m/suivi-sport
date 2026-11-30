import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn(), signInWithOtp: vi.fn() }))

vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth } }))

import { LoginPage } from '../../../src/features/auth/LoginPage'

type User = ReturnType<typeof userEvent.setup>

beforeEach(() => {
  auth.signInWithPassword.mockReset()
  auth.signInWithOtp.mockReset()
  auth.signInWithPassword.mockResolvedValue({ data: { session: {}, user: {} }, error: null })
  auth.signInWithOtp.mockResolvedValue({ data: { session: null, user: null }, error: null })
})

async function fill(email: string, password: string): Promise<User> {
  const user = userEvent.setup()
  render(<LoginPage />)
  if (email) await user.type(screen.getByLabelText('Adresse e-mail'), email)
  if (password) await user.type(screen.getByLabelText('Mot de passe'), password)
  return user
}

const signIn = (user: User) => user.click(screen.getByRole('button', { name: 'Se connecter' }))
// Le lien par e-mail est replié derrière « Mot de passe oublié ? » (conception, §8.6).
async function askLink(user: User) {
  await user.click(screen.getByRole('button', { name: 'Mot de passe oublié ?' }))
  await user.click(screen.getByRole('button', { name: 'Recevoir un lien par e-mail' }))
}

test('l’identité de l’app, puis le formulaire', async () => {
  await fill('', '')

  expect(screen.getByRole('heading', { level: 1, name: 'Suivi sport' })).toBeInTheDocument()
  expect(screen.getByLabelText('Adresse e-mail')).toHaveAttribute('autocomplete', 'username')
  expect(screen.getByLabelText('Mot de passe')).toHaveAttribute('autocomplete', 'current-password')
  expect(screen.getByLabelText('Mot de passe')).toHaveAttribute('type', 'password')
})

test('le lien par e-mail est replié derrière « Mot de passe oublié ? »', async () => {
  const user = await fill('', '')

  const forgotten = screen.getByRole('button', { name: 'Mot de passe oublié ?' })
  expect(forgotten).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('button', { name: 'Recevoir un lien par e-mail' })).not.toBeInTheDocument()

  await user.click(forgotten)

  expect(forgotten).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText(/Recevez un lien de connexion/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Recevoir un lien par e-mail' })).toBeInTheDocument()
})

test('connecte avec l adresse et le mot de passe, tel que saisi', async () => {
  const user = await fill('moi@example.com', ' un mot de passe solide ')

  await signIn(user)

  expect(auth.signInWithPassword).toHaveBeenCalledWith({
    email: 'moi@example.com',
    password: ' un mot de passe solide ',
  })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('signale une adresse ou un mot de passe incorrect et permet de réessayer', async () => {
  auth.signInWithPassword.mockResolvedValue({
    data: { session: null, user: null },
    error: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' },
  })
  const user = await fill('moi@example.com', 'mauvais mot de passe')

  await signIn(user)

  expect(await screen.findByRole('alert')).toHaveTextContent(/incorrect/)
  expect(screen.getByRole('button', { name: 'Se connecter' })).toBeEnabled()
})

test('distingue un réseau coupé d un mot de passe refusé', async () => {
  auth.signInWithPassword.mockResolvedValue({
    data: { session: null, user: null },
    error: { status: 0, message: 'Failed to fetch' },
  })
  const user = await fill('moi@example.com', 'un mot de passe solide')

  await signIn(user)

  expect(await screen.findByRole('alert')).toHaveTextContent(/réseau/)
})

test('signale des tentatives trop rapprochées', async () => {
  auth.signInWithPassword.mockResolvedValue({
    data: { session: null, user: null },
    error: { status: 429, code: 'over_request_rate_limit', message: 'Request rate limit reached' },
  })
  const user = await fill('moi@example.com', 'un mot de passe solide')

  await signIn(user)

  expect(await screen.findByRole('alert')).toHaveTextContent(/Trop de tentatives/)
})

test('demande l adresse et le mot de passe avant d appeler le serveur', async () => {
  const user = await fill('moi@example.com', '')

  await signIn(user)

  expect(screen.getByRole('alert')).toHaveTextContent(/mot de passe/)
  expect(auth.signInWithPassword).not.toHaveBeenCalled()
})

test('envoie un lien de connexion en secours, sans créer de compte', async () => {
  const user = await fill('moi@example.com', '')

  await askLink(user)

  expect(auth.signInWithOtp).toHaveBeenCalledWith({
    email: 'moi@example.com',
    options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
  })
  expect(await screen.findByRole('status')).toHaveTextContent('moi@example.com')
  expect(auth.signInWithPassword).not.toHaveBeenCalled()
})

test('demande l adresse avant d envoyer un lien', async () => {
  const user = await fill('', '')

  await askLink(user)

  expect(screen.getByRole('alert')).toHaveTextContent(/adresse/)
  expect(auth.signInWithOtp).not.toHaveBeenCalled()
})

test('signale une adresse refusée pour le lien', async () => {
  auth.signInWithOtp.mockResolvedValue({
    data: { session: null, user: null },
    error: { status: 422, code: 'otp_disabled', message: 'Signups not allowed for otp' },
  })
  const user = await fill('autre@example.com', '')

  await askLink(user)

  expect(await screen.findByRole('alert')).toHaveTextContent(/adresse/)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('signale une demande de lien trop rapprochée', async () => {
  auth.signInWithOtp.mockResolvedValue({
    data: { session: null, user: null },
    error: { status: 429, code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' },
  })
  const user = await fill('moi@example.com', '')

  await askLink(user)

  expect(await screen.findByRole('alert')).toHaveTextContent(/Trop de demandes/)
})
