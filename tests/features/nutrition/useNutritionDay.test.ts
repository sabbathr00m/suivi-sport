import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  fetchProfile: vi.fn(),
  fetchDay: vi.fn(),
  fetchNutritionRange: vi.fn(),
  saveDay: vi.fn(),
  saveQuickMeals: vi.fn(),
}))

vi.mock('../../../src/features/nutrition/nutritionApi', () => api)

import { useNutritionDay } from '../../../src/features/nutrition/useNutritionDay'

// Mercredi 18 novembre 2026, 13h à Paris.
const date = new Date('2026-11-18T12:00:00Z')

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchProfile.mockResolvedValue({
    proteinTargetG: 120,
    quickMeals: [
      { label: 'Skyr', grams: 20 },
      { label: 'Poulet riz', grams: 45 },
    ],
  })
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

test('un repas récurrent ajouté part à l’enregistrement avec le total du jour', async () => {
  const { result } = await ready()

  act(() => result.current.addMeal({ label: 'Skyr', grams: 20 }))
  act(() => result.current.addMeal({ label: 'Poulet riz', grams: 45 }))

  expect(result.current.total).toBe(65)
  expect(api.saveDay).toHaveBeenLastCalledWith({
    day: '2026-11-18',
    entries: [
      { label: 'Skyr', grams: 20 },
      { label: 'Poulet riz', grams: 45 },
    ],
    proteinG: 65,
    targetMet: false,
    deviationDeclared: false,
  })
})

test('deux ajouts dans le même instant ne se perdent pas', async () => {
  const { result } = await ready()

  act(() => {
    result.current.addMeal({ label: 'Skyr', grams: 20 })
    result.current.addMeal({ label: 'Poulet riz', grams: 45 })
  })

  expect(result.current.total).toBe(65)
  expect(api.saveDay).toHaveBeenLastCalledWith(expect.objectContaining({ proteinG: 65 }))
})

test('le total et la cible du jour viennent de la journée déjà saisie', async () => {
  api.fetchDay.mockResolvedValue({
    entries: [
      { label: 'Skyr', grams: 30 },
      { label: 'Omelette', grams: 25 },
    ],
    deviationDeclared: false,
  })

  const { result } = await ready()

  expect(api.fetchDay).toHaveBeenCalledWith('2026-11-18')
  expect(result.current.total).toBe(55)
  expect(result.current.target).toBe(120)
  expect(result.current.met).toBe(false)
  expect(result.current.quickMeals).toHaveLength(2)
})

test('l’écart marque la journée sans modifier le total', async () => {
  api.fetchDay.mockResolvedValue({ entries: [{ label: 'Skyr', grams: 30 }], deviationDeclared: false })
  const { result } = await ready()

  act(() => result.current.declareDeviation())

  expect(result.current.total).toBe(30)
  expect(result.current.deviation).toBe(true)
  expect(api.saveDay).toHaveBeenLastCalledWith({
    day: '2026-11-18',
    entries: [{ label: 'Skyr', grams: 30 }],
    proteinG: 30,
    targetMet: false,
    deviationDeclared: true,
  })
})

test('la saisie libre en grammes est additionnée comme « Autre repas »', async () => {
  const { result } = await ready()

  act(() => result.current.addMeal({ label: 'Skyr', grams: 20 }))
  act(() => result.current.addGrams(32))

  expect(result.current.total).toBe(52)
  expect(result.current.entries.at(-1)).toEqual({ label: 'Autre repas', grams: 32 })
})

test.each([0, -10, Number.NaN])('une saisie libre invalide est ignorée (%s)', async (grams) => {
  const { result } = await ready()

  act(() => result.current.addGrams(grams))

  expect(result.current.total).toBe(0)
  expect(api.saveDay).not.toHaveBeenCalled()
})

test('la cible est atteinte à la cible exacte', async () => {
  api.fetchDay.mockResolvedValue({ entries: [{ label: 'Journée', grams: 100 }], deviationDeclared: false })
  const { result } = await ready()

  act(() => result.current.addMeal({ label: 'Skyr', grams: 20 }))

  expect(result.current.met).toBe(true)
  expect(api.saveDay).toHaveBeenLastCalledWith(expect.objectContaining({ proteinG: 120, targetMet: true }))
})

test('une erreur d’enregistrement garde le total et la signale', async () => {
  api.saveDay.mockRejectedValue(new Error('Failed to fetch'))
  const { result } = await ready()

  act(() => result.current.addMeal({ label: 'Skyr', grams: 20 }))

  await waitFor(() => expect(result.current.saveFailed).toBe(true))
  expect(result.current.total).toBe(20)
})

test('retire une saisie du jour', async () => {
  api.fetchDay.mockResolvedValue({
    entries: [
      { label: 'Skyr', grams: 30 },
      { label: 'Omelette', grams: 25 },
    ],
    deviationDeclared: false,
  })
  const { result } = await ready()

  act(() => result.current.removeEntry(0))

  expect(result.current.total).toBe(25)
  expect(result.current.entries).toEqual([{ label: 'Omelette', grams: 25 }])
})

test('les repas récurrents s’enregistrent dans le profil', async () => {
  const { result } = await ready()
  const meals = [
    { label: 'Skyr', grams: 20 },
    { label: 'Poulet riz', grams: 45 },
    { label: 'Shaker', grams: 25 },
  ]

  act(() => result.current.saveQuickMeals(meals))

  expect(result.current.quickMeals).toEqual(meals)
  expect(api.saveQuickMeals).toHaveBeenCalledWith(meals)
})

test('un chargement raté bloque toute saisie au lieu d’écraser la journée', async () => {
  api.fetchDay.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = renderHook(() => useNutritionDay(date))
  await waitFor(() => expect(result.current.loadFailed).toBe(true))

  act(() => result.current.addMeal({ label: 'Skyr', grams: 20 }))
  act(() => result.current.saveQuickMeals([]))

  expect(api.saveDay).not.toHaveBeenCalled()
  expect(api.saveQuickMeals).not.toHaveBeenCalled()

  act(() => result.current.retry())

  await waitFor(() => expect(result.current.loadFailed).toBe(false))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.quickMeals).toHaveLength(2)
})

test('la semaine des protéines, aujourd’hui reflétant les saisies', async () => {
  api.fetchNutritionRange.mockResolvedValue([
    { day: '2026-11-12', proteinG: 125, targetMet: true },
    { day: '2026-11-14', proteinG: 98, targetMet: false },
    // La ligne du jour en base, avant la saisie qui suit.
    { day: '2026-11-18', proteinG: 0, targetMet: false },
  ])
  const { result } = await ready()

  expect(api.fetchNutritionRange).toHaveBeenCalledWith('2026-11-12', '2026-11-18')
  expect(result.current.week).toHaveLength(7)
  expect(result.current.week[0]).toEqual({ day: '2026-11-12', grams: 125, met: true })
  expect(result.current.week.at(-1)).toEqual({ day: '2026-11-18', grams: null, met: false })

  act(() => result.current.addMeal({ label: 'Skyr', grams: 20 }))

  expect(result.current.week.at(-1)).toEqual({ day: '2026-11-18', grams: 20, met: false })
})

// — Revue finale : une relecture (retour sur l'écran) ne perd aucune saisie —

test('une saisie pendant une relecture compte, et la relecture ne l’efface pas', async () => {
  const { result } = await ready()
  let resolveDay: (day: null) => void = () => {}
  api.fetchDay.mockImplementationOnce(() => new Promise((resolve) => (resolveDay = resolve)))

  act(() => result.current.retry())
  expect(result.current.loading).toBe(true)
  act(() => result.current.addMeal({ label: 'Skyr', grams: 20 }))

  // La saisie part tout de suite, même pendant la relecture.
  expect(api.saveDay).toHaveBeenLastCalledWith(expect.objectContaining({ entries: [{ label: 'Skyr', grams: 20 }] }))
  // La relecture répond avec la journée d'avant la saisie : elle ne l'efface pas.
  await act(async () => resolveDay(null))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.entries).toEqual([{ label: 'Skyr', grams: 20 }])
  expect(result.current.total).toBe(20)
})

test('une saisie non enregistrée survit à la relecture, puis repart', async () => {
  api.saveDay.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  act(() => result.current.addMeal({ label: 'Skyr', grams: 20 }))
  await waitFor(() => expect(result.current.saveFailed).toBe(true))

  // Retour sur l'écran : la base n'a pas le repas.
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.loading).toBe(false))

  expect(result.current.entries).toEqual([{ label: 'Skyr', grams: 20 }])
  await waitFor(() => expect(api.saveDay).toHaveBeenCalledTimes(2))
  expect(api.saveDay).toHaveBeenLastCalledWith(expect.objectContaining({ entries: [{ label: 'Skyr', grams: 20 }], proteinG: 20 }))
  await waitFor(() => expect(result.current.saveFailed).toBe(false))
})

test('une saisie refusée avant la première lecture réussie le dit, et la journée se relit pour réessayer', async () => {
  api.fetchDay.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = renderHook(() => useNutritionDay(date))
  await waitFor(() => expect(result.current.loadFailed).toBe(true))
  const reads = api.fetchDay.mock.calls.length

  let added: boolean | undefined
  act(() => {
    added = result.current.addMeal({ label: 'Skyr', grams: 20 })
  })

  expect(added).toBe(false)
  expect(result.current.loaded).toBe(false)
  expect(api.saveDay).not.toHaveBeenCalled()
  expect(api.fetchDay).toHaveBeenCalledTimes(reads + 1)

  await waitFor(() => expect(result.current.loaded).toBe(true))
  act(() => {
    added = result.current.addMeal({ label: 'Skyr', grams: 20 })
  })
  expect(added).toBe(true)
  expect(api.saveDay).toHaveBeenCalledTimes(1)
})

test('un premier chargement raté bloque toujours la saisie', async () => {
  api.fetchDay.mockRejectedValueOnce(new Error('Failed to fetch'))
  const hook = renderHook(() => useNutritionDay(date))
  await waitFor(() => expect(hook.result.current.loadFailed).toBe(true))

  act(() => hook.result.current.addMeal({ label: 'Skyr', grams: 20 }))

  expect(api.saveDay).not.toHaveBeenCalled()
})

test('l’échec d’un envoi dépassé ne signale rien : la journée suivante est en base', async () => {
  let failFirst: (error: Error) => void = () => {}
  api.saveDay.mockImplementationOnce(() => new Promise((_, reject) => (failFirst = reject)))
  const { result } = await ready()

  act(() => result.current.addMeal({ label: 'Skyr', grams: 20 }))
  act(() => result.current.addMeal({ label: 'Poulet riz', grams: 45 }))
  await waitFor(() => expect(api.saveDay).toHaveBeenCalledTimes(2))
  await act(async () => failFirst(new Error('Failed to fetch')))

  expect(result.current.saveFailed).toBe(false)
})

// — Heure des repas (11/12/2026) : chaque saisie porte l'heure de Paris, et elle se corrige —

afterEach(() => {
  vi.useRealTimers()
})

/** L'horloge de l'iPhone, seule simulée : les attentes de la lecture restent réelles. */
function clockAt(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

test('un repas ajouté à la journée en cours prend l’heure de Paris, la saisie libre aussi', async () => {
  clockAt('2026-11-18T11:30:00Z') // mercredi 18, 12 h 30 à Paris
  const { result } = await ready()

  act(() => result.current.addMeal({ label: 'Skyr', grams: 20 }))
  act(() => result.current.addGrams(32))

  expect(api.saveDay).toHaveBeenLastCalledWith(
    expect.objectContaining({
      entries: [
        { label: 'Skyr', grams: 20, time: '12:30' },
        { label: 'Autre repas', grams: 32, time: '12:30' },
      ],
    }),
  )
  expect(result.current.entries.at(-1)).toEqual({ label: 'Autre repas', grams: 32, time: '12:30' })
})

test('un repas ajouté à la veille restée affichée après minuit ne prend aucune heure', async () => {
  clockAt('2026-11-18T23:10:00Z') // déjà jeudi 19, 0 h 10 à Paris
  const { result } = await ready()

  act(() => result.current.addMeal({ label: 'Skyr', grams: 20 }))

  // Strictement : pas de clé `time`, rien de nul n'est écrit.
  expect(api.saveDay.mock.lastCall?.[0].entries).toStrictEqual([{ label: 'Skyr', grams: 20 }])
})

const OMELETTE_8H = { label: 'Omelette', grams: 25, time: '08:00' }
const SKYR = { label: 'Skyr', grams: 20 }

test('l’heure d’un repas se change à sa place, sans toucher aux autres', async () => {
  api.fetchDay.mockResolvedValue({ entries: [OMELETTE_8H, SKYR], deviationDeclared: false })
  const { result } = await ready()

  let saved: boolean | undefined
  act(() => {
    saved = result.current.setEntryTime(1, SKYR, '10:30')
  })

  expect(saved).toBe(true)
  expect(api.saveDay).toHaveBeenLastCalledWith({
    day: '2026-11-18',
    entries: [OMELETTE_8H, { label: 'Skyr', grams: 20, time: '10:30' }],
    proteinG: 45,
    targetMet: false,
    deviationDeclared: false,
  })
  expect(result.current.entries).toEqual([OMELETTE_8H, { label: 'Skyr', grams: 20, time: '10:30' }])
})

test.each(['25:00', '', '8:15'])('une heure mal formée est refusée, rien ne part (« %s »)', async (time) => {
  api.fetchDay.mockResolvedValue({ entries: [OMELETTE_8H, SKYR], deviationDeclared: false })
  const { result } = await ready()

  let saved: boolean | undefined
  act(() => {
    saved = result.current.setEntryTime(0, OMELETTE_8H, time)
  })

  expect(saved).toBe(false)
  expect(api.saveDay).not.toHaveBeenCalled()
  expect(result.current.entries).toEqual([OMELETTE_8H, SKYR])
})

test('une place qui ne porte plus le repas ouvert est refusée : l’heure n’atterrit jamais sur un autre repas', async () => {
  api.fetchDay.mockResolvedValue({ entries: [OMELETTE_8H, { label: 'Poulet', grams: 45 }], deviationDeclared: false })
  const { result } = await ready()

  const results: boolean[] = []
  act(() => {
    // Le Skyr ouvert a disparu de la journée relue : un autre repas est à sa place, ou plus rien.
    results.push(result.current.setEntryTime(1, SKYR, '10:30'))
    results.push(result.current.setEntryTime(5, SKYR, '10:30'))
    // Même repas, mais son heure a changé entre-temps.
    results.push(result.current.setEntryTime(0, { label: 'Omelette', grams: 25 }, '09:00'))
  })

  expect(results).toEqual([false, false, false])
  expect(api.saveDay).not.toHaveBeenCalled()
})

test('une heure inchangée n’écrit rien', async () => {
  api.fetchDay.mockResolvedValue({ entries: [OMELETTE_8H, SKYR], deviationDeclared: false })
  const { result } = await ready()

  let saved: boolean | undefined
  act(() => {
    saved = result.current.setEntryTime(0, OMELETTE_8H, '08:00')
  })

  expect(saved).toBe(true)
  expect(api.saveDay).not.toHaveBeenCalled()
})

test('avant la première lecture réussie, aucune heure ne s’enregistre', async () => {
  api.fetchDay.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = renderHook(() => useNutritionDay(date))
  await waitFor(() => expect(result.current.loadFailed).toBe(true))

  let saved: boolean | undefined
  act(() => {
    saved = result.current.setEntryTime(0, SKYR, '10:30')
  })

  expect(saved).toBe(false)
  expect(api.saveDay).not.toHaveBeenCalled()
})

test('une heure changée pendant une relecture compte, et la relecture ne l’efface pas', async () => {
  api.fetchDay.mockResolvedValue({ entries: [OMELETTE_8H, SKYR], deviationDeclared: false })
  const { result } = await ready()
  let resolveDay: (day: { entries: (typeof SKYR)[]; deviationDeclared: boolean }) => void = () => {}
  api.fetchDay.mockImplementationOnce(() => new Promise((resolve) => (resolveDay = resolve)))

  act(() => result.current.retry())
  expect(result.current.loading).toBe(true)
  act(() => {
    result.current.setEntryTime(1, SKYR, '10:30')
  })

  // La relecture répond avec la journée d'avant le changement : elle ne l'efface pas.
  await act(async () => resolveDay({ entries: [OMELETTE_8H, SKYR], deviationDeclared: false }))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.entries).toEqual([OMELETTE_8H, { label: 'Skyr', grams: 20, time: '10:30' }])
  expect(api.saveDay).toHaveBeenLastCalledWith(
    expect.objectContaining({ entries: [OMELETTE_8H, { label: 'Skyr', grams: 20, time: '10:30' }] }),
  )
})
