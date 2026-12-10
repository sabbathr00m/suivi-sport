import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Lundi soir, à la salle sans réseau : la dernière série de leg curl reste sur l'iPhone, et une série
// de presse validée par erreur est annulée aussitôt (jamais écrite, sa suppression attend quand même
// sur l'appareil, au cas où l'écriture serait arrivée). L'app n'est plus ouverte avant mardi matin :
// reprise avec le réseau, elle renvoie la série de lundi, puis cette suppression. La série arrive en
// base une fois l'écran passé à mardi : la séance de lundi, complète en base (presse 4 sur 4, leg curl
// 3 sur 3), doit passer « terminée ». La suppression en route ne lui retire rien : sa série n'est pas
// en base, et elle est encore notée sur l'appareil pendant tout son envoi.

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

// Comme sessionApi.deleteSet : la série (si elle y est), puis la séance restée vide.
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
  api.fetchNextProgramDay.mockImplementation(async () => {
    failIfOffline()
    return programDay
  })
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
  // Comme sessionApi.saveSet : la première série crée la séance, « partielle ».
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    failIfOffline()
    db.set(slotKey(input.day, input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps })
    if (!statuses.has(input.day)) statuses.set(input.day, 'partial')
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

afterEach(() => {
  vi.useRealTimers()
})

/** Une suppression qui traîne sur le réseau (trois allers-retours en vrai), jusqu'à l'appel de `land`. */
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

/**
 * Lundi soir, sans réseau : la 3e série de leg curl (la dernière prévue) reste sur l'iPhone ; une 5e
 * série de presse, validée par erreur, est annulée. Puis l'iPhone est verrouillé, l'app reste en mémoire.
 */
async function mondayOffline() {
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 2, 25, 12)
  statuses.set(MONDAY, 'partial')
  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: monday } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  online = false
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  await act(() => view.result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  await act(() => view.result.current.deleteLastSet('presse'))

  expect(JSON.parse(localStorage.getItem(QUEUE) ?? '[]')).toMatchObject([{ exerciseId: 'curl', setNumber: 3 }])
  expect(JSON.parse(localStorage.getItem(DELETIONS) ?? '[]')).toMatchObject([{ exerciseId: 'presse', setNumber: 5 }])
  expect(statuses.get(MONDAY)).toBe('partial')

  await act(async () => {
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
  })
  return view
}

test('reprise mardi matin : la dernière série de lundi arrive en base pendant l’envoi de la suppression d’une série jamais écrite, et la séance complète passe « terminée »', async () => {
  const view = await mondayOffline()

  // Mardi, 7 h : déverrouillé avec le réseau ; la coquille passe au nouveau jour au même événement.
  online = true
  const wire = slowDeletion()
  act(() => {
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    view.rerender({ date: tuesdayMorning })
  })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await waitFor(() => expect(localStorage.getItem(QUEUE)).toBeNull())
  await waitFor(() => expect(api.deleteSet).toHaveBeenCalled())
  await settle()
  await act(async () => {
    wire.land()
  })
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  await settle()

  // Lundi en base : presse 4 sur 4, leg curl 3 sur 3 : la séance est complète.
  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3, 4])
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
  expect(statuses.has(TUESDAY)).toBe(false)
  expect(statuses.get(MONDAY)).toBe('done')
})

test('témoin : reprise mardi matin sans suppression en attente, la dernière série de lundi arrivée en base fait passer la séance complète « terminée »', async () => {
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 2, 25, 12)
  statuses.set(MONDAY, 'partial')
  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: monday } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  online = false
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  await act(async () => {
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
  })

  online = true
  act(() => {
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    view.rerender({ date: tuesdayMorning })
  })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await waitFor(() => expect(localStorage.getItem(QUEUE)).toBeNull())
  await settle()

  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
  expect(statuses.get(MONDAY)).toBe('done')
})

// Le même matin, sur un réseau simulé requête par requête, avec les vraies chaînes de requêtes de
// sessionApi : la base agit au milieu de chaque aller-retour, la réponse arrive à la fin.
//   - saveSet : la séance (le cache est vide, les essais de lundi ont échoué), puis la série ;
//   - deleteSet : la séance, la série (absente ici), ce qui reste (3 allers-retours) ;
//   - fetchProgramDayById, fetchSetsOfDay, fetchLoadHistory, markSessionDone : 1 aller-retour ;
//   - fetchNextProgramDay : jours et séances en parallèle, puis le jour choisi (2 allers-retours).
// Les lectures du programme et de l'historique prennent `heavy` ms, les autres requêtes `small` ms.

function trip<T>(ms: number, atServer: () => T): Promise<T> {
  const out = Math.floor(ms / 2)
  return new Promise<T>((resolve) => {
    setTimeout(() => {
      const value = atServer()
      setTimeout(() => resolve(value), ms - out)
    }, out)
  })
}

function realisticNetwork(small: number, heavy: number) {
  const cached = new Set<string>()
  api.fetchNextProgramDay.mockImplementation(async () => {
    await Promise.all([trip(heavy, () => null), trip(heavy, () => null)])
    return trip(heavy, () => programDay)
  })
  api.fetchProgramDayById.mockImplementation(() => trip(heavy, () => programDay))
  api.fetchSetsOfDay.mockImplementation((day: string) => trip(small, () => rowsOf(day)))
  api.fetchLoadHistory.mockImplementation(() => trip(heavy, () => ({})))
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    if (!cached.has(input.day)) {
      await trip(small, () => {
        if (!statuses.has(input.day)) statuses.set(input.day, 'partial')
      })
      cached.add(input.day)
    }
    await trip(small, () => db.set(slotKey(input.day, input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps }))
  })
  api.deleteSet.mockImplementation(async (input: Slot) => {
    const exists = await trip(small, () => statuses.has(input.day))
    if (!exists) return
    await trip(small, () => db.delete(slotKey(input.day, input.exerciseId, input.setNumber)))
    const left = await trip(small, () => rowsOf(input.day).length)
    if (left > 0) return
    await trip(small, () => statuses.delete(input.day))
  })
  api.markSessionDone.mockImplementation((input: { day: string }) =>
    trip(small, () => {
      if (statuses.has(input.day)) statuses.set(input.day, 'done')
    }),
  )
  api.markSessionPartial.mockImplementation((input: { day: string }) =>
    trip(small, () => {
      if (statuses.get(input.day) === 'done') statuses.set(input.day, 'partial')
    }),
  )
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
}

test('réseau simulé, lectures du programme 1 à 2,5 fois plus lentes que les autres requêtes : reprise mardi matin, la séance de lundi complète passe « terminée »', async () => {
  const wrong: string[] = []
  for (const ratio of [1, 1.5, 2, 2.5]) {
    localStorage.clear()
    db.clear()
    statuses.clear()
    vi.useRealTimers()
    api.fetchNextProgramDay.mockImplementation(async () => {
      failIfOffline()
      return programDay
    })
    api.fetchProgramDayById.mockResolvedValue(programDay)
    api.fetchSetsOfDay.mockImplementation(async (day: string) => {
      failIfOffline()
      return rowsOf(day)
    })
    api.fetchLoadHistory.mockResolvedValue({})
    api.saveSet.mockImplementation(async () => failIfOffline())
    api.deleteSet.mockImplementation(async () => failIfOffline())
    const view = await mondayOffline()

    online = true
    realisticNetwork(20, 20 * ratio)
    act(() => {
      visibility = 'visible'
      document.dispatchEvent(new Event('visibilitychange'))
      view.rerender({ date: tuesdayMorning })
    })
    for (let elapsed = 0; elapsed < 600; elapsed += 5) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5)
      })
    }
    const status = statuses.get(MONDAY)
    const complete = numbers(MONDAY, 'presse').length === 4 && numbers(MONDAY, 'curl').length === 3
    const queued = localStorage.getItem(QUEUE) !== null || localStorage.getItem(DELETIONS) !== null
    if (!complete || queued || status !== 'done') {
      wrong.push(`lectures ×${ratio} : ${status}, complète en base : ${complete}, encore sur l’iPhone : ${queued}`)
    }
    view.unmount()
  }
  expect(wrong).toEqual([])
})
