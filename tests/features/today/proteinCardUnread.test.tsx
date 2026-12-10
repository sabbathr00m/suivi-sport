import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Une journée de repas pas encore lue (après minuit sans réseau, ou au lancement hors réseau) n'a ni
// total ni cible connus : la carte Protéines d'Aujourd'hui ne dit plus « Cible atteinte. » d'une
// cible à 0 g, son anneau dit que la journée n'est pas encore lue et montre « — » sans « sur … »,
// comme la tuile neutre de Parcourir (relecture finale du 05/12, MEALS-4). La vraie coquille, la
// vraie page Aujourd'hui et les journées partagées ; seule la base est simulée, comme dans
// tests/features/nutrition/dayChange.test.tsx.

type Meal = { label: string; grams: number }
type Row = { entries: Meal[]; deviationDeclared: boolean; proteinG: number; targetMet: boolean }

const db = vi.hoisted(() => ({
  rows: new Map<string, Row>(),
  quickMeals: [] as Meal[],
  offline: false,
}))

const api = vi.hoisted(() => {
  const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
  const fail = () => {
    if (db.offline) throw new TypeError('Load failed')
  }
  return {
    fetchProfile: vi.fn(async () => {
      fail()
      return { proteinTargetG: 120, quickMeals: clone(db.quickMeals) }
    }),
    fetchDay: vi.fn(async (day: string) => {
      fail()
      const row = db.rows.get(day)
      return row ? { entries: clone(row.entries), deviationDeclared: row.deviationDeclared } : null
    }),
    fetchNutritionRange: vi.fn(async (from: string, to: string) => {
      fail()
      return [...db.rows]
        .filter(([day]) => day >= from && day <= to)
        .map(([day, row]) => ({ day, proteinG: row.proteinG, targetMet: row.targetMet }))
    }),
    fetchFirstNutritionDay: vi.fn(async () => null),
    saveDay: vi.fn(async (input: Row & { day: string }) => {
      fail()
      db.rows.set(input.day, {
        entries: clone(input.entries),
        deviationDeclared: input.deviationDeclared,
        proteinG: input.proteinG,
        targetMet: input.targetMet,
      })
    }),
    declareDeviation: vi.fn(async () => fail()),
    saveQuickMeals: vi.fn(async (meals: Meal[]) => {
      fail()
      db.quickMeals = clone(meals)
    }),
  }
})

const stable = vi.hoisted(() => {
  const noop = () => {}
  return {
    sessionLog: {
      loading: false,
      error: false,
      reload: noop,
      day: null,
      sets: [],
      logSet: noop,
      retryFailed: async () => {},
      updateSet: noop,
      deleteLastSet: noop,
      deleteError: null,
      ended: false,
      endSession: noop,
      lastSetAt: null,
      queuedElsewhere: 0,
      earlierSent: 0,
    },
    health: { loading: false, error: false, data: null, reload: noop },
    measurements: {
      loading: false,
      error: null,
      measurements: [],
      weighIns: [],
      lastWeighIn: null,
      trendKgPerWeek: null,
      waist: { lastCm: null, deltaCm4Weeks: null },
      save: async () => true,
      reload: noop,
    },
    program: { loading: false, error: false, days: [], sessions: [], reload: noop },
    review: { loading: false, error: false, established: false, pendingProposals: 0, reload: noop },
  }
})

vi.mock('../../../src/lib/supabase', () => ({
  supabase: { auth: { signOut: vi.fn(), getSession: vi.fn(async () => ({ data: { session: null } })) } },
}))
vi.mock('../../../src/features/nutrition/nutritionApi', () => api)
vi.mock('../../../src/features/nutrition/mealPhotoApi', () => ({ estimateMeal: vi.fn() }))
vi.mock('../../../src/lib/photo/shrinkPhoto', () => ({ shrinkPhoto: vi.fn() }))
vi.mock('../../../src/features/auth/useSession', () => ({
  useSession: () => ({ session: { user: { id: 'u1', email: 'moi@example.com' } }, loading: false }),
}))
vi.mock('../../../src/features/session/useSessionLog', () => ({ useSessionLog: () => stable.sessionLog }))
vi.mock('../../../src/features/health/useHealth', () => ({ useHealth: () => stable.health }))
vi.mock('../../../src/features/measurements/useMeasurements', () => ({ useMeasurements: () => stable.measurements }))
vi.mock('../../../src/features/session/useProgram', () => ({ useProgram: () => stable.program }))
vi.mock('../../../src/features/review/useReviewStatus', () => ({ useReviewStatus: () => stable.review }))
vi.mock('../../../src/features/review/ReviewPage', () => ({ ReviewPage: () => <p>Écran Bilan</p> }))
vi.mock('../../../src/features/session/SessionMode', () => ({ SessionMode: () => <p>Mode séance</p> }))
vi.mock('../../../src/features/chat/chatApi', () => ({
  ask: vi.fn(async () => ({ reply: 'ok', action: null, replacement: null })),
  saveMessages: vi.fn(async () => {}),
  fetchExerciseContext: vi.fn(async () => null),
}))

import App from '../../../src/App'

const THU = '2026-12-03'
const OMELETTE = { label: 'Omelette', grams: 25 }
const SKYR = { label: 'Skyr', grams: 20 }
const BANNER = 'Une partie des données n’a pas pu être lue.'
const READ_DAY_SENTENCE = 'Encore 95 g pour la cible. Le point marque le plancher de 100 g.'

beforeEach(() => {
  window.history.replaceState(null, '', '#')
  db.rows = new Map([[THU, { entries: [OMELETTE], deviationDeclared: false, proteinG: 25, targetMet: false }]])
  db.quickMeals = [SKYR]
  db.offline = false
  Object.values(api).forEach((fn) => fn.mockClear())
  vi.useFakeTimers({ toFake: ['Date'] })
})

afterEach(() => {
  vi.useRealTimers()
})

/** L'app s'ouvre à cette heure-là (UTC ; Paris a une heure de plus). */
function openAt(iso: string) {
  vi.setSystemTime(new Date(iso))
  const user = userEvent.setup()
  render(<App />)
  return user
}

/** L'iPhone est déverrouillé : l'app posée sur l'écran d'accueil reprend, sans rechargement. */
function resumeAt(iso: string) {
  vi.setSystemTime(new Date(iso))
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

/** La carte Protéines d'une journée pas encore lue : rien d'atteint, ni total, ni cible, ni plancher. */
function expectUnreadCard() {
  const card = screen.getByRole('region', { name: 'Protéines' })
  expect(within(card).queryByText(/Cible atteinte/)).not.toBeInTheDocument()
  const ring = within(card).getByRole('img', { name: 'Protéines du jour pas encore lues' })
  expect(within(ring).getByText('—')).toBeInTheDocument()
  expect(within(ring).queryByText(/sur/)).not.toBeInTheDocument()
  expect(within(card).getByText('Protéines du jour pas encore lues.')).toBeInTheDocument()
  expect(within(card).queryByText(/Le point marque le plancher/)).not.toBeInTheDocument()
}

test('après minuit, sans réseau, la carte Protéines ne dit pas « Cible atteinte. » d’un vendredi pas encore lu', async () => {
  openAt('2026-12-03T22:50:00Z') // jeudi 23 h 50 : 25 g sur 120 g
  const thursday = await screen.findByRole('img', { name: '25 g sur 120 g, plancher 100 g' })
  expect(within(thursday).getByText('sur 120')).toBeInTheDocument()
  expect(screen.getByText(READ_DAY_SENTENCE)).toBeInTheDocument()

  // Vendredi 7 h, déverrouillé dans le métro, sans réseau : le vendredi ne peut pas être lu.
  db.offline = true
  resumeAt('2026-12-04T06:00:00Z')
  await screen.findByText(BANNER)

  expectUnreadCard()
})

test('au lancement hors réseau, la carte Protéines attend la journée, puis montre le total et la cible après « Réessayer »', async () => {
  db.offline = true
  const user = openAt('2026-12-03T11:30:00Z') // jeudi 12 h 30
  await screen.findByText(BANNER)

  expectUnreadCard()

  db.offline = false
  await user.click(screen.getByRole('button', { name: 'Réessayer' }))
  const ring = await screen.findByRole('img', { name: '25 g sur 120 g, plancher 100 g' })
  expect(within(ring).getByText('25 g')).toBeInTheDocument()
  expect(within(ring).getByText('sur 120')).toBeInTheDocument()
  expect(screen.getByText(READ_DAY_SENTENCE)).toBeInTheDocument()
})
