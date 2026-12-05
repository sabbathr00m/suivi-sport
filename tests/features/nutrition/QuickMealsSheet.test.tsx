import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { QuickMealsSheet } from '../../../src/features/nutrition/QuickMealsSheet'

const MEALS = [
  { label: 'Shaker', grams: 25 },
  { label: 'Skyr', grams: 15 },
]

test('feuille des repas : ajouter et supprimer', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn(() => true)
  render(<QuickMealsSheet meals={MEALS} onChange={onChange} onClose={vi.fn()} />)

  expect(screen.getByRole('dialog', { name: 'Repas récurrents' })).toBeInTheDocument()
  await user.type(screen.getByLabelText('Nom du repas'), 'Poulet')
  await user.type(screen.getByLabelText('Protéines (g)'), '35')
  await user.click(screen.getByRole('button', { name: 'Ajouter ce repas' }))

  expect(onChange).toHaveBeenLastCalledWith([...MEALS, { label: 'Poulet', grams: 35 }])
  expect(screen.getByLabelText('Nom du repas')).toHaveValue('')

  await user.click(screen.getByRole('button', { name: 'Supprimer le repas Skyr' }))

  expect(onChange).toHaveBeenLastCalledWith([{ label: 'Shaker', grams: 25 }])
})

test('un repas sans nom ou sans grammes est refusé', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<QuickMealsSheet meals={MEALS} onChange={onChange} onClose={vi.fn()} />)

  await user.type(screen.getByLabelText('Nom du repas'), 'Poulet')
  await user.type(screen.getByLabelText('Protéines (g)'), '0')
  await user.click(screen.getByRole('button', { name: 'Ajouter ce repas' }))

  expect(screen.getByRole('alert')).toHaveTextContent('Indiquez un nom et un nombre de grammes supérieur à 0.')
  expect(onChange).not.toHaveBeenCalled()
})

test('une liste refusée, jamais lue jusqu’ici, garde le repas saisi et le dit', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn(() => false)
  render(<QuickMealsSheet meals={[]} onChange={onChange} onClose={vi.fn()} />)

  await user.type(screen.getByLabelText('Nom du repas'), 'Poulet')
  await user.type(screen.getByLabelText('Protéines (g)'), '35')
  await user.click(screen.getByRole('button', { name: 'Ajouter ce repas' }))

  expect(onChange).toHaveBeenCalledWith([{ label: 'Poulet', grams: 35 }])
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Liste non enregistrée : elle n’est pas encore chargée. Vérifiez le réseau, puis réessayez.',
  )
  expect(screen.getByLabelText('Nom du repas')).toHaveValue('Poulet')
  expect(screen.getByLabelText('Protéines (g)')).toHaveValue('35')
})

test('aucun repas : la feuille invite à créer le premier', () => {
  render(<QuickMealsSheet meals={[]} onChange={vi.fn()} onClose={vi.fn()} />)

  expect(screen.getByText('Aucun repas récurrent pour l’instant.')).toBeInTheDocument()
})

test('la feuille se ferme', async () => {
  const user = userEvent.setup()
  const onClose = vi.fn()
  render(<QuickMealsSheet meals={MEALS} onChange={vi.fn()} onClose={onClose} />)

  await user.click(screen.getByRole('button', { name: 'Fermer' }))

  expect(onClose).toHaveBeenCalled()
})
