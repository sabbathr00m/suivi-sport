import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Relecture du 05/12 : une suppression remise à plus tard qui emporte « partielle » se juge en base
// quand elle part un autre jour, ou depuis une app relancée. Une autre suppression du même jour,
// encore notée sur l'appareil, n'est pas encore partie : sa série est toujours en base à ce moment.
// Elle était comptée : la séance paraissait complète et restait « terminée », puis cette autre
// suppression, qui n'emportait rien (l'écran n'était plus complet quand elle a été décidée), lui
// retirait une série. Une série dont la suppression attend sur l'appareil ne compte plus.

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

type View = { result: { current: ReturnType<typeof useSessionLog> } }

/**
 * « Supprimer la série » sur la dernière série d'un exercice : la requête traîne, l'iPhone est
 * verrouillé, elle échoue.
 */
async function deleteThenLock(view: View, exerciseId: string) {
  const wire = slowDeletion()
  let deleting: Promise<void> = Promise.resolve()
  act(() => {
    deleting = view.result.current.deleteLastSet(exerciseId)
  })
  await setVisibility('hidden')
  online = false
  await act(async () => {
    wire.fail()
    await deleting
  })
}

/**
 * Lundi soir, à la salle, le réseau coupé par moments : presse 4 sur 4 et leg curl 2 sur 3 sont en
 * base. La 3e série de leg curl, validée trop tôt, termine la séance (« terminée ») ; supprimée,
 * l'iPhone verrouillé aussitôt, sa suppression attend sur l'appareil avec « partielle ».
 * Déverrouillé, sans réseau, la vraie 3e série est faite (no 4, gardée sur l'iPhone). Puis la 4e
 * série de presse, jamais faite, est supprimée de la même façon : l'écran n'étant plus complet en
 * base (la série refaite n'y est pas), cette suppression n'emporte rien. L'app n'est plus ouverte
 * avant mardi.
 */
async function mondayAtTheGym() {
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 2, 25, 12)
  statuses.set(MONDAY, 'partial')
  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: monday } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('done'))

  await deleteThenLock(view, 'curl')

  // Déverrouillé, sans réseau : le renvoi de la suppression échoue ; la vraie série reste sur l'iPhone.
  await setVisibility('visible')
  await waitFor(() => expect(api.deleteSet).toHaveBeenCalledTimes(2))
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))

  await deleteThenLock(view, 'presse')

  expect(JSON.parse(localStorage.getItem(DELETIONS) ?? '[]')).toEqual([
    { programDayId: 'd1', exerciseId: 'curl', setNumber: 3, partial: true },
    { programDayId: 'd1', exerciseId: 'presse', setNumber: 4 },
  ])
  expect(JSON.parse(localStorage.getItem(QUEUE) ?? '[]')).toMatchObject([{ exerciseId: 'curl', setNumber: 4 }])
  expect(statuses.get(MONDAY)).toBe('done')
  return view
}

/** Ce que l'iPhone gardait de lundi est parti ; les dernières réponses se posent. */
async function mondaySent() {
  await waitFor(() => expect(api.fetchSetsOfDay).toHaveBeenCalledWith(TUESDAY))
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  await waitFor(() => expect(localStorage.getItem(QUEUE)).toBeNull())
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
}

test('relancée mardi après une nuit où iOS l’a tuée, l’app envoie les deux suppressions de lundi, et la séance à qui il manque une série de presse n’est plus « terminée »', async () => {
  const view = await mondayAtTheGym()

  online = true
  view.unmount()
  visibility = 'visible'
  renderHook(() => useSessionLog(tuesdayMorning))
  await mondaySent()

  // Lundi en base : presse 3 sur 4, leg curl 3 sur 3 (nos 1, 2 et 4) : la séance n'est pas complète.
  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3])
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
  expect(statuses.get(MONDAY)).toBe('partial')
  expect(statuses.has(TUESDAY)).toBe(false)
})

// Reprise sans relance, le renvoi du journal de lundi et l'envoi des jours précédents de mardi partent
// ensemble, et la base est relue après les deux suppressions : ce chemin aboutissait déjà.
test('témoin : reprise mardi sans relance, l’app envoie les deux suppressions de lundi, et la séance à qui il manque une série de presse n’est plus « terminée »', async () => {
  const view = await mondayAtTheGym()

  // Mardi, 7 h : déverrouillé avec le réseau ; la coquille passe au nouveau jour au même événement.
  online = true
  act(() => {
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    view.rerender({ date: tuesdayMorning })
  })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await mondaySent()

  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3])
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
  expect(statuses.get(MONDAY)).toBe('partial')
  expect(statuses.has(TUESDAY)).toBe(false)
})

test('deux « Annuler » de suite sur le leg curl, échoués iPhone verrouillé dans l’ordre inverse : relancée mardi, la séance incomplète repasse « partielle »', async () => {
  // Lundi soir : presse 4 sur 4 et leg curl 2 sur 3 en base. Deux séries de leg curl sont validées
  // l'une après l'autre : la séance passe « terminée ». Aucune n'a été faite : deux « Annuler » de
  // suite, les requêtes traînent, l'iPhone est verrouillé, et elles échouent sans réseau, la seconde
  // (no 3, celle qui rend la séance incomplète) avant la première (no 4).
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 2, 25, 12)
  statuses.set(MONDAY, 'partial')
  const view = renderHook(() => useSessionLog(monday))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('done'))
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3, 4])

  const fourth = slowDeletion()
  const third = slowDeletion()
  let cancellingFourth: Promise<void> = Promise.resolve()
  let cancellingThird: Promise<void> = Promise.resolve()
  act(() => {
    cancellingFourth = view.result.current.deleteLastSet('curl')
  })
  act(() => {
    cancellingThird = view.result.current.deleteLastSet('curl')
  })
  await setVisibility('hidden')
  online = false
  await act(async () => {
    third.fail()
    await cancellingThird
  })
  await act(async () => {
    fourth.fail()
    await cancellingFourth
  })
  expect(JSON.parse(localStorage.getItem(DELETIONS) ?? '[]')).toEqual([
    { programDayId: 'd1', exerciseId: 'curl', setNumber: 3, partial: true },
    { programDayId: 'd1', exerciseId: 'curl', setNumber: 4 },
  ])

  // Mardi, 7 h : iOS a tué l'app pendant la nuit ; relancée, elle envoie les deux suppressions de lundi.
  online = true
  view.unmount()
  visibility = 'visible'
  renderHook(() => useSessionLog(tuesdayMorning))
  await mondaySent()

  // Lundi en base : presse 4 sur 4, leg curl 2 sur 3 : la séance n'est pas complète.
  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3, 4])
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2])
  expect(statuses.get(MONDAY)).toBe('partial')
})
