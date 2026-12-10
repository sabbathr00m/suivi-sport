import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ReviewData } from '../../../src/lib/domain/weeklyReview'

// Témoins (relecture du 05/12) : une fois l'analyse finie, le Bilan relit les propositions, pour
// montrer celle qu'une autre analyse a enregistrée pendant l'attente. Cette relecture ne montre ni une
// proposition réduite au silence par trois refus, ni une proposition expirée, ne remet pas « en
// attente » une proposition décidée pendant l'analyse, et son échec ne cache pas la réponse. Même banc
// que useWeeklyReview.test.ts : l'API du bilan est simulée.

const api = vi.hoisted(() => ({
  fetchReviewData: vi.fn(),
  fetchProposals: vi.fn(),
  fetchReview: vi.fn(),
  requestReview: vi.fn(),
  acceptProposal: vi.fn(),
  refuseProposal: vi.fn(),
}))

vi.mock('../../../src/features/review/reviewApi', () => api)

import { useWeeklyReview } from '../../../src/features/review/useWeeklyReview'

// Lundi 21 décembre 2026, 10 h à Paris : la période va du 14 au 20.
const date = new Date('2026-12-21T09:00:00Z')

const presseAt40 = ['2026-11-30', '2026-12-07', '2026-12-14'].map((day) => ({ day, load: 40, allRepsCompleted: false }))
// Trois séances à 40 kg sans valider : une stagnation, de quoi demander un bilan.
const stagnating: ReviewData = {
  today: '2026-12-21',
  programWeekdays: [1, 2, 3, 4],
  proteinTargetG: 120,
  sessions: presseAt40.map(({ day }) => ({ day, programDayId: 'd1', status: 'partial' as const })),
  exercises: [{ slug: 'presse-cuisses', name: 'Presse à cuisses', entries: presseAt40 }],
  nutrition: [],
  weighIns: [],
  waists: [],
}

const names = { 'presse-cuisses': 'Presse à cuisses', 'hack-squat': 'Hack squat' }

const deload = {
  id: 'p1',
  kind: 'load' as const,
  target: 'presse-cuisses',
  change: { loadKg: 36 },
  rationale: 'Trois séances à 40 kg sans valider : redescendre à 36 kg pour reconstruire.',
  status: 'pending' as const,
  proposedOn: '2026-12-20',
}
const protein = {
  id: 'p0',
  kind: 'protein_target' as const,
  target: 'protein',
  change: { grams: 130 },
  rationale: 'Cible manquée quatre jours sur sept : 130 g par jour.',
  status: 'pending' as const,
  proposedOn: '2026-12-16',
}
const refusedDeload = { kind: 'load', target: 'presse-cuisses', status: 'rejected' as const, proposedOn: '2026-11-30' }

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchReviewData.mockResolvedValue({ data: stagnating, names })
  api.fetchReview.mockResolvedValue(null)
  api.acceptProposal.mockResolvedValue('accepted')
  api.refuseProposal.mockResolvedValue('rejected')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(date)
})

afterEach(() => {
  vi.useRealTimers()
})

async function settled() {
  const view = renderHook(() => useWeeklyReview(date))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await waitFor(() => expect(view.result.current.generating).toBe(false))
  return view
}

test('témoin : la relecture ne montre pas une proposition réduite au silence par trois refus', async () => {
  api.fetchProposals.mockResolvedValueOnce({ pending: [], history: [] })
  api.fetchProposals.mockResolvedValueOnce({ pending: [deload], history: [refusedDeload, refusedDeload, refusedDeload, { ...deload }] })
  api.requestReview.mockResolvedValue({ from: '2026-12-14', proposals: [], commentary: ['Une séance sur 4.'] })

  const { result } = await settled()

  expect(result.current.proposals).toEqual([])
})

test('témoin : la relecture ne montre pas une proposition expirée', async () => {
  api.fetchProposals.mockResolvedValueOnce({ pending: [], history: [] })
  api.fetchProposals.mockResolvedValueOnce({ pending: [{ ...deload, proposedOn: '2026-12-14' }], history: [] })
  api.requestReview.mockResolvedValue({ from: '2026-12-14', proposals: [], commentary: ['Une séance sur 4.'] })

  const { result } = await settled()

  expect(result.current.proposals).toEqual([])
})

test('témoin : une proposition acceptée pendant l’analyse reste acceptée, une seule fois, même relue « en attente »', async () => {
  let answer: (value: unknown) => void = () => {}
  api.fetchProposals.mockResolvedValueOnce({ pending: [protein], history: [{ ...protein }] })
  // La relecture est partie avant que l'acceptation n'arrive en base.
  api.fetchProposals.mockResolvedValueOnce({ pending: [protein, deload], history: [{ ...protein }, { ...deload }] })
  api.requestReview.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const { result } = renderHook(() => useWeeklyReview(date))
  await waitFor(() => expect(result.current.generating).toBe(true))

  await act(() => result.current.accept('p0'))
  await act(async () => answer({ from: '2026-12-14', proposals: [], commentary: ['Une séance sur 4.'] }))
  await waitFor(() => expect(result.current.generating).toBe(false))

  expect(result.current.proposals.map(({ id, status }) => [id, status])).toEqual([
    ['p0', 'accepted'],
    ['p1', 'pending'],
  ])
})

test('témoin : la relecture échoue, la réponse de l’analyse s’affiche quand même', async () => {
  api.fetchProposals.mockResolvedValueOnce({ pending: [], history: [] })
  api.fetchProposals.mockRejectedValueOnce(new Error('TypeError: Load failed'))
  api.requestReview.mockResolvedValue({ from: '2026-12-14', proposals: [deload], commentary: ['Une séance sur 4.'] })

  const { result } = await settled()

  expect(result.current.commentary).toEqual(['Une séance sur 4.'])
  expect(result.current.proposals.map((proposal) => proposal.id)).toEqual(['p1'])
  expect(result.current.generationError).toBeNull()
})
