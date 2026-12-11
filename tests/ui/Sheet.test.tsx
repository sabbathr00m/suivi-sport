import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, onTestFinished, test, vi } from 'vitest'
import { Sheet } from '../../src/ui/Sheet'

test('la feuille reçoit le focus et se nomme par son titre', () => {
  render(
    <Sheet title="Profil" onClose={vi.fn()}>
      <input aria-label="Champ" />
    </Sheet>,
  )

  expect(screen.getByRole('dialog', { name: 'Profil' })).toHaveAttribute('aria-modal', 'true')
  expect(screen.getByLabelText('Champ')).toHaveFocus()
})

test('Échap et Fermer appellent onClose', async () => {
  const user = userEvent.setup()
  const onClose = vi.fn()
  render(
    <Sheet title="Profil" onClose={onClose}>
      <p>Contenu</p>
    </Sheet>,
  )

  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'Fermer' }))
  expect(onClose).toHaveBeenCalledTimes(2)
})

function Harness() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Ouvrir
      </button>
      {open && (
        <Sheet title="Profil" onClose={() => setOpen(false)}>
          <input aria-label="Champ" />
        </Sheet>
      )}
    </>
  )
}

test('le focus revient au déclencheur et la page défile de nouveau', async () => {
  const user = userEvent.setup()
  render(<Harness />)

  await user.click(screen.getByRole('button', { name: 'Ouvrir' }))
  expect(document.body.style.overflow).toBe('hidden')

  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Ouvrir' })).toHaveFocus()
  expect(document.body.style.overflow).toBe('')
})

// Deux feuilles ouvertes en même temps, la première ouverte fermée la première, comme l'assistant
// puis le profil revenu sous lui au retour du mode séance : la page reste figée tant qu'il en reste
// une, puis retrouve le défilement d'avant la première (relecture finale du 05/12, SHELL-1).
function TwoSheets() {
  const [profile, setProfile] = useState(false)
  const [assistant, setAssistant] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setAssistant(true)}>
        Ouvrir l’assistant
      </button>
      <button type="button" onClick={() => setProfile(true)}>
        Ouvrir le profil
      </button>
      {/* Comme dans la coquille, le profil se place sous l'assistant. */}
      {profile && (
        <Sheet title="Profil" onClose={() => setProfile(false)}>
          <p>Compte</p>
        </Sheet>
      )}
      {assistant && (
        <Sheet title="Assistant" onClose={() => setAssistant(false)}>
          <p>Conversation</p>
        </Sheet>
      )}
    </>
  )
}

test.each([
  { before: '', label: 'sans style posé avant' },
  { before: 'auto', label: 'avec « auto » posé avant' },
])(
  'deux feuilles, la première ouverte fermée la première : figée tant qu’il en reste une, la page défile de nouveau une fois les deux fermées ($label)',
  async ({ before }) => {
    // La valeur posée avant la première feuille ne passe pas aux tests suivants.
    onTestFinished(() => {
      document.body.style.overflow = ''
    })
    const user = userEvent.setup()
    document.body.style.overflow = before
    render(<TwoSheets />)

    await user.click(screen.getByRole('button', { name: 'Ouvrir l’assistant' }))
    await user.click(screen.getByRole('button', { name: 'Ouvrir le profil' }))
    expect(document.body.style.overflow).toBe('hidden')

    await user.click(within(screen.getByRole('dialog', { name: 'Assistant' })).getByRole('button', { name: 'Fermer' }))
    const whileOneOpen = document.body.style.overflow
    await user.click(within(screen.getByRole('dialog', { name: 'Profil' })).getByRole('button', { name: 'Fermer' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect({ whileOneOpen, afterBoth: document.body.style.overflow }).toEqual({ whileOneOpen: 'hidden', afterBoth: before })
  },
)

// Explication d'un chiffre (item 8, 11/12/2026) : une feuille qui se lit avant d'agir place le
// focus sur son panneau, nommé par son titre, et non sur son bouton du pied ; un lecteur d'écran
// lit le texte avant « Demander au coach », et Entrée n'ouvre pas le chat par mégarde.
test('avec initialFocus « panel », le focus va au panneau plutôt qu’au premier bouton', () => {
  const footer = <button type="button">Demander au coach</button>
  const byDefault = render(
    <Sheet title="Pas" onClose={vi.fn()} footer={footer}>
      <p>Explication</p>
    </Sheet>,
  )
  // Par défaut, rien ne change : le premier élément focalisable, ici le bouton du pied.
  expect(screen.getByRole('button', { name: 'Demander au coach' })).toHaveFocus()
  byDefault.unmount()

  render(
    <Sheet title="Pas" onClose={vi.fn()} initialFocus="panel" footer={footer}>
      <p>Explication</p>
    </Sheet>,
  )
  expect(screen.getByRole('dialog', { name: 'Pas' })).toHaveFocus()
  expect(screen.getByRole('button', { name: 'Demander au coach' })).not.toHaveFocus()
})
