import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Revue finale du 05/12 (journal-2) : une séance terminée que la suppression d'une série rend
// incomplète doit repasser « partielle » en base, même quand cette suppression est remise à plus
// tard (échec iPhone verrouillé, ou annulation encore en route à minuit, J3). Le markSessionPartial
// envoyé au moment de l'échec échoue lui aussi hors réseau, et rien ne le renvoyait : une fois la
// suppression faite, la base gardait « terminée » une séance à laquelle il manque une série, et
// Aujourd'hui affichait « Séance terminée ». La suppression gardée sur l'appareil emporte désormais
// ce changement de statut (`partial: true`), et le fait une fois envoyée.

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
  api.fetchProgramDayById.mockResolvedValue(programDay)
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

/** Une suppression qui traîne sur le réseau du vestiaire, jusqu'à l'appel de `fail`. */
function slowDeletion() {
  let fail: () => void = () => {}
  api.deleteSet.mockImplementationOnce(
    () => new Promise<void>((_, reject) => (fail = () => reject(new TypeError('Load failed')))),
  )
  return { fail: () => fail() }
}

/**
 * Lundi soir : presse 4 séries sur 4 et leg curl 2 sur 3 sont en base. La dernière série de leg
 * curl est validée : la séance est complète, et passe « terminée ». Elle n'a pas été faite (validée
 * par erreur) : pastille 3, « Supprimer la série ». La requête traîne, l'iPhone est verrouillé
 * aussitôt, puis la requête échoue, page cachée, sans réseau. La série reste retirée, et sa
 * suppression attend sur l'appareil.
 */
async function deletionFailedWhileLocked() {
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 2, 25, 12)
  statuses.set(MONDAY, 'partial')
  const view = renderHook(() => useSessionLog(monday))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await act(() => view.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('done'))

  const wire = slowDeletion()
  let cancelling: Promise<void> = Promise.resolve()
  act(() => {
    cancelling = view.result.current.deleteLastSet('curl')
  })
  await act(async () => {
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
  })
  online = false
  await act(async () => {
    wire.fail()
    await cancelling
  })
  expect(view.result.current.sets.filter((set) => set.exerciseId === 'curl')).toHaveLength(2)
  expect(view.result.current.deleteError).toBeNull()
  return view
}

test('une suppression faite au retour dans l’app, après un échec iPhone verrouillé, fait repasser « partielle » la séance terminée', async () => {
  await deletionFailedWhileLocked()
  const waiting = pendingDeletions()

  // Plus tard, à la maison, l'iPhone déverrouillé avec du réseau : la suppression en attente part.
  online = true
  await act(async () => {
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  expect(count(MONDAY, 'curl')).toBe(2)

  // Il manque une série de leg curl : la séance n'est plus « terminée ».
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('partial'))
  // C'est la suppression gardée sur l'appareil qui emportait ce changement de statut.
  expect(waiting).toEqual([{ programDayId: 'd1', exerciseId: 'curl', setNumber: 3, partial: true }])
})

test('tuée par iOS après un échec iPhone verrouillé, l’app relancée fait la suppression en attente et repasse la séance « partielle »', async () => {
  const before = await deletionFailedWhileLocked()
  // iOS tue l'app avant le retour du réseau : seul l'appareil se souvient du changement de statut.
  before.unmount()

  online = true
  visibility = 'visible'
  const after = renderHook(() => useSessionLog(monday))
  await waitFor(() => expect(after.result.current.loading).toBe(false))
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  expect(count(MONDAY, 'curl')).toBe(2)
  expect(after.result.current.sets.filter((set) => set.exerciseId === 'curl')).toHaveLength(2)

  await waitFor(() => expect(statuses.get(MONDAY)).toBe('partial'))
})

test('après minuit, une annulation de la veille faite par l’envoi des jours précédents fait repasser « partielle » la séance terminée', async () => {
  // Lundi à 23 h 50 : la séance est complète en base, « terminée ». Mardi, la base n'a encore rien.
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 3, 25, 12)
  statuses.set(MONDAY, 'done')
  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: monday } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  // « Supprimer la série » sur la 3e série de leg curl (validée par erreur) ; l'iPhone se verrouille
  // avant la réponse.
  const wire = slowDeletion()
  let cancelling: Promise<void> = Promise.resolve()
  act(() => {
    cancelling = view.result.current.deleteLastSet('curl')
  })

  // Mardi matin, l'app reprise suit le nouveau jour ; puis la requête de la veille échoue (J3).
  view.rerender({ date: tuesdayMorning })
  await waitFor(() => expect(api.fetchSetsOfDay).toHaveBeenLastCalledWith(TUESDAY))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await act(async () => {
    wire.fail()
    await cancelling
  })
  const waiting = pendingDeletions()

  // Le réseau revient : la suppression part vers lundi.
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  expect(count(MONDAY, 'curl')).toBe(2)

  // La séance de lundi n'est plus « terminée » ; mardi n'a rien reçu.
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('partial'))
  expect(api.markSessionPartial).toHaveBeenLastCalledWith({ day: MONDAY, programDayId: 'd1' })
  expect(statuses.has(TUESDAY)).toBe(false)
  expect(waiting).toEqual([{ programDayId: 'd1', exerciseId: 'curl', setNumber: 3, partial: true }])
})
