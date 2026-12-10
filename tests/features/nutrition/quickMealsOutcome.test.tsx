import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// La liste des repas récurrents est commune à toutes les journées : son échec, comme sa réussite, se
// voit sur chaque journée ouverte, donc sur l'écran affiché, même quand c'est la veille qui l'a
// renvoyée à la reprise après minuit (relecture finale du 05/12, MEALS-1 et MEALS-3). Une journée
// ouverte après l'échec de la liste le montre aussi. La vraie coquille, les vraies pages Aujourd'hui
// et Protéines, la vraie feuille des repas récurrents et les journées partagées ; seule la base est
// simulée, comme dans dayChange.test.tsx : une ligne par jour, un réseau qu'on coupe, et une
// première requête de la reprise qui se perd.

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
const SHAKER = { label: 'Shaker', grams: 25 }
const UNSAVED = /Le dernier changement n’a pas été enregistré/
const BANNER = 'Une partie des données n’a pas pu être lue.'

beforeEach(() => {
  window.history.replaceState(null, '', '#')
  db.rows = new Map([[THU, { entries: [OMELETTE], deviationDeclared: false, proteinG: 25, targetMet: false }]])
  db.quickMeals = [SKYR]
  db.offline = false
  db.holdNextList = false
  db.releaseList = null
  db.loseNextSlowly = false
  Object.values(api).forEach((fn) => fn.mockClear())
  vi.useFakeTimers({ toFake: ['Date'] })
})

afterEach(() => {
  vi.useRealTimers()
})

type User = ReturnType<typeof userEvent.setup>

/** L'app s'ouvre à cette heure-là (UTC ; Paris a une heure de plus). */
function openAt(iso: string): User {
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

/** Les réponses en route arrivent. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80))
  })

/**
 * Détail Protéines, « Modifier » : « Shaker 25 g » s'ajoute aux repas récurrents sans réseau. La liste
 * n'est pas en base, le détail le dit ; la feuille se ferme, le détail reste ouvert.
 */
async function addShakerOffline(user: User) {
  await user.click(screen.getByRole('button', { name: 'Autre repas' }))
  await screen.findByLabelText('Protéines du repas (g)')
  await user.click(screen.getByRole('button', { name: 'Modifier les repas récurrents' }))
  const sheet = await screen.findByRole('dialog', { name: 'Repas récurrents' })
  db.offline = true
  await user.type(within(sheet).getByRole('textbox', { name: 'Nom du repas' }), 'Shaker')
  await user.type(within(sheet).getByRole('textbox', { name: 'Protéines (g)' }), '25')
  await user.click(within(sheet).getByRole('button', { name: 'Ajouter ce repas' }))
  expect((await screen.findAllByText(UNSAVED)).length).toBeGreaterThan(0)
  await user.click(within(sheet).getByRole('button', { name: 'Fermer' }))
}

test('après minuit, la liste des repas récurrents renvoyée par la veille à la reprise échoue encore : la carte du vendredi le dit', async () => {
  const user = openAt('2026-12-03T22:50:00Z') // jeudi 23 h 50
  await screen.findByRole('button', { name: 'Skyr, 20 g' })
  await addShakerOffline(user)
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))
  await screen.findByRole('button', { name: 'Shaker, 25 g' })
  expect(within(screen.getByRole('region', { name: 'Protéines' })).getByText(UNSAVED)).toBeInTheDocument()

  // Vendredi 8 h : le réseau est revenu, mais la première requête de la reprise part sur une connexion
  // périmée et se perd. C'est la journée du jeudi qui renvoie la liste ; le vendredi se lit sans erreur.
  db.offline = false
  db.loseNextSlowly = true
  resumeAt('2026-12-04T07:00:00Z')
  await screen.findByRole('img', { name: '0 g sur 120 g, plancher 100 g' })
  await settle()

  // La liste n'est toujours pas dans le profil ; la carte du vendredi, qui la montre, le dit.
  expect(db.quickMeals).toEqual([SKYR])
  const card = screen.getByRole('region', { name: 'Protéines' })
  expect(within(card).getByRole('button', { name: 'Shaker, 25 g' })).toBeInTheDocument()
  expect(within(card).getByText(UNSAVED)).toBeInTheDocument()
})

test('le détail Protéines laissé ouvert passe minuit : l’échec du renvoi de la liste par la veille s’y voit, puis le message s’en va quand la liste arrive', async () => {
  const user = openAt('2026-12-03T22:50:00Z') // jeudi 23 h 50
  await screen.findByRole('button', { name: 'Skyr, 20 g' })
  await addShakerOffline(user)

  // Vendredi 8 h, le détail toujours ouvert : la première requête de la reprise, la liste renvoyée
  // par le jeudi, se perd.
  db.offline = false
  db.loseNextSlowly = true
  resumeAt('2026-12-04T07:00:00Z')
  await screen.findByRole('img', { name: '0 g sur 120 g, plancher 100 g' })
  await settle()

  // Le détail montre maintenant le vendredi ; la liste qu'il affiche n'est pas en base, il le dit.
  expect(db.quickMeals).toEqual([SKYR])
  expect(screen.getByRole('button', { name: 'Shaker, 25 g' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent(UNSAVED)

  // Au retour du réseau, la liste repart et arrive : le message s'en va, du détail comme de la carte
  // d'Aujourd'hui cachée dessous.
  act(() => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(db.quickMeals).toEqual([SKYR, SHAKER]))
  await settle()
  expect(screen.queryAllByText(UNSAVED)).toHaveLength(0)
})

test('le détail Protéines laissé ouvert passe minuit : la liste renvoyée à la reprise arrive, et le vendredi ne garde aucun message', async () => {
  const user = openAt('2026-12-03T22:50:00Z') // jeudi 23 h 50
  await screen.findByRole('button', { name: 'Skyr, 20 g' })
  await addShakerOffline(user)

  // Vendredi 8 h, le réseau est revenu ; le détail est resté ouvert. La veille renvoie la liste à la
  // reprise et sa réponse se fait attendre : en route, la liste n'est pas signalée sur le vendredi.
  db.offline = false
  db.holdNextList = true
  resumeAt('2026-12-04T07:00:00Z')
  await screen.findByRole('img', { name: '0 g sur 120 g, plancher 100 g' })
  await waitFor(() => expect(db.releaseList).not.toBeNull())
  expect(screen.queryAllByText(UNSAVED)).toHaveLength(0)

  // Sa réponse arrive : la liste est en base, et le vendredi ne garde aucun message.
  await act(async () => db.releaseList?.())
  await settle()
  expect(db.quickMeals).toEqual([SKYR, SHAKER])
  expect(screen.getByLabelText('Protéines du repas (g)')).toBeInTheDocument()
  expect(screen.queryAllByText(UNSAVED)).toHaveLength(0)
})

test('la liste des repas récurrents renvoyée avec succès au retour du réseau ne laisse plus « pas enregistré », ni sur le détail ni sur la carte dessous', async () => {
  const user = openAt('2026-12-04T11:30:00Z') // vendredi 12 h 30, réseau faible
  await screen.findByRole('button', { name: 'Skyr, 20 g' })
  await addShakerOffline(user)
  // Deux exemplaires : le détail affiché, et la carte d'Aujourd'hui cachée dessous.
  expect(screen.getAllByText(UNSAVED)).toHaveLength(2)

  // Le réseau revient : la liste repart et arrive dans le profil.
  db.offline = false
  act(() => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(db.quickMeals).toEqual([SKYR, SHAKER]))
  await settle()

  // Tout est enregistré : plus rien ne demande de refaire la saisie.
  expect(screen.queryAllByText(UNSAVED)).toHaveLength(0)
})

test('la liste a échoué avant l’ouverture du vendredi, qui ne peut pas être lu : la carte du vendredi le dit quand même', async () => {
  const user = openAt('2026-12-03T22:50:00Z') // jeudi 23 h 50
  await screen.findByRole('button', { name: 'Skyr, 20 g' })
  await addShakerOffline(user)
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))
  await screen.findByRole('button', { name: 'Shaker, 25 g' })

  // Vendredi 0 h 10, toujours sans réseau : la fenêtre reprend le focus sans que la page ait été cachée
  // (le Centre de contrôle refermé, par exemple). L'app passe au vendredi ; rien ne renvoie la liste,
  // et le vendredi ne peut pas être lu.
  vi.setSystemTime(new Date('2026-12-03T23:10:00Z'))
  act(() => {
    window.dispatchEvent(new Event('focus'))
  })
  await screen.findByText(BANNER)

  // La carte du vendredi montre la liste, qui n'est pas en base : elle le dit, alors que rien ne l'a
  // renvoyée depuis l'échec du jeudi soir.
  const card = screen.getByRole('region', { name: 'Protéines' })
  expect(within(card).getByRole('button', { name: 'Shaker, 25 g' })).toBeDisabled()
  expect(within(card).getByText(UNSAVED)).toBeInTheDocument()
  expect(api.saveQuickMeals).toHaveBeenCalledTimes(1)

  // Le réseau revient : « Réessayer » lit le vendredi, la liste repart et arrive, le message s'en va.
  db.offline = false
  await user.click(screen.getByRole('button', { name: 'Réessayer' }))
  await waitFor(() => expect(db.quickMeals).toEqual([SKYR, SHAKER]))
  await settle()
  expect(screen.queryByText(UNSAVED)).not.toBeInTheDocument()
})
