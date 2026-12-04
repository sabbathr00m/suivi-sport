import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Pertes du journal de séance confirmées par le contrôle du 03/12 (P1 à P5, M4) : chaque test
// rejoue un enchaînement de réponses du réseau, sur une base simulée en mémoire, et vérifie
// que rien de ce qui a été validé n'est perdu ni écrasé, et que l'écran dit vrai.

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

// Lundi 16 novembre 2026, 19 h à Paris.
const monday = new Date('2026-11-16T18:00:00Z')
const QUEUE = 'suivi-sport:series-non-synchronisees:2026-11-16'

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

beforeEach(() => {
  localStorage.clear()
  db.clear()
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchNextProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDay.mockResolvedValue(programDay)
  api.fetchSetsOfDay.mockImplementation(async () =>
    [...db.entries()].map(([key, values]) => {
      const [exerciseId, setNumber] = key.split('#')
      return { exerciseId, setNumber: Number(setNumber), ...values }
    }),
  )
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
  await act(() => first.result.current.deleteLastSet('presse'))
  await act(async () => slow.open())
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
