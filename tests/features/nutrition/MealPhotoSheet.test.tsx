import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({ estimateMeal: vi.fn() }))
const photo = vi.hoisted(() => ({ shrinkPhoto: vi.fn() }))
vi.mock('../../../src/features/nutrition/mealPhotoApi', () => api)
vi.mock('../../../src/lib/photo/shrinkPhoto', () => photo)

import { MealPhotoSheet } from '../../../src/features/nutrition/MealPhotoSheet'

const croziflette = {
  estimate: {
    dish: 'Croziflette aux lardons végétaux',
    items: [
      { food: 'Reblochon', grams: 80, proteinG: 16 },
      { food: 'Lardons végétaux', grams: 45, proteinG: 8 },
    ],
    lowG: 28,
    highG: 38,
    suggestedG: 28,
    unseen: 'La quantité de lardons sous le fromage.',
  },
}

const onAdd = vi.fn()
const onClose = vi.fn()
const picture = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'IMG_0042.JPG', { type: 'image/jpeg' })

beforeEach(() => {
  onAdd.mockReset()
  // Le repas est accepté : la journée est lue.
  onAdd.mockReturnValue(true)
  onClose.mockReset()
  api.estimateMeal.mockReset()
  api.estimateMeal.mockResolvedValue(croziflette)
  photo.shrinkPhoto.mockReset()
  photo.shrinkPhoto.mockResolvedValue({ image: 'PHOTO-REDUITE', mediaType: 'image/jpeg' })
})

async function estimateWith(note = '') {
  const user = userEvent.setup()
  render(<MealPhotoSheet onAdd={onAdd} onClose={onClose} />)
  await user.upload(screen.getByLabelText('Photo du repas'), picture)
  if (note) await user.type(screen.getByRole('textbox', { name: 'Précisions (facultatif)' }), note)
  await user.click(screen.getByRole('button', { name: 'Estimer' }))
  return user
}

test('après « Estimer », le plat, son détail, la fourchette et la borne basse proposée s affichent', async () => {
  await estimateWith('fromage, oignons, grosse quantité')

  expect(api.estimateMeal).toHaveBeenCalledWith({
    image: 'PHOTO-REDUITE',
    mediaType: 'image/jpeg',
    note: 'fromage, oignons, grosse quantité',
  })
  expect(await screen.findByText('Reblochon · environ 80 g · 16 g de protéines')).toBeInTheDocument()
  expect(screen.getByText('Lardons végétaux · environ 45 g · 8 g de protéines')).toBeInTheDocument()
  expect(screen.getByText('28 à 38 g de protéines')).toBeInTheDocument()
  expect(screen.getByText('La quantité de lardons sous le fromage.')).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Nom du repas' })).toHaveValue('Croziflette aux lardons végétaux')
  expect(screen.getByRole('textbox', { name: 'Protéines à ajouter (g)' })).toHaveValue('28')
  expect(screen.getByRole('button', { name: 'Ajouter 28 g' })).toBeInTheDocument()
  expect(screen.queryByText(/calori/i)).not.toBeInTheDocument()
})

test('le nom et le chiffre modifiés partent à l ajout, une seule fois, puis la feuille se ferme', async () => {
  const user = await estimateWith()
  const grams = await screen.findByRole('textbox', { name: 'Protéines à ajouter (g)' })
  await user.clear(grams)
  await user.type(grams, '32')
  const name = screen.getByRole('textbox', { name: 'Nom du repas' })
  await user.clear(name)
  await user.type(name, 'Croziflette maison')

  await user.dblClick(screen.getByRole('button', { name: 'Ajouter 32 g' }))

  expect(onAdd).toHaveBeenCalledTimes(1)
  expect(onAdd).toHaveBeenCalledWith({ label: 'Croziflette maison', grams: 32 })
  expect(onClose).toHaveBeenCalled()
})

test('un ajout refusé, la journée pas encore lue, garde la feuille ouverte et le dit ; le suivant passe', async () => {
  onAdd.mockReturnValueOnce(false)
  const user = await estimateWith()
  const add = await screen.findByRole('button', { name: 'Ajouter 28 g' })

  await user.click(add)

  expect(onClose).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Repas non ajouté : la journée n’est pas encore chargée. Vérifiez le réseau, puis réessayez.',
  )
  // La photo et l'estimation restent, pour réessayer sans tout refaire.
  expect(screen.getByText('28 à 38 g de protéines')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Ajouter 28 g' }))

  expect(onAdd).toHaveBeenCalledTimes(2)
  expect(onClose).toHaveBeenCalled()
})

test('un chiffre vide ou nul ne s ajoute pas', async () => {
  const user = await estimateWith()
  const grams = await screen.findByRole('textbox', { name: 'Protéines à ajouter (g)' })
  await user.clear(grams)

  expect(screen.getByRole('button', { name: /^Ajouter/ })).toBeDisabled()
})

test('« Relancer » renvoie la même photo, réduite une seule fois, avec les nouvelles précisions', async () => {
  const user = await estimateWith('fromage')
  await screen.findByText('28 à 38 g de protéines')
  await user.type(screen.getByRole('textbox', { name: 'Précisions (facultatif)' }), ', 150 g de crozets')

  await user.click(screen.getByRole('button', { name: 'Relancer' }))

  await waitFor(() => expect(api.estimateMeal).toHaveBeenCalledTimes(2))
  expect(photo.shrinkPhoto).toHaveBeenCalledTimes(1)
  expect(api.estimateMeal).toHaveBeenLastCalledWith({
    image: 'PHOTO-REDUITE',
    mediaType: 'image/jpeg',
    note: 'fromage, 150 g de crozets',
  })
})

test('une photo sans repas affiche le message, sans rien à ajouter', async () => {
  api.estimateMeal.mockResolvedValue({ estimate: null, message: 'Je ne vois pas de repas sur cette photo.' })

  await estimateWith()

  expect(await screen.findByText('Je ne vois pas de repas sur cette photo.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Ajouter/ })).not.toBeInTheDocument()
})

test('un échec réseau garde la photo et les précisions, et permet de réessayer', async () => {
  api.estimateMeal.mockRejectedValueOnce(new Error('Estimation indisponible (502).'))

  const user = await estimateWith('fromage')

  expect(await screen.findByRole('alert')).toHaveTextContent('L’estimation n’a pas abouti. Vérifiez le réseau, puis réessayez.')
  expect(screen.getByRole('textbox', { name: 'Précisions (facultatif)' })).toHaveValue('fromage')
  await user.click(screen.getByRole('button', { name: 'Estimer' }))
  expect(await screen.findByText('28 à 38 g de protéines')).toBeInTheDocument()
})

test('une photo illisible le dit, sans appel au serveur', async () => {
  photo.shrinkPhoto.mockRejectedValue(new Error('Cette photo ne peut pas être lue.'))

  await estimateWith()

  expect(await screen.findByRole('alert')).toHaveTextContent('Cette photo ne peut pas être lue.')
  expect(api.estimateMeal).not.toHaveBeenCalled()
})

test('fermer la feuille n ajoute rien', async () => {
  const user = await estimateWith()
  await screen.findByText('28 à 38 g de protéines')

  await user.click(screen.getByRole('button', { name: 'Fermer' }))

  expect(onClose).toHaveBeenCalled()
  expect(onAdd).not.toHaveBeenCalled()
})

test('sans photo, rien ne s estime', () => {
  render(<MealPhotoSheet onAdd={onAdd} onClose={onClose} />)

  expect(screen.getByRole('dialog', { name: 'Photo d’un repas' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Estimer' })).toBeDisabled()
})
