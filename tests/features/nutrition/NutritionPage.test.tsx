import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  fetchProfile: vi.fn(),
  fetchDay: vi.fn(),
  saveDay: vi.fn(),
  saveQuickMeals: vi.fn(),
}))

vi.mock('../../../src/features/nutrition/nutritionApi', () => api)

import { NutritionPage } from '../../../src/features/nutrition/NutritionPage'

// Mercredi 18 novembre 2026, 13h à Paris.
const date = new Date('2026-11-18T12:00:00Z')

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchProfile.mockResolvedValue({
    proteinTargetG: 120,
    quickMeals: [
      { label: 'Skyr', grams: 20 },
      { label: 'Poulet riz', grams: 45 },
    ],
  })
  api.fetchDay.mockResolvedValue(null)
  api.saveDay.mockResolvedValue(undefined)
  api.saveQuickMeals.mockResolvedValue(undefined)
})

async function ready() {
  const user = userEvent.setup()
  render(<NutritionPage date={date} />)
  await screen.findByLabelText('Total du jour')
  return user
}

const total = () => screen.getByLabelText('Total du jour')

test('un clic sur un repas récurrent ajoute ses grammes au total du jour', async () => {
  const user = await ready()

  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))
  await user.click(screen.getByRole('button', { name: 'Poulet riz, 45 g' }))

  expect(total()).toHaveTextContent('65 g')
  expect(api.saveDay).toHaveBeenLastCalledWith({
    day: '2026-11-18',
    entries: [
      { label: 'Skyr', grams: 20 },
      { label: 'Poulet riz', grams: 45 },
    ],
    proteinG: 65,
    targetMet: false,
    deviationDeclared: false,
  })
})

test('le total et la cible du jour sont affichés', async () => {
  api.fetchDay.mockResolvedValue({
    entries: [
      { label: 'Skyr', grams: 30 },
      { label: 'Omelette', grams: 25 },
    ],
    deviationDeclared: false,
  })

  await ready()

  expect(api.fetchDay).toHaveBeenCalledWith('2026-11-18')
  expect(total()).toHaveTextContent('55 g')
  expect(screen.getByText('Cible : 120 g')).toBeInTheDocument()
  expect(screen.getByText('Encore 65 g')).toBeInTheDocument()
})

test('le bouton écart marque la journée sans modifier le total', async () => {
  api.fetchDay.mockResolvedValue({
    entries: [{ label: 'Skyr', grams: 30 }],
    deviationDeclared: false,
  })
  const user = await ready()

  await user.click(screen.getByRole('button', { name: 'Déclarer un écart' }))

  expect(total()).toHaveTextContent('30 g')
  expect(screen.getByText('Écart déclaré pour aujourd’hui')).toBeInTheDocument()
  expect(api.saveDay).toHaveBeenLastCalledWith({
    day: '2026-11-18',
    entries: [{ label: 'Skyr', grams: 30 }],
    proteinG: 30,
    targetMet: false,
    deviationDeclared: true,
  })
})

test('la saisie libre en grammes est acceptée et additionnée', async () => {
  const user = await ready()

  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))
  await user.type(screen.getByLabelText('Autre repas (g de protéines)'), '32')
  await user.click(screen.getByRole('button', { name: 'Ajouter' }))

  expect(total()).toHaveTextContent('52 g')
  expect(screen.getByLabelText('Autre repas (g de protéines)')).toHaveValue('')
})

test.each(['0', '-10', 'abc'])('refuse une saisie libre invalide (%s)', async (value) => {
  const user = await ready()

  await user.type(screen.getByLabelText('Autre repas (g de protéines)'), value)
  await user.click(screen.getByRole('button', { name: 'Ajouter' }))

  expect(screen.getByRole('alert')).toHaveTextContent('grammes')
  expect(total()).toHaveTextContent('0 g')
  expect(api.saveDay).not.toHaveBeenCalled()
})

test('signale la cible atteinte à la cible exacte', async () => {
  api.fetchDay.mockResolvedValue({
    entries: [{ label: 'Journée', grams: 100 }],
    deviationDeclared: false,
  })
  const user = await ready()

  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))

  expect(screen.getByText('Cible atteinte')).toBeInTheDocument()
  expect(api.saveDay).toHaveBeenLastCalledWith(
    expect.objectContaining({ proteinG: 120, targetMet: true }),
  )
})

test('une erreur d enregistrement garde le total affiché et le signale', async () => {
  api.saveDay.mockRejectedValue(new Error('Failed to fetch'))
  const user = await ready()

  await user.click(screen.getByRole('button', { name: 'Skyr, 20 g' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('pas été enregistré')
  expect(total()).toHaveTextContent('20 g')
})

test('retire une saisie du jour', async () => {
  api.fetchDay.mockResolvedValue({
    entries: [
      { label: 'Skyr', grams: 30 },
      { label: 'Omelette', grams: 25 },
    ],
    deviationDeclared: false,
  })
  const user = await ready()

  await user.click(screen.getByRole('button', { name: 'Retirer Skyr, 30 g' }))

  expect(total()).toHaveTextContent('25 g')
})

test('ajoute un repas récurrent au profil', async () => {
  const user = await ready()

  await user.click(screen.getByText('Modifier les repas récurrents'))
  await user.type(screen.getByLabelText('Nom du repas'), 'Shaker')
  await user.type(screen.getByLabelText('Protéines (g)'), '25')
  await user.click(screen.getByRole('button', { name: 'Ajouter ce repas' }))

  await waitFor(() =>
    expect(api.saveQuickMeals).toHaveBeenCalledWith([
      { label: 'Skyr', grams: 20 },
      { label: 'Poulet riz', grams: 45 },
      { label: 'Shaker', grams: 25 },
    ]),
  )
  expect(screen.getByRole('button', { name: 'Shaker, 25 g' })).toBeInTheDocument()
})

test('un chargement raté bloque toute saisie au lieu d écraser la journée', async () => {
  api.fetchDay.mockRejectedValueOnce(new Error('Failed to fetch'))
  const user = userEvent.setup()

  render(<NutritionPage date={date} />)

  expect(await screen.findByRole('alert')).toHaveTextContent('Chargement impossible')
  expect(screen.queryByRole('button', { name: 'Skyr, 20 g' })).not.toBeInTheDocument()
  expect(screen.queryByText('Cible atteinte')).not.toBeInTheDocument()
  expect(api.saveDay).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Réessayer' }))

  expect(await screen.findByRole('button', { name: 'Skyr, 20 g' })).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
