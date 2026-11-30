// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { z } from 'zod'

const sdk = vi.hoisted(() => ({ create: vi.fn(), constructed: [] as unknown[] }))

vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn(function (options: unknown) {
    sdk.constructed.push(options)
    return { messages: { create: sdk.create } }
  }),
}))

import { callModel } from '../../api/_lib/anthropic'

/** Réponse de l'API Messages, avec tous ses champs documentés. */
function message(overrides: Record<string, unknown> = {}) {
  return {
    id: 'msg_01',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-5-5',
    content: [{ type: 'text', text: 'Prends le hack squat.', citations: null }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    stop_details: null,
    usage: {
      input_tokens: 120,
      output_tokens: 40,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
    },
    ...overrides,
  }
}

const request = {
  system: 'Tu es le coach de Brayan.',
  messages: [{ role: 'user' as const, content: 'La presse est prise.' }],
}

beforeEach(() => {
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test')
  sdk.create.mockReset()
  sdk.create.mockResolvedValue(message())
  sdk.constructed.length = 0
})

afterEach(() => {
  vi.unstubAllEnvs()
})

test('le palier fast interroge un modèle de la gamme Haiku', async () => {
  await callModel('fast', request)

  expect(sdk.create).toHaveBeenCalledTimes(1)
  const [params] = sdk.create.mock.calls[0]
  expect(params.model).toMatch(/haiku/)
  expect(params.system).toBe('Tu es le coach de Brayan.')
  expect(params.messages).toEqual(request.messages)
})

test('le palier deep interroge un modèle de la gamme Sonnet ou supérieure', async () => {
  await callModel('deep', request)

  const [params] = sdk.create.mock.calls[0]
  expect(params.model).toMatch(/sonnet|opus|fable/)
  expect(params.model).not.toMatch(/haiku/)
})

test('le palier expert, celui des questions hors séance, interroge un modèle plus capable que Haiku', async () => {
  await callModel('expert', request)

  const [params] = sdk.create.mock.calls[0]
  expect(params.model).toMatch(/sonnet|opus|fable/)
  expect(params.system).toBe('Tu es le coach de Brayan.')
})

test('une conversation demande la mise en cache de son début, qui se répète d un message à l autre', async () => {
  await callModel('expert', { ...request, cache: true })
  await callModel('deep', request)

  const [withCache] = sdk.create.mock.calls[0]
  const [withoutCache] = sdk.create.mock.calls[1]
  expect(withCache.cache_control).toEqual({ type: 'ephemeral' })
  expect(withoutCache.cache_control).toBeUndefined()
})

test('la clé est lue dans ANTHROPIC_API_KEY', async () => {
  await callModel('fast', request)

  expect(sdk.constructed).toEqual([expect.objectContaining({ apiKey: 'sk-ant-test' })])
})

test('sans ANTHROPIC_API_KEY, callModel échoue sans appeler l API', async () => {
  vi.stubEnv('ANTHROPIC_API_KEY', '')

  await expect(callModel('fast', request)).rejects.toThrow(/ANTHROPIC_API_KEY/)
  expect(sdk.create).not.toHaveBeenCalled()
})

test('renvoie le texte de la réponse, sans les blocs de réflexion', async () => {
  sdk.create.mockResolvedValue(
    message({
      content: [
        { type: 'thinking', thinking: '', signature: 'sig' },
        { type: 'text', text: 'Prends le hack squat.', citations: null },
      ],
    }),
  )

  const reply = await callModel('fast', request)

  expect(reply.text).toBe('Prends le hack squat.')
})

test('renvoie la raison d arrêt et la consommation de tokens', async () => {
  const reply = await callModel('fast', request)

  expect(reply.stopReason).toBe('end_turn')
  expect(reply.usage).toEqual({ inputTokens: 120, outputTokens: 40 })
})

test('avec un schéma, demande une sortie JSON et la décode', async () => {
  const schema = z.object({ reply: z.string() })
  sdk.create.mockResolvedValue(
    message({ content: [{ type: 'text', text: '{"reply":"Prends le hack squat."}', citations: null }] }),
  )

  const reply = await callModel('fast', { ...request, schema })

  const [params] = sdk.create.mock.calls[0]
  expect(params.output_config.format.type).toBe('json_schema')
  expect(reply.json).toEqual({ reply: 'Prends le hack squat.' })
})

test('une sortie tronquée ne lève pas d exception et ne produit pas de JSON', async () => {
  const schema = z.object({ proposals: z.array(z.string()) })
  sdk.create.mockResolvedValue(
    message({
      stop_reason: 'max_tokens',
      content: [{ type: 'text', text: '{"proposals": ["augmenter la ch', citations: null }],
    }),
  )

  const reply = await callModel('deep', { ...request, schema })

  expect(reply.stopReason).toBe('max_tokens')
  expect(reply.json).toBeUndefined()
})

test('nouvelles tentatives comprises, un appel tient dans la durée maximale d une fonction Vercel', async () => {
  for (const tier of ['fast', 'expert', 'deep'] as const) {
    sdk.constructed.length = 0
    await callModel(tier, request)

    const options = sdk.constructed[0] as { timeout: number; maxRetries?: number }
    // Sans réglage, le SDK refait deux tentatives ; une fonction Vercel s'arrête à 300 s.
    expect(options.timeout * ((options.maxRetries ?? 2) + 1)).toBeLessThan(300_000)
  }
})
