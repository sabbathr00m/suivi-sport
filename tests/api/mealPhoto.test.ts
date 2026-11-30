// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { PROTEIN_REFERENCES } from '../../api/_lib/expertise'
import { NOT_A_MEAL } from '../../api/_lib/mealPhoto'
import { fakeSupabaseAuth, post } from './fakeSupabaseAuth'

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../api/_lib/anthropic', () => anthropic)

import { POST } from '../../api/meal-photo'

/** Une « photo » JPEG : la signature du format, puis des octets quelconques. */
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 60 }, (_, i) => i)]).toString('base64')
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array.from({ length: 56 }, (_, i) => i)]).toString(
  'base64',
)
const NOTE = 'fromage, oignons, grosse quantité'

/** Sortie du modèle pour une croziflette. */
const output = (overrides: Record<string, unknown> = {}) => ({
  isMeal: true,
  dish: 'Croziflette aux lardons végétaux',
  items: [
    { food: 'Reblochon', grams: 82.4, proteinG: 16.3 },
    { food: 'Lardons végétaux', grams: 45, proteinG: 7.6 },
    { food: 'Crozets', grams: 150, proteinG: 7.4 },
  ],
  lowG: 27.6,
  highG: 37.2,
  unseen: 'La quantité de lardons sous le fromage.',
  ...overrides,
})

const modelReply = (json: unknown, stopReason = 'end_turn') => ({
  text: JSON.stringify(json ?? ''),
  json,
  stopReason,
  usage: { inputTokens: 3200, outputTokens: 420 },
  model: 'claude-sonnet-5-5',
})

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
  vi.restoreAllMocks()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  anthropic.callModel.mockReset()
  anthropic.callModel.mockResolvedValue(modelReply(output()))
})

async function estimate(body: Record<string, unknown> = { image: jpeg, mediaType: 'image/jpeg', note: NOTE }, authorization = bearer) {
  const response = await POST(post('/api/meal-photo', body, authorization))
  return { status: response.status, body: (await response.json()) as Record<string, any> }
}

test('401 sans jeton, sans appel au modèle', async () => {
  const response = await POST(post('/api/meal-photo', { image: jpeg, mediaType: 'image/jpeg', note: NOTE }))

  expect(response.status).toBe(401)
  expect(anthropic.callModel).not.toHaveBeenCalled()
})

test.each([
  ['image absente', { mediaType: 'image/jpeg', note: NOTE }],
  ['image de plus de 3 000 000 caractères', { image: 'A'.repeat(3_000_001), mediaType: 'image/jpeg', note: '' }],
  ['format non pris en charge', { image: jpeg, mediaType: 'image/gif', note: '' }],
  ['octets PNG annoncés en JPEG', { image: png, mediaType: 'image/jpeg', note: '' }],
  ['précisions de 301 caractères', { image: jpeg, mediaType: 'image/jpeg', note: 'a'.repeat(301) }],
])('400 sans appel au modèle : %s', async (_, body) => {
  const { status, body: answer } = await estimate(body)

  expect(status).toBe(400)
  expect(answer.error).toBe('Requête invalide.')
  expect(anthropic.callModel).not.toHaveBeenCalled()
})

test('la photo et les précisions partent au palier expert, avec les repères de protéines', async () => {
  await estimate()

  expect(anthropic.callModel).toHaveBeenCalledTimes(1)
  const [tier, request] = anthropic.callModel.mock.calls[0]
  expect(tier).toBe('expert')
  expect(request.system).toContain(PROTEIN_REFERENCES)
  expect(request.schema).toBeDefined()
  const [image, text] = request.messages[0].content
  expect(image).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg } })
  expect(text.text).toContain(NOTE)
})

test('sans précision, le modèle le sait', async () => {
  await estimate({ image: jpeg, mediaType: 'image/jpeg', note: '   ' })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.messages[0].content[1]).toEqual({ type: 'text', text: 'Pas de précision.' })
})

test('une estimation est renvoyée mise en forme, la borne basse proposée', async () => {
  const { status, body } = await estimate()

  expect(status).toBe(200)
  expect(body.estimate).toMatchObject({ dish: 'Croziflette aux lardons végétaux', lowG: 27, highG: 38, suggestedG: 27 })
})

test('une photo sans repas renvoie le message', async () => {
  anthropic.callModel.mockResolvedValue(modelReply(output({ isMeal: false })))

  const { status, body } = await estimate()

  expect(status).toBe(200)
  expect(body).toEqual({ estimate: null, message: NOT_A_MEAL })
})

test.each([
  ['tronquée', modelReply(undefined, 'max_tokens')],
  ['refusée', modelReply(undefined, 'refusal')],
  ['hors bornes', modelReply(output({ highG: 999 }))],
])('une sortie %s répond 502', async (_, reply) => {
  anthropic.callModel.mockResolvedValue(reply)

  const { status, body } = await estimate()

  expect(status).toBe(502)
  expect(body.error).toBe('Estimation indisponible pour le moment.')
})

test('un échec de l appel au modèle répond 502', async () => {
  anthropic.callModel.mockRejectedValue(Object.assign(new Error('réseau'), { code: 'ECONNRESET' }))

  const { status } = await estimate()

  expect(status).toBe(502)
})

test('ni la photo ni les précisions n apparaissent dans les journaux', async () => {
  await estimate()
  anthropic.callModel.mockResolvedValue(modelReply(output({ highG: 999 })))
  await estimate()
  anthropic.callModel.mockRejectedValue(new Error(`refus pour ${NOTE}`))
  await estimate()

  const printed = JSON.stringify(
    [console.info, console.warn, console.error].flatMap((spy) => vi.mocked(spy).mock.calls),
  )
  expect(printed).toContain('3200')
  expect(printed).not.toContain(jpeg.slice(0, 24))
  expect(printed).not.toContain('oignons')
})
