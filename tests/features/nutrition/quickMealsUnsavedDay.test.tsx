import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Enregistrer la liste des repas récurrents ne réécrit pas la journée : un repas pas encore en base
// reste signalé tant que la liste est en route (relecture finale du 05/12, MEALS-2). Dès que la liste
// passe, le réseau marche : la journée pas enregistrée repart aussitôt, celle du jour comme celle de
// la veille, et le message ne s'en va que si elle arrive en base. La vraie coquille, la vraie page
// Aujourd'hui, les vraies feuilles photo et repas récurrents, et les journées partagées ; seules la
// base et l'estimation de la photo sont simulées, comme dans dayChange.test.tsx.

type Meal = { label: string; grams: number }
type Row = { entries: Meal[]; deviationDeclared: boolean; proteinG: number; targetMet: boolean }

const db = vi.hoisted(() => ({
  rows: new Map<string, Row>(),
  quickMeals: [] as Meal[],
  offline: false,
  // La prochaine liste arrive en base, mais sa réponse se fait attendre : `releaseList` la fait arriver.
  holdNextList: false,
  releaseList: null as null | (() => void),
  // La prochaine écriture se perd un peu plus tard (connexion périmée juste après la reprise sur iOS).
  loseNextSlowly: false,
}))

const api = vi.hoisted(() => {
  const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
  const fail = () => {
    if (db.offline) throw new TypeError('Load failed')
  }
  const loseIfAsked = async () => {
    if (!db.loseNextSlowly) return
    db.loseNextSlowly = false
    await new Promise((resolve) => setTimeout(resolve, 30))
    throw new TypeError('The network connection was lost.')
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
      await loseIfAsked()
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
      if (db.holdNextList) {
        db.holdNextList = false
        fail()
        db.quickMeals = clone(meals)
        await new Promise<void>((resolve) => (db.releaseList = resolve))
        return
      }
      await loseIfAsked()
      fail()
      db.quickMeals = clone(meals)
    }),
  }
})

const photo = vi.hoisted(() => ({ estimateMeal: vi.fn(), shrinkPhoto: vi.fn() }))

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
vi.mock('../../../src/features/nutrition/mealPhotoApi', () => ({ estimateMeal: photo.estimateMeal }))
vi.mock('../../../src/lib/photo/shrinkPhoto', () => ({ shrinkPhoto: photo.shrinkPhoto }))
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
const FRI = '2026-12-04'
// Tels qu'en base ; le repas ajouté dans l'app y porte en plus l'heure de Paris de l'horloge
// simulée, un repas récurrent n'en a jamais (heure des repas, 11/12/2026).
const SKYR = { label: 'Skyr', grams: 20 }
const POULET = { label: 'Poulet riz', grams: 40 }
const UNSAVED = /Le dernier changement n’a pas été enregistré/

beforeEach(() => {
  window.history.replaceState(null, '', '#')
  // Premiers jours : rien en base, pas encore de repas récurrent.
  db.rows = new Map()
  db.quickMeals = []
  db.offline = false
  db.holdNextList = false
  db.releaseList = null
  db.loseNextSlowly = false
  Object.values(api).forEach((fn) => fn.mockClear())
  photo.shrinkPhoto.mockReset()
  photo.shrinkPhoto.mockResolvedValue({ image: 'PHOTO-REDUITE', mediaType: 'image/jpeg' })
  photo.estimateMeal.mockReset()
  photo.estimateMeal.mockResolvedValue({
    estimate: { dish: 'Poulet riz', items: [], lowG: 40, highG: 50, suggestedG: 40, unseen: '' },
  })
  vi.useFakeTimers({ toFake: ['Date'] })
})

afterEach(() => {
  vi.useRealTimers()
})

type User = ReturnType<typeof userEvent.setup>

/** L'app s'ouvre à cette heure-là (UTC ; Paris a une heure de plus), une fois la journée lue. */
async function openAt(iso: string): Promise<User> {
  vi.setSystemTime(new Date(iso))
  const user = userEvent.setup()
  render(<App />)
  const create = await screen.findByRole('button', { name: 'Créer mes repas récurrents' })
  await waitFor(() => expect(create).toBeEnabled())
  return user
}

/** L'iPhone est déverrouillé : l'app posée sur l'écran d'accueil reprend, sans rechargement. */
function resumeAt(iso: string) {
  vi.setSystemTime(new Date(iso))
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

/** Les réponses en route arrivent. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80))
  })

/** Repas en photo : l'estimation revient, puis le réseau tombe au moment de toucher « Ajouter 40 g ». */
async function photoMealOffline(user: User) {
  await user.click(screen.getByRole('button', { name: 'Photo d’un repas' }))
  await user.upload(screen.getByLabelText('Photo du repas'), new File(['x'], 'repas.jpg', { type: 'image/jpeg' }))
  await user.click(screen.getByRole('button', { name: 'Estimer' }))
  const add = await screen.findByRole('button', { name: 'Ajouter 40 g' })
  db.offline = true
  await user.click(add)
  await screen.findByText(UNSAVED)
  expect(screen.getByRole('img', { name: '40 g sur 120 g, plancher 100 g' })).toBeInTheDocument()
}

/** Depuis la carte, « Créer mes repas récurrents » : un premier repas, « Skyr 20 g », puis la feuille se ferme. */
async function createSkyr(user: User) {
  await user.click(screen.getByRole('button', { name: 'Créer mes repas récurrents' }))
  const sheet = await screen.findByRole('dialog', { name: 'Repas récurrents' })
  await user.type(within(sheet).getByRole('textbox', { name: 'Nom du repas' }), 'Skyr')
  await user.type(within(sheet).getByRole('textbox', { name: 'Protéines (g)' }), '20')
  await user.click(within(sheet).getByRole('button', { name: 'Ajouter ce repas' }))
  await user.click(within(sheet).getByRole('button', { name: 'Fermer' }))
}

test('le déjeuner pas enregistré reste signalé pendant l’envoi du premier repas récurrent, puis repart dès que la liste passe et arrive en base', async () => {
  const user = await openAt('2026-12-04T11:30:00Z') // vendredi 12 h 30
  await photoMealOffline(user)

  // Le réseau revient, sans événement « online » (navigator.onLine n'a pas changé). Encore sur
  // Aujourd'hui, un premier repas récurrent est créé ; la réponse de la liste se fait attendre.
  db.offline = false
  db.holdNextList = true
  await createSkyr(user)
  await waitFor(() => expect(db.releaseList).not.toBeNull())

  // La liste est en route : le déjeuner, toujours pas en base, reste signalé sur la carte.
  expect(db.rows.has(FRI)).toBe(false)
  expect(screen.getByText(UNSAVED)).toBeInTheDocument()

  // La réponse de la liste arrive : le réseau marche, le déjeuner repart aussitôt et arrive en base.
  await act(async () => db.releaseList?.())
  await waitFor(() => expect(db.rows.get(FRI)?.entries).toEqual([{ ...POULET, time: '12:30' }]))
  await settle()
  expect(db.quickMeals).toEqual([SKYR])
  expect(screen.getByRole('img', { name: '40 g sur 120 g, plancher 100 g' })).toBeInTheDocument()
  expect(screen.queryByText(UNSAVED)).not.toBeInTheDocument()
})

test('la liste passe, mais le réseau retombe aussitôt : le déjeuner renvoyé échoue, et la carte le dit encore', async () => {
  const user = await openAt('2026-12-04T11:30:00Z') // vendredi 12 h 30
  await photoMealOffline(user)

  db.offline = false
  db.holdNextList = true
  await createSkyr(user)
  await waitFor(() => expect(db.releaseList).not.toBeNull())

  // Le réseau retombe juste quand la réponse de la liste arrive : le déjeuner, renvoyé aussitôt, échoue.
  db.offline = true
  await act(async () => db.releaseList?.())
  await settle()

  expect(screen.getByText(UNSAVED)).toBeInTheDocument()
  expect(api.saveDay).toHaveBeenCalledTimes(2)
  expect(db.rows.has(FRI)).toBe(false)
  expect(db.quickMeals).toEqual([SKYR])
  expect(screen.getByRole('img', { name: '40 g sur 120 g, plancher 100 g' })).toBeInTheDocument()
})

test('le dîner du jeudi, dont le renvoi de la reprise se perd, repart dès que la première liste de repas récurrents passe depuis le vendredi', async () => {
  const user = await openAt('2026-12-03T22:50:00Z') // jeudi 23 h 50
  await photoMealOffline(user)

  // Vendredi 8 h : le réseau est revenu ; à la reprise, la première requête, le dîner renvoyé par le
  // jeudi, part sur une connexion périmée et se perd. Le vendredi se lit sans erreur.
  db.offline = false
  db.loseNextSlowly = true
  resumeAt('2026-12-04T07:00:00Z')
  await screen.findByRole('img', { name: '0 g sur 120 g, plancher 100 g' })
  await settle()
  expect(db.rows.has(THU)).toBe(false)

  // Sur la carte du vendredi, un premier repas récurrent : la liste passe, le jeudi repart avec elle,
  // sans autre lecture ni retour du réseau.
  const reads = api.fetchDay.mock.calls.length
  await createSkyr(user)
  await waitFor(() => expect(db.quickMeals).toEqual([SKYR]))
  await waitFor(() => expect(db.rows.get(THU)?.entries).toEqual([{ ...POULET, time: '23:50' }]))
  expect(api.fetchDay).toHaveBeenCalledTimes(reads)
  expect(db.rows.has(FRI)).toBe(false)
})
