import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { nextProgramDay } from '../../../src/lib/domain/schedule'

// Relecture du 05/12 : la même histoire que partialAfterRedone, avec une proposition acceptée dans le
// Bilan le jour de la séance. La séance de lundi est écrite sous le jour de programme de l'ancienne
// version (d1) ; la nouvelle version copie ses jours sous de nouveaux identifiants. Quand la
// suppression remise à plus tard part (mardi, ou à la réouverture de lundi soir), la séance se juge
// sur les séries prévues de son propre jour de programme, relu par son identifiant quelle que soit sa
// version : refaite et complète, elle ne repasse pas « partielle ». Une proposition qui ajoute une
// série sous la nouvelle version ne la rend pas incomplète non plus.
//
// fetchNextProgramDay n'est pas réglé à la main : il suit sessionApi (les jours de la version active,
// les séances avec le rang de leur jour, puis le vrai nextProgramDay de schedule.ts), sur une base
// simulée qui garde les versions du programme et rattache chaque séance à son jour de programme,
// comme les tables `sessions` et `session_sets` (une séance par date et jour de programme, sans
// unicité sur la date).

type Slot = { day: string; programDayId: string; exerciseId: string; setNumber: number }
type Values = { loadKg: number | null; reps: number }
type Exercise = {
  exerciseId: string
  name: string
  position: number
  targetSets: number
  targetReps: number
  targetLoadKg: number | null
}
type StoredDay = {
  id: string
  version: 'v1' | 'v2'
  weekday: number
  name: string
  createdAt: string
  exercises: Exercise[]
}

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

// Lundi 16 novembre 2026 : 8 h et 21 h 30 à Paris ; mardi 17, 7 h.
const mondayMorning = new Date('2026-11-16T07:00:00Z')
const mondayNight = new Date('2026-11-16T20:30:00Z')
const tuesdayMorning = new Date('2026-11-17T06:00:00Z')
const FRIDAY = '2026-11-13'
const MONDAY = '2026-11-16'
const TUESDAY = '2026-11-17'
const DELETIONS = `suivi-sport:suppressions-en-attente:${MONDAY}`

const base = { unit: 'reps', tracksLoad: true, equipment: 'Machine', note: null }
const lowerBody: Exercise[] = [
  { exerciseId: 'presse', name: 'Presse à cuisses', position: 1, targetSets: 4, targetReps: 10, targetLoadKg: null },
  { exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12, targetLoadKg: null },
]
const upperBody: Exercise[] = [
  { exerciseId: 'developpe', name: 'Développé couché', position: 1, targetSets: 4, targetReps: 8, targetLoadKg: null },
]

/** La proposition acceptée lundi matin : une charge (les séries prévues ne changent pas), ou un volume. */
type Proposal = 'load' | 'volume'

/** Les jours de programme en base, toutes versions : accept_proposal copie ceux de l'ancienne. */
let programDays: StoredDay[] = []
let activeVersion: 'v1' | 'v2' = 'v1'

function seedProgram(proposal: Proposal) {
  const v1Created = '2026-10-26T10:00:00+00:00'
  const v2Created = '2026-11-16T07:30:00+00:00'
  const v2Curl = proposal === 'load' ? { targetLoadKg: 27.5 } : { targetSets: 4, targetReps: 10 }
  programDays = [
    { id: 'd1', version: 'v1', weekday: 1, name: 'Bas du corps A', createdAt: v1Created, exercises: lowerBody },
    { id: 'd2', version: 'v1', weekday: 2, name: 'Haut du corps A', createdAt: v1Created, exercises: upperBody },
    {
      id: 'd1-v2',
      version: 'v2',
      weekday: 1,
      name: 'Bas du corps A',
      createdAt: v2Created,
      exercises: lowerBody.map((exercise) => (exercise.exerciseId === 'curl' ? { ...exercise, ...v2Curl } : exercise)),
    },
    { id: 'd2-v2', version: 'v2', weekday: 2, name: 'Haut du corps A', createdAt: v2Created, exercises: upperBody },
  ]
  activeVersion = 'v1'
}

/** Ce que readProgramDay rend d'un jour (sans le filtre de version, que l'appelant applique). */
function toBase(day: StoredDay) {
  return {
    id: day.id,
    name: day.name,
    weekday: day.weekday,
    versionCreatedAt: day.createdAt,
    exercises: day.exercises.map((exercise) => ({ ...base, ...exercise })),
  }
}

/** La base simulée : les séances (date et jour de programme), et leurs séries. */
const sessions = new Map<string, { day: string; programDayId: string; status: 'partial' | 'done' }>()
const sets = new Map<string, Values>()
/** Le réseau de la salle : coupé, toute requête échoue (« Load failed »). */
let online = true

const sessionKey = (day: string, programDayId: string) => `${day}|${programDayId}`
const setKey = (day: string, programDayId: string, exerciseId: string, setNumber: number) =>
  `${sessionKey(day, programDayId)}|${exerciseId}#${setNumber}`

function put(day: string, programDayId: string, exerciseId: string, count: number, loadKg: number, reps: number) {
  for (let setNumber = 1; setNumber <= count; setNumber++) {
    sets.set(setKey(day, programDayId, exerciseId, setNumber), { loadKg, reps })
  }
}

/** Les séries d'une date, toutes séances confondues, comme les lit fetchSetsOfDay. */
function rowsOf(day: string) {
  return [...sets.entries()]
    .filter(([key]) => key.startsWith(`${day}|`))
    .map(([key, values]) => {
      const [, , slot] = key.split('|')
      const [exerciseId, setNumber] = slot.split('#')
      return { exerciseId, setNumber: Number(setNumber), ...values }
    })
}

/** Numéros des séries d'un exercice en base, un jour donné. */
function numbers(day: string, exerciseId: string) {
  return rowsOf(day)
    .filter((row) => row.exerciseId === exerciseId)
    .map((row) => row.setNumber)
    .sort((a, b) => a - b)
}

/** Statut de la ligne `sessions` d'une date (une seule séance attendue). */
function statusOf(day: string) {
  const rows = [...sessions.values()].filter((session) => session.day === day)
  expect(rows.length).toBeLessThanOrEqual(1)
  return rows[0]?.status
}

function failIfOffline() {
  if (!online) throw new TypeError('Load failed')
}

beforeEach(() => {
  visibility = 'visible'
  online = true
  localStorage.clear()
  sessions.clear()
  sets.clear()
  seedProgram('load')
  Object.values(api).forEach((fn) => fn.mockReset())
  // Comme sessionApi.fetchNextProgramDay : fetchProgramDays (version active), fetchSessions (rang
  // lu par la jointure program_days(weekday), sans filtre de version), nextProgramDay, puis
  // readProgramDay par identifiant, filtré sur la version active.
  api.fetchNextProgramDay.mockImplementation(async (day: string) => {
    failIfOffline()
    const days = programDays.filter((candidate) => candidate.version === activeVersion)
    const ordered = [...sessions.values()]
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((session) => ({
        day: session.day,
        programDayId: session.programDayId,
        status: session.status,
        programDayOrder: programDays.find((candidate) => candidate.id === session.programDayId)?.weekday ?? null,
      }))
    const chosen = nextProgramDay(days, ordered, day)
    return chosen && chosen.version === activeVersion ? toBase(chosen) : null
  })
  // Comme sessionApi.fetchProgramDayById : par identifiant, toutes versions confondues.
  api.fetchProgramDayById.mockImplementation(async (id: string) => {
    failIfOffline()
    const found = programDays.find((candidate) => candidate.id === id)
    return found ? toBase(found) : null
  })
  api.fetchProgramDay.mockImplementation(async (weekday: number) => {
    failIfOffline()
    const found = programDays.find((candidate) => candidate.version === activeVersion && candidate.weekday === weekday)
    return found ? toBase(found) : null
  })
  api.fetchSetsOfDay.mockImplementation(async (day: string) => {
    failIfOffline()
    return rowsOf(day)
  })
  api.fetchLoadHistory.mockResolvedValue({})
  // Comme sessionApi.saveSet : la séance de cette date et de ce jour de programme, créée « partielle ».
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    failIfOffline()
    const key = sessionKey(input.day, input.programDayId)
    if (!sessions.has(key)) sessions.set(key, { day: input.day, programDayId: input.programDayId, status: 'partial' })
    sets.set(setKey(input.day, input.programDayId, input.exerciseId, input.setNumber), {
      loadKg: input.loadKg,
      reps: input.reps,
    })
  })
  // Comme sessionApi.deleteSet : la séance de cette date et de ce jour de programme, sinon rien ;
  // la série, puis la séance restée vide.
  api.deleteSet.mockImplementation(async (input: Slot) => {
    failIfOffline()
    const key = sessionKey(input.day, input.programDayId)
    if (!sessions.has(key)) return
    sets.delete(setKey(input.day, input.programDayId, input.exerciseId, input.setNumber))
    if (![...sets.keys()].some((candidate) => candidate.startsWith(`${key}|`))) sessions.delete(key)
  })
  api.markSessionDone.mockImplementation(async (input: { day: string; programDayId: string }) => {
    failIfOffline()
    const session = sessions.get(sessionKey(input.day, input.programDayId))
    if (session) session.status = 'done'
  })
  // Comme sessionApi.markSessionPartial : seule une séance « terminée » repasse à « partielle ».
  api.markSessionPartial.mockImplementation(async (input: { day: string; programDayId: string }) => {
    failIfOffline()
    const session = sessions.get(sessionKey(input.day, input.programDayId))
    if (session?.status === 'done') session.status = 'partial'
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

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

type After = 'tuesday-relaunched' | 'tuesday-resumed' | 'monday-relaunched'

/**
 * Vendredi : la séance « Haut du corps A » (d2). Lundi, 8 h : l'app ouverte lit la séance du jour,
 * d1 ; une proposition est acceptée dans le Bilan (ou pas), et l'app reste en mémoire. Le soir, à la
 * salle : presse 4 sur 4, leg curl 2 sur 3, puis la 3e série de leg curl, validée trop tôt :
 * « Annuler », l'iPhone verrouillé aussitôt, la requête échoue page cachée, sans réseau. Déverrouillé,
 * toujours sans réseau, le renvoi échoue. La vraie série est refaite (le réseau revenu sans événement
 * « online ») ou non. Puis la suppression part : mardi (app reprise ou relancée), ou lundi soir à la
 * réouverture d'une app tuée par iOS après la séance.
 */
async function story(options: { accepted: boolean; redo: boolean; after: After }) {
  sessions.set(sessionKey(FRIDAY, 'd2'), { day: FRIDAY, programDayId: 'd2', status: 'done' })
  put(FRIDAY, 'd2', 'developpe', 4, 50, 8)

  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: mondayMorning } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  expect(view.result.current.day?.id).toBe('d1')
  // accept_proposal : une nouvelle version active, ses jours copiés sous de nouveaux identifiants.
  if (options.accepted) activeVersion = 'v2'

  const log = (exerciseId: string, loadKg: number, reps: number) =>
    act(() => view.result.current.logSet({ exerciseId, loadKg, reps }))
  for (let set = 0; set < 4; set++) await log('presse', 40, 10)
  for (let set = 0; set < 3; set++) await log('curl', 25, 12)
  await waitFor(() => expect(statusOf(MONDAY)).toBe('done'))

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
    { programDayId: 'd1', exerciseId: 'curl', setNumber: 3, partial: true },
  ])

  await setVisibility('visible')
  await waitFor(() => expect(api.deleteSet).toHaveBeenCalledTimes(2))

  online = true
  if (options.redo) {
    await log('curl', 25, 12)
    expect(view.result.current.sets.filter((set) => set.exerciseId === 'curl')).toMatchObject([
      { setNumber: 1 },
      { setNumber: 2 },
      { setNumber: 4, sync: 'synced' },
    ])
  }
  expect(statusOf(MONDAY)).toBe('done')

  await setVisibility('hidden')

  if (options.after === 'tuesday-resumed') {
    act(() => {
      visibility = 'visible'
      document.dispatchEvent(new Event('visibilitychange'))
      view.rerender({ date: tuesdayMorning })
    })
    await waitFor(() => expect(view.result.current.loading).toBe(false))
    await waitFor(() => expect(api.fetchSetsOfDay).toHaveBeenCalledWith(TUESDAY))
  } else {
    view.unmount()
    visibility = 'visible'
    const date = options.after === 'monday-relaunched' ? mondayNight : tuesdayMorning
    const relaunched = renderHook(() => useSessionLog(date))
    await waitFor(() => expect(relaunched.result.current.loading).toBe(false))
  }
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  await settle()
  // Toutes les séries de lundi sont sous d1 : la séance de lundi est la seule de la journée.
  expect(api.saveSet.mock.calls.every(([input]) => input.day !== MONDAY || input.programDayId === 'd1')).toBe(true)
}

test('proposition acceptée le jour de la séance : relancée mardi, l’app ne fait pas repasser « partielle » la séance refaite et complète', async () => {
  await story({ accepted: true, redo: true, after: 'tuesday-relaunched' })

  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3, 4])
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
  expect(statusOf(MONDAY)).toBe('done')
})

test('proposition acceptée le jour de la séance : reprise mardi, l’app ne fait pas repasser « partielle » la séance refaite et complète', async () => {
  await story({ accepted: true, redo: true, after: 'tuesday-resumed' })

  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
  expect(statusOf(MONDAY)).toBe('done')
})

test('proposition acceptée le jour de la séance : tuée par iOS après la séance et rouverte lundi soir, l’app ne fait pas repasser « partielle » la séance refaite et complète', async () => {
  await story({ accepted: true, redo: true, after: 'monday-relaunched' })

  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
  expect(statusOf(MONDAY)).toBe('done')
})

test('proposition de volume acceptée le jour de la séance : la séance se juge sur ses propres séries prévues, pas sur celles de la nouvelle version', async () => {
  // La nouvelle version demande 4 séries de leg curl ; la séance de lundi, écrite sous d1, en
  // prévoyait 3 et les a.
  seedProgram('volume')
  await story({ accepted: true, redo: true, after: 'tuesday-relaunched' })

  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
  expect(statusOf(MONDAY)).toBe('done')
})

test('témoin : sans proposition acceptée, relancée mardi, la séance refaite et complète reste « terminée »', async () => {
  await story({ accepted: false, redo: true, after: 'tuesday-relaunched' })

  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
  expect(statusOf(MONDAY)).toBe('done')
})

test('témoin : sans proposition acceptée, rouverte lundi soir, la séance refaite et complète reste « terminée »', async () => {
  await story({ accepted: false, redo: true, after: 'monday-relaunched' })

  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])
  expect(statusOf(MONDAY)).toBe('done')
})

test('témoin : proposition acceptée le jour de la séance, l’annulation voulue, partie mardi, fait bien repasser « partielle » la séance incomplète', async () => {
  await story({ accepted: true, redo: false, after: 'tuesday-relaunched' })

  expect(numbers(MONDAY, 'curl')).toEqual([1, 2])
  expect(statusOf(MONDAY)).toBe('partial')
})
