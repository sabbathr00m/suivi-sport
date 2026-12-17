import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Une proposition « charge » du Bilan acceptée pendant une séance commencée : accept_proposal crée une
// version 2 du programme dont la presse part à 47,5 kg (target_load_kg), sur chaque jour qui la compte
// (7,5 kg de plus que la dernière charge, dans les 20 % d’écart que permet le serveur, api/_lib/guards.ts).
// La séance commencée garde son jour de programme (d1, version 1) jusqu’au soir : la proposition vaut
// pour la séance suivante. La charge fixée vaut pour la première séance de la nouvelle version, et la
// règle de progression reprend ensuite (useSessionLog, `fixed`).
//
// Lectures par le vrai sessionApi (fetchNextProgramDay, fetchProgramDayById, fetchLoadHistory et le vrai
// summarizeHistory), branché par le vrai client Supabase sur une base simulée qui applique les filtres
// de ces lectures. Les heures des séries et des séances sont celles de la base (performed_at et
// created_at, posées à l’écriture).

type Slot = { day: string; programDayId: string; exerciseId: string; setNumber: number }
type Values = { loadKg: number | null; reps: number }

const db = vi.hoisted(() => {
  type Exercise = { exerciseId: string; name: string; position: number; targetSets: number; targetReps: number }
  type Row = Record<string, unknown>
  const dayA: Exercise[] = [
    { exerciseId: 'presse', name: 'Presse à cuisses', position: 1, targetSets: 4, targetReps: 10 },
    { exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12 },
  ]
  const dayB: Exercise[] = [
    { exerciseId: 'presse', name: 'Presse à cuisses', position: 1, targetSets: 4, targetReps: 10 },
    { exerciseId: 'mollets', name: 'Mollets debout', position: 2, targetSets: 3, targetReps: 15 },
  ]
  const v1Created = '2026-10-26T10:00:00+00:00'
  // Lundi 16 novembre, 18 h 30 à Paris : pendant la séance.
  const v2Created = '2026-11-16T17:30:00+00:00'
  const state = {
    activeVersion: 'v1' as 'v1' | 'v2',
    /** Heure de la base, posée sur chaque écriture (performed_at, created_at). */
    now: '2026-11-16T17:00:00+00:00',
    programDays: [
      { id: 'd1', version: 'v1', weekday: 1, name: 'Bas du corps A', createdAt: v1Created, exercises: dayA, presseLoad: null },
      { id: 'd2', version: 'v1', weekday: 2, name: 'Bas du corps B', createdAt: v1Created, exercises: dayB, presseLoad: null },
      { id: 'd1-v2', version: 'v2', weekday: 1, name: 'Bas du corps A', createdAt: v2Created, exercises: dayA, presseLoad: 47.5 },
      { id: 'd2-v2', version: 'v2', weekday: 2, name: 'Bas du corps B', createdAt: v2Created, exercises: dayB, presseLoad: 47.5 },
    ] as { id: string; version: string; weekday: number; name: string; createdAt: string; exercises: Exercise[]; presseLoad: number | null }[],
    sessions: new Map<string, { day: string; programDayId: string; status: 'partial' | 'done'; createdAt: string }>(),
    sets: new Map<string, { loadKg: number | null; reps: number; performedAt: string }>(),
  }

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
        target_load_kg: exercise.exerciseId === 'presse' ? day.presseLoad : null,
        exercises: { id: exercise.exerciseId, name: exercise.name, unit: 'reps', tracks_load: true, equipment: 'Machine' },
      })),
    }))

  /** Lignes de chaque version du programme, comme les lit fetchLoadHistory pour la cible de chaque séance. */
  const programExerciseRows = (): Row[] =>
    state.programDays.flatMap((day) =>
      day.exercises.map((exercise) => ({
        program_day_id: day.id,
        exercise_id: exercise.exerciseId,
        target_sets: exercise.targetSets,
        target_reps_max: exercise.targetReps,
      })),
    )

  const sessionRows = (): Row[] =>
    [...state.sessions.values()].map((session) => ({
      session_date: session.day,
      program_day_id: session.programDayId,
      status: session.status,
      program_days: { weekday: state.programDays.find((day) => day.id === session.programDayId)?.weekday ?? null },
    }))

  /**
   * session_sets avec leur séance embarquée (sessions!inner), comme les lit fetchLoadHistory : la
   * séance porte sa date, son heure de création, et son jour de programme avec sa version.
   */
  const setRows = (): Row[] =>
    [...state.sets.entries()].map(([key, values]) => {
      const [day, programDayId, slot] = key.split('|')
      const [exerciseId] = slot.split('#')
      const session = state.sessions.get(`${day}|${programDayId}`)
      const programDay = state.programDays.find((candidate) => candidate.id === programDayId)
      return {
        exercise_id: exerciseId,
        load_kg: values.loadKg,
        reps: values.reps,
        performed_at: values.performedAt,
        sessions: {
          session_date: day,
          created_at: session?.createdAt ?? null,
          program_day_id: programDayId,
          program_days: programDay ? { weekday: programDay.weekday, program_versions: { created_at: programDay.createdAt } } : null,
        },
      }
    })

  const valueAt = (row: Row, path: string): unknown =>
    path.split('.').reduce<unknown>((value, key) => (value as Row | null | undefined)?.[key], row)

  /** Faux PostgREST : filtres `eq`, `in` et `lt`, tri, limite. */
  async function fetch(input: RequestInfo | URL): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const table = url.pathname.split('/').at(-1)
    let rows =
      table === 'profile' ? [] : table === 'program_days' ? programDayRows() : table === 'sessions' ? sessionRows() : table === 'session_sets' ? setRows() : table === 'program_exercises' ? programExerciseRows() : null
    if (!rows) return Response.json({ message: `Table inattendue : ${table}` }, { status: 500 })
    for (const [column, condition] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset'].includes(column)) continue
      const [operator, ...rest] = condition.split('.')
      const operand = rest.join('.')
      if (operator === 'eq') rows = rows.filter((row) => String(valueAt(row, column)) === operand)
      else if (operator === 'lt') rows = rows.filter((row) => String(valueAt(row, column)) < operand)
      else if (operator === 'in') {
        const values = operand.replace(/^\(|\)$/g, '').split(',')
        rows = rows.filter((row) => values.includes(String(valueAt(row, column))))
      } else return Response.json({ message: `Filtre inattendu : ${column}=${condition}` }, { status: 500 })
    }
    const order = url.searchParams.get('order')
    if (order) {
      const [column, direction] = order.split(',')[0].split('.')
      const sign = direction === 'desc' ? -1 : 1
      rows.sort((a, b) => sign * String(valueAt(a, column)).localeCompare(String(valueAt(b, column))))
    }
    const limit = url.searchParams.get('limit')
    if (limit) rows = rows.slice(0, Number(limit))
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

// Lundi 16 novembre 2026, 18 h à Paris ; puis mardi 17, 18 h.
const mondayEvening = new Date('2026-11-16T17:00:00Z')
const mondayLater = new Date('2026-11-16T17:35:00Z')
const tuesdayEvening = new Date('2026-11-17T17:00:00Z')

const { state } = db
const sessionKey = (day: string, programDayId: string) => `${day}|${programDayId}`
const setKey = (day: string, programDayId: string, exerciseId: string, setNumber: number) =>
  `${sessionKey(day, programDayId)}|${exerciseId}#${setNumber}`

/** Une séance passée, faite : `sets` séries par exercice, à l’heure donnée. */
function pastSession(day: string, programDayId: string, at: string, sets: { exerciseId: string; count: number; loadKg: number; reps: number }[]) {
  state.sessions.set(sessionKey(day, programDayId), { day, programDayId, status: 'done', createdAt: at })
  for (const { exerciseId, count, loadKg, reps } of sets) {
    for (let setNumber = 1; setNumber <= count; setNumber++) {
      state.sets.set(setKey(day, programDayId, exerciseId, setNumber), { loadKg, reps, performedAt: at })
    }
  }
}

beforeEach(async () => {
  localStorage.clear()
  state.sessions.clear()
  state.sets.clear()
  state.activeVersion = 'v1'
  state.now = '2026-11-16T17:00:00+00:00'
  Object.values(api).forEach((fn) => fn.mockReset())
  const real = await vi.importActual<RealApi>('../../../src/features/session/sessionApi')
  api.fetchNextProgramDay.mockImplementation((day: string) => real.fetchNextProgramDay(day))
  api.fetchProgramDayById.mockImplementation((id: string) => real.fetchProgramDayById(id))
  api.fetchProgramDay.mockImplementation((weekday: number) => real.fetchProgramDay(weekday))
  api.fetchLoadHistory.mockImplementation((targets: Parameters<RealApi['fetchLoadHistory']>[0], day: string) =>
    real.fetchLoadHistory(targets, day),
  )
  api.fetchSetsOfDay.mockImplementation(async (day: string) =>
    [...state.sets.entries()]
      .filter(([key]) => key.startsWith(`${day}|`))
      .map(([key, values]) => {
        const [exerciseId, setNumber] = key.split('|')[2].split('#')
        return { exerciseId, setNumber: Number(setNumber), loadKg: values.loadKg, reps: values.reps, performedAt: values.performedAt }
      }),
  )
  // Comme sessionApi.saveSet : la séance de cette date et de ce jour de programme, créée à la première
  // série ; performed_at posé à l’insertion, gardé par une réécriture.
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    const key = sessionKey(input.day, input.programDayId)
    if (!state.sessions.has(key)) {
      state.sessions.set(key, { day: input.day, programDayId: input.programDayId, status: 'partial', createdAt: state.now })
    }
    const slot = setKey(input.day, input.programDayId, input.exerciseId, input.setNumber)
    state.sets.set(slot, { loadKg: input.loadKg, reps: input.reps, performedAt: state.sets.get(slot)?.performedAt ?? state.now })
  })
  api.markSessionDone.mockImplementation(async (input: { day: string; programDayId: string }) => {
    const session = state.sessions.get(sessionKey(input.day, input.programDayId))
    if (session) session.status = 'done'
  })
  api.markSessionPartial.mockResolvedValue(undefined)
  api.deleteSet.mockResolvedValue(undefined)

  // La semaine d’avant : lundi « Bas du corps A », mardi « Bas du corps B », presse à 40 kg, tout passé.
  pastSession('2026-11-09', 'd1', '2026-11-09T17:30:00+00:00', [
    { exerciseId: 'presse', count: 4, loadKg: 40, reps: 10 },
    { exerciseId: 'curl', count: 3, loadKg: 25, reps: 12 },
  ])
  pastSession('2026-11-10', 'd2', '2026-11-10T17:30:00+00:00', [
    { exerciseId: 'presse', count: 4, loadKg: 40, reps: 10 },
    { exerciseId: 'mollets', count: 3, loadKg: 30, reps: 15 },
  ])
})

type Journal = { result: { current: ReturnType<typeof useSessionLog> } }

const presseOf = (journal: Journal) => journal.result.current.day?.exercises.find((exercise) => exercise.exerciseId === 'presse')

/** Retour sur Aujourd’hui : la page relit le journal partagé (useRefreshOnReturn, puis retry et reload). */
async function backToToday(journal: Journal) {
  const before = api.fetchLoadHistory.mock.calls.length
  act(() => journal.result.current.reload())
  await waitFor(() => expect(api.fetchLoadHistory.mock.calls.length).toBeGreaterThan(before))
  await act(async () => {})
}

/** Une série validée à l’heure `at` (heure de la base). */
async function logAt(journal: Journal, at: string, exerciseId: string, loadKg: number, reps: number) {
  state.now = at
  await act(() => journal.result.current.logSet({ exerciseId, loadKg, reps }))
}

/**
 * Lundi 18 h : deux séries de presse à 40 kg. À 18 h 30, pendant le repos, le Bilan : la proposition
 * « presse à 47,5 kg » y est acceptée. De retour sur Aujourd’hui, le journal se relit, puis la séance
 * reprend : deux séries de presse à la charge proposée par l’écran, et le leg curl. Mardi, la séance
 * suivante. Rend la charge de presse proposée lundi après l’acceptation, puis celle de mardi.
 */
async function acceptedDuringSessionThenNextDay(): Promise<{ monday: number | null | undefined; tuesday: number | null | undefined }> {
  const journal = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: mondayEvening } })
  await waitFor(() => expect(journal.result.current.loading).toBe(false))
  expect(journal.result.current.day?.name).toBe('Bas du corps A')
  await logAt(journal, '2026-11-16T17:05:00+00:00', 'presse', 40, 10)
  await logAt(journal, '2026-11-16T17:10:00+00:00', 'presse', 40, 10)

  state.activeVersion = 'v2'
  state.now = '2026-11-16T17:35:00+00:00'
  journal.rerender({ date: mondayLater })
  await backToToday(journal)
  const monday = presseOf(journal)?.suggestedLoad
  const load = monday ?? 40
  await logAt(journal, '2026-11-16T17:40:00+00:00', 'presse', load, 10)
  await logAt(journal, '2026-11-16T17:45:00+00:00', 'presse', load, 10)
  for (const minute of [50, 53, 56]) await logAt(journal, `2026-11-16T17:${minute}:00+00:00`, 'curl', 25, 12)
  journal.unmount()

  state.now = '2026-11-17T17:00:00+00:00'
  const tuesday = renderHook(() => useSessionLog(tuesdayEvening))
  await waitFor(() => expect(tuesday.result.current.loading).toBe(false))
  expect(tuesday.result.current.day?.name).toBe('Bas du corps B')
  return { monday, tuesday: presseOf(tuesday)?.suggestedLoad }
}

test('acceptée pendant la séance, une proposition « charge » vaut pour la séance suivante : mardi, la presse est proposée à 47,5 kg', async () => {
  const { tuesday } = await acceptedDuringSessionThenNextDay()

  expect(tuesday).toBe(47.5)
})

test('acceptée pendant la séance, une proposition « charge » est proposée au moins une fois : le reste de lundi, ou mardi', async () => {
  const { monday, tuesday } = await acceptedDuringSessionThenNextDay()

  expect([monday, tuesday]).toContain(47.5)
})

test('témoin : acceptée le soir après la séance, une proposition « charge » vaut pour la séance suivante', async () => {
  const journal = renderHook(() => useSessionLog(mondayEvening))
  await waitFor(() => expect(journal.result.current.loading).toBe(false))
  for (const minute of [5, 8, 11, 14]) await logAt(journal, `2026-11-16T17:${String(minute).padStart(2, '0')}:00+00:00`, 'presse', 42.5, 10)
  for (const minute of [17, 20, 23]) await logAt(journal, `2026-11-16T17:${minute}:00+00:00`, 'curl', 25, 12)
  journal.unmount()
  state.programDays = state.programDays.map((day) => (day.version === 'v2' ? { ...day, createdAt: '2026-11-16T20:00:00+00:00' } : day))
  state.activeVersion = 'v2'

  state.now = '2026-11-17T17:00:00+00:00'
  const tuesday = renderHook(() => useSessionLog(tuesdayEvening))
  await waitFor(() => expect(tuesday.result.current.loading).toBe(false))

  expect(presseOf(tuesday)?.suggestedLoad).toBe(47.5)
})

test('témoin : acceptée le matin avant la séance, la charge proposée vaut pour la séance du soir, puis la progression reprend', async () => {
  state.programDays = state.programDays.map((day) => (day.version === 'v2' ? { ...day, createdAt: '2026-11-16T07:00:00+00:00' } : day))
  state.activeVersion = 'v2'
  const journal = renderHook(() => useSessionLog(mondayEvening))
  await waitFor(() => expect(journal.result.current.loading).toBe(false))
  expect(presseOf(journal)?.suggestedLoad).toBe(47.5)
  for (const minute of [5, 8, 11, 14]) await logAt(journal, `2026-11-16T17:${String(minute).padStart(2, '0')}:00+00:00`, 'presse', 47.5, 10)
  for (const minute of [17, 20, 23]) await logAt(journal, `2026-11-16T17:${minute}:00+00:00`, 'curl', 25, 12)
  journal.unmount()

  state.now = '2026-11-17T17:00:00+00:00'
  const tuesday = renderHook(() => useSessionLog(tuesdayEvening))
  await waitFor(() => expect(tuesday.result.current.loading).toBe(false))

  expect(presseOf(tuesday)?.suggestedLoad).toBe(50)
})
