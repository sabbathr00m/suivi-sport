import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { SessionRecord } from '../../../src/lib/domain/signals'
import { sessionsPerWeek } from '../../../src/lib/domain/training'

const hooks = vi.hoisted(() => ({ useProgram: vi.fn(), fetchTrainingHistory: vi.fn() }))

vi.mock('../../../src/features/session/useProgram', () => ({ useProgram: hooks.useProgram }))
vi.mock('../../../src/features/session/sessionApi', () => ({ fetchTrainingHistory: hooks.fetchTrainingHistory }))

import { TrainingDetail } from '../../../src/features/browse/TrainingDetail'
import { ExplainContext } from '../../../src/features/explain/explainContext'

// Lundi 30 novembre 2026, 8 h à Paris.
const date = new Date('2026-11-30T07:00:00Z')

const DAYS = [1, 2, 3, 4].map((weekday) => ({ id: `d${weekday}`, weekday, name: `Jour ${weekday}`, exerciseCount: 5 }))
// Programme commencé le 26 octobre ; semaine du 23 novembre : lundi, mercredi et jeudi faits.
const SESSIONS: SessionRecord[] = [
  { day: '2026-10-26', programDayId: 'd1', status: 'done' },
  { day: '2026-11-16', programDayId: 'd1', status: 'done' },
  { day: '2026-11-18', programDayId: 'd3', status: 'done' },
  { day: '2026-11-23', programDayId: 'd1', status: 'done' },
  { day: '2026-11-25', programDayId: 'd3', status: 'done' },
  { day: '2026-11-26', programDayId: 'd4', status: 'partial' },
]

const sets = (exerciseId: string, sessionDate: string, loadKg: number, reps: number[]) =>
  reps.map((count) => ({ exerciseId, sessionDate, loadKg, reps: count }))

const HISTORY = {
  sets: [
    ...sets('presse', '2026-11-16', 80, [10, 10, 10, 10]),
    ...sets('presse', '2026-11-23', 82.5, [10, 10, 10, 10]),
    ...sets('fentes', '2026-11-18', 10, [10, 10, 10]),
    ...sets('fentes', '2026-11-25', 12, [10, 9, 8]),
  ],
  names: { presse: 'Presse à cuisses', fentes: 'Fentes marchées haltères' },
  equipment: { presse: 'Machine', fentes: 'Haltères' },
}

beforeEach(() => {
  hooks.useProgram.mockReset()
  hooks.fetchTrainingHistory.mockReset()
  hooks.useProgram.mockReturnValue({ loading: false, error: false, days: DAYS, sessions: SESSIONS, reload: vi.fn() })
  hooks.fetchTrainingHistory.mockResolvedValue(HISTORY)
})

const show = () => render(<TrainingDetail date={date} backLabel="Parcourir" onBack={vi.fn()} />)

test('entraînement : les séances faites par semaine, sur 8 semaines', async () => {
  show()

  expect(screen.getByRole('heading', { level: 1, name: 'Entraînement' })).toBeInTheDocument()
  await screen.findByRole('region', { name: 'Presse à cuisses' })
  const weeks = sessionsPerWeek(SESSIONS, [1, 2, 3, 4], '2026-11-30')
  const lastFull = weeks[6]
  expect(document.querySelectorAll('[data-bar]')).toHaveLength(8)
  expect(screen.getByText(`semaine du 23 novembre : ${lastFull.done} sur ${lastFull.planned}`)).toBeInTheDocument()
})

test('entraînement : une courbe par exercice travaillé, et sa dernière séance', async () => {
  show()

  const press = await screen.findByRole('region', { name: 'Presse à cuisses' })
  expect(within(press).getByRole('img')).toBeInTheDocument()
  expect(within(press).getByText('Lundi 23 novembre · 4 × 10 à 82,5 kg')).toBeInTheDocument()

  const lunges = screen.getByRole('region', { name: 'Fentes marchées haltères' })
  expect(
    within(lunges).getByText('Mercredi 25 novembre · 3 séries de 8 à 10 répétitions, 12 kg par haltère'),
  ).toBeInTheDocument()
  // Les 8 semaines du graphique des séances, la semaine en cours comprise.
  expect(hooks.fetchTrainingHistory).toHaveBeenCalledWith('2026-10-12')
})

test('entraînement : état vide avant la première séance', async () => {
  hooks.useProgram.mockReturnValue({ loading: false, error: false, days: DAYS, sessions: [], reload: vi.fn() })
  hooks.fetchTrainingHistory.mockResolvedValue({ sets: [], names: {}, equipment: {} })

  show()

  expect(await screen.findByText('Vos charges apparaîtront après votre première séance.')).toBeInTheDocument()
})

test('lecture en échec : le message, sans rien inventer', async () => {
  hooks.fetchTrainingHistory.mockRejectedValue(new Error('Failed to fetch'))

  show()

  expect(await screen.findByRole('alert')).toHaveTextContent('Les charges n’ont pas pu être lues.')
  expect(document.body.textContent).not.toMatch(/NaN|undefined/)
})

// Explication de chaque chiffre (item 8, 11/12/2026) : le coach reçoit déjà les séances et les
// charges ; leur « i » ne transmet aucun chiffre, et les régions gardent le nom de leur titre.
test('dans l’app, les séances par semaine et les charges ont chacune leur « i », sans chiffre transmis', async () => {
  const user = userEvent.setup()
  const explain = vi.fn()
  render(
    <ExplainContext.Provider value={explain}>
      <TrainingDetail date={date} backLabel="Parcourir" onBack={vi.fn()} />
    </ExplainContext.Provider>,
  )
  await screen.findByRole('region', { name: 'Presse à cuisses' })

  const weeks = screen.getByRole('region', { name: 'Séances par semaine' })
  await user.click(within(weeks).getByRole('button', { name: 'Comprendre : Séances de la semaine' }))
  const loads = screen.getByRole('region', { name: 'Charges par exercice' })
  await user.click(within(loads).getByRole('button', { name: 'Comprendre : Charges' }))

  expect(explain.mock.calls.map(([request]) => request)).toEqual([
    { topic: 'seances-semaine', shown: null },
    { topic: 'charges', shown: null },
  ])
})
