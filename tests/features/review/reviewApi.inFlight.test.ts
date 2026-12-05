import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { WeekStats } from '../../../src/lib/domain/weeklyReview'

// La demande du bilan au serveur : une seule à la fois pour une même semaine, mais jamais celle
// d'une autre semaine (relecture du 05/12, F2 : l'analyse de dimanche, encore en route lundi
// à 0 h, devenait la lecture de la nouvelle semaine).

const auth = vi.hoisted(() => ({ getSession: vi.fn() }))
vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth } }))

import { requestReview } from '../../../src/features/review/reviewApi'

const summary = (from: string, to: string): WeekStats => ({
  from,
  to,
  sessions: { done: 1, planned: 4 },
  protein: { daysMet: 0, daysLogged: 0, targetG: 120 },
  weight: { averageKg: null, trendKgPerWeek: null },
  waist: { lastCm: null, deltaCm4Weeks: null },
  health: null,
})

// Le modèle met des dizaines de secondes : chaque réponse attend qu'on la libère.
const answers: Array<(commentary: string[]) => void> = []

beforeEach(() => {
  answers.length = 0
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jeton-de-session' } } })
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          answers.push((commentary) => resolve(Response.json({ review: null, proposals: [], commentary })))
        }),
    ),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const sentPeriods = () => vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String(init?.body)).summary.from)

test('deux demandes pour la même semaine ne font qu’un appel au serveur', async () => {
  const first = requestReview({ signals: [], summary: summary('2026-12-14', '2026-12-20') })
  const second = requestReview({ signals: [], summary: summary('2026-12-14', '2026-12-20') })
  await vi.waitFor(() => expect(answers).toHaveLength(1))

  answers[0](['Une séance sur quatre.'])

  await expect(first).resolves.toMatchObject({ from: '2026-12-14', commentary: ['Une séance sur quatre.'] })
  await expect(second).resolves.toMatchObject({ from: '2026-12-14', commentary: ['Une séance sur quatre.'] })
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('lundi à 0 h, l’analyse de dimanche encore en route ne sert pas de réponse à la nouvelle semaine', async () => {
  // Dimanche soir : la demande pour la période du 7 au 13 part.
  const sunday = requestReview({ signals: [], summary: summary('2026-12-07', '2026-12-13') })
  await vi.waitFor(() => expect(answers).toHaveLength(1))

  // Lundi à 0 h, l'app reprise : la période du 14 au 20 a sa propre demande. Elle part une fois
  // celle de dimanche finie, pour que le serveur voie ce qu'elle a proposé (pas deux fois la même
  // proposition en attente).
  const monday = requestReview({ signals: [], summary: summary('2026-12-14', '2026-12-20') })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(answers).toHaveLength(1)

  answers[0](['Semaine du 7 au 13.'])
  await expect(sunday).resolves.toMatchObject({ from: '2026-12-07', commentary: ['Semaine du 7 au 13.'] })
  await vi.waitFor(() => expect(answers).toHaveLength(2))
  expect(sentPeriods()).toEqual(['2026-12-07', '2026-12-14'])

  answers[1](['Semaine du 14 au 20.'])
  await expect(monday).resolves.toMatchObject({ from: '2026-12-14', commentary: ['Semaine du 14 au 20.'] })
})

test('l’échec de l’analyse de dimanche n’empêche pas celle de la nouvelle semaine', async () => {
  vi.mocked(fetch).mockImplementationOnce(() => Promise.resolve(new Response(null, { status: 502 })))
  const sunday = requestReview({ signals: [], summary: summary('2026-11-23', '2026-11-29') })
  const monday = requestReview({ signals: [], summary: summary('2026-11-30', '2026-12-06') })

  await expect(sunday).rejects.toThrow('Bilan indisponible (502).')
  await vi.waitFor(() => expect(answers).toHaveLength(1))
  expect(sentPeriods()).toEqual(['2026-11-23', '2026-11-30'])
  answers[0](['Semaine du 30 au 6.'])
  await expect(monday).resolves.toMatchObject({ from: '2026-11-30', commentary: ['Semaine du 30 au 6.'] })
})
