import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'

// La vraie coquille, le vrai Aujourd’hui (useTodayModel) et le vrai mode séance sur le journal partagé.
// Lundi soir, la séance est commencée sous d1 (presse 4 sur 4, leg curl 2 sur 3). Pendant le repos,
// l’onglet Bilan : une proposition y est acceptée, accept_proposal copie les jours sous de nouveaux
// identifiants (d1 devient d1-v2). Le retour sur Aujourd’hui relit le journal partagé
// (useRefreshOnReturn) : la séance commencée doit rester sur d1, sans relance de l’app.
//
// Le jour de programme se lit par le vrai sessionApi (fetchNextProgramDay, fetchProgramDays,
// fetchSessions), branché par le vrai client Supabase sur une base simulée qui applique les filtres de
// ces lectures. Les écritures suivent sessionApi : une séance par date et jour de programme.

const db = vi.hoisted(() => {
  type Row = Record<string, unknown>
  const lowerBody = [
    { exerciseId: 'presse', name: 'Presse à cuisses', position: 1, targetSets: 4, targetReps: 10 },
    { exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12 },
  ]
  const upperBody = [{ exerciseId: 'developpe', name: 'Développé couché', position: 1, targetSets: 4, targetReps: 8 }]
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
    sessions: new Map<string, { day: string; programDayId: string; status: 'partial' | 'done' }>(),
    sets: new Map<string, { loadKg: number | null; reps: number }>(),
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
        target_load_kg: null,
        exercises: { id: exercise.exerciseId, name: exercise.name, unit: 'reps', tracks_load: true, equipment: 'Machine' },
      })),
    }))
  const sessionRows = (): Row[] =>
    [...state.sessions.values()].map((session) => ({
      session_date: session.day,
      program_day_id: session.programDayId,
      status: session.status,
      program_days: { weekday: state.programDays.find((day) => day.id === session.programDayId)?.weekday ?? null },
    }))
  const valueAt = (row: Row, path: string): unknown =>
    path.split('.').reduce<unknown>((value, key) => (value as Row | null | undefined)?.[key], row)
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
  fetchProgramDays: vi.fn(),
  fetchSessions: vi.fn(),
  fetchTrainingHistory: vi.fn(),
}))
const health = vi.hoisted(() => ({ fetchHealth: vi.fn(), clearHealthCache: vi.fn(), HEALTH_VIEW_DAYS: 183 }))
const nutri = vi.hoisted(() => ({
  fetchProfile: vi.fn(),
  fetchDay: vi.fn(),
  fetchNutritionRange: vi.fn(),
  fetchFirstNutritionDay: vi.fn(),
  saveDay: vi.fn(),
  saveQuickMeals: vi.fn(),
  declareDeviation: vi.fn(),
}))
const measures = vi.hoisted(() => ({
  fetchMeasurements: vi.fn(),
  fetchWeighIns: vi.fn(),
  saveWeighIn: vi.fn(),
  saveTapeMeasurement: vi.fn(),
}))
const review = vi.hoisted(() => ({ fetchProposals: vi.fn(), fetchReview: vi.fn() }))

vi.mock('../../../src/features/session/sessionApi', () => api)
vi.mock('../../../src/features/health/healthApi', () => health)
vi.mock('../../../src/features/nutrition/nutritionApi', () => nutri)
vi.mock('../../../src/features/measurements/measurementsApi', () => measures)
vi.mock('../../../src/features/review/reviewApi', () => review)
vi.mock('../../../src/features/auth/useSession', () => ({
  useSession: () => ({ session: { user: { id: 'u1', email: 'moi@example.com' } } as unknown as Session, loading: false }),
}))
vi.mock('../../../src/lib/supabase', async () => {
  const { createClient } = await import('@supabase/supabase-js')
  return {
    supabase: createClient('http://supabase.test', 'cle-publique', {
      global: { fetch: db.fetch },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  }
})
// La page d'Aujourd'hui et son modèle restent les vrais ; sa vue est réduite à son bouton.
vi.mock('../../../src/features/today/TodayView', () => ({
  TodayView: ({ actions }: { actions: { startSession(): void } }) => (
    <button type="button" onClick={actions.startSession}>
      Commencer la séance
    </button>
  ),
}))
vi.mock('../../../src/features/review/ReviewPage', () => ({ ReviewPage: () => null }))
vi.mock('../../../src/features/chat/ChatPanel', () => ({ ChatPanel: () => null }))

import App from '../../../src/App'

type RealApi = typeof import('../../../src/features/session/sessionApi')
type Slot = { day: string; programDayId: string; exerciseId: string; setNumber: number }

const FRIDAY = '2026-11-13'
const MONDAY = '2026-11-16'
const { state } = db
const sessionKey = (day: string, programDayId: string) => `${day}|${programDayId}`
const setKey = (day: string, programDayId: string, exerciseId: string, setNumber: number) =>
  `${sessionKey(day, programDayId)}|${exerciseId}#${setNumber}`

function rowsOf(day: string) {
  return [...state.sets.entries()]
    .filter(([key]) => key.startsWith(`${day}|`))
    .map(([key, values]) => {
      const [, , slot] = key.split('|')
      const [exerciseId, setNumber] = slot.split('#')
      return { exerciseId, setNumber: Number(setNumber), ...values }
    })
}

const numbers = (day: string, exerciseId: string) =>
  rowsOf(day)
    .filter((row) => row.exerciseId === exerciseId)
    .map((row) => row.setNumber)
    .sort((a, b) => a - b)

const sessionsOf = (day: string) =>
  [...state.sessions.values()]
    .filter((session) => session.day === day)
    .map((session) => `${session.programDayId} ${session.status}`)

/** Une séance en base et ses `count` premières séries d’un exercice. */
function put(session: { day: string; programDayId: string; status: 'partial' | 'done' }, exerciseId: string, count: number) {
  state.sessions.set(sessionKey(session.day, session.programDayId), { ...session })
  for (let setNumber = 1; setNumber <= count; setNumber++) {
    state.sets.set(setKey(session.day, session.programDayId, exerciseId, setNumber), { loadKg: 40, reps: 10 })
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  // Lundi 16 novembre 2026, 19 h à Paris.
  vi.setSystemTime(new Date('2026-11-16T18:00:00Z'))
  localStorage.clear()
  window.history.replaceState(null, '', '#')
  ;[api, nutri, measures, review].forEach((group) => Object.values(group).forEach((fn) => fn.mockReset()))
  health.fetchHealth.mockReset()
  state.activeVersion = 'v1'
  state.sessions.clear()
  state.sets.clear()
  put({ day: FRIDAY, programDayId: 'd2', status: 'done' }, 'developpe', 4)
  put({ day: MONDAY, programDayId: 'd1', status: 'partial' }, 'presse', 4)
  put({ day: MONDAY, programDayId: 'd1', status: 'partial' }, 'curl', 2)

  const real = await vi.importActual<RealApi>('../../../src/features/session/sessionApi')
  api.fetchNextProgramDay.mockImplementation((day: string) => real.fetchNextProgramDay(day))
  api.fetchProgramDayById.mockImplementation((id: string) => real.fetchProgramDayById(id))
  api.fetchProgramDay.mockImplementation((weekday: number) => real.fetchProgramDay(weekday))
  api.fetchProgramDays.mockImplementation(() => real.fetchProgramDays())
  api.fetchSessions.mockImplementation(() => real.fetchSessions())
  api.fetchSetsOfDay.mockImplementation(async (day: string) => rowsOf(day))
  api.fetchLoadHistory.mockResolvedValue({})
  api.saveSet.mockImplementation(async (input: Slot & { loadKg: number | null; reps: number }) => {
    const key = sessionKey(input.day, input.programDayId)
    if (!state.sessions.has(key)) {
      state.sessions.set(key, { day: input.day, programDayId: input.programDayId, status: 'partial' })
    }
    state.sets.set(setKey(input.day, input.programDayId, input.exerciseId, input.setNumber), {
      loadKg: input.loadKg,
      reps: input.reps,
    })
  })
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
  api.fetchTrainingHistory.mockResolvedValue({ sets: [], names: {}, equipment: {} })
  health.fetchHealth.mockResolvedValue({ daily: [], nights: [], lastSyncAt: null, stepsReceivedAt: {} })
  nutri.fetchProfile.mockResolvedValue({ proteinTargetG: 120, quickMeals: [] })
  nutri.fetchDay.mockResolvedValue(null)
  nutri.fetchNutritionRange.mockResolvedValue([])
  nutri.fetchFirstNutritionDay.mockResolvedValue(null)
  measures.fetchMeasurements.mockResolvedValue([])
  measures.fetchWeighIns.mockResolvedValue([])
  review.fetchProposals.mockResolvedValue({ pending: [], history: [] })
  review.fetchReview.mockResolvedValue(null)
  return () => vi.useRealTimers()
})

/** Le Bilan, une proposition acceptée, puis le retour sur Aujourd’hui, qui relit le journal partagé. */
async function acceptInBilanThenBackToToday(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() => expect(api.fetchLoadHistory).toHaveBeenCalled())
  const loads = api.fetchLoadHistory.mock.calls.length
  await user.click(screen.getByRole('button', { name: 'Bilan' }))
  state.activeVersion = 'v2'
  await user.click(screen.getByRole('button', { name: 'Aujourd’hui' }))
  await waitFor(() => expect(api.fetchLoadHistory.mock.calls.length).toBeGreaterThan(loads))
  await act(async () => {})
  await user.click(screen.getByRole('button', { name: 'Commencer la séance' }))
}

test('séance commencée, proposition acceptée dans le Bilan, retour sur Aujourd’hui : la dernière série de leg curl rejoint la séance de lundi, sans en créer une seconde', async () => {
  const user = userEvent.setup()
  render(<App />)
  await acceptInBilanThenBackToToday(user)

  await user.click(await screen.findByRole('button', { name: 'Valider la série 3' }))
  await waitFor(() => expect(api.saveSet).toHaveBeenCalled())
  await act(async () => {})

  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 3])
  expect(sessionsOf(MONDAY)).toEqual(['d1 done'])
})

test('séance commencée, proposition acceptée dans le Bilan, retour sur Aujourd’hui : « Supprimer la série » sur la 4e série de presse la supprime de la base', async () => {
  const user = userEvent.setup()
  render(<App />)
  await acceptInBilanThenBackToToday(user)

  await user.click(await screen.findByRole('button', { name: 'Presse à cuisses, fait, 4 séries' }))
  await user.click(screen.getByRole('button', { name: 'Série 4, faite' }))
  await user.click(screen.getByRole('button', { name: 'Supprimer la série' }))
  await waitFor(() => expect(api.deleteSet).toHaveBeenCalled())
  await act(async () => {})

  expect(screen.queryByRole('alert')).toBeNull()
  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3])
})
