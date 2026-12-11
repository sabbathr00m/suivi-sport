import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Une seule journée de repas, quel que soit l'écran qui la modifie (pertes P6 et M9 du contrôle
// du 03/12) : la vraie coquille, la vraie page Aujourd'hui, le vrai détail Protéines et le vrai
// useNutritionDay ; seule la base est simulée, en mémoire, avec un réseau qu'on coupe ou ralentit.

const db = vi.hoisted(() => ({
  row: null as null | {
    entries: { label: string; grams: number }[]
    deviationDeclared: boolean
    proteinG: number
    targetMet: boolean
  },
  quickMeals: [{ label: 'Skyr', grams: 20 }] as { label: string; grams: number }[],
  offline: false,
  gate: null as null | Promise<void>,
  // Écriture lente : la requête est partie, mais la base ne l'a pas encore appliquée.
  writeGate: null as null | Promise<void>,
}))

const api = vi.hoisted(() => {
  const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
  // La base lit l'état au moment de la requête ; la réponse peut tarder (réseau lent).
  const wait = async () => {
    if (db.gate) await db.gate
  }
  const fail = () => {
    if (db.offline) throw new Error('Failed to fetch')
  }
  return {
    fetchProfile: vi.fn(async () => {
      fail()
      const meals = clone(db.quickMeals)
      await wait()
      return { proteinTargetG: 120, quickMeals: meals }
    }),
    fetchDay: vi.fn(async () => {
      fail()
      const row = clone(db.row)
      await wait()
      return row && { entries: row.entries, deviationDeclared: row.deviationDeclared }
    }),
    fetchNutritionRange: vi.fn(async (_from: string, to: string) => {
      fail()
      const row = clone(db.row)
      await wait()
      return row ? [{ day: to, proteinG: row.proteinG, targetMet: row.targetMet }] : []
    }),
    fetchFirstNutritionDay: vi.fn(async () => null),
    saveDay: vi.fn(
      async (input: {
        entries: { label: string; grams: number }[]
        deviationDeclared: boolean
        proteinG: number
        targetMet: boolean
      }) => {
        fail()
        if (db.writeGate) await db.writeGate
        db.row = {
          entries: clone(input.entries),
          deviationDeclared: input.deviationDeclared,
          proteinG: input.proteinG,
          targetMet: input.targetMet,
        }
      },
    ),
    // Comme le vrai : un upsert partiel, qui ne touche qu'à la colonne de l'écart.
    declareDeviation: vi.fn(async () => {
      fail()
      db.row = db.row
        ? { ...db.row, deviationDeclared: true }
        : { entries: [], deviationDeclared: true, proteinG: 0, targetMet: false }
    }),
    saveQuickMeals: vi.fn(async (meals: { label: string; grams: number }[]) => {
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
vi.mock('../../../src/features/auth/useSession', () => ({
  useSession: () => ({ session: { user: { id: 'u1', email: 'moi@example.com' } }, loading: false }),
}))
vi.mock('../../../src/features/session/useSessionLog', () => ({ useSessionLog: () => stable.sessionLog }))
vi.mock('../../../src/features/health/useHealth', () => ({ useHealth: () => stable.health }))
vi.mock('../../../src/features/measurements/useMeasurements', () => ({ useMeasurements: () => stable.measurements }))
vi.mock('../../../src/features/session/useProgram', () => ({ useProgram: () => stable.program }))
vi.mock('../../../src/features/review/useReviewStatus', () => ({ useReviewStatus: () => stable.review }))
vi.mock('../../../src/features/browse/BrowsePage', () => ({
  BrowsePage: ({ onOpenDetail }: { onOpenDetail(detail: string): void }) => (
    <button type="button" onClick={() => onOpenDetail('proteines')}>
      Tuile Protéines
    </button>
  ),
}))
vi.mock('../../../src/features/review/ReviewPage', () => ({ ReviewPage: () => <p>Écran Bilan</p> }))
vi.mock('../../../src/features/session/SessionMode', () => ({ SessionMode: () => <p>Mode séance</p> }))
vi.mock('../../../src/features/chat/chatApi', () => ({
  ask: vi.fn(async () => ({
    reply: 'Voulez-vous que je note un écart pour aujourd’hui ?',
    action: 'declare_deviation',
    replacement: null,
  })),
  saveMessages: vi.fn(async () => {}),
  fetchExerciseContext: vi.fn(async () => null),
}))

import App from '../../../src/App'
import * as chatApi from '../../../src/features/chat/chatApi'
import { COACH_QUESTION } from '../../../src/features/nutrition/ProteinDetail'

const OMELETTE = { label: 'Omelette', grams: 25 }
const SKYR = { label: 'Skyr', grams: 20 }
const OTHER_30 = { label: 'Autre repas', grams: 30 }
// Un repas ajouté dans l'app porte en plus l'heure de Paris (heure des repas, 11/12/2026) : l'horloge
// est figée au lundi 7 décembre, 8 h 15 à Paris, et tous les ajouts se font à cette heure-là.
const MONDAY = '2026-12-07'
const ADDED_AT = '08:15'

beforeEach(() => {
  // Seule la date est simulée : les minuteries restent vraies pour userEvent et waitFor.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${MONDAY}T07:15:00Z`))
  window.history.replaceState(null, '', '#')
  db.row = { entries: [OMELETTE], deviationDeclared: false, proteinG: 25, targetMet: false }
  db.quickMeals = [SKYR]
  db.offline = false
  db.gate = null
  db.writeGate = null
  Object.values(api).forEach((fn) => fn.mockClear())
})

afterEach(() => {
  vi.useRealTimers()
})

async function openApp() {
  const user = userEvent.setup()
  render(<App />)
  await screen.findByRole('button', { name: 'Skyr, 20 g' })
  return user
}

async function addThirtyInDetail(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Autre repas' }))
  await user.type(await screen.findByLabelText('Protéines du repas (g)'), '30')
  await user.click(screen.getByRole('button', { name: 'Ajouter' }))
}

test('P6 : un repas non enregistré sur la carte ne fait pas effacer les 30 g ajoutés dans le détail', async () => {
  const user = await openApp()

  db.offline = true
  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))
  await screen.findByText(/Le dernier changement n’a pas été enregistré/)

  db.offline = false
  await addThirtyInDetail(user)
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))

  // Rien de ce qui a été saisi ne se perd : l'omelette, les 30 g et le Skyr en attente.
  await waitFor(() => expect(db.row?.entries).toEqual(expect.arrayContaining([OMELETTE, { ...OTHER_30, time: ADDED_AT }, { ...SKYR, time: ADDED_AT }])))
  expect(db.row?.entries).toHaveLength(3)
  await waitFor(() => expect(screen.getByRole('img', { name: '75 g sur 120 g, plancher 100 g' })).toBeInTheDocument())
})

test('P6 : un repas ajouté depuis Parcourir n’est pas effacé au retour sur l’onglet Aujourd’hui', async () => {
  const user = await openApp()

  db.offline = true
  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))
  await screen.findByText(/Le dernier changement n’a pas été enregistré/)
  db.offline = false

  const tabs = within(screen.getByRole('navigation', { name: 'Sections' }))
  await user.click(tabs.getByRole('button', { name: 'Parcourir' }))
  await user.click(screen.getByRole('button', { name: 'Tuile Protéines' }))
  await user.type(await screen.findByLabelText('Protéines du repas (g)'), '30')
  await user.click(screen.getByRole('button', { name: 'Ajouter' }))
  await user.click(screen.getByRole('button', { name: 'Retour : Parcourir' }))
  await user.click(tabs.getByRole('button', { name: 'Aujourd’hui' }))

  await waitFor(() => expect(db.row?.entries).toEqual(expect.arrayContaining([OMELETTE, { ...OTHER_30, time: ADDED_AT }, { ...SKYR, time: ADDED_AT }])))
  expect(db.row?.entries).toHaveLength(3)
})

test('P6 : un ajout en échec dans le détail repart au retour, au lieu d’être oublié', async () => {
  const user = await openApp()

  // Le détail se charge, puis le réseau tombe au moment de l'ajout.
  await user.click(screen.getByRole('button', { name: 'Autre repas' }))
  const field = await screen.findByLabelText('Protéines du repas (g)')
  db.offline = true
  await user.type(field, '30')
  await user.click(screen.getByRole('button', { name: 'Ajouter' }))
  // La carte d'Aujourd'hui, cachée dessous, montre la même journée, donc le même avertissement.
  expect(await screen.findAllByText(/Il reste affiché/)).not.toHaveLength(0)

  db.offline = false
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))

  await waitFor(() => expect(db.row?.entries).toEqual([OMELETTE, { ...OTHER_30, time: ADDED_AT }]))
  await waitFor(() => expect(screen.getByRole('img', { name: '55 g sur 120 g, plancher 100 g' })).toBeInTheDocument())
})

test('P6 : un repas récurrent touché pendant la relecture n’efface pas le repas du détail', async () => {
  const user = await openApp()

  await addThirtyInDetail(user)
  await waitFor(() => expect(db.row?.entries).toEqual([OMELETTE, { ...OTHER_30, time: ADDED_AT }]))

  // Réseau lent : la relecture d'Aujourd'hui tarde.
  let release: () => void = () => {}
  db.gate = new Promise<void>((resolve) => (release = resolve))
  const reads = api.fetchDay.mock.calls.length
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))
  await waitFor(() => expect(api.fetchDay.mock.calls.length).toBeGreaterThan(reads))

  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))
  db.gate = null
  release()

  await waitFor(() => expect(db.row?.entries).toEqual(expect.arrayContaining([OMELETTE, { ...OTHER_30, time: ADDED_AT }, { ...SKYR, time: ADDED_AT }])))
  expect(db.row?.entries).toHaveLength(3)
  await waitFor(() => expect(screen.getByRole('img', { name: '75 g sur 120 g, plancher 100 g' })).toBeInTheDocument())
})

test('P6 : un repas encore en route quand le détail s’ouvre n’est ni masqué ni effacé', async () => {
  const user = await openApp()

  // Réseau lent : le Skyr part, mais la base ne l'a pas encore quand le détail relit la journée.
  let releaseWrite: () => void = () => {}
  db.writeGate = new Promise<void>((resolve) => (releaseWrite = resolve))
  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))
  const reads = api.fetchDay.mock.calls.length
  await user.click(screen.getByRole('button', { name: 'Autre repas' }))
  const field = await screen.findByLabelText('Protéines du repas (g)')
  await waitFor(() => expect(api.fetchDay.mock.calls.length).toBeGreaterThan(reads))

  db.writeGate = null
  releaseWrite()
  await waitFor(() => expect(db.row?.entries).toEqual([OMELETTE, { ...SKYR, time: ADDED_AT }]))

  await user.type(field, '30')
  await user.click(screen.getByRole('button', { name: 'Ajouter' }))
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))

  await waitFor(() => expect(db.row?.entries).toEqual(expect.arrayContaining([OMELETTE, { ...SKYR, time: ADDED_AT }, { ...OTHER_30, time: ADDED_AT }])))
  expect(db.row?.entries).toHaveLength(3)
  await waitFor(() => expect(screen.getByRole('img', { name: '75 g sur 120 g, plancher 100 g' })).toBeInTheDocument())
})

test('M9 : l’écart déclaré à l’assistant reste après un repas ajouté sur la carte', async () => {
  const user = await openApp()

  await user.click(screen.getByRole('button', { name: 'Assistant' }))
  const dialog = await screen.findByRole('dialog', { name: 'Assistant' })
  await user.click(within(dialog).getByRole('button', { name: 'Écart au repas' }))
  await user.click(await within(dialog).findByRole('button', { name: 'Déclarer un écart aujourd’hui' }))
  await within(dialog).findByText('C’est noté.')
  expect(db.row?.deviationDeclared).toBe(true)

  await user.click(within(dialog).getByRole('button', { name: 'Fermer' }))
  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))

  await waitFor(() => expect(db.row?.entries).toEqual([OMELETTE, { ...SKYR, time: ADDED_AT }]))
  expect(db.row?.deviationDeclared).toBe(true)
})

test('témoin : sans échec ni course, le repas du détail est bien relu au retour', async () => {
  const user = await openApp()

  await addThirtyInDetail(user)
  await waitFor(() => expect(db.row?.entries).toEqual([OMELETTE, { ...OTHER_30, time: ADDED_AT }]))
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))

  await waitFor(() => expect(screen.getByRole('img', { name: '55 g sur 120 g, plancher 100 g' })).toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))
  await waitFor(() => expect(db.row?.entries).toEqual([OMELETTE, { ...OTHER_30, time: ADDED_AT }, { ...SKYR, time: ADDED_AT }]))
})

test('« Avis du coach » du détail Protéines ouvre l’assistant de la journée, la question dans le champ, envoyée seulement par « Envoyer »', async () => {
  const user = await openApp()
  vi.mocked(chatApi.ask).mockClear()

  await user.click(screen.getByRole('button', { name: 'Autre repas' }))
  await user.click(await screen.findByRole('button', { name: 'Avis du coach' }))

  const dialog = await screen.findByRole('dialog', { name: 'Assistant' })
  expect(within(dialog).getByRole('textbox', { name: 'Message' })).toHaveValue(COACH_QUESTION)
  expect(chatApi.ask).not.toHaveBeenCalled()

  await user.click(within(dialog).getByRole('button', { name: 'Envoyer' }))

  await waitFor(() =>
    expect(chatApi.ask).toHaveBeenCalledWith(
      expect.objectContaining({
        message: COACH_QUESTION,
        context: { kind: 'session', day: MONDAY, sessionName: null, exercise: null },
      }),
    ),
  )
  expect(api.saveDay).not.toHaveBeenCalled()
})
