import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const auth = vi.hoisted(() => ({ getSession: vi.fn() }))
vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth } }))

import { estimateMeal } from '../../../src/features/nutrition/mealPhotoApi'

const body = { image: '/9j/4AAQ', mediaType: 'image/jpeg' as const, note: 'fromage, oignons' }
const answer = {
  estimate: {
    dish: 'Croziflette',
    items: [{ food: 'Reblochon', grams: 80, proteinG: 16 }],
    lowG: 28,
    highG: 38,
    suggestedG: 28,
    unseen: '',
  },
}

beforeEach(() => {
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jeton-de-session' } } })
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(answer)))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

test('la photo part au serveur avec le jeton de la session, et l estimation revient', async () => {
  expect(await estimateMeal(body)).toEqual(answer)

  expect(fetch).toHaveBeenCalledWith('/api/meal-photo', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer jeton-de-session' },
    body: JSON.stringify(body),
  })
})

test('sans session, rien ne part', async () => {
  auth.getSession.mockResolvedValue({ data: { session: null } })

  await expect(estimateMeal(body)).rejects.toThrow('Session expirée.')
  expect(fetch).not.toHaveBeenCalled()
})

test('une réponse en erreur devient une erreur', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Estimation indisponible pour le moment.' }, { status: 502 })))

  await expect(estimateMeal(body)).rejects.toThrow('Estimation indisponible (502).')
})
