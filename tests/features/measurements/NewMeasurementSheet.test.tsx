import { cleanup, render, screen } from '@testing-library/react'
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
  // Deux pesées par jour (11/12/2026) : la note dit où va le poids, et ce que remplace une saisie.
  expect(
    screen.getByText(
      'Poids, tour de taille ou les deux. Avant midi, le poids compte comme pesée du matin, après comme pesée du soir, et remplace celui de la balance pour cette demi-journée. Une nouvelle saisie de mensurations remplace celle du jour.',
    ),
  ).toBeInTheDocument()
})

test('mesure : poids, tour de taille, ou les deux, dans des bornes plausibles', async () => {
  const { user, onSave } = show()

  await user.click(save())
  expect(screen.getByRole('alert')).toHaveTextContent('Indiquez votre poids, votre tour de taille, ou les deux.')

  // Les mensurations seules ne suffisent pas.
  await user.type(screen.getByLabelText('Bras (cm)'), '36,5')
  await user.click(save())
  expect(screen.getByRole('alert')).toHaveTextContent('Indiquez votre poids, votre tour de taille, ou les deux.')

  // « 845 » pour 84,5 : refusé, comme un poids nul.
  for (const typo of ['845', '0', 'abc', '29,9']) {
    await user.clear(screen.getByLabelText('Poids (kg)'))
    await user.type(screen.getByLabelText('Poids (kg)'), typo)
    await user.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez un poids entre 30 et 250 kg.')
    // « 250 kg » ne se coupe pas en fin de ligne.
    expect(screen.getByRole('alert').textContent).toContain('250\u00a0kg')
  }

  await user.clear(screen.getByLabelText('Poids (kg)'))
  for (const typo of ['915', '0', 'abc']) {
    await user.clear(screen.getByLabelText('Tour de taille (cm)'))
    await user.type(screen.getByLabelText('Tour de taille (cm)'), typo)
    await user.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez un tour de taille entre 40 et 200 cm.')
    expect(screen.getByRole('alert').textContent).toContain('200\u00a0cm')
  }

  expect(onSave).not.toHaveBeenCalled()
})

test('mesure : le poids seul', async () => {
  const { user, onSave } = show()

  await user.type(screen.getByLabelText('Poids (kg)'), '84')
  await user.click(save())

  expect(onSave).toHaveBeenCalledWith({ weightKg: 84, waistCm: null, armCm: null, thighCm: null, chestCm: null })
})

test('mesure : le tour de taille seul', async () => {
  const { user, onSave } = show()

  await user.type(screen.getByLabelText('Tour de taille (cm)'), '91,5')
  await user.click(save())

  expect(onSave).toHaveBeenCalledWith({ weightKg: null, waistCm: 91.5, armCm: null, thighCm: null, chestCm: null })
  expect(await screen.findByRole('status')).toHaveTextContent('Mesure enregistrée.')
})

test('mesure : les bornes de 30 à 250 kg et de 40 à 200 cm sont acceptées', async () => {
  for (const [weight, waist] of [
    ['30', '40'],
    ['250', '200'],
  ]) {
    const { user, onSave } = show()
    await user.type(screen.getByLabelText('Poids (kg)'), weight)
    await user.type(screen.getByLabelText('Tour de taille (cm)'), waist)
    await user.click(save())
    expect(onSave).toHaveBeenCalledWith({
      weightKg: Number(weight),
      waistCm: Number(waist),
      armCm: null,
      thighCm: null,
      chestCm: null,
    })
    cleanup()
  }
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
