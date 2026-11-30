import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { NewMeasurementSheet } from '../../../src/features/measurements/NewMeasurementSheet'

// Lundi 30 novembre 2026, 8 h à Paris.
const date = new Date('2026-11-30T07:00:00Z')

function show(onSave = vi.fn().mockResolvedValue(true), onClose = vi.fn()) {
  const user = userEvent.setup()
  render(<NewMeasurementSheet date={date} onSave={onSave} onClose={onClose} />)
  return { user, onSave, onClose }
}

const save = () => screen.getByRole('button', { name: 'Enregistrer la mesure' })

test('la feuille du jour : poids, tour de taille, mensurations facultatives', () => {
  show()

  expect(screen.getByRole('dialog', { name: 'Nouvelle mesure' })).toBeInTheDocument()
  expect(screen.getByText('Lundi 30 novembre')).toBeInTheDocument()
  for (const label of ['Poids (kg)', 'Tour de taille (cm)', 'Bras (cm)', 'Cuisse (cm)', 'Poitrine (cm)']) {
    expect(screen.getByLabelText(label)).toBeInTheDocument()
  }
  expect(screen.getByText('Mensurations · facultatif')).toBeInTheDocument()
  expect(screen.getByText('Une mesure par jour : une nouvelle saisie aujourd’hui remplace la précédente.')).toBeInTheDocument()
})

test('mesure : poids et tour de taille obligatoires', async () => {
  const { user, onSave } = show()

  await user.type(screen.getByLabelText('Poids (kg)'), '84')
  await user.click(save())
  expect(screen.getByRole('alert')).toHaveTextContent('Indiquez votre tour de taille en cm, supérieur à 0.')

  await user.clear(screen.getByLabelText('Poids (kg)'))
  await user.type(screen.getByLabelText('Tour de taille (cm)'), '91,5')
  await user.click(save())
  expect(screen.getByRole('alert')).toHaveTextContent('Indiquez votre poids en kg, supérieur à 0.')

  expect(onSave).not.toHaveBeenCalled()
})

test('mesure : facultatives vides ou positives', async () => {
  const { user, onSave } = show()

  await user.type(screen.getByLabelText('Poids (kg)'), '84')
  await user.type(screen.getByLabelText('Tour de taille (cm)'), '91,5')
  await user.type(screen.getByLabelText('Bras (cm)'), '0')
  await user.click(save())
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Les mesures optionnelles doivent être des nombres supérieurs à 0, ou rester vides.',
  )
  expect(onSave).not.toHaveBeenCalled()

  await user.clear(screen.getByLabelText('Bras (cm)'))
  await user.type(screen.getByLabelText('Bras (cm)'), '36,5')
  await user.click(save())

  expect(onSave).toHaveBeenCalledWith({ weightKg: 84, waistCm: 91.5, armCm: 36.5, thighCm: null, chestCm: null })
})

test('mesure enregistrée annoncée, puis la feuille se ferme', async () => {
  const { user, onClose } = show()

  await user.type(screen.getByLabelText('Poids (kg)'), '84')
  await user.type(screen.getByLabelText('Tour de taille (cm)'), '91,5')
  await user.click(save())

  expect(await screen.findByRole('status')).toHaveTextContent('Mesure enregistrée.')
  await user.click(screen.getByRole('button', { name: 'Terminé' }))
  expect(onClose).toHaveBeenCalled()
})

test('échec d’enregistrement : le message, et la saisie reste pour réessayer', async () => {
  const { user } = show(vi.fn().mockResolvedValue(false))

  await user.type(screen.getByLabelText('Poids (kg)'), '84')
  await user.type(screen.getByLabelText('Tour de taille (cm)'), '91,5')
  await user.click(save())

  expect(await screen.findByRole('alert')).toHaveTextContent('La mesure n’a pas été enregistrée.')
  expect(screen.getByLabelText('Poids (kg)')).toHaveValue('84')
  expect(save()).toBeInTheDocument()
})
