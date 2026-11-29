import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { ChatContext, ChatState } from '../../../src/features/chat/types'

const hook = vi.hoisted(() => ({ value: null as unknown as ChatState }))

vi.mock('../../../src/features/chat/useChat', () => ({ useChat: () => hook.value }))

import { ChatPanel } from '../../../src/features/chat/ChatPanel'

const context: ChatContext = {
  kind: 'session',
  day: '2026-11-30',
  programDayId: 'd1',
  sessionName: 'Bas du corps A',
  exerciseId: 'ex-presse',
}

const hack = { slug: 'hack-squat', name: 'Hack squat', muscleGroup: 'Quadriceps', equipment: 'Machine' }
const goblet = { slug: 'goblet-squat', name: 'Goblet squat', muscleGroup: 'Quadriceps', equipment: 'Haltères' }

const send = vi.fn()
const confirm = vi.fn()
const onClose = vi.fn()

function setHook(overrides: Partial<ChatState> = {}) {
  hook.value = {
    loading: false,
    exercise: {
      slug: 'presse-cuisses',
      name: 'Presse à cuisses',
      muscleGroup: 'Quadriceps',
      equipment: 'Machine',
      alternatives: [hack, goblet],
    },
    messages: [],
    pending: false,
    error: null,
    send,
    confirm,
    ...overrides,
  }
}

beforeEach(() => {
  send.mockReset()
  confirm.mockReset()
  onClose.mockReset()
  setHook()
})

const renderPanel = () =>
  render(<ChatPanel context={context} title="Presse à cuisses" onClose={onClose} />)

test('affiche les remplaçants du catalogue dès l ouverture', () => {
  renderPanel()

  const dialog = screen.getByRole('dialog', { name: /Presse à cuisses/ })
  expect(within(dialog).getByText(/Hack squat/)).toBeInTheDocument()
  expect(within(dialog).getByText(/Goblet squat/)).toBeInTheDocument()
})

test('envoie le message saisi puis vide le champ', async () => {
  const user = userEvent.setup()
  renderPanel()

  await user.type(screen.getByRole('textbox', { name: 'Message' }), 'La presse est prise')
  await user.click(screen.getByRole('button', { name: 'Envoyer' }))

  expect(send).toHaveBeenCalledWith('La presse est prise')
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('')
})

test('affiche la conversation et le remplaçant retenu', () => {
  setHook({
    messages: [
      { id: 'm1', role: 'user', content: 'La presse est prise' },
      { id: 'm2', role: 'assistant', content: 'Prends le hack squat.', replacement: hack },
    ],
  })

  renderPanel()

  expect(screen.getByText('La presse est prise')).toBeInTheDocument()
  expect(screen.getByText('Prends le hack squat.')).toBeInTheDocument()
  expect(screen.getByText(/Remplaçant : Hack squat/)).toBeInTheDocument()
})

test('une action proposée se confirme d un geste', async () => {
  const user = userEvent.setup()
  setHook({
    messages: [
      { id: 'm1', role: 'user', content: 'Je ne viendrai pas ce soir' },
      {
        id: 'm2',
        role: 'assistant',
        content: 'Je peux noter la séance comme manquée.',
        action: { type: 'declare_missed_session', status: 'proposed' },
      },
    ],
  })
  renderPanel()

  await user.click(screen.getByRole('button', { name: 'Marquer la séance comme manquée' }))

  expect(confirm).toHaveBeenCalledWith('m2')
})

test('une action enregistrée ne se propose plus', () => {
  setHook({
    messages: [
      {
        id: 'm2',
        role: 'assistant',
        content: 'Je peux noter un écart.',
        action: { type: 'declare_deviation', status: 'done' },
      },
    ],
  })

  renderPanel()

  expect(screen.queryByRole('button', { name: /écart/ })).not.toBeInTheDocument()
  expect(screen.getByText(/C’est noté/)).toBeInTheDocument()
})

test('pendant l attente de la réponse, l envoi est désactivé', () => {
  setHook({ pending: true })

  renderPanel()

  expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled()
})

test('une erreur s affiche dans le panneau', () => {
  setHook({ error: 'L’assistant ne répond pas. Vérifiez le réseau, puis réessayez.' })

  renderPanel()

  expect(screen.getByRole('alert')).toHaveTextContent('réseau')
})

test('le bouton fermer ferme le panneau', async () => {
  const user = userEvent.setup()
  renderPanel()

  await user.click(screen.getByRole('button', { name: 'Fermer' }))

  expect(onClose).toHaveBeenCalled()
})
