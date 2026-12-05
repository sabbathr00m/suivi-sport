import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ReviewData } from '../../../src/lib/domain/weeklyReview'

// Changement de semaine sans rechargement (perte P8 du contrôle du 03/12) : la lecture de la
// semaine précédente ne doit pas rester affichée sous la nouvelle période.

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

// Dimanche 20 décembre 2026, 19 h à Paris, puis lundi 21 décembre, 8 h.
const sunday = new Date('2026-12-20T18:00:00Z')
const monday = new Date('2026-12-21T07:00:00Z')

const presseAt40 = ['2026-11-30', '2026-12-07', '2026-12-14'].map((day) => ({
  day,
  load: 40,
  allRepsCompleted: false,
}))

// Trois séances à 40 kg sans valider : de quoi demander un bilan chaque semaine.
function data(today: string): ReviewData {
  return {
    today,
    programWeekdays: [1, 2, 3, 4],
    proteinTargetG: 120,
    sessions: presseAt40.map(({ day }) => ({ day, programDayId: 'd1', status: 'partial' as const })),
    exercises: [{ slug: 'presse-cuisses', name: 'Presse à cuisses', entries: presseAt40 }],
    nutrition: [],
    weighIns: [],
    waists: [],
  }
}

const OLD_LINE = 'Semaine du 7 au 13 : trois séances, protéines à 95 g de moyenne.'

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchReviewData.mockImplementation(async (today: string) => ({ data: data(today), names: {} }))
  api.fetchProposals.mockResolvedValue({ pending: [], history: [] })
  // Le bilan de la semaine du 14 (période du 7 au 13) est établi ; celui du 21 pas encore.
  api.fetchReview.mockImplementation(async (weekOf: string) =>
    weekOf === '2026-12-14' ? { commentary: [OLD_LINE] } : null,
  )
  api.requestReview.mockRejectedValue(new Error('analyse en échec'))
})

afterEach(() => {
  vi.useRealTimers()
})

test('P8 : le lundi, la lecture de la semaine d’avant disparaît sous la nouvelle période', async () => {
  const view = renderHook(({ at }) => useWeeklyReview(at), { initialProps: { at: sunday } })
  await waitFor(() => expect(view.result.current.commentary).toEqual([OLD_LINE]))

  view.rerender({ at: monday })
  await waitFor(() => expect(view.result.current.stats?.from).toBe('2026-12-14'))
  await waitFor(() => expect(view.result.current.generating).toBe(false))

  expect(view.result.current.commentary).toEqual([])
  expect(view.result.current.established).toBe(false)
})

test('lundi, l’analyse de dimanche encore en route ne devient pas la lecture de la nouvelle semaine', async () => {
  api.fetchReview.mockResolvedValue(null)
  // Dimanche soir, l'analyse de la période du 7 au 13 part et met des dizaines de secondes.
  let answer: (reply: { from: string; commentary: string[]; proposals: [] }) => void = () => {}
  const sundayRequest = new Promise((resolve) => {
    answer = resolve
  })
  // Si la demande de lundi recevait encore celle de dimanche (relecture du 05/12, F2), sa réponse,
  // qui porte sur la période du 7 au 13, ne deviendrait pas pour autant la lecture de la semaine.
  api.requestReview.mockReturnValue(sundayRequest)

  const view = renderHook(({ at }) => useWeeklyReview(at), { initialProps: { at: sunday } })
  await waitFor(() => expect(api.requestReview).toHaveBeenCalledTimes(1))

  view.rerender({ at: monday })
  await waitFor(() => expect(api.requestReview).toHaveBeenCalledTimes(2))
  expect(api.requestReview.mock.calls[1][0].summary.from).toBe('2026-12-14')

  answer({ from: '2026-12-07', commentary: [OLD_LINE], proposals: [] })
  await waitFor(() => expect(view.result.current.generating).toBe(false))

  expect(view.result.current.commentary).toEqual([])
  expect(view.result.current.established).toBe(false)
})

test('lundi, l’échec de l’analyse de dimanche ne reste pas affiché à côté de l’attente de la montre', async () => {
  // La montre a envoyé dimanche à 8 h : dimanche soir, rien n'attend ; lundi matin, le bilan attend son envoi.
  api.fetchReviewData.mockImplementation(async (today: string) => ({
    data: { ...data(today), health: { daily: [], nights: [], workouts: [], lastSyncAt: '2026-12-20T07:00:00Z' } },
    names: {},
  }))
  api.fetchReview.mockResolvedValue(null)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(sunday)
  const view = renderHook(({ at }) => useWeeklyReview(at), { initialProps: { at: sunday } })
  await waitFor(() => expect(view.result.current.generationError).not.toBeNull())

  vi.setSystemTime(monday)
  view.rerender({ at: monday })

  // Dès le changement de semaine, puis une fois le chargement arrêté sur l'attente de la montre.
  expect(view.result.current.generationError).toBeNull()
  await waitFor(() => expect(view.result.current.waitingForSync).toBe(true))
  expect(view.result.current.generationError).toBeNull()
})
