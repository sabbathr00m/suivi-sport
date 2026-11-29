// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { fakeSupabaseAuth, foreignKey, post, USER_ID, type TokenOptions } from './fakeSupabaseAuth'

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../api/_lib/anthropic', () => anthropic)

import { verifyRequest } from '../../api/_lib/auth'
import { POST } from '../../api/chat'

let auth: Awaited<ReturnType<typeof fakeSupabaseAuth>>

beforeAll(async () => {
  auth = await fakeSupabaseAuth()
})

afterAll(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  anthropic.callModel.mockReset()
})

const bearer = async (options: TokenOptions = {}) => `Bearer ${await auth.sign(options)}`
const now = () => Math.floor(Date.now() / 1000)

test('verifyRequest renvoie null sans en-tête Authorization', async () => {
  expect(await verifyRequest(post('/api/chat', {}))).toBeNull()
})

test.each<[string, () => Promise<string>]>([
  ['un texte quelconque', async () => 'Bearer pas-un-jeton'],
  ['un jeton signé par une autre clé', async () => bearer({ key: await foreignKey() })],
  ['un jeton expiré', () => bearer({ expiresAt: now() - 60 })],
  ['un jeton anonyme', () => bearer({ claims: { role: 'anon' } })],
  ['un jeton d un autre projet', () => bearer({ issuer: 'https://autre-projet.supabase.co/auth/v1' })],
  ['un jeton destiné à une autre audience', () => bearer({ audience: 'service' })],
  ['un jeton sans utilisateur', () => bearer({ subject: null })],
  ['un autre schéma que Bearer', async () => (await bearer()).replace('Bearer', 'Basic')],
])('verifyRequest renvoie null sur un jeton invalide : %s', async (_, header) => {
  expect(await verifyRequest(post('/api/chat', {}, await header()))).toBeNull()
})

test('verifyRequest renvoie le userId sur un jeton valide', async () => {
  expect(await verifyRequest(post('/api/chat', {}, await bearer()))).toEqual({ userId: USER_ID })
})

test('/api/chat répond 401 sans jeton et n appelle pas callModel', async () => {
  const response = await POST(post('/api/chat', { message: 'La presse est prise' }))

  expect(response.status).toBe(401)
  expect(anthropic.callModel).not.toHaveBeenCalled()
})

test('/api/chat répond 401 sur un jeton invalide et n appelle pas callModel', async () => {
  const header = await bearer({ key: await foreignKey() })

  const response = await POST(post('/api/chat', { message: 'La presse est prise' }, header))

  expect(response.status).toBe(401)
  expect(anthropic.callModel).not.toHaveBeenCalled()
})
