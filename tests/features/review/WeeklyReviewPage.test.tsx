import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { ReviewState } from '../../../src/features/review/useWeeklyReview'
import type { Signal } from '../../../src/lib/domain/signals'
import type { WeekStats } from '../../../src/lib/domain/weeklyReview'

const hook = vi.hoisted(() => ({ value: null as unknown as ReviewState }))
vi.mock('../../../src/features/review/useWeeklyReview', () => ({ useWeeklyReview: () => hook.value }))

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

import { WeeklyReviewPage } from '../../../src/features/review/WeeklyReviewPage'

const date = new Date('2026-12-21T09:00:00Z')

const stats: WeekStats = {
  from: '2026-12-14',
  to: '2026-12-20',
  sessions: { done: 3, planned: 4 },
  protein: { daysMet: 4, daysLogged: 5, targetG: 120 },
  weight: { averageKg: 90.2, trendKgPerWeek: -0.26 },
  waist: { lastCm: 95, deltaCm4Weeks: -1 },
  health: null,
}

const stagnation: Signal = {
  kind: 'stagnation',
  detail: { slug: 'presse-cuisses', exercise: 'Presse à cuisses', loadKg: 40, sessions: 3, since: '2026-11-30' },
}

const rationale = 'Trois séances à 40 kg sans valider : redescendre à 36 kg pour reconstruire.'
const deload = {
  id: 'p1',
  kind: 'load' as const,
  target: 'presse-cuisses',
  change: { loadKg: 36 },
  rationale,
  status: 'pending' as const,
  proposedOn: '2026-12-21',
}

const accept = vi.fn()
const refuse = vi.fn()
const retryGeneration = vi.fn()

function setHook(overrides: Partial<ReviewState> = {}) {
  hook.value = {
    loading: false,
    error: false,
    reload: vi.fn(),
    empty: false,
    firstReviewOn: null,
    stats,
    signals: [stagnation],
    names: { 'presse-cuisses': 'Presse à cuisses' },
    proposals: [deload],
    generating: false,
    generationError: null,
    retryGeneration,
    accept,
    refuse,
    ...overrides,
  }
}

beforeEach(() => {
  accept.mockReset()
  refuse.mockReset()
  retryGeneration.mockReset()
  chatHook.contexts.length = 0
  setHook()
})

const proposalCard = () => screen.getByRole('region', { name: /Presse à cuisses : 36 kg/ })

test('affiche séances réalisées, jours de cible protéines, poids moyen et tour de taille', () => {
  render(<WeeklyReviewPage date={date} />)

  const figures = screen.getByRole('region', { name: 'Chiffres de la semaine' })
  expect(figures).toHaveTextContent('Du 14/12 au 20/12')
  expect(figures).toHaveTextContent('Séances réalisées : 3 sur 4')
  expect(figures).toHaveTextContent('Cible protéines atteinte : 4 jours sur 5 saisis')
  expect(figures).toHaveTextContent('Poids moyen : 90,2 kg')
  expect(figures).toHaveTextContent('Tour de taille : 95 cm (−1 cm en 4 semaines)')
})

test('un historique vide affiche un état initial sans proposition', () => {
  setHook({ empty: true, signals: [], proposals: [] })

  render(<WeeklyReviewPage date={date} />)

  expect(screen.getByText(/premier bilan/i)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument()
})

test('les signaux de la semaine sont traduits en points d attention', () => {
  render(<WeeklyReviewPage date={date} />)

  expect(screen.getByText('Presse à cuisses : 3 séances de suite à 40 kg sans valider')).toBeInTheDocument()
})

test('les signaux santé rejoignent les points d attention', () => {
  const sleep: Signal = {
    kind: 'short_sleep',
    detail: { averageHours: 5.73, nightsMeasured: 3, shortNights: 3 },
  }
  setHook({ signals: [stagnation, sleep] })

  render(<WeeklyReviewPage date={date} />)

  expect(screen.getByText('Sommeil : 5 h 44 par nuit en moyenne, 3 nuits sous 6 h')).toBeInTheDocument()
})

test('chaque proposition affiche son raisonnement', () => {
  render(<WeeklyReviewPage date={date} />)

  expect(within(proposalCard()).getByText(rationale)).toBeInTheDocument()
})

test('accepter et refuser transmettent la décision', async () => {
  const user = userEvent.setup()
  render(<WeeklyReviewPage date={date} />)

  await user.click(within(proposalCard()).getByRole('button', { name: 'Accepter' }))
  await user.click(within(proposalCard()).getByRole('button', { name: 'Refuser' }))

  expect(accept).toHaveBeenCalledWith('p1')
  expect(refuse).toHaveBeenCalledWith('p1')
})

test('le bouton en discuter ouvre le chat avec la proposition en contexte', async () => {
  const user = userEvent.setup()
  render(<WeeklyReviewPage date={date} />)

  await user.click(within(proposalCard()).getByRole('button', { name: 'En discuter' }))

  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(chatHook.contexts.at(-1)).toEqual({
    kind: 'proposal',
    proposalId: 'p1',
    proposalKind: 'load',
    title: 'Charge de travail · Presse à cuisses : 36 kg',
    rationale,
  })
})

test('une proposition décidée affiche la décision au lieu des boutons', () => {
  setHook({ proposals: [{ ...deload, status: 'accepted' }] })

  render(<WeeklyReviewPage date={date} />)

  expect(within(proposalCard()).getByText(/Acceptée/)).toBeInTheDocument()
  expect(within(proposalCard()).queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument()
})

test('une erreur de décision s affiche sur la proposition', () => {
  setHook({ proposals: [{ ...deload, error: 'Le programme a changé il y a moins de deux semaines.' }] })

  render(<WeeklyReviewPage date={date} />)

  expect(within(proposalCard()).getByRole('alert')).toHaveTextContent('deux semaines')
})

test('pendant l analyse, un état d attente s affiche', () => {
  setHook({ generating: true, proposals: [] })

  render(<WeeklyReviewPage date={date} />)

  expect(screen.getByText(/Analyse de la semaine/)).toBeInTheDocument()
})

test('sans proposition, la page le dit', () => {
  setHook({ proposals: [] })

  render(<WeeklyReviewPage date={date} />)

  expect(screen.getByText(/Aucun ajustement proposé/)).toBeInTheDocument()
})

test('un échec de l analyse est signalé sans masquer les chiffres', () => {
  setHook({ generationError: 'L’analyse n’a pas abouti. Réessayez plus tard.', proposals: [] })

  render(<WeeklyReviewPage date={date} />)

  expect(screen.getByRole('alert')).toHaveTextContent('analyse')
  expect(screen.getByRole('region', { name: 'Chiffres de la semaine' })).toBeInTheDocument()
})

test('après un échec de l analyse, un bouton la relance', async () => {
  const user = userEvent.setup()
  setHook({ generationError: 'L’analyse de la semaine n’a pas abouti.', proposals: [] })
  render(<WeeklyReviewPage date={date} />)

  await user.click(screen.getByRole('button', { name: 'Relancer l’analyse' }))

  expect(retryGeneration).toHaveBeenCalledTimes(1)
})

test('la première semaine, la date du premier bilan est annoncée', () => {
  setHook({ empty: true, firstReviewOn: '2026-12-25', proposals: [] })

  render(<WeeklyReviewPage date={date} />)

  expect(screen.getByText(/premier bilan arrivera le 25\/12/i)).toBeInTheDocument()
})
