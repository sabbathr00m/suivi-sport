import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Une suppression en route ne retient pas « terminée » quand elle laisse la séance complète (relecture
// du 10/12). Rien n'attend sur l'iPhone : à 23 h 59, la dernière série de leg curl est validée, puis une 5e série de presse, de trop et déjà en base, est annulée ; sa suppression
// attend la réponse de l'écriture. L'écriture ne répond qu'une fois l'écran passé à mardi. La séance,
// complète sans cette série (presse 4 sur 4, leg curl 3 sur 3), doit passer « terminée ».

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


test('à 23 h 59, la séance que la suppression d’une série de trop laisse complète passe « terminée » à la réponse de la dernière série', async () => {
  db.set(slotKey(MONDAY, 'presse', 5), { loadKg: 40, reps: 10 })
  const view = await mondayEvening()
  const write = slowWrite()
  api.saveSet.mockRejectedValueOnce(new TypeError('Load failed'))
  const deletion = slowDeletion()
  let logging: Promise<void> = Promise.resolve()
  let deleting: Promise<void> = Promise.resolve()
  act(() => {
    logging = view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 })
  })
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

  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3, 4])
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
  expect(localStorage.getItem(QUEUE)).toBeNull()
  expect(statuses.get(MONDAY)).toBe('done')
  expect(statuses.has(TUESDAY)).toBe(false)
})
