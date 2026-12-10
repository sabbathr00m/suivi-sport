import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Relecture du 05/12 : une séance commence « partielle » (migration 0001) et ne passait « terminée »
// que par markSessionDone, appelé quand l'écran voit la séance complète. Une série d'un jour que
// l'écran ne montre plus, arrivée en base après minuit (par l'envoi des jours précédents d'une app
// relancée, ou par la réponse d'une écriture une fois l'écran passé à mardi), complétait la séance
// sans la marquer « terminée » : le coach la lisait « commencée ». La séance complète en base passe
// maintenant « terminée ». Jamais, en revanche, pendant qu'une suppression est en route (témoins) :
// la base, lue avant qu'elle n'aboutisse, compterait encore la série supprimée.

type Slot = { day: string; programDayId: string; exerciseId: string; setNumber: number }
type Values = { loadKg: number | null; reps: number }

const api = vi.hoisted(() => ({
  fetchNextProgramDay: vi.fn(),
  fetchProgramDay: vi.fn(),
  fetchProgramDayById: vi.fn(),
  fetchSetsOfDay: vi.fn(),
  fetchLoadHistory: vi.fn(),
  saveSet: vi.fn(),
  markSessionDone: vi.fn(),
  deleteSet: vi.fn(),
  markSessionPartial: vi.fn(),
}))

vi.mock('../../../src/features/session/sessionApi', () => api)

import { useSessionLog } from '../../../src/features/session/useSessionLog'

// L'iPhone verrouillé : la page est cachée.
let visibility: DocumentVisibilityState = 'visible'
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })

// Lundi 16 novembre 2026, 19 h à Paris ; mardi 17, 7 h.
const monday = new Date('2026-11-16T18:00:00Z')
const tuesdayMorning = new Date('2026-11-17T06:00:00Z')
const MONDAY = '2026-11-16'
const TUESDAY = '2026-11-17'
const QUEUE = `suivi-sport:series-non-synchronisees:${MONDAY}`

const base = { unit: 'reps', tracksLoad: true, equipment: 'Machine', note: null, targetLoadKg: null }
const programDay = {
  id: 'd1',
  name: 'Bas du corps A',
  weekday: 1,
  versionCreatedAt: '2026-11-01T10:00:00+00:00',
  exercises: [
    { ...base, exerciseId: 'presse', name: 'Presse à cuisses', position: 1, targetSets: 4, targetReps: 10 },
    { ...base, exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12 },
  ],
}

/** La base simulée, par jour : les séries de la séance, et le statut de sa ligne `sessions`. */
const db = new Map<string, Values>()
const statuses = new Map<string, 'partial' | 'done'>()
/** Le réseau de la salle : coupé, toute requête échoue (« Load failed »). */
let online = true

const slotKey = (day: string, exerciseId: string, setNumber: number) => `${day}|${exerciseId}#${setNumber}`

function put(day: string, exerciseId: string, count: number, loadKg: number, reps: number) {
  for (let setNumber = 1; setNumber <= count; setNumber++) db.set(slotKey(day, exerciseId, setNumber), { loadKg, reps })
}

/** Numéros des séries d'un exercice en base, un jour donné. */
function numbers(day: string, exerciseId: string) {
  return [...db.keys()]
    .filter((key) => key.startsWith(`${day}|${exerciseId}#`))
    .map((key) => Number(key.split('#')[1]))
    .sort((a, b) => a - b)
}

/** Les séries d'un jour en base, comme les lit fetchSetsOfDay. */
function rowsOf(day: string) {
  return [...db.entries()]
    .filter(([key]) => key.startsWith(`${day}|`))
    .map(([key, values]) => {
      const [exerciseId, setNumber] = key.slice(day.length + 1).split('#')
      return { exerciseId, setNumber: Number(setNumber), ...values }
    })
}

function failIfOffline() {
  if (!online) throw new TypeError('Load failed')
}

// Comme sessionApi.saveSet : la première série crée la séance, « partielle ».
function writeToBase(input: Slot & Values) {
  db.set(slotKey(input.day, input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps })
  if (!statuses.has(input.day)) statuses.set(input.day, 'partial')
}

// Comme sessionApi.deleteSet : la série, puis la séance restée vide.
function removeFromBase(input: Slot) {
  db.delete(slotKey(input.day, input.exerciseId, input.setNumber))
  if (rowsOf(input.day).length === 0) statuses.delete(input.day)
}

beforeEach(() => {
  visibility = 'visible'
  online = true
  localStorage.clear()
  db.clear()
  statuses.clear()
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchNextProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDayById.mockImplementation(async () => {
    failIfOffline()
    return programDay
  })
  api.fetchSetsOfDay.mockImplementation(async (day: string) => {
    failIfOffline()
    return rowsOf(day)
  })
  api.fetchLoadHistory.mockResolvedValue({})
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    failIfOffline()
    writeToBase(input)
  })
  api.deleteSet.mockImplementation(async (input: Slot) => {
    failIfOffline()
    removeFromBase(input)
  })
  api.markSessionDone.mockImplementation(async (input: { day: string }) => {
    failIfOffline()
    if (statuses.has(input.day)) statuses.set(input.day, 'done')
  })
  // Comme sessionApi.markSessionPartial : seule une séance « terminée » repasse à « partielle ».
  api.markSessionPartial.mockImplementation(async (input: { day: string }) => {
    failIfOffline()
    if (statuses.get(input.day) === 'done') statuses.set(input.day, 'partial')
  })
})

/** Une écriture qui traîne sur le réseau de la salle, jusqu'à l'appel de `answer` : la série arrive en base. */
function slowWrite() {
  let answer: () => void = () => {}
  api.saveSet.mockImplementationOnce(
    (input: Slot & Values) =>
      new Promise<void>((resolve) => {
        answer = () => {
          writeToBase(input)
          resolve()
        }
      }),
  )
  return { answer: () => answer() }
}

/** Une suppression qui traîne sur le réseau du vestiaire, jusqu'à l'appel de `land` : elle aboutit. */
function slowDeletion() {
  let land: () => void = () => {}
  api.deleteSet.mockImplementationOnce(
    (input: Slot) =>
      new Promise<void>((resolve) => {
        land = () => {
          removeFromBase(input)
          resolve()
        }
      }),
  )
  return { land: () => land() }
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

/** Lundi soir : presse 4 sur 4 et leg curl 2 sur 3 en base, la séance « partielle » ; l'écran l'a lue. */
async function mondayEvening() {
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 2, 25, 12)
  statuses.set(MONDAY, 'partial')
  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: monday } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  return view
}

test('relancée mardi, l’app envoie la dernière série de lundi restée sur l’iPhone, et la séance complète passe « terminée »', async () => {
  // Sans réseau à la salle, la 3e série de leg curl reste sur l'iPhone ; iOS tue l'app dans la nuit.
  const view = await mondayEvening()
  online = false
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  expect(view.result.current.sets.at(-1)).toMatchObject({ exerciseId: 'curl', setNumber: 3, sync: 'failed' })
  view.unmount()

  online = true
  const tuesday = renderHook(() => useSessionLog(tuesdayMorning))
  await waitFor(() => expect(tuesday.result.current.loading).toBe(false))
  await waitFor(() => expect(localStorage.getItem(QUEUE)).toBeNull())
  await settle()

  // Lundi en base : presse 4 sur 4, leg curl 3 sur 3 : la séance est complète.
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
  expect(statuses.get(MONDAY)).toBe('done')
  expect(statuses.has(TUESDAY)).toBe(false)
})

test('validée à 23 h 59, la dernière série dont l’écriture répond une fois l’écran passé à mardi fait passer la séance « terminée »', async () => {
  const view = await mondayEvening()
  const write = slowWrite()
  // Le renvoi des jours précédents, au chargement de mardi, échoue : seule la réponse de lundi arrive.
  api.saveSet.mockRejectedValueOnce(new TypeError('Load failed'))
  let logging: Promise<void> = Promise.resolve()
  act(() => {
    logging = view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 })
  })

  // Minuit passe : l'app reprise suit mardi, puis l'écriture de lundi répond.
  view.rerender({ date: tuesdayMorning })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await waitFor(() => expect(api.saveSet).toHaveBeenCalledTimes(2))
  await act(async () => {
    write.answer()
    await logging
  })
  await settle()

  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
  expect(statuses.get(MONDAY)).toBe('done')
  expect(statuses.has(TUESDAY)).toBe(false)
})

test('témoin : à 23 h 59, la séance que la suppression en route rend incomplète ne passe pas « terminée » à la réponse de la dernière série', async () => {
  const view = await mondayEvening()
  const write = slowWrite()
  api.saveSet.mockRejectedValueOnce(new TypeError('Load failed'))
  const deletion = slowDeletion()
  let logging: Promise<void> = Promise.resolve()
  let deleting: Promise<void> = Promise.resolve()
  act(() => {
    logging = view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 })
  })
  // La 4e série de presse était de trop : sa suppression attend la réponse de l'écriture en cours.
  act(() => {
    deleting = view.result.current.deleteLastSet('presse')
  })

  view.rerender({ date: tuesdayMorning })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await waitFor(() => expect(api.saveSet).toHaveBeenCalledTimes(2))
  await act(async () => {
    write.answer()
    await logging
  })
  await waitFor(() => expect(api.deleteSet).toHaveBeenCalledTimes(1))
  await settle()
  await act(async () => {
    deletion.land()
    await deleting
  })
  await settle()

  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3])
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
  expect(statuses.get(MONDAY)).toBe('partial')
})

test('témoin : reprise mardi pendant une suppression de lundi, l’envoi de la série restée sur l’iPhone ne fait pas passer « terminée » la séance que cette suppression rend incomplète', async () => {
  // Sans réseau, la 3e série de leg curl reste sur l'iPhone. Le réseau revenu, la 4e série de presse,
  // de trop, est supprimée ; la requête traîne quand minuit passe.
  const view = await mondayEvening()
  online = false
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  online = true
  const deletion = slowDeletion()
  let deleting: Promise<void> = Promise.resolve()
  act(() => {
    deleting = view.result.current.deleteLastSet('presse')
  })
  await waitFor(() => expect(api.deleteSet).toHaveBeenCalledTimes(1))

  view.rerender({ date: tuesdayMorning })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await waitFor(() => expect(localStorage.getItem(QUEUE)).toBeNull())
  await settle()
  await act(async () => {
    deletion.land()
    await deleting
  })
  await settle()

  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3])
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
  expect(statuses.get(MONDAY)).toBe('partial')
})
