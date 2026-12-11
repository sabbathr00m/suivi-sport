import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Aujourd'hui avec le vrai useMeasurements, sur une base simulée ; les autres sources sont figées.
const hooks = vi.hoisted(() => ({
  useSessionLog: vi.fn(),
  useHealth: vi.fn(),
  useNutritionDay: vi.fn(),
  useProgram: vi.fn(),
  useReviewStatus: vi.fn(),
  fetchFirstNutritionDay: vi.fn(),
}))

const api = vi.hoisted(() => ({
  fetchMeasurements: vi.fn(),
  fetchWeighIns: vi.fn(),
  saveWeighIn: vi.fn(),
  saveTapeMeasurement: vi.fn(),
}))

vi.mock('../../../src/features/session/useSessionLog', () => ({ useSessionLog: hooks.useSessionLog }))
vi.mock('../../../src/features/health/useHealth', () => ({ useHealth: hooks.useHealth }))
vi.mock('../../../src/features/nutrition/useNutritionDay', () => ({ useNutritionDay: hooks.useNutritionDay }))
vi.mock('../../../src/features/session/useProgram', () => ({ useProgram: hooks.useProgram }))
vi.mock('../../../src/features/review/useReviewStatus', () => ({ useReviewStatus: hooks.useReviewStatus }))
vi.mock('../../../src/features/nutrition/nutritionApi', () => ({
  fetchFirstNutritionDay: hooks.fetchFirstNutritionDay,
}))
vi.mock('../../../src/features/measurements/measurementsApi', () => api)

import { useTodayModel } from '../../../src/features/today/useTodayModel'
import { weighInOf } from '../../../src/lib/domain/weight'

// Vendredi 11 décembre 2026, 8 h à Paris.
const friday = new Date('2026-12-11T07:00:00Z')

const waistOnly = (cm: number | null) => ({ weightKg: null, waistCm: cm, armCm: null, thighCm: null, chestCm: null })

beforeEach(() => {
  Object.values(hooks).forEach((fn) => fn.mockReset())
  Object.values(api).forEach((fn) => fn.mockReset())
  hooks.useSessionLog.mockReturnValue({ loading: false, error: false, reload: vi.fn(), day: null, sets: [] })
  hooks.useHealth.mockReturnValue({ loading: false, error: false, data: null, reload: vi.fn() })
  hooks.useNutritionDay.mockReturnValue({
    loading: false,
    loadFailed: false,
    retry: vi.fn(),
    total: 0,
    target: 120,
    met: false,
    quickMeals: [],
    addMeal: vi.fn(),
  })
  hooks.useProgram.mockReturnValue({ loading: false, error: false, days: [], sessions: [], reload: vi.fn() })
  hooks.useReviewStatus.mockReturnValue({ loading: false, error: false, established: false, pendingProposals: 0, reload: vi.fn() })
  hooks.fetchFirstNutritionDay.mockResolvedValue(null)
  // La balance a pesé hier et ce matin ; le dernier tour de taille date du 3 décembre.
  api.fetchWeighIns.mockResolvedValue([
    weighInOf({ at: '2026-12-10T06:30:00.000Z', kg: 91.8, source: 'sante' }),
    weighInOf({ at: '2026-12-11T06:30:00.000Z', kg: 91.6, source: 'sante' }),
  ])
  api.fetchMeasurements.mockResolvedValue([{ measuredOn: '2026-12-03', ...waistOnly(95) }])
  api.saveWeighIn.mockResolvedValue(undefined)
  api.saveTapeMeasurement.mockResolvedValue(undefined)
})

// Contre-vérification du 11/12/2026 : après une saisie ratée depuis la carte, la carte, seule entrée
// vers « Nouvelle mesure » sur Aujourd'hui, ne revenait plus de la journée, « Réessayer » compris.
test('après un tour de taille non enregistré, la carte de la semaine reste là pour le ressaisir', async () => {
  const { result } = renderHook(() => useTodayModel(friday))
  await waitFor(() => expect(result.current.model).not.toBeNull())
  expect(result.current.model?.weighInDue).toBe(true)
  expect(result.current.model?.weighInKind).toBe('tour-de-taille')

  // Hors réseau, depuis la carte : 93 cm, non enregistré.
  api.saveTapeMeasurement.mockRejectedValueOnce(new Error('Failed to fetch'))
  let saved = true
  await act(async () => {
    saved = await result.current.saveMeasurement(waistOnly(93))
  })
  expect(saved).toBe(false)
  expect(result.current.incomplete).toBe(true)
  expect(result.current.model?.weighInDue).toBe(true)
  expect(result.current.model?.weighInKind).toBe('tour-de-taille')

  // Le réseau revenu, « Réessayer » : la base n'a toujours rien, la carte reste.
  act(() => result.current.retry())
  await waitFor(() => expect(api.fetchMeasurements).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.model?.weighInDue).toBe(true))
  expect(result.current.model?.weighInKind).toBe('tour-de-taille')

  // La ressaisie depuis la carte est enregistrée : la carte s'en va, le bandeau aussi.
  await act(async () => {
    saved = await result.current.saveMeasurement(waistOnly(93))
  })
  expect(saved).toBe(true)
  expect(result.current.model?.weighInDue).toBe(false)
  expect(result.current.incomplete).toBe(false)
  expect(api.saveTapeMeasurement).toHaveBeenCalledTimes(2)
})

// Dernier contrôle du 11/12/2026 : l'écriture passe, sa réponse se perd. La carte s'en allait à la
// relecture, mais le bandeau restait jusqu'au lendemain, sans rien pour le lever.
test('une mesure arrivée en base malgré une réponse perdue : « Réessayer » lève le bandeau', async () => {
  const { result } = renderHook(() => useTodayModel(friday))
  await waitFor(() => expect(result.current.model).not.toBeNull())

  api.saveTapeMeasurement.mockRejectedValueOnce(new Error('Load failed'))
  await act(async () => {
    await result.current.saveMeasurement(waistOnly(93))
  })
  expect(result.current.incomplete).toBe(true)

  // La base a bien le tour de taille du jour.
  api.fetchMeasurements.mockResolvedValue([
    { measuredOn: '2026-12-03', ...waistOnly(95) },
    { measuredOn: '2026-12-11', ...waistOnly(93) },
  ])
  act(() => result.current.retry())
  await waitFor(() => expect(api.fetchMeasurements).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.incomplete).toBe(false))
  expect(result.current.model?.weighInDue).toBe(false)
  expect(api.saveTapeMeasurement).toHaveBeenCalledTimes(1)
})
