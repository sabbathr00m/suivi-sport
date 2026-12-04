import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi, type Mock } from 'vitest'
import type { Meal } from '../../../src/features/nutrition/nutritionApi'

// Une relecture partie pendant qu'une écriture est encore en route a pu passer avant elle en
// base (suite de la perte P6 du contrôle du 03/12) : ce qu'elle trouve ne remplace pas ce qui
// est affiché, sinon la saisie disparaît de l'écran puis de la base à l'écriture suivante.

const api = vi.hoisted(() => ({
  fetchProfile: vi.fn(),
  fetchDay: vi.fn(),
  fetchNutritionRange: vi.fn(),
  saveDay: vi.fn(),
  saveQuickMeals: vi.fn(),
}))

vi.mock('../../../src/features/nutrition/nutritionApi', () => api)

import { useNutritionDay } from '../../../src/features/nutrition/useNutritionDay'

// Jeudi 3 décembre 2026, 13 h à Paris.
const date = new Date('2026-12-03T12:00:00Z')

const SKYR: Meal = { label: 'Skyr', grams: 20 }
const SHAKER: Meal = { label: 'Shaker', grams: 25 }

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchProfile.mockResolvedValue({ proteinTargetG: 120, quickMeals: [SKYR] })
  api.fetchDay.mockResolvedValue(null)
  api.fetchNutritionRange.mockResolvedValue([])
  api.saveDay.mockResolvedValue(undefined)
  api.saveQuickMeals.mockResolvedValue(undefined)
})

async function ready() {
  const hook = renderHook(() => useNutritionDay(date))
  await waitFor(() => expect(hook.result.current.loading).toBe(false))
  return hook
}

/** La prochaine écriture ne répond qu'à l'appel de la fonction rendue, comme sur un réseau lent. */
function slowNext(write: Mock): () => void {
  let answer: () => void = () => {}
  write.mockImplementationOnce(() => new Promise<void>((resolve) => (answer = resolve)))
  return () => answer()
}

test('un repas encore en route n’est pas effacé par une relecture qui l’a devancé en base', async () => {
  const { result } = await ready()
  const answer = slowNext(api.saveDay)

  act(() => result.current.addMeal(SKYR))
  // La relecture trouve la journée d'avant le repas : l'écriture n'est pas encore passée.
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.entries).toEqual([SKYR])

  await act(async () => answer())
  act(() => result.current.addMeal(SHAKER))
  expect(api.saveDay).toHaveBeenLastCalledWith(expect.objectContaining({ entries: [SKYR, SHAKER], proteinG: 45 }))
})

test('une liste de repas récurrents encore en route n’est pas remplacée par une relecture qui l’a devancée', async () => {
  const { result } = await ready()
  const answer = slowNext(api.saveQuickMeals)

  act(() => result.current.saveQuickMeals([SKYR, SHAKER]))
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.quickMeals).toEqual([SKYR, SHAKER])

  await act(async () => answer())
  expect(result.current.quickMeals).toEqual([SKYR, SHAKER])
  expect(result.current.saveFailed).toBe(false)
})

test('témoin : sans écriture en route, la relecture reprend ce que la base contient', async () => {
  const { result } = await ready()
  act(() => result.current.addMeal(SKYR))
  await waitFor(() => expect(api.saveDay).toHaveBeenCalledTimes(1))
  await act(async () => {})

  // Un autre appareil a changé la journée et la liste entre-temps.
  api.fetchDay.mockResolvedValue({ entries: [SKYR, SHAKER], deviationDeclared: false })
  api.fetchProfile.mockResolvedValue({ proteinTargetG: 120, quickMeals: [SHAKER] })
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.loading).toBe(false))

  expect(result.current.entries).toEqual([SKYR, SHAKER])
  expect(result.current.quickMeals).toEqual([SHAKER])
})
