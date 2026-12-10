import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { WeekStats } from '../../../src/lib/domain/weeklyReview'

// Témoins (relecture du 05/12) : les envois gardés sur l'appareil (« suivi-sport:bilans-en-cours »,
// période → heure d'envoi), grâce auxquels l'app relancée par iOS pendant l'analyse relit le bilan au
// lieu de payer un second appel au modèle. Une heure d'envoi trop ancienne, à venir (horloge changée)
// ou illisible ne fait rien attendre ; un stockage refusé n'empêche pas la demande ; une réponse
// reçue ou un échec efface l'envoi. Même banc que reviewApi.inFlight.test.ts.

const auth = vi.hoisted(() => ({ getSession: vi.fn() }))
const reads = vi.hoisted(() => ({ reviews: 0 }))
vi.mock('../../../src/lib/supabase', () => ({
  supabase: {
    auth,
    // Relecture du bilan d'une semaine : jamais trouvé ici.
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            reads.reviews++
            return { data: null, error: null }
          },
        }),
      }),
    }),
  },
}))

import { requestReview } from '../../../src/features/review/reviewApi'

const SENT_KEY = 'suivi-sport:bilans-en-cours'
const summary = (from: string, to: string): WeekStats => ({
  from,
  to,
  sessions: { done: 1, planned: 4 },
  protein: { daysMet: 0, daysLogged: 0, targetG: 120 },
  weight: { averageKg: null, trendKgPerWeek: null },
  waist: { lastCm: null, deltaCm4Weeks: null },
  health: null,
})

// Lundi 21 décembre 2026, 10 h à Paris.
const now = Date.parse('2026-12-21T09:00:00Z')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
  vi.setSystemTime(now)
  localStorage.clear()
  reads.reviews = 0
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jeton-de-session' } } })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ review: null, proposals: [], commentary: ['Une séance sur 4.'] })),
  )
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test.each([
  ['il y a plus de 300 s', now - 301_000],
  ['à une heure à venir (horloge reculée)', now + 60_000],
  ['avec une heure illisible', 'hier soir'],
] as const)('témoin : un envoi noté %s ne fait rien attendre, et disparaît au prochain envoi', async (_label, at) => {
  localStorage.setItem(SENT_KEY, JSON.stringify({ '2026-12-14': at }))

  await expect(requestReview({ signals: [], summary: summary('2026-12-14', '2026-12-20') })).resolves.toMatchObject({
    from: '2026-12-14',
  })
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(reads.reviews).toBe(0)
  expect(JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}')).toEqual({})
})

test('témoin : une liste d’envois stockée illisible est ignorée, et la demande part', async () => {
  localStorage.setItem(SENT_KEY, 'pas du JSON')
  await expect(requestReview({ signals: [], summary: summary('2026-12-14', '2026-12-20') })).resolves.toBeTruthy()
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('témoin : stockage refusé, la demande part et aboutit quand même', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Quota dépassé', 'QuotaExceededError')
  })
  await expect(requestReview({ signals: [], summary: summary('2026-12-14', '2026-12-20') })).resolves.toMatchObject({
    commentary: ['Une séance sur 4.'],
  })
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('témoin : pendant l’envoi, la période est notée avec son heure, et la réponse reçue l’efface', async () => {
  let answer: (response: Response) => void = () => {}
  vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)))
  const reply = requestReview({ signals: [], summary: summary('2026-12-14', '2026-12-20') })
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  const noted = JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}') as Record<string, number>
  expect(Object.keys(noted)).toEqual(['2026-12-14'])
  expect(noted['2026-12-14']).toBeGreaterThanOrEqual(now)
  expect(noted['2026-12-14']).toBeLessThanOrEqual(Date.now())

  answer(Response.json({ review: null, proposals: [], commentary: [] }))
  await reply
  expect(JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}')).toEqual({})
})

test('témoin : un échec de la demande (502) efface aussi l’envoi, et « Relancer l’analyse » renvoie sans attendre', async () => {
  vi.mocked(fetch).mockImplementationOnce(async () => new Response(null, { status: 502 }))
  await expect(requestReview({ signals: [], summary: summary('2026-12-14', '2026-12-20') })).rejects.toThrow('502')
  expect(JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}')).toEqual({})

  await expect(requestReview({ signals: [], summary: summary('2026-12-14', '2026-12-20') })).resolves.toBeTruthy()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(reads.reviews).toBe(0)
})
