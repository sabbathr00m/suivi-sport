import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Revue finale du 05/12 (journal-3) : une série en base, corrigée, puis supprimée avant la réponse
// de sa correction. Hors réseau, la correction échoue (la série a déjà quitté l'écran : rien ne la
// marque « en échec »), puis la suppression échoue aussi, et la série revient à l'écran. Elle
// revenait telle qu'au moment de « Supprimer », « en cours » : cochée comme enregistrée, sans
// « Renvoyer », et ni le retour du réseau ni le retour dans l'app ne la renvoyaient, la base gardant
// l'ancienne valeur. Elle doit revenir « non synchronisée », et repartir sans geste.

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

/** La base simulée : une série par exercice et par numéro. */
const db = new Map<string, Values>()
const slotKey = (exerciseId: string, setNumber: number) => `${exerciseId}#${setNumber}`
/** Le réseau de la salle : coupé, toute requête échoue (« Load failed »). */
let online = true

function stored(exerciseId: string, setNumber: number): Values | undefined {
  return db.get(slotKey(exerciseId, setNumber))
}

/** Les séries en base, comme les lit fetchSetsOfDay. */
function rows() {
  return [...db.entries()].map(([key, values]) => {
    const [exerciseId, setNumber] = key.split('#')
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
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchNextProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDay.mockResolvedValue(programDay)
  api.fetchSetsOfDay.mockImplementation(async () => rows())
  api.fetchLoadHistory.mockResolvedValue({})
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    failIfOffline()
    db.set(slotKey(input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps })
  })
  api.deleteSet.mockImplementation(async (input: Slot) => {
    failIfOffline()
    db.delete(slotKey(input.exerciseId, input.setNumber))
  })
  api.markSessionDone.mockResolvedValue(undefined)
  api.markSessionPartial.mockResolvedValue(undefined)
})

/**
 * En salle, réseau faible : les séries 1 et 2 de presse sont en base (40 kg × 10). La série 2 est
 * corrigée (8 répétitions) ; la requête traîne. Aussitôt après, la feuille de la série 2,
 * « Supprimer la série ». Le réseau tombe : la correction échoue, puis la suppression.
 */
async function correctedThenDeletedOffline() {
  db.set(slotKey('presse', 1), { loadKg: 40, reps: 10 })
  db.set(slotKey('presse', 2), { loadKg: 40, reps: 10 })
  const view = renderHook(() => useSessionLog(monday))
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  let failCorrection: () => void = () => {}
  api.saveSet.mockImplementationOnce(
    () => new Promise<void>((_, reject) => (failCorrection = () => reject(new TypeError('Load failed')))),
  )
  const second = view.result.current.sets.find((set) => set.setNumber === 2)
  if (!second) throw new Error('série 2 absente')
  let correcting: Promise<void> = Promise.resolve()
  act(() => {
    correcting = view.result.current.updateSet(second.key, { loadKg: 40, reps: 8 })
  })
  let deleting: Promise<void> = Promise.resolve()
  act(() => {
    deleting = view.result.current.deleteLastSet('presse')
  })

  online = false
  await act(async () => {
    failCorrection()
    await correcting
    await deleting
  })
  // La série 2 est revenue, avec sa correction, qui n'est pas en base : l'écran le dit.
  expect(view.result.current.deleteError).not.toBeNull()
  expect(view.result.current.sets.find((set) => set.setNumber === 2)).toMatchObject({ loadKg: 40, reps: 8, sync: 'failed' })
  expect(stored('presse', 2)).toEqual({ loadKg: 40, reps: 10 })
  return view
}

test('revenue après une suppression ratée, une série dont la correction a échoué est « non synchronisée », et part au retour du réseau', async () => {
  const { result } = await correctedThenDeletedOffline()

  // Le réseau revient : ce qui attend repart, sans geste.
  online = true
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(stored('presse', 2)).toEqual({ loadKg: 40, reps: 8 }))
  await waitFor(() => expect(result.current.sets.find((set) => set.setNumber === 2)?.sync).toBe('synced'))
})

test('revenue après une suppression ratée, une série dont la correction a échoué part au retour dans l’app', async () => {
  const { result } = await correctedThenDeletedOffline()

  // L'iPhone se verrouille ; déverrouillé plus tard avec du réseau, ce qui attend repart.
  await act(async () => {
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
  })
  online = true
  await act(async () => {
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await waitFor(() => expect(stored('presse', 2)).toEqual({ loadKg: 40, reps: 8 }))
  await waitFor(() => expect(result.current.sets.find((set) => set.setNumber === 2)?.sync).toBe('synced'))
})
