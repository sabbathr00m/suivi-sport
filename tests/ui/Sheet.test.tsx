import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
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
