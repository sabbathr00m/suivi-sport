import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Meal, SaveDayInput } from '../../../src/features/nutrition/nutritionApi'

// Changement de jour sur un écran resté ouvert (perte P7 du contrôle du 03/12) : la journée
// de la veille ne doit ni s'afficher ni s'enregistrer comme celle du jour.

const api = vi.hoisted(() => ({
  fetchProfile: vi.fn(),
  fetchDay: vi.fn(),
  fetchNutritionRange: vi.fn(),
  saveDay: vi.fn(),
  saveQuickMeals: vi.fn(),
}))

vi.mock('../../../src/features/nutrition/nutritionApi', () => api)

import { useNutritionDay } from '../../../src/features/nutrition/useNutritionDay'

// Jeudi 3 décembre 2026, 21 h à Paris, puis vendredi 4 décembre, 8 h.
const evening = new Date('2026-12-03T20:00:00Z')
const morning = new Date('2026-12-04T07:00:00Z')

const SKYR: Meal = { label: 'Skyr', grams: 20 }
const SHAKER: Meal = { label: 'Shaker', grams: 25 }

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchProfile.mockResolvedValue({ proteinTargetG: 120, quickMeals: [SKYR, SHAKER] })
  api.fetchDay.mockImplementation(async (day: string) =>
    day === '2026-12-03' ? { entries: [SKYR], deviationDeclared: false } : null,
  )
  api.fetchNutritionRange.mockResolvedValue([])
  api.saveDay.mockResolvedValue(undefined)
  api.saveQuickMeals.mockResolvedValue(undefined)
})

function savedInputs(): SaveDayInput[] {
  return api.saveDay.mock.calls.map(([input]) => input as SaveDayInput)
}

/** Une écriture du 4 décembre qui contient le Skyr du 3. */
function wroteYesterdayIntoToday(): boolean {
  return savedInputs().some((input) => input.day === '2026-12-04' && input.entries.some((meal) => meal.label === 'Skyr'))
}

function openEvening() {
  return renderHook(({ at }) => useNutritionDay(at), { initialProps: { at: evening } })
}

test('P7 : un repas touché le matin, avant la relecture, ne reprend pas les repas de la veille', async () => {
  const view = openEvening()
  await waitFor(() => expect(view.result.current.total).toBe(20))

  // Réseau lent le matin : la journée du 4 tarde.
  let release: () => void = () => {}
  api.fetchDay.mockImplementation(() => new Promise((resolve) => (release = () => resolve(null))))
  view.rerender({ at: morning })
  act(() => view.result.current.addMeal(SHAKER))
  release()
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  expect(wroteYesterdayIntoToday()).toBe(false)
  expect(view.result.current.entries).not.toContainEqual(SKYR)
})

test('P7 : un envoi raté la veille repart dans la journée de la veille, pas dans celle du jour', async () => {
  api.fetchDay.mockResolvedValue(null)
  const view = openEvening()
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  api.saveDay.mockRejectedValueOnce(new Error('Failed to fetch'))
  act(() => view.result.current.addMeal(SKYR))
  await waitFor(() => expect(view.result.current.saveFailed).toBe(true))

  view.rerender({ at: morning })
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  expect(wroteYesterdayIntoToday()).toBe(false)
  await waitFor(() =>
    expect(savedInputs()).toContainEqual(expect.objectContaining({ day: '2026-12-03', entries: [SKYR] })),
  )
})

test('P7 : si la relecture du matin échoue, la veille ne s’affiche pas comme le jour même', async () => {
  const view = openEvening()
  await waitFor(() => expect(view.result.current.total).toBe(20))

  api.fetchDay.mockRejectedValue(new Error('Failed to fetch'))
  view.rerender({ at: morning })
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  expect(view.result.current.entries).toEqual([])
  expect(view.result.current.loadFailed).toBe(true)
})

test('P7 : une liste de repas récurrents non enregistrée la veille repart au changement de jour', async () => {
  api.fetchDay.mockResolvedValue(null)
  const view = openEvening()
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  api.saveQuickMeals.mockRejectedValueOnce(new Error('Failed to fetch'))
  act(() => view.result.current.saveQuickMeals([SHAKER]))
  await waitFor(() => expect(view.result.current.saveFailed).toBe(true))

  view.rerender({ at: morning })
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  // La liste du profil ne dépend pas du jour : celle qui attendait reste affichée et repart.
  expect(view.result.current.quickMeals).toEqual([SHAKER])
  await waitFor(() => expect(api.saveQuickMeals).toHaveBeenLastCalledWith([SHAKER]))
  expect(api.saveQuickMeals.mock.calls.length).toBeGreaterThan(1)
})
