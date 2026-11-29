import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { ProgramDay, ProgramExercise, SessionLog } from '../../../src/features/session/types'

const hook = vi.hoisted(() => ({ value: null as unknown as SessionLog }))

vi.mock('../../../src/features/session/useSessionLog', () => ({
  useSessionLog: () => hook.value,
}))

// Le panneau de chat est rendu pour de vrai ; seul son accès au réseau est remplacé.
const chatHook = vi.hoisted(() => ({ contexts: [] as unknown[] }))
vi.mock('../../../src/features/chat/useChat', () => ({
  useChat: (context: unknown) => {
    chatHook.contexts.push(context)
    return {
      loading: false,
      exercise: null,
      messages: [],
      pending: false,
      error: null,
      send: async () => {},
      confirm: async () => {},
    }
  },
}))

import { SessionPage } from '../../../src/features/session/SessionPage'

const exercise = (overrides: Partial<ProgramExercise>): ProgramExercise => ({
  exerciseId: 'ex',
  name: 'Exercice',
  position: 1,
  targetSets: 4,
  targetReps: 10,
  unit: 'reps',
  tracksLoad: true,
  note: null,
  lastLoad: null,
  suggestedLoad: null,
  ...overrides,
})

const monday: ProgramDay = {
  id: 'd1',
  name: 'Bas du corps A',
  weekday: 1,
  exercises: [
    exercise({ exerciseId: 'presse', name: 'Presse à cuisses', lastLoad: 40 }),
    exercise({
      exerciseId: 'curl',
      name: 'Leg curl allongé',
      position: 2,
      targetSets: 3,
      targetReps: 12,
    }),
    exercise({
      exerciseId: 'planche',
      name: 'Gainage planche',
      position: 3,
      targetSets: 3,
      targetReps: 40,
      unit: 'seconds',
      tracksLoad: false,
    }),
  ],
}

const mondayDate = new Date('2026-11-16T18:00:00Z')
const logSet = vi.fn()
const reload = vi.fn()

function setHook(overrides: Partial<SessionLog>) {
  hook.value = { loading: false, error: false, reload, day: monday, sets: [], logSet, retryFailed: vi.fn(), ...overrides }
}

const card = (name: string) => screen.getByRole('region', { name })

async function fillAndSubmit(name: string, load: string | null, reps: string) {
  const user = userEvent.setup()
  const region = within(card(name))
  if (load !== null) {
    await user.clear(region.getByLabelText('Charge (kg)'))
    if (load) await user.type(region.getByLabelText('Charge (kg)'), load)
  }
  const repsField = region.getByLabelText(/^(Répétitions|Secondes)$/)
  await user.clear(repsField)
  if (reps) await user.type(repsField, reps)
  await user.click(region.getByRole('button', { name: 'Valider la série' }))
}

beforeEach(() => {
  logSet.mockReset()
  logSet.mockResolvedValue(undefined)
  setHook({})
})

test('affiche les exercices du jour de programme correspondant', () => {
  render(<SessionPage date={mondayDate} />)

  expect(screen.getByRole('heading', { name: 'Bas du corps A' })).toBeInTheDocument()
  expect(card('Presse à cuisses')).toHaveTextContent('4 × 10')
  expect(card('Leg curl allongé')).toHaveTextContent('3 × 12')
  expect(card('Gainage planche')).toHaveTextContent('3 × 40 s')
})

test('affiche un état de repos un vendredi, sans planter', () => {
  setHook({ day: null })

  render(<SessionPage date={new Date('2026-11-20T18:00:00Z')} />)

  expect(screen.getByRole('heading', { name: 'Repos' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Valider la série' })).not.toBeInTheDocument()
})

test('affiche la charge de la dernière séance pour chaque exercice', () => {
  render(<SessionPage date={mondayDate} />)

  expect(card('Presse à cuisses')).toHaveTextContent('Dernière fois : 40 kg')
  expect(card('Leg curl allongé')).toHaveTextContent('Première fois')
})

test('préremplit la charge proposée par la règle de progression', () => {
  setHook({
    day: {
      ...monday,
      exercises: [
        exercise({
          exerciseId: 'presse',
          name: 'Presse à cuisses',
          lastLoad: 40,
          suggestedLoad: 42.5,
        }),
      ],
    },
  })

  render(<SessionPage date={mondayDate} />)

  expect(within(card('Presse à cuisses')).getByLabelText('Charge (kg)')).toHaveValue('42,5')
  expect(card('Presse à cuisses')).toHaveTextContent('Proposé : 42,5 kg')
})

test.each(['0', '-5', ''])(
  'refuse une charge nulle ou négative (%s) et n appelle pas logSet',
  async (load) => {
    render(<SessionPage date={mondayDate} />)

    await fillAndSubmit('Presse à cuisses', load, '10')

    expect(within(card('Presse à cuisses')).getByRole('alert')).toHaveTextContent('charge')
    expect(logSet).not.toHaveBeenCalled()
  },
)

test('refuse zéro répétition et n appelle pas logSet', async () => {
  render(<SessionPage date={mondayDate} />)

  await fillAndSubmit('Presse à cuisses', '40', '0')

  expect(within(card('Presse à cuisses')).getByRole('alert')).toHaveTextContent('répétitions')
  expect(logSet).not.toHaveBeenCalled()
})

test('enregistre une série valide, virgule décimale comprise', async () => {
  render(<SessionPage date={mondayDate} />)

  await fillAndSubmit('Presse à cuisses', '42,5', '10')

  expect(logSet).toHaveBeenCalledWith({ exerciseId: 'presse', loadKg: 42.5, reps: 10 })
})

test('un exercice au poids du corps se saisit sans charge', async () => {
  render(<SessionPage date={mondayDate} />)

  expect(within(card('Gainage planche')).queryByLabelText('Charge (kg)')).not.toBeInTheDocument()
  await fillAndSubmit('Gainage planche', null, '40')

  expect(logSet).toHaveBeenCalledWith({ exerciseId: 'planche', loadKg: null, reps: 40 })
})

test('liste les séries saisies et signale celles qui ne sont pas synchronisées', () => {
  setHook({
    sets: [
      { key: 'a', exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, sync: 'synced' },
      { key: 'b', exerciseId: 'presse', setNumber: 2, loadKg: 40, reps: 9, sync: 'failed' },
    ],
  })

  render(<SessionPage date={mondayDate} />)

  const items = within(card('Presse à cuisses')).getAllByRole('listitem')
  expect(items[0]).toHaveTextContent('Série 1')
  expect(items[0]).not.toHaveTextContent('Non synchronisée')
  expect(items[1]).toHaveTextContent('40 kg × 9')
  expect(items[1]).toHaveTextContent('Non synchronisée')
  expect(
    screen.getByRole('button', { name: 'Renvoyer les séries en attente' }),
  ).toBeInTheDocument()
})

test('une erreur de chargement propose de réessayer au lieu d annoncer un repos', async () => {
  setHook({ day: null, error: true })
  const user = userEvent.setup()

  render(<SessionPage date={mondayDate} />)

  expect(screen.queryByRole('heading', { name: 'Repos' })).not.toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Chargement impossible')

  await user.click(screen.getByRole('button', { name: 'Réessayer' }))

  expect(reload).toHaveBeenCalledTimes(1)
})

test('chaque exercice ouvre l assistant sur cet exercice', async () => {
  const user = userEvent.setup()
  render(<SessionPage date={mondayDate} />)

  await user.click(within(card('Presse à cuisses')).getByRole('button', { name: 'Demander à l’assistant' }))

  expect(screen.getByRole('dialog', { name: /Presse à cuisses/ })).toBeInTheDocument()
  expect(chatHook.contexts.at(-1)).toEqual({
    kind: 'session',
    day: '2026-11-16',
    programDayId: 'd1',
    sessionName: 'Bas du corps A',
    exerciseId: 'presse',
  })
})

test('l assistant de la séance s ouvre sans exercice, puis se referme', async () => {
  const user = userEvent.setup()
  render(<SessionPage date={mondayDate} />)

  await user.click(screen.getByRole('button', { name: 'Assistant' }))

  expect(chatHook.contexts.at(-1)).toMatchObject({ programDayId: 'd1', exerciseId: null })
  await user.click(screen.getByRole('button', { name: 'Fermer' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('un jour de repos, l assistant reste accessible', async () => {
  setHook({ day: null })
  const user = userEvent.setup()
  render(<SessionPage date={new Date('2026-11-20T18:00:00Z')} />)

  await user.click(screen.getByRole('button', { name: 'Assistant' }))

  expect(chatHook.contexts.at(-1)).toEqual({
    kind: 'session',
    day: '2026-11-20',
    programDayId: null,
    sessionName: null,
    exerciseId: null,
  })
})
