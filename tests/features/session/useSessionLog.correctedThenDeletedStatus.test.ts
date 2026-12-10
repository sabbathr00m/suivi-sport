import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Relecture finale du 05/12 (à côté de journal-2) : dans une séance complète et « terminée », la
// dernière série, en base, est corrigée ; sa correction est encore en route, ou a échoué hors réseau,
// quand on supprime cette série. La séance n'est plus complète : elle repasse « partielle » en base.
// Une série en base compte pour savoir si la séance était complète, même « en cours » ou « non
// synchronisée » : sinon la séance restait « terminée ».

type Slot = { day: string; programDayId: string; exerciseId: string; setNumber: number }
type Values = { loadKg: number | null; reps: number }

const api = vi.hoisted(() => ({
  fetchNextProgramDay: vi.fn(),
  fetchProgramDay: vi.fn(),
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

// Lundi 16 novembre 2026, 19 h à Paris.
const monday = new Date('2026-11-16T18:00:00Z')
const MONDAY = '2026-11-16'
const DELETIONS = `suivi-sport:suppressions-en-attente:${MONDAY}`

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

/** Nombre de séries d'un exercice en base, un jour donné. */
function count(day: string, exerciseId: string) {
  return [...db.keys()].filter((key) => key.startsWith(`${day}|${exerciseId}#`)).length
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

/** Les suppressions de lundi qui attendent sur l'appareil. */
function pendingDeletions(): unknown[] {
  return JSON.parse(localStorage.getItem(DELETIONS) ?? '[]') as unknown[]
}

function failIfOffline() {
  if (!online) throw new TypeError('Load failed')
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
  api.fetchSetsOfDay.mockImplementation(async (day: string) => rowsOf(day))
  api.fetchLoadHistory.mockResolvedValue({})
  // Comme sessionApi.saveSet : la première série crée la séance, « partielle ».
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    failIfOffline()
    db.set(slotKey(input.day, input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps })
    if (!statuses.has(input.day)) statuses.set(input.day, 'partial')
  })
  // Comme sessionApi.deleteSet : la série, puis la séance restée vide.
  api.deleteSet.mockImplementation(async (input: Slot) => {
    failIfOffline()
    db.delete(slotKey(input.day, input.exerciseId, input.setNumber))
    if (rowsOf(input.day).length === 0) statuses.delete(input.day)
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

/** Lundi soir : la séance est complète en base, « terminée » ; l'écran l'a lue. */
async function completeAndDone() {
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 3, 25, 12)
  statuses.set(MONDAY, 'done')
  const view = renderHook(() => useSessionLog(monday))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  const third = view.result.current.sets.find((set) => set.exerciseId === 'curl' && set.setNumber === 3)
  if (!third) throw new Error('leg curl 3 absente')
  return { view, third }
}

test('supprimée pendant que sa correction est en route, la dernière série fait repasser « partielle » la séance terminée', async () => {
  const { view, third } = await completeAndDone()
  let answer: () => void = () => {}
  api.saveSet.mockImplementationOnce(async (input: Slot & Values) => {
    await new Promise<void>((resolve) => (answer = resolve))
    db.set(slotKey(input.day, input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps })
  })
  // Pastille 3, 10 répétitions, « Enregistrer » ; aussitôt, pastille 3 de nouveau, « Supprimer la série ».
  let correcting: Promise<void> = Promise.resolve()
  act(() => {
    correcting = view.result.current.updateSet(third.key, { loadKg: 25, reps: 10 })
  })
  let deleting: Promise<void> = Promise.resolve()
  act(() => {
    deleting = view.result.current.deleteLastSet('curl')
  })
  await act(async () => {
    answer()
    await correcting
    await deleting
  })

  expect(count(MONDAY, 'curl')).toBe(2)
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('partial'))
})

test('supprimée avec du réseau après une correction ratée, la dernière série fait repasser « partielle » la séance terminée', async () => {
  const { view, third } = await completeAndDone()
  // Hors réseau, la correction échoue : la série est « non synchronisée ».
  online = false
  await act(() => view.result.current.updateSet(third.key, { loadKg: 25, reps: 10 }))
  expect(view.result.current.sets.find((set) => set.key === third.key)).toMatchObject({ sync: 'failed', inDatabase: true })

  online = true
  await act(() => view.result.current.deleteLastSet('curl'))

  expect(count(MONDAY, 'curl')).toBe(2)
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('partial'))
})

test('remise à plus tard iPhone verrouillé après une correction ratée, la suppression de la dernière série emporte le statut « partielle »', async () => {
  const { view, third } = await completeAndDone()
  online = false
  await act(() => view.result.current.updateSet(third.key, { loadKg: 25, reps: 10 }))

  // « Supprimer la série », l'iPhone verrouillé aussitôt : la suppression échoue page cachée.
  visibility = 'hidden'
  await act(() => view.result.current.deleteLastSet('curl'))
  const waiting = pendingDeletions()

  online = true
  await act(async () => {
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  expect(count(MONDAY, 'curl')).toBe(2)
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('partial'))
  expect(waiting).toEqual([{ programDayId: 'd1', exerciseId: 'curl', setNumber: 3, partial: true }])
})
