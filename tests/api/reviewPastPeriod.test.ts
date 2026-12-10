// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { Signal } from '../../src/lib/domain/signals'
import type { WeekStats } from '../../src/lib/domain/weeklyReview'
import { fakeSupabaseAuth, post } from './fakeSupabaseAuth'

// Le serveur range le bilan sous le lundi de sa propre date (relecture du 05/12) : la période d'une
// autre semaine que la sienne est refusée (409) avant toute lecture de la base, tout appel au modèle
// et toute écriture. Avant, une demande partie après minuit dimanche avec la période de la semaine
// d'avant (écran resté au dimanche, ou demande attendue après une relance de l'app par iOS) était
// enregistrée comme le bilan de la nouvelle semaine, qui n'était alors jamais analysée.

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../api/_lib/anthropic', () => anthropic)

const store = vi.hoisted(() => ({
  findReview: vi.fn(),
  proposalsOf: vi.fn(),
  loadContext: vi.fn(),
  saveReview: vi.fn(),
  deleteReview: vi.fn(),
  insertProposals: vi.fn(),
}))
vi.mock('../../api/_lib/reviewStore', () => ({ supabaseReviewStore: () => store }))

import { POST } from '../../api/review'

const stagnation: Signal = {
  kind: 'stagnation',
  detail: { slug: 'presse-cuisses', exercise: 'Presse à cuisses', loadKg: 40, sessions: 3, since: '2026-11-30' },
}

const summary = (from: string, to: string): WeekStats => ({
  from,
  to,
  sessions: { done: 3, planned: 4 },
  protein: { daysMet: 4, daysLogged: 6, targetG: 120 },
  weight: { averageKg: 90.2, trendKgPerWeek: -0.3 },
  waist: { lastCm: 95, deltaCm4Weeks: -1 },
  health: null,
})

let bearer: string

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T20:00:00Z'))
  const auth = await fakeSupabaseAuth()
  bearer = `Bearer ${await auth.sign({ expiresAt: Math.floor(Date.parse('2026-12-23T00:00:00Z') / 1000) })}`
})

afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  anthropic.callModel.mockReset()
  for (const method of Object.values(store)) method.mockReset()
})

async function review(from: string, to: string) {
  const response = await POST(post('/api/review', { signals: [stagnation], summary: summary(from, to) }, bearer))
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

test('lundi 0 h 2, la période du 7 au 13 est refusée (409), sans lecture de la base ni appel au modèle', async () => {
  // Lundi 21 décembre 2026, 0 h 2 à Paris : la période du bilan va du 14 au 20.
  vi.setSystemTime(new Date('2026-12-20T23:02:00Z'))

  const { status, body } = await review('2026-12-07', '2026-12-13')

  expect(status).toBe(409)
  expect(body).toEqual({ error: 'La semaine de ce bilan est passée.', from: '2026-12-14' })
  expect(anthropic.callModel).not.toHaveBeenCalled()
  for (const method of Object.values(store)) expect(method).not.toHaveBeenCalled()
})

test('dimanche 23 h 59, la période du 14 au 20, qui n’est pas encore celle du serveur, est refusée (409)', async () => {
  vi.setSystemTime(new Date('2026-12-20T22:59:00Z'))

  const { status, body } = await review('2026-12-14', '2026-12-20')

  expect(status).toBe(409)
  // La période du serveur, rendue : le téléphone voit que la sienne n'est pas passée, mais en avance.
  expect(body.from).toBe('2026-12-07')
  expect(anthropic.callModel).not.toHaveBeenCalled()
  for (const method of Object.values(store)) expect(method).not.toHaveBeenCalled()
})

test('témoin : lundi 0 h 2, la période du 14 au 20 passe, et le bilan déjà établi du lundi 21 est rendu', async () => {
  vi.setSystemTime(new Date('2026-12-20T23:02:00Z'))
  store.findReview.mockResolvedValue({
    id: 'bilan-1',
    weekOf: '2026-12-21',
    createdAt: '2026-12-20T23:01:00Z',
    commentary: ['Trois séances sur quatre.'],
  })
  store.proposalsOf.mockResolvedValue([])

  const { status, body } = await review('2026-12-14', '2026-12-20')

  expect(status).toBe(200)
  expect(store.findReview).toHaveBeenCalledWith('2026-12-21')
  expect(body.commentary).toEqual(['Trois séances sur quatre.'])
  expect(anthropic.callModel).not.toHaveBeenCalled()
})
