import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { ChatContext, ChatState } from '../../../src/features/chat/types'

const hook = vi.hoisted(() => ({ value: null as unknown as ChatState }))

vi.mock('../../../src/features/chat/useChat', () => ({ useChat: () => hook.value }))

import { ChatPanel, QUICK_PROMPTS } from '../../../src/features/chat/ChatPanel'

const context: ChatContext = {
  kind: 'session',
  day: '2026-11-30',
  programDayId: 'd1',
  sessionName: 'Bas du corps A',
  exerciseId: 'ex-presse',
}

const proposal: ChatContext = {
  kind: 'proposal',
  proposalId: 'p1',
  proposalKind: 'load',
  title: 'Charge de travail · Presse à cuisses : 82,5 kg',
  rationale: 'Quatre séries validées.',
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

const renderPanel = (panelContext: ChatContext = context) =>
  render(<ChatPanel context={panelContext} title="Presse à cuisses" onClose={onClose} />)

test('le panneau est une feuille nommée par son titre', () => {
  renderPanel()

  expect(screen.getByRole('dialog', { name: 'Presse à cuisses' })).toHaveAttribute('aria-modal', 'true')
})

test('affiche les remplaçants du catalogue dès l’ouverture', () => {
  renderPanel()

  const dialog = screen.getByRole('dialog', { name: 'Presse à cuisses' })
  expect(within(dialog).getByRole('button', { name: 'Hack squat (machine)' })).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'Goblet squat (haltères)' })).toBeInTheDocument()
})

test('un remplaçant du catalogue s’envoie d’un geste', async () => {
  const user = userEvent.setup()
  renderPanel()

  await user.click(screen.getByRole('button', { name: 'Hack squat (machine)' }))

  expect(send).toHaveBeenCalledWith('Remplacer par Hack squat')
})

test('une amorce envoie son texte', async () => {
  const user = userEvent.setup()
  renderPanel()

  // Plus aucun jour n'est prévu (séance suivante, 30/11) : l'amorce « Séance manquée » n'a plus de sens.
  expect(QUICK_PROMPTS).toEqual(['Remplacer cet exercice', 'Écart au repas'])
  await user.click(screen.getByRole('button', { name: 'Remplacer cet exercice' }))

  expect(send).toHaveBeenCalledWith('Remplacer cet exercice')
})

test('les amorces disparaissent après le premier message', () => {
  setHook({ messages: [{ id: 'm1', role: 'user', content: 'La presse est prise' }] })

  renderPanel()

  expect(screen.queryByRole('button', { name: 'Remplacer cet exercice' })).not.toBeInTheDocument()
})

test('pas d’amorce de séance pour une proposition', () => {
  setHook({ exercise: null })

  renderPanel(proposal)

  expect(screen.queryByRole('button', { name: 'Remplacer cet exercice' })).not.toBeInTheDocument()
  expect(screen.getByText('Posez vos questions sur cette proposition, puis décidez dans le bilan.')).toBeInTheDocument()
})

test('envoie le message saisi puis vide le champ', async () => {
  const user = userEvent.setup()
  renderPanel()

  const field = screen.getByRole('textbox', { name: 'Message' })
  expect(field).toHaveAttribute('placeholder', 'Écrivez ou choisissez…')
  await user.type(field, 'La presse est prise')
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

test('une réponse en liste s’affiche en vraie liste ; un message de Brayan reste tel quel', () => {
  setHook({
    messages: [
      { id: 'm1', role: 'user', content: 'Un menu pour demain ?\n- sans poisson' },
      { id: 'm2', role: 'assistant', content: 'Pour demain :\n- Skyr 150 g : 15 g\n- Poulet 120 g : 36 g' },
    ],
  })

  renderPanel()

  const reply = screen.getByText('Pour demain :').closest('li')!
  const menu = within(reply).getByRole('list')
  expect(within(menu).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Skyr 150 g : 15 g',
    'Poulet 120 g : 36 g',
  ])
  const question = screen.getByText(/Un menu pour demain/).closest('li')!
  expect(within(question).queryByRole('list')).not.toBeInTheDocument()
})

test('une action proposée se confirme d’un geste', async () => {
  const user = userEvent.setup()
  setHook({
    messages: [
      { id: 'm1', role: 'user', content: 'Gros repas de famille ce midi' },
      {
        id: 'm2',
        role: 'assistant',
        content: 'Je peux noter un écart pour aujourd’hui.',
        action: { type: 'declare_deviation', status: 'proposed' },
      },
    ],
  })
  renderPanel()

  await user.click(screen.getByRole('button', { name: 'Déclarer un écart aujourd’hui' }))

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

  expect(screen.queryByRole('button', { name: /écart/i })).not.toBeInTheDocument()
  expect(screen.getByText(/C’est noté/)).toBeInTheDocument()
})

test('pendant l’attente de la réponse, rien ne part en double', () => {
  setHook({ pending: true })

  renderPanel()

  expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Remplacer cet exercice' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Hack squat (machine)' })).toBeDisabled()
  expect(screen.getByRole('status')).toHaveTextContent('L’assistant répond…')
})

test('une erreur s’affiche dans le panneau', () => {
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

// « Demander au coach » (11/12/2026) : la question proposée attend dans le champ, rien ne part seul.
const asked: ChatContext = {
  kind: 'session',
  day: '2026-11-30',
  programDayId: 'd1',
  sessionName: 'Bas du corps A',
  exerciseId: null,
  draft: 'Que dit ma variabilité cardiaque de ma récupération ?',
}

test('une question proposée attend dans le champ, à la place des amorces, sans partir seule', () => {
  setHook({ exercise: null })

  renderPanel(asked)

  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue(
    'Que dit ma variabilité cardiaque de ma récupération ?',
  )
  expect(screen.queryByRole('button', { name: 'Remplacer cet exercice' })).not.toBeInTheDocument()
  // Le champ ne montre qu'une ligne : la question se relit en entier dans la feuille.
  expect(
    screen.getByText(
      'Question proposée : « Que dit ma variabilité cardiaque de ma récupération ? » Modifiez-la dans le champ si besoin, puis envoyez-la.',
    ),
  ).toBeInTheDocument()
  expect(send).not.toHaveBeenCalled()
})

test('la question proposée part par « Envoyer », modifiée ou non, puis le champ se vide', async () => {
  const user = userEvent.setup()
  setHook({ exercise: null })
  renderPanel(asked)

  const field = screen.getByRole('textbox', { name: 'Message' })
  await user.clear(field)
  await user.type(field, 'Et ma fréquence au repos ?')
  await user.click(screen.getByRole('button', { name: 'Envoyer' }))

  expect(send).toHaveBeenCalledWith('Et ma fréquence au repos ?')
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('')
})

test('sans exercice ouvert, pas d’amorce « Remplacer cet exercice »', () => {
  setHook({ exercise: null })

  renderPanel({ ...context, exerciseId: null })

  expect(screen.queryByRole('button', { name: 'Remplacer cet exercice' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Écart au repas' })).toBeInTheDocument()
})

test('sans question proposée, le champ est vide et les amorces restent', () => {
  renderPanel({ ...asked, exerciseId: 'ex-presse', draft: undefined })

  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('')
  expect(screen.getByRole('button', { name: 'Remplacer cet exercice' })).toBeInTheDocument()
  expect(screen.queryByText(/^Question proposée/)).not.toBeInTheDocument()
})
