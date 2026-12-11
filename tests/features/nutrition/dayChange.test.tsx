import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Minuit passé, l'app reprise sur l'iPhone (relecture du 05/12) : la vraie coquille, les vraies pages
// Aujourd'hui et Parcourir, la vraie feuille photo et les journées partagées ; seule la base est
// simulée, une ligne par jour, avec un réseau qu'on coupe et une écriture qu'on retient en route.

type Meal = { label: string; grams: number }
type Row = { entries: Meal[]; deviationDeclared: boolean; proteinG: number; targetMet: boolean }

const db = vi.hoisted(() => ({
  rows: new Map<string, Row>(),
  quickMeals: [] as Meal[],
  offline: false,
  // La prochaine écriture part, puis l'app est suspendue avant la réponse : `lose` la dit perdue.
  holdNext: false,
  lose: null as null | ((error: Error) => void),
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
      if (db.holdNext) {
        db.holdNext = false
        await new Promise<void>((_, reject) => (db.lose = reject))
      }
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
// Les repas tels qu'en base ; un repas ajouté dans l'app y porte en plus l'heure de Paris de
// l'horloge simulée (heure des repas, 11/12/2026).
const OMELETTE = { label: 'Omelette', grams: 25 }
const SKYR = { label: 'Skyr', grams: 20 }
const POULET = { label: 'Poulet riz', grams: 40 }
const SHAKER = { label: 'Shaker', grams: 25 }
const UNSAVED = /Le dernier changement n’a pas été enregistré/
const BANNER = 'Une partie des données n’a pas pu être lue.'

beforeEach(() => {
  window.history.replaceState(null, '', '#')
  db.rows = new Map([[THU, { entries: [OMELETTE], deviationDeclared: false, proteinG: 25, targetMet: false }]])
  db.quickMeals = [SKYR]
  db.offline = false
  db.holdNext = false
  db.lose = null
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

test('P7 : un repas du jeudi soir pas enregistré, dont le renvoi de minuit échoue aussi, arrive dans le jeudi au retour du réseau', async () => {
  const user = openAt('2026-12-03T22:50:00Z') // jeudi 23 h 50
  await screen.findByRole('button', { name: 'Skyr, 20 g' })
  db.offline = true
  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))
  await screen.findByText(UNSAVED)

  // Vendredi 0 h 10, toujours sans réseau : le renvoi vers le jeudi échoue.
  resumeAt('2026-12-03T23:10:00Z')
  await screen.findByText(BANNER)

  // Le réseau revient : le jeudi repart vers le jeudi, sans relire la journée affichée.
  const reads = api.fetchDay.mock.calls.length
  db.offline = false
  act(() => {
    window.dispatchEvent(new Event('online'))
  })

  await waitFor(() => expect(db.rows.get(THU)?.entries).toEqual([OMELETTE, { ...SKYR, time: '23:50' }]))
  expect(api.fetchDay).toHaveBeenCalledTimes(reads)
  expect(db.rows.has(FRI)).toBe(false)
})

test('P7 : une écriture du jeudi encore en route à minuit, refusée après la reprise, arrive dans le jeudi', async () => {
  const user = openAt('2026-12-03T22:58:00Z') // jeudi 23 h 58
  await screen.findByRole('button', { name: 'Skyr, 20 g' })

  // Réseau lent : le Skyr part, l'iPhone se verrouille avant la réponse.
  db.holdNext = true
  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))
  await waitFor(() => expect(db.lose).not.toBeNull())

  // Vendredi 0 h 10 : le vendredi se lit ; iOS ne dit la requête perdue qu'ensuite.
  resumeAt('2026-12-03T23:10:00Z')
  await screen.findByRole('img', { name: '0 g sur 120 g, plancher 100 g' })
  await act(async () => db.lose?.(new TypeError('The network connection was lost.')))

  // Un tour par Parcourir relit la journée : le jeudi repart vers le jeudi.
  await user.click(within(screen.getByRole('navigation', { name: 'Sections' })).getByRole('button', { name: 'Parcourir' }))

  await waitFor(() => expect(db.rows.get(THU)?.entries).toEqual([OMELETTE, { ...SKYR, time: '23:58' }]))
  expect(db.rows.has(FRI)).toBe(false)
})

test('journée illisible au lancement : la carte grise ses ajouts, puis la photo s’ajoute après « Réessayer »', async () => {
  db.offline = true
  const user = openAt('2026-12-03T11:30:00Z') // jeudi 12 h 30
  await screen.findByText(BANNER)
  db.offline = false

  // Ni photo ni repas récurrent qui serait refusé sans le dire.
  expect(screen.getByRole('button', { name: 'Photo d’un repas' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Créer mes repas récurrents' })).toBeDisabled()

  await user.click(screen.getByRole('button', { name: 'Réessayer' }))
  await screen.findByRole('button', { name: 'Skyr, 20 g' })
  const photoButton = screen.getByRole('button', { name: 'Photo d’un repas' })
  expect(photoButton).toBeEnabled()
  await user.click(photoButton)
  await user.upload(screen.getByLabelText('Photo du repas'), new File(['x'], 'repas.jpg', { type: 'image/jpeg' }))
  await user.click(screen.getByRole('button', { name: 'Estimer' }))
  await user.click(await screen.findByRole('button', { name: 'Ajouter 40 g' }))

  await waitFor(() => expect(db.rows.get(THU)?.entries).toEqual([OMELETTE, { ...POULET, time: '12:30' }]))
  expect(screen.queryByRole('dialog', { name: 'Photo d’un repas' })).not.toBeInTheDocument()
})

test('après minuit, si le vendredi n’a pas pu être lu, les repas récurrents et la photo de la carte sont grisés', async () => {
  const user = openAt('2026-12-03T22:50:00Z')
  await screen.findByRole('button', { name: 'Skyr, 20 g' })

  db.offline = true
  resumeAt('2026-12-03T23:10:00Z')
  await screen.findByText(BANNER)
  db.offline = false

  expect(screen.getByRole('button', { name: 'Skyr, 20 g' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Photo d’un repas' })).toBeDisabled()

  await user.click(screen.getByRole('button', { name: 'Réessayer' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Skyr, 20 g' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))

  await waitFor(() => expect(db.rows.get(FRI)?.entries).toEqual([{ ...SKYR, time: '00:10' }]))
  expect(db.rows.get(THU)?.entries).toEqual([OMELETTE])
})

/** Les réponses en route arrivent. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80))
  })

/** Le petit-déjeuner du vendredi, depuis la seule carte d'Aujourd'hui : l'usage le plus courant le matin. */
async function breakfastOnToday(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))
  await waitFor(() => expect(db.rows.get(FRI)?.entries).toEqual([{ ...SKYR, time: '08:00' }]))
  await settle()
}

test('P7 : une écriture du jeudi coupée par la mise en veille, dite perdue après la reprise, arrive dans le jeudi avec le premier repas du vendredi', async () => {
  const user = openAt('2026-12-03T22:58:00Z') // jeudi 23 h 58
  await screen.findByRole('button', { name: 'Skyr, 20 g' })

  // Réseau lent : le Skyr part, l'iPhone se verrouille avant la réponse.
  db.holdNext = true
  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))
  await waitFor(() => expect(db.lose).not.toBeNull())

  // Vendredi 8 h, le réseau va bien : le vendredi se lit, puis iOS dit la requête perdue.
  resumeAt('2026-12-04T07:00:00Z')
  await screen.findByRole('img', { name: '0 g sur 120 g, plancher 100 g' })
  await act(async () => db.lose?.(new TypeError('The network connection was lost.')))

  // Le petit-déjeuner, sans autre relecture ni retour du réseau : le jeudi repart avec lui.
  await breakfastOnToday(user)
  await waitFor(() => expect(db.rows.get(THU)?.entries).toEqual([OMELETTE, { ...SKYR, time: '23:58' }]))
})

test('P7 : à la reprise, seul le premier envoi du jeudi se perd ; le jeudi repart avec le premier repas du vendredi', async () => {
  const user = openAt('2026-12-03T22:50:00Z') // jeudi 23 h 50
  await screen.findByRole('button', { name: 'Skyr, 20 g' })
  db.offline = true
  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))
  await screen.findByText(UNSAVED)

  // Le réseau revient dans la nuit ; à la reprise, la première requête part sur une connexion
  // périmée et se perd. Le vendredi se lit sans erreur.
  db.offline = false
  db.loseNextSlowly = true
  resumeAt('2026-12-04T07:00:00Z')
  await screen.findByRole('img', { name: '0 g sur 120 g, plancher 100 g' })
  await settle()
  expect(screen.queryByText(BANNER)).not.toBeInTheDocument()

  await breakfastOnToday(user)
  await waitFor(() => expect(db.rows.get(THU)?.entries).toEqual([OMELETTE, { ...SKYR, time: '23:50' }]))
})

test('la liste des repas récurrents changée hors réseau le jeudi soir, dont l’envoi de la reprise se perd, arrive dans le profil avec le premier repas du vendredi', async () => {
  const user = openAt('2026-12-03T22:50:00Z') // jeudi 23 h 50
  await screen.findByRole('button', { name: 'Skyr, 20 g' })
  await user.click(screen.getByRole('button', { name: 'Autre repas' }))
  await screen.findByLabelText('Protéines du repas (g)')
  await user.click(screen.getByRole('button', { name: 'Modifier les repas récurrents' }))
  const sheet = await screen.findByRole('dialog', { name: 'Repas récurrents' })

  // Sans réseau : le nouveau repas récurrent est dans la liste, pas en base, et le détail le dit.
  db.offline = true
  await user.type(within(sheet).getByRole('textbox', { name: 'Nom du repas' }), 'Shaker')
  await user.type(within(sheet).getByRole('textbox', { name: 'Protéines (g)' }), '25')
  await user.click(within(sheet).getByRole('button', { name: 'Ajouter ce repas' }))
  expect((await screen.findAllByText(UNSAVED)).length).toBeGreaterThan(0)
  await user.click(within(sheet).getByRole('button', { name: 'Fermer' }))
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))
  await screen.findByRole('button', { name: 'Shaker, 25 g' })

  // Le réseau revient dans la nuit ; à la reprise, la première requête se perd.
  db.offline = false
  db.loseNextSlowly = true
  resumeAt('2026-12-04T07:00:00Z')
  await screen.findByRole('img', { name: '0 g sur 120 g, plancher 100 g' })
  await settle()

  // Le petit-déjeuner passe : la liste repart avec lui, depuis l'écran affiché.
  await breakfastOnToday(user)
  await waitFor(() => expect(db.quickMeals).toEqual([SKYR, SHAKER]))
})
