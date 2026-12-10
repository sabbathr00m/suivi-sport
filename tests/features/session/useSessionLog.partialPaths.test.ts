import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Relecture du 05/12, témoins : chaque chemin d'une suppression qui emporte « partielle » décide du
// statut sur les séries en base, à l'écran pour le jour affiché, relues en base sinon. Les chemins :
// suppression faite aussitôt, remise à plus tard puis faite le jour même, renvoi de la veille qui finit
// une fois mardi affiché, ou pendant la première lecture de mardi. Une séance redevenue complète reste
// (ou redevient) « terminée » ; incomplète, elle repasse « partielle ». Ces chemins se comportaient
// déjà ainsi : les témoins les gardent tels quels, à côté des correctifs du même statut.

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
  api.fetchProgramDayById.mockResolvedValue(programDay)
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
  // Comme sessionApi.deleteSet : la série, puis la séance restée vide.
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

/** Une suppression qui traîne sur le réseau, jusqu'à l'appel de `fail` ou de `succeed`. */
function heldDeletion() {
  let fail: () => void = () => {}
  let succeed: () => void = () => {}
  api.deleteSet.mockImplementationOnce(
    (input: Slot) =>
      new Promise<void>((resolve, reject) => {
        fail = () => reject(new TypeError('Load failed'))
        succeed = () => {
          removeFromBase(input)
          resolve()
        }
      }),
  )
  return { fail: () => fail(), succeed: () => succeed() }
}

async function setVisibility(state: DocumentVisibilityState) {
  await act(async () => {
    visibility = state
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

/** Lundi soir : presse 4 sur 4 et leg curl 2 sur 3 en base ; la 3e série de leg curl termine la séance. */
async function completedAtTheGym() {
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 2, 25, 12)
  statuses.set(MONDAY, 'partial')
  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: monday } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('done'))
  return view
}

type View = Awaited<ReturnType<typeof completedAtTheGym>>

/** « Annuler » sur la 3e série de leg curl, l'iPhone verrouillé aussitôt : échec page cachée, sans réseau. */
async function cancelledWhileLocked(view: View) {
  const wire = heldDeletion()
  let cancelling: Promise<void> = Promise.resolve()
  act(() => {
    cancelling = view.result.current.deleteLastSet('curl')
  })
  await setVisibility('hidden')
  online = false
  await act(async () => {
    wire.fail()
    await cancelling
  })
  expect(JSON.parse(localStorage.getItem(DELETIONS) ?? '[]')).toEqual([
    { programDayId: 'd1', exerciseId: 'curl', setNumber: 3, partial: true },
  ])
}

test('témoin : supprimée aussitôt, la séance terminée repasse « partielle », puis la série refaite la termine à nouveau', async () => {
  const view = await completedAtTheGym()

  await act(() => view.result.current.deleteLastSet('curl'))
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('partial'))

  // La suppression confirmée a libéré le no 3 : la série refaite le reprend.
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('done'))
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
})

test('témoin : remise à plus tard puis faite au retour dans l’app, la suppression repasse la séance « partielle », et la série refaite la termine à nouveau', async () => {
  const view = await completedAtTheGym()
  await cancelledWhileLocked(view)

  online = true
  await setVisibility('visible')
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('partial'))

  // La suppression confirmée a libéré le no 3 : la série refaite le reprend.
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('done'))
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
})

test('témoin : refaite avant le renvoi de la suppression, le jour même, la séance reste « terminée » quand celle-ci part', async () => {
  const view = await completedAtTheGym()
  await cancelledWhileLocked(view)

  // Déverrouillé, sans réseau : le renvoi échoue. Le réseau revient sans événement, la vraie série est
  // faite.
  await setVisibility('visible')
  await waitFor(() => expect(api.deleteSet).toHaveBeenCalledTimes(2))
  online = true
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  // Puis l'événement « online » : la suppression part.
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  await settle()

  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
  expect(statuses.get(MONDAY)).toBe('done')
  expect(api.markSessionPartial).not.toHaveBeenCalled()
})

/**
 * Mardi, 7 h : déverrouillé, l'app reprise renvoie la suppression de lundi (le renvoi de la veille,
 * parti au même « visibilitychange » que le passage de la coquille au nouveau jour). Sa requête traîne ;
 * celle de flushEarlierDays, à la fin de la lecture de mardi, échoue. Elle aboutit une fois mardi
 * affiché (`during: 'after'`), ou pendant la première lecture de mardi (`during: 'first-load'`).
 */
async function mondayRetryLandsOnTuesday(view: View, during: 'after' | 'first-load') {
  online = true
  const mondayRetry = heldDeletion()
  let releaseTuesday: () => void = () => {}
  if (during === 'first-load') {
    api.fetchNextProgramDay.mockImplementation((day: string) =>
      day === TUESDAY
        ? new Promise((resolve) => (releaseTuesday = () => resolve(programDay)))
        : Promise.resolve(programDay),
    )
  } else {
    api.deleteSet.mockImplementationOnce(async () => {
      throw new TypeError('Load failed')
    })
  }
  const before = api.deleteSet.mock.calls.length
  act(() => {
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    view.rerender({ date: tuesdayMorning })
  })
  await waitFor(() => expect(api.fetchNextProgramDay).toHaveBeenCalledWith(TUESDAY))
  if (during === 'after') {
    await waitFor(() => expect(view.result.current.loading).toBe(false))
    await waitFor(() => expect(api.deleteSet).toHaveBeenCalledTimes(before + 2))
  } else {
    await waitFor(() => expect(api.deleteSet).toHaveBeenCalledTimes(before + 1))
    expect(view.result.current.loading).toBe(true)
  }
  await act(async () => {
    mondayRetry.succeed()
  })
  await settle()
  if (during === 'first-load') {
    await act(async () => {
      releaseTuesday()
    })
    await waitFor(() => expect(view.result.current.loading).toBe(false))
  }
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  await settle()
}

for (const during of ['after', 'first-load'] as const) {
  const when = during === 'after' ? 'une fois mardi affiché' : 'pendant la première lecture de mardi'

  test(`témoin : renvoyée par le journal de lundi et faite ${when}, la suppression repasse « partielle » la séance incomplète`, async () => {
    const view = await completedAtTheGym()
    await cancelledWhileLocked(view)
    await mondayRetryLandsOnTuesday(view, during)

    expect(numbers(MONDAY, 'curl')).toEqual([1, 2])
    expect(statuses.get(MONDAY)).toBe('partial')
    expect(statuses.has(TUESDAY)).toBe(false)
  })

  test(`témoin : renvoyée par le journal de lundi et faite ${when}, la suppression laisse « terminée » la séance refaite avant minuit`, async () => {
    const view = await completedAtTheGym()
    await cancelledWhileLocked(view)
    // Déverrouillé lundi, sans réseau : le renvoi échoue ; le réseau revient, la vraie série est faite.
    await setVisibility('visible')
    await waitFor(() => expect(api.deleteSet).toHaveBeenCalledTimes(2))
    online = true
    await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
    await setVisibility('hidden')

    await mondayRetryLandsOnTuesday(view, during)

    expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
    expect(statuses.get(MONDAY)).toBe('done')
    expect(api.markSessionPartial).not.toHaveBeenCalled()
  })
}
