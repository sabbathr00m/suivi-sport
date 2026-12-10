import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Une suppression en route ne retient pas « terminée » quand elle ne touche pas la séance (relecture
// du 10/12) : mardi matin, l'app relancée envoie la dernière série de lundi restée sur l'iPhone. Pendant cet envoi, une série de mardi est validée puis annulée, et sa
// suppression traîne sur le réseau. La séance de lundi, complète en base, doit passer « terminée » :
// la suppression en route est celle d'une série de mardi, elle ne retire rien à lundi.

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

let visibility: DocumentVisibilityState = 'visible'
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })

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

const db = new Map<string, Values>()
const statuses = new Map<string, 'partial' | 'done'>()

const slotKey = (day: string, exerciseId: string, setNumber: number) => `${day}|${exerciseId}#${setNumber}`

function put(day: string, exerciseId: string, count: number, loadKg: number, reps: number) {
  for (let setNumber = 1; setNumber <= count; setNumber++) db.set(slotKey(day, exerciseId, setNumber), { loadKg, reps })
}

function numbers(day: string, exerciseId: string) {
  return [...db.keys()]
    .filter((key) => key.startsWith(`${day}|${exerciseId}#`))
    .map((key) => Number(key.split('#')[1]))
    .sort((a, b) => a - b)
}

function rowsOf(day: string) {
  return [...db.entries()]
    .filter(([key]) => key.startsWith(`${day}|`))
    .map(([key, values]) => {
      const [exerciseId, setNumber] = key.slice(day.length + 1).split('#')
      return { exerciseId, setNumber: Number(setNumber), ...values }
    })
}

function writeToBase(input: Slot & Values) {
  db.set(slotKey(input.day, input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps })
  if (!statuses.has(input.day)) statuses.set(input.day, 'partial')
}

function removeFromBase(input: Slot) {
  db.delete(slotKey(input.day, input.exerciseId, input.setNumber))
  if (rowsOf(input.day).length === 0) statuses.delete(input.day)
}

beforeEach(() => {
  visibility = 'visible'
  localStorage.clear()
  db.clear()
  statuses.clear()
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchNextProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDayById.mockResolvedValue(programDay)
  api.fetchSetsOfDay.mockImplementation(async (day: string) => rowsOf(day))
  api.fetchLoadHistory.mockResolvedValue({})
  api.saveSet.mockImplementation(async (input: Slot & Values) => writeToBase(input))
  api.deleteSet.mockImplementation(async (input: Slot) => removeFromBase(input))
  api.markSessionDone.mockImplementation(async (input: { day: string }) => {
    if (statuses.has(input.day)) statuses.set(input.day, 'done')
  })
  api.markSessionPartial.mockImplementation(async (input: { day: string }) => {
    if (statuses.get(input.day) === 'done') statuses.set(input.day, 'partial')
  })
})

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

test('relancée mardi, la dernière série de lundi arrive en base pendant la suppression d’une série de mardi, et la séance complète de lundi passe « terminée »', async () => {
  // Lundi : presse 4 sur 4 et leg curl 2 sur 3 en base ; la 3e série de leg curl est restée sur l'iPhone.
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 2, 25, 12)
  statuses.set(MONDAY, 'partial')
  localStorage.setItem(QUEUE, JSON.stringify([{ exerciseId: 'curl', setNumber: 3, loadKg: 25, reps: 12, programDayId: 'd1' }]))

  // L'envoi de la série de lundi traîne ; la suppression de la série de mardi aussi.
  let answerMonday: () => void = () => {}
  api.saveSet.mockImplementationOnce(
    (input: Slot & Values) =>
      new Promise<void>((resolve) => {
        answerMonday = () => {
          writeToBase(input)
          resolve()
        }
      }),
  )
  const view = renderHook(() => useSessionLog(tuesdayMorning))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await waitFor(() => expect(api.saveSet).toHaveBeenCalledTimes(1))

  let landTuesday: () => void = () => {}
  api.deleteSet.mockImplementationOnce(
    (input: Slot) =>
      new Promise<void>((resolve) => {
        landTuesday = () => {
          removeFromBase(input)
          resolve()
        }
      }),
  )
  await act(() => view.result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  let deleting: Promise<void> = Promise.resolve()
  act(() => {
    deleting = view.result.current.deleteLastSet('presse')
  })
  await waitFor(() => expect(api.deleteSet).toHaveBeenCalledTimes(1))

  await act(async () => {
    answerMonday()
  })
  await waitFor(() => expect(localStorage.getItem(QUEUE)).toBeNull())
  await settle()
  await act(async () => {
    landTuesday()
    await deleting
  })
  await settle()

  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3, 4])
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
  expect(rowsOf(TUESDAY)).toEqual([])
  expect(statuses.get(MONDAY)).toBe('done')
})
