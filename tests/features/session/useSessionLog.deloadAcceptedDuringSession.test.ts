import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Une baisse de charge proposée par le Bilan, acceptée pendant une séance commencée (au plus 20 %
// d’écart avec la dernière charge, comme le permet le serveur, api/_lib/guards.ts).
// La presse stagne à 40 kg (8 répétitions sur 10) ; le Bilan propose « Passer à 35 kg ». La
// proposition, acceptée pendant la séance de lundi, crée une version 2 dont la presse part à 35 kg
// (target_load_kg). La séance commencée garde son jour de programme (d1, version 1) : la proposition
// vaut pour la séance suivante, mardi, qui doit partir à 35 kg.
//
// Lectures par le vrai sessionApi (fetchNextProgramDay, fetchProgramDayById, fetchLoadHistory et le vrai
// summarizeHistory), branché par le vrai client Supabase sur une base simulée qui applique les filtres
// de ces lectures. performed_at est posé par la base à l’écriture.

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
    now: '2026-11-16T17:00:00+00:00',
    programDays: [
      { id: 'd1', version: 'v1', weekday: 1, name: 'Bas du corps A', createdAt: v1Created, exercises: dayA, presseLoad: null },
      { id: 'd2', version: 'v1', weekday: 2, name: 'Bas du corps B', createdAt: v1Created, exercises: dayB, presseLoad: null },
      { id: 'd1-v2', version: 'v2', weekday: 1, name: 'Bas du corps A', createdAt: v2Created, exercises: dayA, presseLoad: 35 },
      { id: 'd2-v2', version: 'v2', weekday: 2, name: 'Bas du corps B', createdAt: v2Created, exercises: dayB, presseLoad: 35 },
    ] as { id: string; version: string; weekday: number; name: string; createdAt: string; exercises: Exercise[]; presseLoad: number | null }[],
    sessions: new Map<string, { day: string; programDayId: string; status: 'partial' | 'done' }>(),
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

  /** session_sets avec leur séance embarquée, son jour de programme et la version de celui-ci. */
  const setRows = (): Row[] =>
    [...state.sets.entries()].map(([key, values]) => {
      const [day, programDayId, slot] = key.split('|')
      const [exerciseId] = slot.split('#')
      const programDay = state.programDays.find((candidate) => candidate.id === programDayId)
      return {
        exercise_id: exerciseId,
        load_kg: values.loadKg,
        reps: values.reps,
        performed_at: values.performedAt,
        sessions: {
          session_date: day,
          program_days: programDay ? { program_versions: { created_at: programDay.createdAt } } : null,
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

import { startingLoad } from '../../../src/features/session/exerciseText'
import { useSessionLog } from '../../../src/features/session/useSessionLog'

type RealApi = typeof import('../../../src/features/session/sessionApi')

const mondayEvening = new Date('2026-11-16T17:00:00Z')
const mondayLater = new Date('2026-11-16T17:35:00Z')
const tuesdayEvening = new Date('2026-11-17T17:00:00Z')

const { state } = db
const sessionKey = (day: string, programDayId: string) => `${day}|${programDayId}`
const setKey = (day: string, programDayId: string, exerciseId: string, setNumber: number) =>
  `${sessionKey(day, programDayId)}|${exerciseId}#${setNumber}`

function pastSession(day: string, programDayId: string, at: string, sets: { exerciseId: string; count: number; loadKg: number; reps: number }[]) {
  state.sessions.set(sessionKey(day, programDayId), { day, programDayId, status: 'partial' })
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
    if (!state.sessions.has(key)) state.sessions.set(key, { day: input.day, programDayId: input.programDayId, status: 'partial' })
    const slot = setKey(input.day, input.programDayId, input.exerciseId, input.setNumber)
    state.sets.set(slot, { loadKg: input.loadKg, reps: input.reps, performedAt: state.sets.get(slot)?.performedAt ?? state.now })
  })
  api.markSessionDone.mockResolvedValue(undefined)
  api.markSessionPartial.mockResolvedValue(undefined)
  api.deleteSet.mockResolvedValue(undefined)

  // La semaine d’avant : la presse reste à 40 kg sans passer (8 répétitions sur 10).
  pastSession('2026-11-09', 'd1', '2026-11-09T17:30:00+00:00', [
    { exerciseId: 'presse', count: 4, loadKg: 40, reps: 8 },
    { exerciseId: 'curl', count: 3, loadKg: 25, reps: 12 },
  ])
  pastSession('2026-11-10', 'd2', '2026-11-10T17:30:00+00:00', [
    { exerciseId: 'presse', count: 4, loadKg: 40, reps: 8 },
    { exerciseId: 'mollets', count: 3, loadKg: 30, reps: 15 },
  ])
})

type Journal = { result: { current: ReturnType<typeof useSessionLog> } }

const presseOf = (journal: Journal) => journal.result.current.day?.exercises.find((exercise) => exercise.exerciseId === 'presse')

async function logAt(journal: Journal, at: string, exerciseId: string, loadKg: number, reps: number) {
  state.now = at
  await act(() => journal.result.current.logSet({ exerciseId, loadKg, reps }))
}

/** Le Bilan, pendant le repos de 18 h 30 : la baisse est acceptée, puis le retour sur Aujourd’hui relit le journal. */
async function acceptDeload(journal: Journal & { rerender(props: { date: Date }): void }) {
  state.activeVersion = 'v2'
  state.now = '2026-11-16T17:35:00+00:00'
  journal.rerender({ date: mondayLater })
  const before = api.fetchLoadHistory.mock.calls.length
  act(() => journal.result.current.reload())
  await waitFor(() => expect(api.fetchLoadHistory.mock.calls.length).toBeGreaterThan(before))
  await act(async () => {})
}

/** Mardi 18 h, la séance suivante : la charge de départ de la presse. */
async function tuesdayPresse() {
  state.now = '2026-11-17T17:00:00+00:00'
  const tuesday = renderHook(() => useSessionLog(tuesdayEvening))
  await waitFor(() => expect(tuesday.result.current.loading).toBe(false))
  expect(tuesday.result.current.day?.name).toBe('Bas du corps B')
  const presse = presseOf(tuesday)
  return presse ? startingLoad(presse) : undefined
}

test('une baisse de charge acceptée entre deux séries de presse vaut pour la séance suivante : mardi, la presse part à 35 kg', async () => {
  const journal = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: mondayEvening } })
  await waitFor(() => expect(journal.result.current.loading).toBe(false))
  await logAt(journal, '2026-11-16T17:05:00+00:00', 'presse', 40, 8)
  await acceptDeload(journal)
  // La séance de lundi garde la version 1 : l’écran propose encore 40 kg, et la séance continue.
  const load = startingLoad(presseOf(journal)!) ?? 40
  for (const minute of [40, 43, 46]) await logAt(journal, `2026-11-16T17:${minute}:00+00:00`, 'presse', load, 8)
  for (const minute of [50, 53, 56]) await logAt(journal, `2026-11-16T17:${minute}:00+00:00`, 'curl', 25, 12)
  journal.unmount()

  expect(await tuesdayPresse()).toBe(35)
})

test('une baisse de charge acceptée avant la presse, après le premier exercice, vaut pour la séance suivante : mardi, la presse part à 35 kg', async () => {
  const journal = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: mondayEvening } })
  await waitFor(() => expect(journal.result.current.loading).toBe(false))
  await logAt(journal, '2026-11-16T17:05:00+00:00', 'curl', 25, 12)
  await acceptDeload(journal)
  for (const minute of [40, 43]) await logAt(journal, `2026-11-16T17:${minute}:00+00:00`, 'curl', 25, 12)
  const load = startingLoad(presseOf(journal)!) ?? 40
  for (const minute of [46, 49, 52, 55]) await logAt(journal, `2026-11-16T17:${minute}:00+00:00`, 'presse', load, 8)
  journal.unmount()

  expect(await tuesdayPresse()).toBe(35)
})
