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

// — Relecture du 05/12 : ce que la veille n'a pas enregistré repart jusqu'à ce que ça passe —

/** Le soir, hors réseau : le Skyr reste affiché, pas en base ; à la reprise du matin, toujours sans réseau. */
async function skyrUnsavedThroughMidnight() {
  api.fetchDay.mockResolvedValue(null)
  const view = openEvening()
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  api.saveDay.mockRejectedValue(new Error('Load failed'))
  act(() => view.result.current.addMeal(SKYR))
  await waitFor(() => expect(view.result.current.saveFailed).toBe(true))

  view.rerender({ at: morning })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await act(async () => {})
  // Le renvoi fait au changement de jour a échoué lui aussi ; le réseau revient ensuite.
  expect(savedInputs().filter((input) => input.day === '2026-12-03').length).toBeGreaterThanOrEqual(2)
  api.saveDay.mockResolvedValue(undefined)
  return view
}

/** Les écritures parties depuis `from` : la veille a-t-elle reçu son Skyr ? */
const yesterdaySentSince = (from: number) =>
  savedInputs()
    .slice(from)
    .some((input) => input.day === '2026-12-03' && input.entries.some((meal) => meal.label === 'Skyr'))

test('P7 : un repas de la veille dont le renvoi de minuit échoue aussi repart à la relecture suivante, vers la veille', async () => {
  const view = await skyrUnsavedThroughMidnight()
  const from = api.saveDay.mock.calls.length

  act(() => view.result.current.retry())
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  expect(yesterdaySentSince(from)).toBe(true)
  expect(wroteYesterdayIntoToday()).toBe(false)
})

test('P7 : une écriture de la veille encore en route à minuit, refusée ensuite, repart à la relecture suivante', async () => {
  api.fetchDay.mockResolvedValue(null)
  const view = openEvening()
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  // L'app est suspendue la requête en route ; iOS ne la dit perdue qu'après la reprise du matin.
  let fail: (error: Error) => void = () => {}
  api.saveDay.mockImplementationOnce(() => new Promise<void>((_, reject) => (fail = reject)))
  act(() => view.result.current.addMeal(SKYR))
  view.rerender({ at: morning })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await act(async () => fail(new Error('The network connection was lost.')))
  const from = api.saveDay.mock.calls.length

  act(() => view.result.current.retry())
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  expect(yesterdaySentSince(from)).toBe(true)
  expect(wroteYesterdayIntoToday()).toBe(false)
})

test('P7 : au retour du réseau, ce que la veille n’a pas enregistré repart, sans relire la journée affichée', async () => {
  await skyrUnsavedThroughMidnight()
  const from = api.saveDay.mock.calls.length
  const reads = api.fetchDay.mock.calls.length

  act(() => {
    window.dispatchEvent(new Event('online'))
  })

  await waitFor(() => expect(yesterdaySentSince(from)).toBe(true))
  expect(api.fetchDay).toHaveBeenCalledTimes(reads)
})

test('P7 : au retour dans l’app, ce que la veille n’a pas enregistré repart, sans relire la journée affichée', async () => {
  await skyrUnsavedThroughMidnight()
  const from = api.saveDay.mock.calls.length
  const reads = api.fetchDay.mock.calls.length

  expect(document.visibilityState).toBe('visible')
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })

  await waitFor(() => expect(yesterdaySentSince(from)).toBe(true))
  expect(api.fetchDay).toHaveBeenCalledTimes(reads)
})

test('P7 : un jour jamais lu n’est jamais renvoyé, il écraserait sa journée en base', async () => {
  // Le soir, la journée n'a pas pu être lue : rien n'y a été saisi.
  api.fetchDay.mockRejectedValue(new Error('Load failed'))
  const view = openEvening()
  await waitFor(() => expect(view.result.current.loadFailed).toBe(true))
  api.fetchDay.mockResolvedValue(null)
  view.rerender({ at: morning })
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  act(() => {
    window.dispatchEvent(new Event('online'))
  })
  await act(async () => {})

  expect(api.saveDay).not.toHaveBeenCalled()
})

test('la liste des repas récurrents s’enregistre encore avant la lecture du jour, une fois lue la veille', async () => {
  api.fetchDay.mockResolvedValue(null)
  const view = openEvening()
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  // Le matin, la journée tarde ; la liste, commune à tous les jours, est déjà connue.
  api.fetchDay.mockImplementation(() => new Promise(() => {}))
  view.rerender({ at: morning })
  const meals = [SKYR, SHAKER, { label: 'Poulet', grams: 35 }]
  act(() => view.result.current.saveQuickMeals(meals))

  expect(api.saveQuickMeals).toHaveBeenCalledWith(meals)
  expect(view.result.current.quickMeals).toEqual(meals)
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

test('P7 : la liste de la veille, renvoyée le matin, qui échoue encore, le dit sur l’écran du jour', async () => {
  api.fetchDay.mockResolvedValue(null)
  const view = openEvening()
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  api.saveQuickMeals.mockRejectedValueOnce(new Error('Load failed'))
  act(() => view.result.current.saveQuickMeals([SHAKER]))
  await waitFor(() => expect(view.result.current.saveFailed).toBe(true))

  // Le matin, le renvoi de la liste tarde, puis échoue encore.
  let fail: (error: Error) => void = () => {}
  api.saveQuickMeals.mockImplementation(() => new Promise<void>((_, reject) => (fail = reject)))
  view.rerender({ at: morning })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await waitFor(() => expect(api.saveQuickMeals).toHaveBeenCalledTimes(2))
  await act(async () => fail(new Error('Load failed')))

  expect(view.result.current.quickMeals).toEqual([SHAKER])
  expect(view.result.current.saveFailed).toBe(true)
})
