import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { MealTimeSheet } from '../../../src/features/nutrition/MealTimeSheet'

// Heure des repas (11/12/2026) : la feuille « Heure du repas », ouverte depuis une saisie du jour.

const onSave = vi.fn()
const onClose = vi.fn()

beforeEach(() => {
  onSave.mockReset()
  onClose.mockReset()
})

test('la feuille nomme le repas et propose son heure', () => {
  render(<MealTimeSheet entry={{ label: 'Skyr', grams: 15, time: '08:15' }} onSave={onSave} onClose={onClose} />)

  const sheet = screen.getByRole('dialog', { name: 'Heure du repas' })
  expect(within(sheet).getByText('Skyr, 15 g')).toBeInTheDocument()
  expect(within(sheet).getByLabelText('Heure')).toHaveValue('08:15')
  expect(within(sheet).getByLabelText('Heure')).toHaveAttribute('type', 'time')
})

test('« Enregistrer » donne la nouvelle heure', async () => {
  const user = userEvent.setup()
  render(<MealTimeSheet entry={{ label: 'Skyr', grams: 15, time: '08:15' }} onSave={onSave} onClose={onClose} />)

  const field = screen.getByLabelText('Heure')
  await user.clear(field)
  await user.type(field, '09:45')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect(onSave).toHaveBeenCalledWith('09:45')
  expect(onSave).toHaveBeenCalledTimes(1)
})

test('un repas sans heure attend qu’on en choisisse une', async () => {
  const user = userEvent.setup()
  render(<MealTimeSheet entry={{ label: 'Omelette', grams: 25 }} onSave={onSave} onClose={onClose} />)

  expect(screen.getByLabelText('Heure')).toHaveValue('')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect(screen.getByRole('alert')).toHaveTextContent('Indiquez l’heure du repas, par exemple 12 h 30.')
  expect(onSave).not.toHaveBeenCalled()

  // Le message s'efface dès qu'on touche au champ.
  await user.type(screen.getByLabelText('Heure'), '07:30')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(onSave).toHaveBeenCalledWith('07:30')
})

test('des secondes rendues par le champ ne comptent pas : l’heure et les minutes seules', async () => {
  const user = userEvent.setup()
  render(<MealTimeSheet entry={{ label: 'Skyr', grams: 15 }} onSave={onSave} onClose={onClose} />)

  fireEvent.change(screen.getByLabelText('Heure'), { target: { value: '09:45:30' } })
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect(onSave).toHaveBeenCalledWith('09:45')
})

test('fermer la feuille n’enregistre rien', async () => {
  const user = userEvent.setup()
  render(<MealTimeSheet entry={{ label: 'Skyr', grams: 15, time: '08:15' }} onSave={onSave} onClose={onClose} />)

  await user.click(screen.getByRole('button', { name: 'Fermer' }))

  expect(onClose).toHaveBeenCalled()
  expect(onSave).not.toHaveBeenCalled()
})
