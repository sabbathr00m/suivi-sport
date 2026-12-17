import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Une proposition du Bilan acceptée le jour d’une séance déjà commencée : accept_proposal crée une
// nouvelle version du programme et copie ses jours sous de nouveaux identifiants (d1 devient d1-v2,
// même rang, mêmes exercices). La séance de lundi est déjà en base sous d1. Toute relecture du journal
// ce jour-là (le retour sur Aujourd’hui, qui relit le journal partagé par useRefreshOnReturn, ou l’app
// relancée par iOS) doit garder la séance commencée sur son propre jour de programme : sinon la série
// suivante crée une seconde séance pour lundi, et une suppression ou une correction vise une séance
// qui n’a pas la série.
//
// La lecture du jour de programme passe par le vrai sessionApi.fetchNextProgramDay (et le vrai
// nextProgramDay), branché par le vrai client Supabase sur une base simulée qui applique les filtres
// de ces lectures. Les écritures suivent sessionApi : une séance par date et jour de programme
// (findOrCreateSession, sans unicité sur la date), deleteSet qui cherche la séance de cette date et de
// ce jour de programme et ne fait rien sans elle, fetchSetsOfDay qui lit toutes les séries de la date.

type Slot = { day: string; programDayId: string; exerciseId: string; setNumber: number }
type Values = { loadKg: number | null; reps: number }

const db = vi.hoisted(() => {
  type Exercise = { exerciseId: string; name: string; position: number; targetSets: number; targetReps: number }
  type Row = Record<string, unknown>
  const lowerBody: Exercise[] = [
    { exerciseId: 'presse', name: 'Presse à cuisses', position: 1, targetSets: 4, targetReps: 10 },
    { exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12 },
  ]
  const upperBody: Exercise[] = [
    { exerciseId: 'developpe', name: 'Développé couché', position: 1, targetSets: 4, targetReps: 8 },
  ]
  const v1Created = '2026-10-26T10:00:00+00:00'
  const v2Created = '2026-11-16T17:30:00+00:00'
  const state = {
    activeVersion: 'v1' as 'v1' | 'v2',
    programDays: [
      { id: 'd1', version: 'v1', weekday: 1, name: 'Bas du corps A', createdAt: v1Created, exercises: lowerBody },
      { id: 'd2', version: 'v1', weekday: 2, name: 'Haut du corps A', createdAt: v1Created, exercises: upperBody },
      { id: 'd1-v2', version: 'v2', weekday: 1, name: 'Bas du corps A', createdAt: v2Created, exercises: lowerBody },
      { id: 'd2-v2', version: 'v2', weekday: 2, name: 'Haut du corps A', createdAt: v2Created, exercises: upperBody },
    ],
    /** Les séances (date et jour de programme), dans l’ordre de création. */
    sessions: new Map<string, { day: string; programDayId: string; status: 'partial' | 'done' }>(),
    /** Les séries, par séance, exercice et numéro. */
    sets: new Map<string, { loadKg: number | null; reps: number }>(),
  }

  /** program_days tel que PostgREST le renvoie, ses relations embarquées. */
  const programDayRows = (): Row[] =>
    state.programDays.map((day) => ({
      id: day.id,
      name: day.name,
      weekday: day.weekday,
      program_versions: { is_active: day.version === state.activeVersion, created_at: day.createdAt },
      program_exercises: day.exercises.map((exercise) => ({
        id: `${day.id}-${exercise.exerciseId}`,
        position: exercise.position,
        target_sets: exercise.targetSets,
        target_reps_max: exercise.targetReps,
        note: null,
        target_load_kg: null,
        exercises: { id: exercise.exerciseId, name: exercise.name, unit: 'reps', tracks_load: true, equipment: 'Machine' },
      })),
    }))

  /** sessions avec le rang de leur jour (jointure program_days(weekday), sans filtre de version). */
  const sessionRows = (): Row[] =>
    [...state.sessions.values()].map((session) => ({
      session_date: session.day,
      program_day_id: session.programDayId,
      status: session.status,
      program_days: { weekday: state.programDays.find((day) => day.id === session.programDayId)?.weekday ?? null },
    }))

  const valueAt = (row: Row, path: string): unknown =>
    path.split('.').reduce<unknown>((value, key) => (value as Row | null | undefined)?.[key], row)

  /** Faux PostgREST pour les lectures de program_days et de sessions : filtres `eq` et tri appliqués. */
  async function fetch(input: RequestInfo | URL): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const table = url.pathname.split('/').at(-1)
    let rows = table === 'profile' ? [] : table === 'program_days' ? programDayRows() : table === 'sessions' ? sessionRows() : null
    if (!rows) return Response.json({ message: `Table inattendue : ${table}` }, { status: 500 })
    for (const [column, condition] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset'].includes(column)) continue
      if (!condition.startsWith('eq.')) return Response.json({ message: `Filtre inattendu : ${column}` }, { status: 500 })
      rows = rows.filter((row) => String(valueAt(row, column)) === condition.slice(3))
    }
    const order = url.searchParams.get('order')
    if (order) {
      const [column, direction] = order.split('.')
      const sign = direction === 'desc' ? -1 : 1
      rows.sort((a, b) => sign * String(valueAt(a, column)).localeCompare(String(valueAt(b, column))))
    }
    return Response.json(rows)
  }

  return { state, fetch }
})

vi.mock('../../../src/lib/supabase', async () => {
  const { createClient } = await import('@supabase/supabase-js')
  return {
    supabase: createClient('http://supabase.test', 'cle-publique', {
      global: { fetch: db.fetch },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  }
})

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

type RealApi = typeof import('../../../src/features/session/sessionApi')

let visibility: DocumentVisibilityState = 'visible'
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })

// Lundi 16 novembre 2026 à Paris : 8 h, 18 h, 19 h et 21 h ; puis mardi 18 h.
const mondayMorning = new Date('2026-11-16T07:00:00Z')
const mondayEvening = new Date('2026-11-16T17:00:00Z')
const mondayLater = new Date('2026-11-16T18:00:00Z')
const mondayNight = new Date('2026-11-16T20:00:00Z')
const tuesdayEvening = new Date('2026-11-17T17:00:00Z')
const FRIDAY = '2026-11-13'
const MONDAY = '2026-11-16'

const { state } = db
const sessionKey = (day: string, programDayId: string) => `${day}|${programDayId}`
const setKey = (day: string, programDayId: string, exerciseId: string, setNumber: number) =>
  `${sessionKey(day, programDayId)}|${exerciseId}#${setNumber}`

/** Les séries d’une date, toutes séances confondues, comme les lit fetchSetsOfDay. */
function rowsOf(day: string) {
  return [...state.sets.entries()]
    .filter(([key]) => key.startsWith(`${day}|`))
    .map(([key, values]) => {
      const [, programDayId, slot] = key.split('|')
      const [exerciseId, setNumber] = slot.split('#')
      return { programDayId, exerciseId, setNumber: Number(setNumber), ...values }
    })
}

const numbers = (day: string, exerciseId: string) =>
  rowsOf(day)
    .filter((row) => row.exerciseId === exerciseId)
    .map((row) => row.setNumber)
    .sort((a, b) => a - b)

/** Les lignes `sessions` d’une date. */
const sessionsOf = (day: string) =>
  [...state.sessions.values()]
    .filter((session) => session.day === day)
    .map((session) => `${session.programDayId} ${session.status}`)

beforeEach(async () => {
  visibility = 'visible'
  localStorage.clear()
  state.sessions.clear()
  state.sets.clear()
  state.activeVersion = 'v1'
  Object.values(api).forEach((fn) => fn.mockReset())
  // Les lectures du jour de programme : celles de sessionApi, telles quelles.
  const real = await vi.importActual<RealApi>('../../../src/features/session/sessionApi')
  api.fetchNextProgramDay.mockImplementation((day: string) => real.fetchNextProgramDay(day))
  api.fetchProgramDayById.mockImplementation((id: string) => real.fetchProgramDayById(id))
  api.fetchProgramDay.mockImplementation((weekday: number) => real.fetchProgramDay(weekday))
  api.fetchSetsOfDay.mockImplementation(async (day: string) =>
    rowsOf(day).map(({ exerciseId, setNumber, loadKg, reps }) => ({ exerciseId, setNumber, loadKg, reps })),
  )
  api.fetchLoadHistory.mockResolvedValue({})
  // Comme sessionApi.saveSet (findOrCreateSession) : la séance de cette date et de ce jour de programme.
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    const key = sessionKey(input.day, input.programDayId)
    if (!state.sessions.has(key)) {
      state.sessions.set(key, { day: input.day, programDayId: input.programDayId, status: 'partial' })
    }
    state.sets.set(setKey(input.day, input.programDayId, input.exerciseId, input.setNumber), {
      loadKg: input.loadKg,
      reps: input.reps,
    })
  })
  // Comme sessionApi.deleteSet : la séance de cette date et de ce jour de programme, sinon rien ; la
  // série, puis la séance restée vide.
  api.deleteSet.mockImplementation(async (input: Slot) => {
    const key = sessionKey(input.day, input.programDayId)
    if (!state.sessions.has(key)) return
    state.sets.delete(setKey(input.day, input.programDayId, input.exerciseId, input.setNumber))
    if (![...state.sets.keys()].some((candidate) => candidate.startsWith(`${key}|`))) state.sessions.delete(key)
  })
  api.markSessionDone.mockImplementation(async (input: { day: string; programDayId: string }) => {
    const session = state.sessions.get(sessionKey(input.day, input.programDayId))
    if (session) session.status = 'done'
  })
  api.markSessionPartial.mockImplementation(async (input: { day: string; programDayId: string }) => {
    const session = state.sessions.get(sessionKey(input.day, input.programDayId))
    if (session?.status === 'done') session.status = 'partial'
  })

  // Vendredi : « Haut du corps A » (d2), faite.
  state.sessions.set(sessionKey(FRIDAY, 'd2'), { day: FRIDAY, programDayId: 'd2', status: 'done' })
  for (let setNumber = 1; setNumber <= 4; setNumber++) {
    state.sets.set(setKey(FRIDAY, 'd2', 'developpe', setNumber), { loadKg: 60, reps: 8 })
  }
})

type Journal = { result: { current: ReturnType<typeof useSessionLog> } }

/** Retour sur Aujourd’hui : la page relit le journal partagé (useRefreshOnReturn, puis retry et reload). */
async function backToToday(journal: Journal) {
  const before = api.fetchLoadHistory.mock.calls.length
  act(() => journal.result.current.reload())
  await waitFor(() => expect(api.fetchLoadHistory.mock.calls.length).toBeGreaterThan(before))
  await act(async () => {})
}

/** `count` séries validées de suite sur un exercice. */
async function logSets(journal: Journal, exerciseId: string, count: number, loadKg: number, reps: number) {
  for (let set = 0; set < count; set++) await act(() => journal.result.current.logSet({ exerciseId, loadKg, reps }))
}

const shownSlots = (journal: Journal, exerciseId: string) =>
  journal.result.current.sets
    .filter((set) => set.exerciseId === exerciseId)
    .map((set) => set.setNumber)
    .sort((a, b) => a - b)

/**
 * Lundi 18 h : presse 4 sur 4, leg curl 2 sur 3, sous d1. Pendant le repos, retour sur Aujourd’hui, puis
 * le Bilan : une proposition y est acceptée (version 2). De retour sur Aujourd’hui, le journal se relit.
 */
async function acceptedDuringSession() {
  const journal = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: mondayEvening } })
  await waitFor(() => expect(journal.result.current.loading).toBe(false))
  expect(journal.result.current.day?.id).toBe('d1')
  await logSets(journal, 'presse', 4, 40, 10)
  await logSets(journal, 'curl', 2, 25, 12)
  expect(sessionsOf(MONDAY)).toEqual(['d1 partial'])

  await backToToday(journal)
  state.activeVersion = 'v2'
  journal.rerender({ date: mondayLater })
  await backToToday(journal)
  return journal
}

test('acceptée pendant la séance, une proposition du Bilan ne change pas son jour de programme : de retour sur Aujourd’hui, le journal garde d1', async () => {
  const journal = await acceptedDuringSession()

  expect(journal.result.current.day?.id).toBe('d1')
  expect(shownSlots(journal, 'presse')).toEqual([1, 2, 3, 4])
  expect(shownSlots(journal, 'curl')).toEqual([1, 2])
})

test('acceptée pendant la séance, une proposition du Bilan ne crée pas une seconde séance : la dernière série de leg curl rejoint celle de lundi, terminée', async () => {
  const journal = await acceptedDuringSession()

  await act(() => journal.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))

  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
  expect(sessionsOf(MONDAY)).toEqual(['d1 done'])
})

test('acceptée pendant la séance, une proposition du Bilan n’empêche pas « Supprimer la série » : la 4e série de presse quitte la base, et ne revient pas à la relecture', async () => {
  const journal = await acceptedDuringSession()

  await act(() => journal.result.current.deleteLastSet('presse'))
  expect(shownSlots(journal, 'presse')).toEqual([1, 2, 3])
  expect(journal.result.current.deleteError).toBeNull()

  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3])
  await backToToday(journal)
  expect(shownSlots(journal, 'presse')).toEqual([1, 2, 3])
})

test('acceptée pendant la séance, une proposition du Bilan ne double pas une série corrigée : la 2e série de presse change dans la séance de lundi', async () => {
  const journal = await acceptedDuringSession()
  const second = journal.result.current.sets.find((set) => set.exerciseId === 'presse' && set.setNumber === 2)

  await act(() => journal.result.current.updateSet(second?.key ?? '', { loadKg: 42.5, reps: 10 }))

  expect(rowsOf(MONDAY).filter((row) => row.exerciseId === 'presse' && row.setNumber === 2)).toEqual([
    { programDayId: 'd1', exerciseId: 'presse', setNumber: 2, loadKg: 42.5, reps: 10 },
  ])
  expect(sessionsOf(MONDAY)).toEqual(['d1 partial'])
  await backToToday(journal)
  expect(shownSlots(journal, 'presse')).toEqual([1, 2, 3, 4])
})

test('acceptée pendant la séance puis relancée le soir même, la séance de lundi reste une seule séance, et « Supprimer la série » y supprime la série', async () => {
  const journal = await acceptedDuringSession()
  journal.unmount()

  const relaunched = renderHook(() => useSessionLog(mondayNight))
  await waitFor(() => expect(relaunched.result.current.loading).toBe(false))
  expect(relaunched.result.current.day?.id).toBe('d1')
  await act(() => relaunched.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  await act(() => relaunched.result.current.deleteLastSet('presse'))
  relaunched.unmount()

  const again = renderHook(() => useSessionLog(mondayNight))
  await waitFor(() => expect(again.result.current.loading).toBe(false))
  expect(shownSlots(again, 'presse')).toEqual([1, 2, 3])
  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3])
  expect(sessionsOf(MONDAY)).toEqual(['d1 partial'])
})

/**
 * Le cas de la relecture du 10/12 : lundi 8 h, l’app lit d1, puis la proposition est acceptée, sans
 * que le journal se relise (le retour sur Aujourd’hui hors réseau, par exemple). Le soir, presse 4 sur 4
 * et leg curl 2 sur 3 partent sous d1 ; iOS tue l’app, relancée à 21 h.
 */
async function relaunchedAfterMorningAcceptance() {
  const morning = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: mondayMorning } })
  await waitFor(() => expect(morning.result.current.loading).toBe(false))
  expect(morning.result.current.day?.id).toBe('d1')
  state.activeVersion = 'v2'
  morning.rerender({ date: mondayEvening })
  await logSets(morning, 'presse', 4, 40, 10)
  await logSets(morning, 'curl', 2, 25, 12)
  expect(sessionsOf(MONDAY)).toEqual(['d1 partial'])
  morning.unmount()

  const relaunched = renderHook(() => useSessionLog(mondayNight))
  await waitFor(() => expect(relaunched.result.current.loading).toBe(false))
  expect(shownSlots(relaunched, 'presse')).toEqual([1, 2, 3, 4])
  return relaunched
}

test('relancée le soir même après une proposition acceptée le matin, la dernière série de leg curl rejoint la séance de lundi, sans en créer une seconde', async () => {
  const relaunched = await relaunchedAfterMorningAcceptance()

  await act(() => relaunched.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))

  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
  expect(sessionsOf(MONDAY)).toEqual(['d1 done'])
})

test('relancée le soir même après une proposition acceptée le matin, « Supprimer la série » sur la 4e série de presse la supprime de la base, et elle ne revient pas à la relance suivante', async () => {
  const relaunched = await relaunchedAfterMorningAcceptance()

  await act(() => relaunched.result.current.deleteLastSet('presse'))
  expect(shownSlots(relaunched, 'presse')).toEqual([1, 2, 3])
  expect(relaunched.result.current.deleteError).toBeNull()
  relaunched.unmount()

  const again = renderHook(() => useSessionLog(mondayNight))
  await waitFor(() => expect(again.result.current.loading).toBe(false))
  expect(shownSlots(again, 'presse')).toEqual([1, 2, 3])
  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3])
})

test('témoin : acceptée le matin avant toute série, la proposition vaut dès la séance du soir, sous le nouveau jour de programme, en une seule séance', async () => {
  const journal = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: mondayMorning } })
  await waitFor(() => expect(journal.result.current.loading).toBe(false))
  expect(journal.result.current.day?.id).toBe('d1')
  state.activeVersion = 'v2'
  await backToToday(journal)
  expect(journal.result.current.day?.id).toBe('d1-v2')

  journal.rerender({ date: mondayEvening })
  await logSets(journal, 'presse', 4, 40, 10)
  await logSets(journal, 'curl', 3, 25, 12)

  expect(sessionsOf(MONDAY)).toEqual(['d1-v2 done'])
})

test('témoin : le lendemain d’une séance commencée sous l’ancienne version, la séance suivante est celle de la nouvelle', async () => {
  const journal = await acceptedDuringSession()
  await act(() => journal.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  journal.unmount()

  const tuesday = renderHook(() => useSessionLog(tuesdayEvening))
  await waitFor(() => expect(tuesday.result.current.loading).toBe(false))

  expect(tuesday.result.current.day?.id).toBe('d2-v2')
})
