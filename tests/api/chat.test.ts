// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { fakeSupabaseAuth, post } from './fakeSupabaseAuth'

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../api/_lib/anthropic', () => anthropic)

import { POST } from '../../api/chat'

let bearer: string

beforeAll(async () => {
  const auth = await fakeSupabaseAuth()
  bearer = `Bearer ${await auth.sign()}`
})

afterAll(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  anthropic.callModel.mockReset()
  anthropic.callModel.mockResolvedValue({
    text: 'Prends le hack squat.',
    json: undefined,
    stopReason: 'end_turn',
    usage: { inputTokens: 120, outputTokens: 40 },
    model: 'claude-haiku-5-5',
  })
})

test('avec un jeton valide, /api/chat relaie le message au palier fast', async () => {
  const response = await POST(post('/api/chat', { message: 'La presse est prise' }, bearer))

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ reply: 'Prends le hack squat.' })
  expect(anthropic.callModel).toHaveBeenCalledWith(
    'fast',
    expect.objectContaining({ messages: [{ role: 'user', content: 'La presse est prise' }] }),
  )
})

test('un corps sans message répond 400 sans appeler le modèle', async () => {
  const response = await POST(post('/api/chat', { texte: 'La presse est prise' }, bearer))

  expect(response.status).toBe(400)
  expect(anthropic.callModel).not.toHaveBeenCalled()
})
