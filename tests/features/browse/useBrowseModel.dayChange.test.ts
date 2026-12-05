import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Parcourir reste monté d'un jour à l'autre (relecture du 05/12) : après minuit, sa tuile Protéines
// lit la journée du nouveau jour, pas encore lue. Le vrai useNutritionDay ; seule la base est simulée.

const api = vi.hoisted(() => ({
  fetchProfile: vi.fn(),
  fetchDay: vi.fn(),
  fetchNutritionRange: vi.fn(),
  saveDay: vi.fn(),
  saveQuickMeals: vi.fn(),
}))

const stable = vi.hoisted(() => {
  const noop = () => {}
  return {
    health: { loading: false, error: false, data: null, reload: noop },
    program: { loading: false, error: false, days: [], sessions: [], reload: noop },
    measurements: { loading: false, error: null, weighIns: [], lastWeighIn: null, trendKgPerWeek: null, reload: noop },
  }
})

vi.mock('../../../src/features/nutrition/nutritionApi', () => api)
vi.mock('../../../src/features/health/useHealth', () => ({ useHealth: () => stable.health }))
vi.mock('../../../src/features/session/useProgram', () => ({ useProgram: () => stable.program }))
vi.mock('../../../src/features/measurements/useMeasurements', () => ({ useMeasurements: () => stable.measurements }))

import { useBrowseModel } from '../../../src/features/browse/useBrowseModel'

// Jeudi 3 décembre 2026, 21 h à Paris, puis vendredi 4 décembre, 8 h.
const evening = new Date('2026-12-03T20:00:00Z')
const morning = new Date('2026-12-04T07:00:00Z')

// Deux jours à la cible de 120 g dans la semaine.
const RECORDS = [
  { day: '2026-12-01', proteinG: 125, targetMet: true },
  { day: '2026-12-02', proteinG: 90, targetMet: false },
  { day: '2026-12-03', proteinG: 130, targetMet: true },
]

/** La journée du 3 et ses 130 g ; rien encore le 4. */
const storedDay = async (day: string) =>
  day === '2026-12-03' ? { entries: [{ label: 'Journée', grams: 130 }], deviationDeclared: false } : null

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchProfile.mockResolvedValue({ proteinTargetG: 120, quickMeals: [] })
  api.fetchDay.mockImplementation(storedDay)
  api.fetchNutritionRange.mockImplementation(async (from: string, to: string) =>
    RECORDS.filter((record) => record.day >= from && record.day <= to),
  )
})

const NEUTRAL = { value: '—', sub: 'jours à la cible', grams: [], max: 0 }

test('après minuit, la tuile Protéines reste neutre tant que la journée n’est pas lue, même hors réseau', async () => {
  const view = renderHook(({ at }) => useBrowseModel(at), { initialProps: { at: evening } })
  await waitFor(() => expect(view.result.current.model?.protein.value).toBe('2 sur 7'))

  // Le matin, hors réseau : la journée du 4 ne se lit pas.
  api.fetchDay.mockRejectedValue(new Error('Load failed'))
  view.rerender({ at: morning })
  expect(view.result.current.model?.protein).toEqual(NEUTRAL)
  await waitFor(() => expect(api.fetchDay).toHaveBeenCalledWith('2026-12-04'))
  await act(async () => {})
  expect(view.result.current.model?.protein).toEqual(NEUTRAL)

  // Le réseau revient : la relecture rend les chiffres de la semaine qui finit le 4.
  api.fetchDay.mockImplementation(storedDay)
  act(() => view.result.current.retry())
  await waitFor(() => expect(view.result.current.model?.protein.sub).toBe('jours à la cible de 120 g'))
  expect(view.result.current.model?.protein.value).toBe('2 sur 7')
  expect(view.result.current.model?.protein.grams).toEqual([null, null, null, 125, 90, 130, null])
})
