import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Pertes du journal de séance confirmées par le contrôle du 03/12 (P1 à P5, M4), puis par la relecture
// du correctif (J1 à J3) : chaque test rejoue un enchaînement de réponses du réseau, sur une base
// simulée en mémoire, et vérifie que rien de ce qui a été validé n'est perdu ni écrasé, et que
// l'écran dit vrai.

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

// Lundi 16 novembre 2026, 19 h à Paris.
const monday = new Date('2026-11-16T18:00:00Z')
const QUEUE = 'suivi-sport:series-non-synchronisees:2026-11-16'
const DELETIONS = 'suivi-sport:suppressions-en-attente:2026-11-16'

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

/** La base simulée : une série par exercice et par numéro, comme la contrainte d'unicité. */
const db = new Map<string, Values>()
const slotKey = (exerciseId: string, setNumber: number) => `${exerciseId}#${setNumber}`

function stored(exerciseId: string, setNumber: number): Values | undefined {
  return db.get(slotKey(exerciseId, setNumber))
}

/** Les séries d'un exercice en base, dans l'ordre de leur numéro. */
function storedValues(exerciseId: string): Values[] {
  return [...db.entries()]
    .filter(([key]) => key.startsWith(`${exerciseId}#`))
    .sort(([a], [b]) => Number(a.split('#')[1]) - Number(b.split('#')[1]))
    .map(([, values]) => values)
}

function put(exerciseId: string, setNumber: number, loadKg: number, reps: number) {
  db.set(slotKey(exerciseId, setNumber), { loadKg, reps })
}

function writeToDb(input: Slot & Values) {
  db.set(slotKey(input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps })
}

function deleteFromDb(input: Slot) {
  db.delete(slotKey(input.exerciseId, input.setNumber))
}

/** Les séries en base, comme les lit fetchSetsOfDay. */
function rows() {
  return [...db.entries()].map(([key, values]) => {
    const [exerciseId, setNumber] = key.split('#')
    return { exerciseId, setNumber: Number(setNumber), ...values }
  })
}

/** Séries gardées sur l'appareil, comme les trouverait l'app relancée. */
function queued(): (Values & { exerciseId: string; setNumber: number })[] {
  return JSON.parse(localStorage.getItem(QUEUE) ?? '[]') as (Values & { exerciseId: string; setNumber: number })[]
}

function queue(...sets: (Values & { exerciseId: string; setNumber: number })[]) {
  localStorage.setItem(QUEUE, JSON.stringify(sets.map((set) => ({ ...set, programDayId: 'd1' }))))
}

/** Une réponse du réseau qui tarde, jusqu'à l'appel de `open`. */
function gate() {
  let open: () => void = () => {}
  const promise = new Promise<void>((resolve) => (open = resolve))
  return { promise, open: () => open() }
}

/**
 * La prochaine suppression, faite comme en base : la série, puis la séance si elle reste vide, et
 * avec elle (cascade) toute série arrivée entre-temps. Cette dernière requête attend `wire`.
 */
function deleteLikeTheBase(wire: { promise: Promise<void> }) {
  api.deleteSet.mockImplementationOnce(async (input: Slot) => {
    deleteFromDb(input)
    if (db.size > 0) return
    await wire.promise
    db.clear()
  })
}

beforeEach(() => {
  visibility = 'visible'
  localStorage.clear()
  db.clear()
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchNextProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDayById.mockResolvedValue(programDay)
  api.fetchSetsOfDay.mockImplementation(async () => rows())
  api.fetchLoadHistory.mockResolvedValue({})
  api.saveSet.mockImplementation(async (input: Slot & Values) => writeToDb(input))
  api.deleteSet.mockImplementation(async (input: Slot) => deleteFromDb(input))
  api.markSessionDone.mockResolvedValue(undefined)
  api.markSessionPartial.mockResolvedValue(undefined)
})

async function ready() {
  const view = renderHook(() => useSessionLog(monday))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  return view
}

const settled = (sets: { sync: string }[]) => sets.every((set) => set.sync !== 'pending')

test('P1 : la réponse tardive d’un écran fermé ne retire pas de la file une série validée depuis', async () => {
  queue({ exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10 })
  const slow = gate()
  let calls = 0
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    calls += 1
    if (calls === 1) await slow.promise
    // En salle, sans réseau : la série 2 ne part pas.
    if (input.setNumber === 2) throw new Error('Failed to fetch')
    writeToDb(input)
  })

  // Aujourd'hui (ou le contrôle de lancement) renvoie la série 1, puis se ferme avant la réponse.
  const closed = await ready()
  await waitFor(() => expect(calls).toBe(1))
  closed.unmount()

  // Le mode séance relit la journée, renvoie la série 1, puis valide la série 2, qui échoue.
  const session = await ready()
  await waitFor(() => expect(session.result.current.sets[0]?.sync).toBe('synced'))
  await act(() => session.result.current.logSet({ exerciseId: 'presse', loadKg: 42.5, reps: 8 }))
  expect(queued()).toContainEqual(expect.objectContaining({ setNumber: 2, loadKg: 42.5, reps: 8 }))

  // La réponse de l'écran fermé arrive enfin.
  await act(async () => slow.open())

  // Si iOS ferme l'app maintenant, la série 2 doit être encore sur l'appareil.
  expect(queued()).toContainEqual(expect.objectContaining({ setNumber: 2, loadKg: 42.5, reps: 8 }))
})

test('P2 : une correction faite pendant un renvoi lent n’est pas écrasée par l’ancienne copie', async () => {
  queue(
    { exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10 },
    { exerciseId: 'presse', setNumber: 2, loadKg: 40, reps: 10 },
  )
  const slow = gate()
  let calls = 0
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    calls += 1
    if (calls === 1) await slow.promise
    writeToDb(input)
  })
  const { result } = await ready()

  // Le renvoi automatique est parti : la série 1 traîne, la série 2 attend son tour.
  await waitFor(() => expect(calls).toBe(1))
  const second = result.current.sets.find((set) => set.setNumber === 2)
  if (!second) throw new Error('série 2 absente')
  await act(() => result.current.updateSet(second.key, { loadKg: 45, reps: 8 }))
  expect(stored('presse', 2)).toEqual({ loadKg: 45, reps: 8 })

  await act(async () => slow.open())
  await waitFor(() => expect(settled(result.current.sets)).toBe(true))

  expect(stored('presse', 2)).toEqual({ loadKg: 45, reps: 8 })
  expect(result.current.sets.find((set) => set.setNumber === 2)).toMatchObject({ loadKg: 45, reps: 8, sync: 'synced' })
})

test('P3 : une série supprimée pendant un renvoi lent n’est pas écrite en base', async () => {
  queue(
    { exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10 },
    { exerciseId: 'presse', setNumber: 2, loadKg: 40, reps: 10 },
  )
  const slow = gate()
  let calls = 0
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    calls += 1
    if (calls === 1) await slow.promise
    writeToDb(input)
  })
  const first = await ready()

  await waitFor(() => expect(calls).toBe(1))
  let deleting: Promise<void> = Promise.resolve()
  act(() => {
    deleting = first.result.current.deleteLastSet('presse')
  })
  // La série 2 quitte l'écran tout de suite ; en base, sa suppression attend le renvoi en route (J1).
  expect(first.result.current.sets).toHaveLength(1)
  await act(async () => {
    slow.open()
    await deleting
  })
  await waitFor(() => expect(first.result.current.sets).toMatchObject([{ setNumber: 1, sync: 'synced' }]))

  expect(stored('presse', 2)).toBeUndefined()
  // Relancée, l'app ne la fait pas revenir.
  first.unmount()
  const second = await ready()
  expect(second.result.current.sets).toHaveLength(1)
})

test('P4 : deux « Annuler » pendant une suppression lente : chacun vise sa série, l’écran et la base restent d’accord', async () => {
  put('presse', 1, 40, 10)
  put('presse', 2, 40, 10)
  put('presse', 3, 40, 10)
  const slow = gate()
  let deletes = 0
  api.deleteSet.mockImplementation(async (input: Slot) => {
    deletes += 1
    if (deletes === 1) await slow.promise
    deleteFromDb(input)
  })
  const { result } = await ready()

  let first: Promise<void> = Promise.resolve()
  let logging: Promise<void> = Promise.resolve()
  let second: Promise<void> = Promise.resolve()
  // « Annuler » sur la série 3 : la base tarde à répondre.
  act(() => {
    first = result.current.deleteLastSet('presse')
  })
  // Une série validée entre-temps, puis « Annuler » sur cette nouvelle série.
  act(() => {
    logging = result.current.logSet({ exerciseId: 'presse', loadKg: 42.5, reps: 10 })
  })
  await act(async () => {
    await Promise.resolve()
  })
  act(() => {
    second = result.current.deleteLastSet('presse')
  })
  await act(async () => {
    slow.open()
    await first
    await logging
    await second
  })
  await waitFor(() => expect(settled(result.current.sets)).toBe(true))

  // Les deux annulations ont porté : ni l'ancienne série 3, ni la nouvelle.
  expect(result.current.sets.map(({ loadKg, reps }) => ({ loadKg, reps }))).toEqual([
    { loadKg: 40, reps: 10 },
    { loadKg: 40, reps: 10 },
  ])
  expect(storedValues('presse')).toEqual([
    { loadKg: 40, reps: 10 },
    { loadKg: 40, reps: 10 },
  ])
})

test('P5 : une suppression faite en base dont la réponse se perd ne fait pas écraser une série plus tard', async () => {
  put('presse', 1, 40, 10)
  put('presse', 2, 40, 10)
  put('presse', 3, 40, 10)
  // La base supprime la série 3, mais la réponse se perd dans le réseau de la salle.
  api.deleteSet.mockImplementationOnce(async (input: Slot) => {
    deleteFromDb(input)
    throw new Error('Failed to fetch')
  })
  const first = await ready()

  await act(() => first.result.current.deleteLastSet('presse'))
  expect(first.result.current.deleteError).not.toBeNull()
  await act(() => first.result.current.logSet({ exerciseId: 'presse', loadKg: 45, reps: 6 }))
  first.unmount()

  // Plus tard, l'app relancée relit la séance, puis une nouvelle série est validée.
  const second = await ready()
  await act(() => second.result.current.logSet({ exerciseId: 'presse', loadKg: 47.5, reps: 8 }))

  expect(storedValues('presse')).toEqual([
    { loadKg: 40, reps: 10 },
    { loadKg: 40, reps: 10 },
    { loadKg: 45, reps: 6 },
    { loadKg: 47.5, reps: 8 },
  ])
})

test('M4 : annuler une série dont l’écriture a échoué nettoie aussi la base, où elle a pu arriver', async () => {
  // La séance s'est créée en base, puis l'écriture de la série a échoué.
  api.saveSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  expect(result.current.sets[0].sync).toBe('failed')

  await act(() => result.current.deleteLastSet('presse'))

  // Retirée de l'iPhone tout de suite, même sans réseau ; la base est nettoyée au passage.
  expect(result.current.sets).toHaveLength(0)
  expect(queued()).toEqual([])
  await waitFor(() =>
    expect(api.deleteSet).toHaveBeenCalledWith({ day: '2026-11-16', programDayId: 'd1', exerciseId: 'presse', setNumber: 1 }),
  )
})

test('M4 : annulée hors réseau, une série en échec garde son numéro jusqu’au nettoyage de la base', async () => {
  // La série est arrivée en base, avec sa séance, mais la réponse s'est perdue.
  api.saveSet.mockImplementationOnce(async (input: Slot & Values) => {
    writeToDb(input)
    throw new Error('Failed to fetch')
  })
  api.deleteSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  await act(() => result.current.deleteLastSet('presse'))
  expect(result.current.sets).toHaveLength(0)
  expect(result.current.deleteError).toBeNull()

  // La série suivante ne prend pas le numéro 1 : la suppression en attente l'emporterait.
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 42.5, reps: 8 }))
  expect(stored('presse', 2)).toEqual({ loadKg: 42.5, reps: 8 })

  // Le réseau revient : la série annulée quitte la base, la nouvelle reste.
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(stored('presse', 1)).toBeUndefined())
  expect(storedValues('presse')).toEqual([{ loadKg: 42.5, reps: 8 }])
  expect(result.current.sets.map(({ loadKg, reps }) => ({ loadKg, reps }))).toEqual([{ loadKg: 42.5, reps: 8 }])
})

test('J1 : validée à nouveau pendant l’annulation de la seule série, la série n’est pas emportée avec la séance', async () => {
  const { result } = await ready()
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))

  // Mauvaise charge : « Annuler ». La séance restée vide part après la série ; sa requête tarde.
  const wire = gate()
  deleteLikeTheBase(wire)
  let cancelling: Promise<void> = Promise.resolve()
  act(() => {
    cancelling = result.current.deleteLastSet('presse')
  })
  // La charge corrigée, la série est validée à nouveau : elle s'affiche tout de suite, avec son numéro.
  let logging: Promise<void> = Promise.resolve()
  act(() => {
    logging = result.current.logSet({ exerciseId: 'presse', loadKg: 42.5, reps: 10 })
  })
  expect(result.current.sets).toMatchObject([{ setNumber: 2, loadKg: 42.5, sync: 'pending' }])

  await act(async () => {
    wire.open()
    await cancelling
    await logging
  })

  // Partie après l'annulation, elle est en base, et l'écran dit vrai.
  expect(storedValues('presse')).toEqual([{ loadKg: 42.5, reps: 10 }])
  expect(result.current.sets).toMatchObject([{ setNumber: 2, loadKg: 42.5, reps: 10, sync: 'synced' }])
  expect(queued()).toEqual([])
})

test('J1 : annuler la seule série en base pendant le renvoi d’une autre attend la réponse de ce renvoi', async () => {
  // La série 1 échoue, la série 2 arrive en base : c'est la seule de la séance.
  api.saveSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 42.5, reps: 8 }))
  expect(storedValues('presse')).toEqual([{ loadKg: 42.5, reps: 8 }])

  // « Renvoyer » : la série 1 part sur le réseau lent de la salle ; puis « Annuler » sur la série 2.
  const write = gate()
  api.saveSet.mockImplementationOnce(async (input: Slot & Values) => {
    await write.promise
    writeToDb(input)
  })
  const wire = gate()
  deleteLikeTheBase(wire)
  let retrying: Promise<void> = Promise.resolve()
  let cancelling: Promise<void> = Promise.resolve()
  act(() => {
    retrying = result.current.retryFailed()
  })
  act(() => {
    cancelling = result.current.deleteLastSet('presse')
  })
  await act(async () => {
    write.open()
    await retrying
  })
  await act(async () => {
    wire.open()
    await cancelling
  })

  expect(storedValues('presse')).toEqual([{ loadKg: 40, reps: 10 }])
  expect(result.current.sets).toMatchObject([{ setNumber: 1, loadKg: 40, reps: 10, sync: 'synced' }])
  expect(queued()).toEqual([])
})

test('J1 : une suppression en attente renvoyée pendant l’écriture d’une série attend sa réponse', async () => {
  // La série 1 arrive en base sans réponse, puis son annulation échoue : sa suppression attend (M4).
  api.saveSet.mockImplementationOnce(async (input: Slot & Values) => {
    writeToDb(input)
    throw new Error('Failed to fetch')
  })
  api.deleteSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  await act(() => result.current.deleteLastSet('presse'))
  expect(localStorage.getItem(DELETIONS)).not.toBeNull()

  // La série suivante part sur le réseau lent de la salle…
  const write = gate()
  api.saveSet.mockImplementationOnce(async (input: Slot & Values) => {
    await write.promise
    writeToDb(input)
  })
  let logging: Promise<void> = Promise.resolve()
  act(() => {
    logging = result.current.logSet({ exerciseId: 'presse', loadKg: 42.5, reps: 8 })
  })
  // …quand le réseau revient : la suppression en attente repart.
  const wire = gate()
  deleteLikeTheBase(wire)
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await act(async () => {
    write.open()
    await logging
  })
  await act(async () => wire.open())
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())

  expect(storedValues('presse')).toEqual([{ loadKg: 42.5, reps: 8 }])
  expect(result.current.sets).toMatchObject([{ setNumber: 2, loadKg: 42.5, reps: 8, sync: 'synced' }])
})

test('M1 : une relecture ratée garde la séance et la saisie', async () => {
  put('presse', 1, 40, 10)
  const { result } = await ready()
  // En salle, sans réseau : Aujourd'hui relit la journée au retour du mode séance.
  api.fetchNextProgramDay.mockRejectedValue(new Error('Failed to fetch'))
  api.fetchSetsOfDay.mockRejectedValue(new Error('Failed to fetch'))

  act(() => result.current.reload())
  expect(result.current.loading).toBe(false)
  await waitFor(() => expect(api.fetchSetsOfDay).toHaveBeenCalledTimes(2))
  await act(async () => {})

  expect(result.current.error).toBe(false)
  expect(result.current.day?.id).toBe('d1')
  expect(result.current.sets).toMatchObject([{ setNumber: 1, sync: 'synced' }])
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 9 }))
  expect(stored('presse', 2)).toEqual({ loadKg: 40, reps: 9 })
})

test('minuit : une série en échec de la veille repart vers son jour, jamais sous la date du jour', async () => {
  // Lundi soir en salle, sans réseau : la série 1 échoue et reste sur l'appareil.
  api.saveSet.mockRejectedValue(new Error('Failed to fetch'))
  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: monday } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await act(() => view.result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  expect(view.result.current.sets).toMatchObject([{ setNumber: 1, sync: 'failed' }])

  // Mardi matin, l'app est reprise toujours sans réseau : la lecture du jour échoue.
  api.fetchNextProgramDay.mockRejectedValue(new Error('Failed to fetch'))
  api.fetchSetsOfDay.mockRejectedValue(new Error('Failed to fetch'))
  view.rerender({ date: new Date('2026-11-17T06:00:00Z') })
  await waitFor(() => expect(view.result.current.error).toBe(true))
  expect(view.result.current.sets).toEqual([])

  // Le réseau revient : la série de lundi part vers lundi, et seulement vers lundi.
  api.saveSet.mockImplementation(async (input: Slot & Values) => writeToDb(input))
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(stored('presse', 1)).toEqual({ loadKg: 40, reps: 10 }))
  const days = api.saveSet.mock.calls.map(([input]) => (input as Slot).day)
  expect(days.filter((day) => day !== '2026-11-16')).toEqual([])
  expect(queued()).toEqual([])
})

test('J3 : une annulation encore en route à minuit, qui échoue ensuite, attend dans la file de son jour', async () => {
  put('presse', 1, 40, 10)
  put('presse', 2, 40, 10)
  // Mardi, la base n'a encore rien.
  api.fetchSetsOfDay.mockImplementation(async (day: string) => (day === '2026-11-16' ? rows() : []))
  let fail: () => void = () => {}
  api.deleteSet.mockImplementationOnce(
    () => new Promise<void>((_, reject) => (fail = () => reject(new TypeError('Load failed')))),
  )
  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: monday } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  // Lundi soir, « Annuler » sur la série 2, en base ; l'iPhone se verrouille avant la réponse.
  let cancelling: Promise<void> = Promise.resolve()
  act(() => {
    cancelling = view.result.current.deleteLastSet('presse')
  })

  // Mardi matin, l'app reprise suit le nouveau jour ; puis la requête de la veille échoue.
  view.rerender({ date: new Date('2026-11-17T06:00:00Z') })
  await waitFor(() => expect(api.fetchSetsOfDay).toHaveBeenLastCalledWith('2026-11-17'))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await act(async () => {
    fail()
    await cancelling
  })

  // Rien de lundi ne revient sur l'écran de mardi ; la suppression attend dans la file de lundi.
  expect(view.result.current.sets).toEqual([])
  expect(view.result.current.deleteError).toBeNull()
  expect(JSON.parse(localStorage.getItem(DELETIONS) ?? '[]')).toEqual([
    { programDayId: 'd1', exerciseId: 'presse', setNumber: 2 },
  ])

  // Le réseau revient : elle part vers lundi.
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(stored('presse', 2)).toBeUndefined())
  expect(api.deleteSet).toHaveBeenLastCalledWith({ day: '2026-11-16', programDayId: 'd1', exerciseId: 'presse', setNumber: 2 })
  expect(stored('presse', 1)).toEqual({ loadKg: 40, reps: 10 })
  expect(localStorage.getItem(DELETIONS)).toBeNull()
})

test('J3 : une annulation qui échoue iPhone verrouillé, juste avant le changement de jour de la reprise, n’est pas perdue', async () => {
  put('presse', 1, 40, 10)
  put('presse', 2, 40, 10)
  // Mardi, la base n'a encore rien.
  api.fetchSetsOfDay.mockImplementation(async (day: string) => (day === '2026-11-16' ? rows() : []))
  let fail: () => void = () => {}
  api.deleteSet.mockImplementationOnce(
    () => new Promise<void>((_, reject) => (fail = () => reject(new TypeError('Load failed')))),
  )
  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: monday } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  // Lundi à 23 h 59, « Annuler » sur la série 2, en base ; l'iPhone se verrouille avant la réponse.
  let cancelling: Promise<void> = Promise.resolve()
  act(() => {
    cancelling = view.result.current.deleteLastSet('presse')
  })
  await act(async () => {
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
  })

  // Mardi matin, à la reprise, la requête perdue échoue d'abord, la page encore cachée : personne ne
  // verrait la série revenir. Elle reste retirée, et sa suppression attend dans la file de lundi.
  await act(async () => {
    fail()
    await cancelling
  })
  expect(view.result.current.sets).toMatchObject([{ setNumber: 1 }])
  expect(view.result.current.deleteError).toBeNull()
  expect(JSON.parse(localStorage.getItem(DELETIONS) ?? '[]')).toEqual([
    { programDayId: 'd1', exerciseId: 'presse', setNumber: 2 },
  ])

  // Puis la page redevient visible et la coquille passe à mardi : la suppression part vers lundi.
  await act(async () => {
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
  })
  view.rerender({ date: new Date('2026-11-17T06:00:00Z') })
  await waitFor(() => expect(api.fetchSetsOfDay).toHaveBeenLastCalledWith('2026-11-17'))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await waitFor(() => expect(stored('presse', 2)).toBeUndefined())
  expect(api.deleteSet).toHaveBeenLastCalledWith({ day: '2026-11-16', programDayId: 'd1', exerciseId: 'presse', setNumber: 2 })
  expect(stored('presse', 1)).toEqual({ loadKg: 40, reps: 10 })
  expect(localStorage.getItem(DELETIONS)).toBeNull()
  expect(view.result.current.sets).toEqual([])
  expect(view.result.current.deleteError).toBeNull()
})

test('une annulation qui échoue iPhone verrouillé repart au retour dans l’app, sans revenir à l’écran', async () => {
  put('presse', 1, 40, 10)
  put('presse', 2, 40, 10)
  api.deleteSet.mockRejectedValueOnce(new TypeError('Load failed'))
  const { result } = await ready()

  // « Annuler » sur la série 2, en base ; l'iPhone se verrouille, la requête échoue page cachée.
  visibility = 'hidden'
  await act(() => result.current.deleteLastSet('presse'))
  expect(result.current.sets).toMatchObject([{ setNumber: 1 }])
  expect(result.current.deleteError).toBeNull()
  expect(stored('presse', 2)).toEqual({ loadKg: 40, reps: 10 })

  // De retour dans l'app, la suppression repart ; une série validée aussitôt prend le numéro
  // suivant, sans écraser celle qui attend d'être supprimée, ni partir avec elle.
  visibility = 'visible'
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    await result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 8 })
  })
  await waitFor(() => expect(stored('presse', 2)).toBeUndefined())
  await waitFor(() => expect(settled(result.current.sets)).toBe(true))
  expect(localStorage.getItem(DELETIONS)).toBeNull()
  expect(storedValues('presse')).toEqual([
    { loadKg: 40, reps: 10 },
    { loadKg: 40, reps: 8 },
  ])
  expect(result.current.sets).toMatchObject([
    { setNumber: 1, sync: 'synced' },
    { setNumber: 3, loadKg: 40, reps: 8, sync: 'synced' },
  ])
})

test('une relecture partie pendant une écriture ne fait pas passer la série en échec', async () => {
  const { result } = await ready()
  const slow = gate()
  api.saveSet.mockImplementationOnce(async (input: Slot & Values) => {
    await slow.promise
    writeToDb(input)
  })
  act(() => {
    void result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 })
  })

  // La relecture trouve une base sans la série : son écriture n'a pas encore répondu.
  act(() => result.current.reload())
  await waitFor(() => expect(api.fetchSetsOfDay).toHaveBeenCalledTimes(2))
  await act(async () => {})
  expect(result.current.sets).toMatchObject([{ setNumber: 1, sync: 'pending' }])

  await act(async () => slow.open())
  await waitFor(() => expect(result.current.sets[0].sync).toBe('synced'))
  expect(api.saveSet).toHaveBeenCalledTimes(1)
})

test('une relecture partie pendant une suppression lente ne fait pas revenir la série', async () => {
  put('presse', 1, 40, 10)
  put('presse', 2, 40, 10)
  const { result } = await ready()
  const slow = gate()
  api.deleteSet.mockImplementationOnce(async (input: Slot) => {
    await slow.promise
    deleteFromDb(input)
  })

  let deleting: Promise<void> = Promise.resolve()
  act(() => {
    deleting = result.current.deleteLastSet('presse')
  })
  act(() => result.current.reload())
  await waitFor(() => expect(api.fetchSetsOfDay).toHaveBeenCalledTimes(2))
  await act(async () => {})
  expect(result.current.sets).toHaveLength(1)

  await act(async () => {
    slow.open()
    await deleting
  })
  expect(result.current.sets).toHaveLength(1)
  expect(storedValues('presse')).toEqual([{ loadKg: 40, reps: 10 }])
})

test('J2 : une relecture partie avant un renvoi ne cache pas la série renvoyée, et la suivante ne l’écrase pas', async () => {
  // En salle, la série 1 échoue et reste sur l'appareil.
  api.saveSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))

  // Retour sur Aujourd'hui, qui relit la journée : la base n'a pas encore la série 1, et la suite de
  // la lecture (l'historique) tarde.
  const history = gate()
  api.fetchLoadHistory.mockImplementationOnce(async () => {
    await history.promise
    return {}
  })
  act(() => result.current.reload())
  await waitFor(() => expect(api.fetchLoadHistory).toHaveBeenCalledTimes(2))

  // « Renvoyer » pendant ce temps : la série 1 arrive en base.
  await act(() => result.current.retryFailed())
  expect(stored('presse', 1)).toEqual({ loadKg: 40, reps: 10 })

  // La relecture finit, avec une base plus ancienne que l'écran.
  await act(async () => history.open())
  await act(async () => {})
  expect(result.current.sets).toMatchObject([{ setNumber: 1, loadKg: 40, reps: 10, sync: 'synced' }])

  // De retour dans le mode séance (le même journal), la série suivante.
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 42.5, reps: 8 }))
  expect(storedValues('presse')).toEqual([
    { loadKg: 40, reps: 10 },
    { loadKg: 42.5, reps: 8 },
  ])
})

test('J2 : une relecture partie avant l’envoi d’une suppression en attente ne fait pas revenir la série annulée', async () => {
  // La série 1 arrive en base sans réponse, puis son annulation échoue : sa suppression attend (M4).
  api.saveSet.mockImplementationOnce(async (input: Slot & Values) => {
    writeToDb(input)
    throw new Error('Failed to fetch')
  })
  api.deleteSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  await act(() => result.current.deleteLastSet('presse'))
  expect(result.current.sets).toEqual([])

  // Retour sur Aujourd'hui : la relecture trouve encore la série 1 en base ; l'historique tarde.
  const history = gate()
  api.fetchLoadHistory.mockImplementationOnce(async () => {
    await history.promise
    return {}
  })
  act(() => result.current.reload())
  await waitFor(() => expect(api.fetchLoadHistory).toHaveBeenCalledTimes(2))

  // Le réseau revient : la suppression en attente part, et aboutit.
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  expect(stored('presse', 1)).toBeUndefined()

  await act(async () => history.open())
  await act(async () => {})

  // La série annulée ne revient pas à l'écran.
  expect(result.current.sets).toEqual([])
})

test('J2 : même devant une liste périmée, une série validée ne reprend jamais un numéro déjà donné', async () => {
  const { result } = await ready()
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))

  // Une relecture rend une base sans la série 1, pourtant écrite (une lecture en retard).
  api.fetchSetsOfDay.mockResolvedValueOnce([])
  act(() => result.current.reload())
  await waitFor(() => expect(result.current.sets).toEqual([]))

  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 42.5, reps: 8 }))

  // La nouvelle série prend un autre numéro : la série 1 reste en base.
  expect(storedValues('presse')).toEqual([
    { loadKg: 40, reps: 10 },
    { loadKg: 42.5, reps: 8 },
  ])
})

/** La série 1 arrive en base mais sa réponse se perd ; son annulation échoue aussi : elle attend sur l'appareil (M4). Puis iOS ferme l'app. */
async function pendingDeletionThenAppClosed() {
  api.saveSet.mockImplementationOnce(async (input: Slot & Values) => {
    writeToDb(input)
    throw new Error('Failed to fetch')
  })
  api.deleteSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const before = await ready()
  await act(() => before.result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  await act(() => before.result.current.deleteLastSet('presse'))
  expect(before.result.current.sets).toEqual([])
  expect(localStorage.getItem(DELETIONS)).not.toBeNull()
  before.unmount()
}

test('J2 : au lancement, une suppression en attente envoyée pendant la première lecture ne fait pas revenir la série annulée', async () => {
  await pendingDeletionThenAppClosed()

  // Relancée, l'app lit le jour (la série 1 est encore en base) ; la suite de la lecture tarde.
  const history = gate()
  api.fetchLoadHistory.mockImplementationOnce(async () => {
    await history.promise
    return {}
  })
  const view = renderHook(() => useSessionLog(monday))
  await waitFor(() => expect(api.fetchLoadHistory).toHaveBeenCalledTimes(2))
  // Entre-temps le réseau revient (ou l'on quitte l'app et y revient) : la suppression part.
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  expect(stored('presse', 1)).toBeUndefined()

  await act(async () => history.open())
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  // Ni en base ni sur l'appareil : la série annulée ne s'affiche pas comme enregistrée.
  expect(view.result.current.sets).toEqual([])
})

test('J2 : après une première lecture ratée, la suppression envoyée au retour du réseau ne revient pas avec « Réessayer »', async () => {
  await pendingDeletionThenAppClosed()

  // Relancée en salle sans réseau : la première lecture échoue.
  api.fetchNextProgramDay.mockRejectedValueOnce(new Error('Failed to fetch'))
  api.fetchSetsOfDay.mockRejectedValueOnce(new Error('Failed to fetch'))
  const view = renderHook(() => useSessionLog(monday))
  await waitFor(() => expect(view.result.current.error).toBe(true))

  // Le réseau revient : la suppression en attente part (lentement), et l'on touche « Réessayer ».
  const wire = gate()
  api.deleteSet.mockImplementationOnce(async (input: Slot) => {
    await wire.promise
    deleteFromDb(input)
  })
  const history = gate()
  api.fetchLoadHistory.mockImplementationOnce(async () => {
    await history.promise
    return {}
  })
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  act(() => view.result.current.reload())
  await waitFor(() => expect(api.fetchLoadHistory).toHaveBeenCalledTimes(2))
  await act(async () => wire.open())
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  await act(async () => history.open())
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  expect(stored('presse', 1)).toBeUndefined()
  expect(view.result.current.sets).toEqual([])
})

const deleted = () => api.deleteSet.mock.calls.map(([input]) => `${(input as Slot).exerciseId}#${(input as Slot).setNumber}`)

test('deux renvois à la fois, deux suppressions en attente : la seconde ne repart pas sur la série suivante, qui a repris son numéro', async () => {
  const { result } = await ready()
  // Hors réseau en salle : curl 1 et presse 2 arrivent en base, leurs réponses se perdent, et on les
  // annule ; les deux annulations échouent, les deux suppressions attendent sur l'appareil (M4).
  const landedAnswerLost = async (input: Slot & Values) => {
    writeToDb(input)
    throw new Error('Failed to fetch')
  }
  api.saveSet.mockImplementationOnce(landedAnswerLost)
  api.deleteSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  await act(() => result.current.logSet({ exerciseId: 'curl', loadKg: 20, reps: 12 }))
  await act(() => result.current.deleteLastSet('curl'))
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  api.saveSet.mockImplementationOnce(landedAnswerLost)
  api.deleteSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 9 }))
  await act(() => result.current.deleteLastSet('presse'))
  expect(JSON.parse(localStorage.getItem(DELETIONS) ?? '[]')).toEqual([
    { programDayId: 'd1', exerciseId: 'curl', setNumber: 1 },
    { programDayId: 'd1', exerciseId: 'presse', setNumber: 2 },
  ])
  expect(result.current.sets).toMatchObject([{ exerciseId: 'presse', setNumber: 1, sync: 'synced' }])

  // De retour dans l'app avec du réseau, les deux évènements arrivent ensemble ; la suppression de
  // curl 1 tarde.
  const slow = gate()
  api.deleteSet.mockImplementation(async (input: Slot) => {
    if (input.exerciseId === 'curl') await slow.promise
    deleteFromDb(input)
  })
  await act(async () => {
    window.dispatchEvent(new Event('online'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  // Un renvoi a déjà supprimé presse 2 ; curl 1 est encore en route.
  await waitFor(() => expect(stored('presse', 2)).toBeUndefined())
  expect(stored('curl', 1)).toEqual({ loadKg: 20, reps: 12 })

  // La série de presse suivante est validée (40 × 8).
  let logging: Promise<void> = Promise.resolve()
  act(() => {
    logging = result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 8 })
  })
  await act(async () => {
    slow.open()
    await logging
  })
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

  // Affichée enregistrée, la nouvelle série est en base ; presse 2 n'a été supprimée qu'une fois.
  expect(result.current.sets).toMatchObject([
    { exerciseId: 'presse', setNumber: 1, sync: 'synced' },
    { exerciseId: 'presse', loadKg: 40, reps: 8, sync: 'synced' },
  ])
  expect(storedValues('presse')).toEqual([
    { loadKg: 40, reps: 10 },
    { loadKg: 40, reps: 8 },
  ])
  expect(storedValues('curl')).toEqual([])
  expect(deleted().filter((slot) => slot === 'presse#2')).toHaveLength(2)
})

test('une suppression faite entre-temps par « Annuler » ne repart pas d’un renvoi sur la série suivante', async () => {
  const { result } = await ready()
  // Une suppression attend déjà sur l'appareil (M4) : curl 1, écrite sans réponse, puis annulée hors réseau.
  api.saveSet.mockImplementationOnce(async (input: Slot & Values) => {
    writeToDb(input)
    throw new Error('Failed to fetch')
  })
  api.deleteSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  await act(() => result.current.logSet({ exerciseId: 'curl', loadKg: 20, reps: 12 }))
  await act(() => result.current.deleteLastSet('curl'))
  // presse 1 est enregistrée ; presse 2 échoue.
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  api.saveSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 9 }))

  // « Annuler » sur presse 2 (jamais confirmée : sa suppression est notée sur l'appareil), lente.
  const presseDelete = gate()
  const curlDelete = gate()
  api.deleteSet.mockImplementation(async (input: Slot) => {
    await (input.exerciseId === 'curl' ? curlDelete : presseDelete).promise
    deleteFromDb(input)
  })
  let cancelling: Promise<void> = Promise.resolve()
  act(() => {
    cancelling = result.current.deleteLastSet('presse')
  })
  // Le réseau revient : le renvoi lit les deux suppressions, et commence par curl 1 (lente).
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  // L'annulation de presse 2 se termine ; la série de presse suivante est validée (40 × 8).
  await act(async () => {
    presseDelete.open()
    await cancelling
  })
  let logging: Promise<void> = Promise.resolve()
  act(() => {
    logging = result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 8 })
  })
  await act(async () => {
    curlDelete.open()
    await logging
  })
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

  expect(result.current.sets).toMatchObject([
    { exerciseId: 'presse', setNumber: 1, sync: 'synced' },
    { exerciseId: 'presse', loadKg: 40, reps: 8, sync: 'synced' },
  ])
  expect(storedValues('presse')).toEqual([
    { loadKg: 40, reps: 10 },
    { loadKg: 40, reps: 8 },
  ])
  expect(deleted().filter((slot) => slot === 'presse#2')).toHaveLength(1)
})

test('témoin : sans course ni échec, valider, corriger et supprimer laissent l’écran et la base d’accord', async () => {
  const { result } = await ready()

  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 9 }))
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 8 }))
  const second = result.current.sets[1]
  await act(() => result.current.updateSet(second.key, { loadKg: 42.5, reps: 9 }))
  await act(() => result.current.deleteLastSet('presse'))

  expect(result.current.sets.map(({ loadKg, reps, sync }) => ({ loadKg, reps, sync }))).toEqual([
    { loadKg: 40, reps: 10, sync: 'synced' },
    { loadKg: 42.5, reps: 9, sync: 'synced' },
  ])
  expect(storedValues('presse')).toEqual([
    { loadKg: 40, reps: 10 },
    { loadKg: 42.5, reps: 9 },
  ])
  expect(queued()).toEqual([])
})
