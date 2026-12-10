import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Relecture finale du 05/12 (journal-2, suite) : une suppression remise à plus tard emporte
// « partielle » avec elle. Si, entre-temps, la série annulée (validée trop tôt) a été refaite et
// validée, la séance est de nouveau complète : envoyée après minuit (par le renvoi de la veille qui
// finit sur l'écran du nouveau jour, ou par l'envoi des jours précédents d'une app relancée), la
// suppression ne la fait pas repasser « partielle ». Le statut se décide sur les séries en base,
// relues au besoin, et pas sur la seule suppression : sinon le coach et le Bilan liraient
// « commencée » une séance faite.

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

/** Une suppression qui traîne sur le réseau du vestiaire, jusqu'à l'appel de `fail`. */
function slowDeletion() {
  let fail: () => void = () => {}
  api.deleteSet.mockImplementationOnce(
    () => new Promise<void>((_, reject) => (fail = () => reject(new TypeError('Load failed')))),
  )
  return { fail: () => fail() }
}

async function setVisibility(state: DocumentVisibilityState) {
  await act(async () => {
    visibility = state
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

/**
 * Lundi soir : presse 4 séries sur 4 et leg curl 2 sur 3 sont en base. La 3e série de leg curl est
 * validée : la séance est complète, « terminée ». Elle était validée trop tôt : « Annuler ». La
 * requête traîne, l'iPhone est verrouillé aussitôt, et elle échoue, page cachée, sans réseau : sa
 * suppression attend sur l'appareil, avec « partielle ». Déverrouillé, toujours sans réseau, le
 * renvoi échoue encore. Puis la vraie 3e série de leg curl est faite et validée (no 4).
 */
async function cancelledThenRedone(redo: 'online' | 'offline', tuesday: 'resumed' | 'relaunched') {
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 2, 25, 12)
  statuses.set(MONDAY, 'partial')
  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: monday } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('done'))

  const wire = slowDeletion()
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
  expect(JSON.parse(localStorage.getItem(DELETIONS) ?? '[]')).toMatchObject([
    { programDayId: 'd1', exerciseId: 'curl', setNumber: 3 },
  ])

  // Déverrouillé dans la salle, sans réseau : le renvoi de la suppression échoue encore.
  await setVisibility('visible')
  await waitFor(() => expect(api.deleteSet).toHaveBeenCalledTimes(2))

  // La vraie série est faite : le réseau est revenu (sans événement « online », comme souvent en
  // 4G faible), ou pas encore.
  online = redo === 'online'
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  expect(view.result.current.sets.filter((set) => set.exerciseId === 'curl')).toMatchObject([
    { setNumber: 1 },
    { setNumber: 2 },
    { setNumber: 4, sync: redo === 'online' ? 'synced' : 'failed' },
  ])
  if (redo === 'online') expect(statuses.get(MONDAY)).toBe('done')

  // L'iPhone est verrouillé jusqu'au lendemain matin.
  await setVisibility('hidden')
  online = true

  if (tuesday === 'resumed') {
    // Mardi, 7 h : déverrouillé, l'app reprise passe au nouveau jour (la coquille, au même
    // « visibilitychange »), et ce qui reste de lundi part vers lundi.
    act(() => {
      visibility = 'visible'
      document.dispatchEvent(new Event('visibilitychange'))
      view.rerender({ date: tuesdayMorning })
    })
    await waitFor(() => expect(view.result.current.loading).toBe(false))
  } else {
    // iOS a tué l'app pendant la nuit : relancée mardi à 7 h, elle envoie ce qui reste de lundi.
    view.unmount()
    visibility = 'visible'
    const relaunched = renderHook(() => useSessionLog(tuesdayMorning))
    await waitFor(() => expect(relaunched.result.current.loading).toBe(false))
  }
  await waitFor(() => expect(api.fetchSetsOfDay).toHaveBeenCalledWith(TUESDAY))
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  await waitFor(() => expect(localStorage.getItem(`suivi-sport:series-non-synchronisees:${MONDAY}`)).toBeNull())
  // Les réponses en route se posent.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

test('refaite et enregistrée avant minuit, la série annulée ne laisse pas « partielle » la séance redevenue complète quand sa suppression part mardi', async () => {
  await cancelledThenRedone('online', 'resumed')

  // Lundi en base : presse 4 sur 4, leg curl 3 sur 3 (nos 1, 2 et 4) ; la séance est complète.
  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3, 4])
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
  expect(statuses.get(MONDAY)).toBe('done')
  expect(statuses.has(TUESDAY)).toBe(false)
})

test('refaite hors réseau, la série annulée part avec sa suppression mardi, et la séance complète reste « terminée »', async () => {
  await cancelledThenRedone('offline', 'resumed')

  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3, 4])
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
  expect(statuses.get(MONDAY)).toBe('done')
  expect(statuses.has(TUESDAY)).toBe(false)
})

test('relancée mardi après une nuit où iOS l’a tuée, l’app envoie la suppression de la veille sans faire repasser « partielle » la séance refaite et complète', async () => {
  await cancelledThenRedone('online', 'relaunched')

  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3, 4])
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
  expect(statuses.get(MONDAY)).toBe('done')
  expect(statuses.has(TUESDAY)).toBe(false)
})
