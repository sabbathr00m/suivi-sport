import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

const chat = vi.hoisted(() => ({
  ask: vi.fn(),
  saveMessages: vi.fn(),
  fetchExerciseContext: vi.fn(),
}))
const nutrition = vi.hoisted(() => ({ declareDeviation: vi.fn() }))

vi.mock('../../../src/features/chat/chatApi', () => chat)
vi.mock('../../../src/features/nutrition/nutritionApi', () => nutrition)

import type { ChatContext } from '../../../src/features/chat/types'
import { useChat } from '../../../src/features/chat/useChat'

const hack = { slug: 'hack-squat', name: 'Hack squat', muscleGroup: 'Quadriceps', equipment: 'Machine' }
const goblet = { slug: 'goblet-squat', name: 'Goblet squat', muscleGroup: 'Quadriceps', equipment: 'Haltères' }
const presse = {
  slug: 'presse-cuisses',
  name: 'Presse à cuisses',
  muscleGroup: 'Quadriceps',
  equipment: 'Machine',
  alternatives: [hack, goblet],
}

const fromExercise: ChatContext = {
  kind: 'session',
  day: '2026-11-30',
  programDayId: 'd1',
  sessionName: 'Bas du corps A',
  exerciseId: 'ex-presse',
}

const answer = (overrides: Record<string, unknown> = {}) => ({
  reply: 'Prends le hack squat.',
  replacement: hack,
  action: 'none',
  ...overrides,
})

beforeEach(() => {
  Object.values({ ...chat, ...nutrition }).forEach((fn) => fn.mockReset())
  chat.fetchExerciseContext.mockResolvedValue(presse)
  chat.ask.mockResolvedValue(answer())
  chat.saveMessages.mockResolvedValue(undefined)
  nutrition.declareDeviation.mockResolvedValue(undefined)
})

async function ready(context: ChatContext = fromExercise) {
  const view = renderHook(() => useChat(context))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  return view
}

test('le chat ouvert depuis un exercice charge ses alternatives', async () => {
  const { result } = await ready()

  expect(chat.fetchExerciseContext).toHaveBeenCalledWith('ex-presse')
  expect(result.current.exercise?.alternatives).toEqual([hack, goblet])
})

test('le chat ouvert depuis un exercice transmet son nom et ses alternatives', async () => {
  const { result } = await ready()

  await act(() => result.current.send('La presse est prise'))

  expect(chat.ask).toHaveBeenCalledWith({
    message: 'La presse est prise',
    history: [],
    context: { kind: 'session', day: '2026-11-30', sessionName: 'Bas du corps A', exercise: presse },
  })
})

test('la réponse s affiche après la question', async () => {
  const { result } = await ready()

  await act(() => result.current.send('La presse est prise'))

  expect(result.current.messages).toMatchObject([
    { role: 'user', content: 'La presse est prise' },
    { role: 'assistant', content: 'Prends le hack squat.', replacement: hack },
  ])
})

test('les messages sont persistés dans chat_messages', async () => {
  const { result } = await ready()

  await act(() => result.current.send('La presse est prise'))

  expect(chat.saveMessages).toHaveBeenCalledWith(
    [
      { role: 'user', content: 'La presse est prise' },
      { role: 'assistant', content: 'Prends le hack squat.' },
    ],
    null,
  )
})

test('les échanges précédents sont transmis avec le message suivant', async () => {
  const { result } = await ready()

  await act(() => result.current.send('La presse est prise'))
  await act(() => result.current.send('Et s il est pris aussi ?'))

  expect(chat.ask).toHaveBeenLastCalledWith(
    expect.objectContaining({
      message: 'Et s il est pris aussi ?',
      history: [
        { role: 'user', content: 'La presse est prise' },
        { role: 'assistant', content: 'Prends le hack squat.' },
      ],
    }),
  )
})

test('un message vide n est pas envoyé', async () => {
  const { result } = await ready()

  await act(() => result.current.send('   '))

  expect(chat.ask).not.toHaveBeenCalled()
  expect(result.current.messages).toEqual([])
})

test('un échec réseau garde la question et signale l erreur', async () => {
  chat.ask.mockRejectedValue(new Error('réseau'))
  const { result } = await ready()

  await act(() => result.current.send('La presse est prise'))

  expect(result.current.messages).toMatchObject([{ role: 'user', content: 'La presse est prise' }])
  expect(result.current.error).toMatch(/réseau/)
  expect(chat.saveMessages).not.toHaveBeenCalled()
})

test('une action que l app ne connaît pas, comme l ancienne séance manquée, n est pas proposée', async () => {
  chat.ask.mockResolvedValue(
    answer({
      reply: 'Je peux noter la séance de ce soir comme manquée.',
      replacement: null,
      action: 'declare_missed_session',
    }),
  )
  const { result } = await ready()

  await act(() => result.current.send('Je ne pourrai pas venir ce soir'))

  expect(result.current.messages[1]).toMatchObject({ content: 'Je peux noter la séance de ce soir comme manquée.' })
  expect(result.current.messages[1].action).toBeUndefined()
})

test('une déclaration d écart n est enregistrée qu après confirmation', async () => {
  chat.ask.mockResolvedValue(
    answer({ reply: 'Je peux noter un écart.', replacement: null, action: 'declare_deviation' }),
  )
  const { result } = await ready()
  await act(() => result.current.send('Gros repas de famille ce midi'))

  expect(result.current.messages[1].action).toMatchObject({ type: 'declare_deviation', status: 'proposed' })
  expect(nutrition.declareDeviation).not.toHaveBeenCalled()
})

test('un écart confirmé est enregistré pour le jour du chat', async () => {
  chat.ask.mockResolvedValue(
    answer({ reply: 'Je peux noter un écart.', replacement: null, action: 'declare_deviation' }),
  )
  const { result } = await ready()
  await act(() => result.current.send('Gros repas de famille ce midi'))

  await act(() => result.current.confirm(result.current.messages[1].id))

  expect(nutrition.declareDeviation).toHaveBeenCalledWith('2026-11-30')
  expect(result.current.messages[1].action?.status).toBe('done')
})

test('une confirmation qui échoue peut être retentée', async () => {
  chat.ask.mockResolvedValue(
    answer({ reply: 'Je peux noter un écart.', replacement: null, action: 'declare_deviation' }),
  )
  nutrition.declareDeviation.mockRejectedValueOnce(new Error('réseau'))
  const { result } = await ready()
  await act(() => result.current.send('Gros repas ce midi'))

  await act(() => result.current.confirm(result.current.messages[1].id))
  expect(result.current.messages[1].action?.status).toBe('failed')

  await act(() => result.current.confirm(result.current.messages[1].id))
  expect(result.current.messages[1].action?.status).toBe('done')
})

test('si les alternatives ne se chargent pas, le chat reste utilisable sans elles', async () => {
  chat.fetchExerciseContext.mockRejectedValue(new Error('réseau'))
  const { result } = await ready()

  await act(() => result.current.send('La presse est prise'))

  expect(result.current.exercise).toBeNull()
  expect(chat.ask).toHaveBeenCalledWith(
    expect.objectContaining({ context: expect.objectContaining({ exercise: null }) }),
  )
})

test('ouvert hors exercice, le chat n a pas d exercice en contexte', async () => {
  const { result } = await ready({ ...fromExercise, exerciseId: null })

  await act(() => result.current.send('Je ne viendrai pas ce soir'))

  expect(chat.fetchExerciseContext).not.toHaveBeenCalled()
  expect(chat.ask).toHaveBeenCalledWith(
    expect.objectContaining({ context: expect.objectContaining({ exercise: null }) }),
  )
})

const fromProposal: ChatContext = {
  kind: 'proposal',
  proposalId: 'p1',
  proposalKind: 'load',
  title: 'Charge de travail · Presse à cuisses : 36 kg',
  rationale: 'Trois séances à 40 kg sans valider : redescendre à 36 kg.',
}

test('ouvert sur une proposition, le chat la transmet et y rattache les messages', async () => {
  chat.ask.mockResolvedValue(answer({ reply: 'Pour refaire toutes les séries.', replacement: null }))
  const { result } = await ready(fromProposal)

  await act(() => result.current.send('Pourquoi baisser ?'))

  expect(chat.fetchExerciseContext).not.toHaveBeenCalled()
  expect(chat.ask).toHaveBeenCalledWith({
    message: 'Pourquoi baisser ?',
    history: [],
    context: {
      kind: 'proposal',
      proposal: {
        kind: 'load',
        title: 'Charge de travail · Presse à cuisses : 36 kg',
        rationale: 'Trois séances à 40 kg sans valider : redescendre à 36 kg.',
      },
    },
  })
  expect(chat.saveMessages).toHaveBeenCalledWith(expect.any(Array), 'p1')
})

test('une question proposée ne part jamais seule, ni vers le serveur', async () => {
  const { result } = await ready({ ...fromExercise, exerciseId: null, draft: 'Que dit ma variabilité cardiaque ?' })

  expect(chat.ask).not.toHaveBeenCalled()

  await act(() => result.current.send('Autre question'))

  expect(chat.ask).toHaveBeenCalledWith({
    message: 'Autre question',
    history: [],
    context: { kind: 'session', day: '2026-11-30', sessionName: 'Bas du corps A', exercise: null },
  })
})
