import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  fetchReview: vi.fn(),
  fetchProposals: vi.fn(),
  requestReview: vi.fn(),
}))

vi.mock('../../../src/features/review/reviewApi', () => api)

import { useReviewStatus } from '../../../src/features/review/useReviewStatus'

// Lundi 21 décembre 2026, 10 h à Paris.
const date = new Date('2026-12-21T09:00:00Z')

const proposal = (id: string, target: string, proposedOn = '2026-12-21') => ({
  id,
  kind: 'load' as const,
  target,
  change: { loadKg: 82.5 },
  rationale: 'Quatre séries validées.',
  status: 'pending' as const,
  proposedOn,
})

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchReview.mockResolvedValue(null)
  api.fetchProposals.mockResolvedValue({ pending: [proposal('p1', 'presse'), proposal('p2', 'mollets')], history: [] })
})

test('useReviewStatus n’établit jamais le bilan', async () => {
  const { result } = renderHook(() => useReviewStatus(date))

  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(api.requestReview).not.toHaveBeenCalled()
  expect(api.fetchReview).toHaveBeenCalledWith('2026-12-21')
  expect(result.current).toMatchObject({ established: false, pendingProposals: 2 })
})

test('un bilan déjà établi', async () => {
  api.fetchReview.mockResolvedValue({ commentary: [] })

  const { result } = renderHook(() => useReviewStatus(date))

  await waitFor(() => expect(result.current.established).toBe(true))
})

test('une proposition expirée ou réduite au silence ne compte pas', async () => {
  const refused = { kind: 'load' as const, target: 'mollets', status: 'rejected' as const, proposedOn: '2026-11-30' }
  api.fetchProposals.mockResolvedValue({
    pending: [proposal('p1', 'presse', '2026-12-01'), proposal('p2', 'mollets'), proposal('p3', 'curl')],
    history: [refused, { ...refused, proposedOn: '2026-12-07' }, { ...refused, proposedOn: '2026-12-14' }],
  })

  const { result } = renderHook(() => useReviewStatus(date))

  await waitFor(() => expect(result.current.loading).toBe(false))
  // p1 a plus d'une semaine, p2 vise un exercice refusé trois fois : reste p3.
  expect(result.current.pendingProposals).toBe(1)
})

test('une lecture ratée ne montre rien à décider', async () => {
  api.fetchProposals.mockRejectedValue(new Error('Failed to fetch'))

  const { result } = renderHook(() => useReviewStatus(date))

  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current).toMatchObject({ established: false, pendingProposals: 0 })
})
