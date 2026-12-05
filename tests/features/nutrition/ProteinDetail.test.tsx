import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  fetchProfile: vi.fn(),
  fetchDay: vi.fn(),
  fetchNutritionRange: vi.fn(),
  saveDay: vi.fn(),
  saveQuickMeals: vi.fn(),
}))

vi.mock('../../../src/features/nutrition/nutritionApi', () => api)

// La photo d'un repas : réduction et estimation simulées, le reste de l'écran est le vrai.
const photo = vi.hoisted(() => ({ estimateMeal: vi.fn(), shrinkPhoto: vi.fn() }))
vi.mock('../../../src/features/nutrition/mealPhotoApi', () => ({ estimateMeal: photo.estimateMeal }))
vi.mock('../../../src/lib/photo/shrinkPhoto', () => ({ shrinkPhoto: photo.shrinkPhoto }))

import { ProteinDetail } from '../../../src/features/nutrition/ProteinDetail'

// Lundi 30 novembre 2026, 13 h à Paris.
const date = new Date('2026-11-30T12:00:00Z')

// La semaine de la maquette 13:571 : à la cible mardi, vendredi et dimanche ; 64 g aujourd'hui.
const RANGE = [
  { day: '2026-11-24', proteinG: 125, targetMet: true },
  { day: '2026-11-25', proteinG: 90, targetMet: false },
  { day: '2026-11-26', proteinG: 95, targetMet: false },
  { day: '2026-11-27', proteinG: 128, targetMet: true },
  { day: '2026-11-28', proteinG: 86, targetMet: false },
  { day: '2026-11-29', proteinG: 121, targetMet: true },
]
const ENTRIES = [
  { label: 'Skyr', grams: 15 },
  { label: 'Shaker', grams: 25 },
  { label: 'Autre repas', grams: 24 },
]

const onBack = vi.fn()

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  onBack.mockReset()
  api.fetchProfile.mockResolvedValue({
    proteinTargetG: 120,
    quickMeals: [
      { label: 'Shaker', grams: 25 },
      { label: 'Skyr', grams: 15 },
    ],
  })
  api.fetchDay.mockResolvedValue({ entries: ENTRIES, deviationDeclared: false })
  api.fetchNutritionRange.mockResolvedValue(RANGE)
  api.saveDay.mockResolvedValue(undefined)
  api.saveQuickMeals.mockResolvedValue(undefined)
})

async function show() {
  const user = userEvent.setup()
  render(<ProteinDetail date={date} backLabel="Aujourd’hui" onBack={onBack} />)
  await screen.findByRole('button', { name: 'Skyr, 15 g' })
  return user
}

test('l’anneau du jour : le total, la cible, ce qui reste et le plancher', async () => {
  await show()

  expect(screen.getByRole('heading', { level: 1, name: 'Protéines' })).toBeInTheDocument()
  expect(screen.getByRole('img', { name: '64 g sur 120 g, plancher 100 g' })).toBeInTheDocument()
  expect(screen.getByText('Encore 56 g')).toBeInTheDocument()
  expect(screen.getByText('plancher de 100 g')).toBeInTheDocument()
})

test('un repas récurrent s’ajoute d’un geste et s’annonce', async () => {
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Skyr, 15 g' }))

  expect(screen.getByText('Skyr ajouté : 15 g')).toHaveAttribute('role', 'status')
  expect(screen.getByRole('img', { name: '79 g sur 120 g, plancher 100 g' })).toBeInTheDocument()
  expect(api.saveDay).toHaveBeenLastCalledWith({
    day: '2026-11-30',
    entries: [...ENTRIES, { label: 'Skyr', grams: 15 }],
    proteinG: 79,
    targetMet: false,
    deviationDeclared: false,
  })
})

test('la saisie libre ajoute un autre repas, l’unité dans le champ', async () => {
  const user = await show()

  await user.type(screen.getByLabelText('Protéines du repas (g)'), '32')
  await user.click(screen.getByRole('button', { name: 'Ajouter' }))

  expect(api.saveDay).toHaveBeenLastCalledWith(
    expect.objectContaining({ entries: [...ENTRIES, { label: 'Autre repas', grams: 32 }], proteinG: 96 }),
  )
  expect(screen.getByLabelText('Protéines du repas (g)')).toHaveValue('')
  expect(screen.getByText('Autre repas ajouté : 32 g')).toBeInTheDocument()
})

test.each(['0', '-10', 'abc'])('la saisie libre refuse %s', async (value) => {
  const user = await show()

  await user.type(screen.getByLabelText('Protéines du repas (g)'), value)
  await user.click(screen.getByRole('button', { name: 'Ajouter' }))

  expect(screen.getByRole('alert')).toHaveTextContent('Indiquez un nombre de grammes supérieur à 0.')
  expect(api.saveDay).not.toHaveBeenCalled()
})

test('retirer une saisie', async () => {
  const user = await show()
  const entries = screen.getByRole('region', { name: 'Saisies du jour' })
  expect(within(entries).getByText('64 g')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Retirer Skyr, 15 g' }))

  expect(api.saveDay).toHaveBeenLastCalledWith(
    expect.objectContaining({ entries: ENTRIES.slice(1), proteinG: 49 }),
  )
  expect(screen.queryByRole('button', { name: 'Retirer Skyr, 15 g' })).not.toBeInTheDocument()
})

test('déclarer un écart', async () => {
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Déclarer un écart aujourd’hui' }))

  expect(screen.queryByRole('button', { name: 'Déclarer un écart aujourd’hui' })).not.toBeInTheDocument()
  expect(screen.getByText('Écart déclaré pour aujourd’hui')).toBeInTheDocument()
  expect(api.saveDay).toHaveBeenLastCalledWith(expect.objectContaining({ entries: ENTRIES, deviationDeclared: true }))
})

test('échec d’enregistrement signalé, la saisie reste affichée', async () => {
  api.saveDay.mockRejectedValue(new Error('Failed to fetch'))
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Skyr, 15 g' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Le dernier changement n’a pas été enregistré.')
  expect(screen.getByRole('img', { name: '79 g sur 120 g, plancher 100 g' })).toBeInTheDocument()
})

test('chargement en échec : rien à saisir, puis Réessayer', async () => {
  api.fetchDay.mockRejectedValueOnce(new Error('Failed to fetch'))
  const user = userEvent.setup()
  render(<ProteinDetail date={date} backLabel="Aujourd’hui" onBack={onBack} />)

  expect(await screen.findByRole('alert')).toHaveTextContent('Chargement impossible. Vérifiez le réseau, puis réessayez.')
  expect(screen.queryByRole('button', { name: 'Skyr, 15 g' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Réessayer' }))

  expect(await screen.findByRole('button', { name: 'Skyr, 15 g' })).toBeInTheDocument()
})

test('7 jours : 3 jours à la cible, les autres atténués', async () => {
  await show()

  const week = screen.getByRole('region', { name: '7 derniers jours' })
  expect(within(week).getByText('3 jours à la cible')).toBeInTheDocument()
  expect(document.querySelectorAll('[data-bar]')).toHaveLength(7)
  expect(document.querySelectorAll('[data-bar][data-muted]')).toHaveLength(4)
  for (const text of ['cible atteinte', 'cible manquée', 'cible 120 g', 'plancher 100 g']) {
    expect(within(week).getByText(text)).toBeInTheDocument()
  }
})

test('la photo d’un repas, une fois confirmée, s’ajoute à la journée', async () => {
  photo.shrinkPhoto.mockResolvedValue({ image: 'PHOTO-REDUITE', mediaType: 'image/jpeg' })
  photo.estimateMeal.mockResolvedValue({
    estimate: {
      dish: 'Croziflette aux lardons végétaux',
      items: [{ food: 'Reblochon', grams: 80, proteinG: 16 }],
      lowG: 28,
      highG: 38,
      suggestedG: 28,
      unseen: '',
    },
  })
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Photo d’un repas' }))
  const sheet = screen.getByRole('dialog', { name: 'Photo d’un repas' })
  await user.upload(within(sheet).getByLabelText('Photo du repas'), new File(['x'], 'repas.jpg', { type: 'image/jpeg' }))
  await user.click(within(sheet).getByRole('button', { name: 'Estimer' }))
  await user.click(await within(sheet).findByRole('button', { name: 'Ajouter 28 g' }))

  expect(screen.queryByRole('dialog', { name: 'Photo d’un repas' })).not.toBeInTheDocument()
  expect(api.saveDay).toHaveBeenLastCalledWith(
    expect.objectContaining({
      entries: [...ENTRIES, { label: 'Croziflette aux lardons végétaux', grams: 28 }],
      proteinG: 92,
    }),
  )
})

test('Modifier ouvre la feuille des repas récurrents', async () => {
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Modifier les repas récurrents' }))

  expect(screen.getByRole('dialog', { name: 'Repas récurrents' })).toBeInTheDocument()
})

test('le retour porte le nom de la page précédente', async () => {
  const user = await show()

  await user.click(screen.getByRole('button', { name: /Aujourd’hui/ }))

  expect(onBack).toHaveBeenCalled()
})

test('aucune saisie sur 7 jours : un état vide plutôt qu’un graphique sans colonnes', async () => {
  api.fetchDay.mockResolvedValue(null)
  api.fetchNutritionRange.mockResolvedValue([])
  await show()

  const week = screen.getByRole('region', { name: '7 derniers jours' })
  expect(within(week).getByText('Vos protéines des 7 derniers jours apparaîtront ici.')).toBeInTheDocument()
  expect(within(week).queryByRole('img')).not.toBeInTheDocument()
})

test('à la cible exacte, la cible est atteinte', async () => {
  api.fetchDay.mockResolvedValue({ entries: [{ label: 'Journée', grams: 105 }], deviationDeclared: false })
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Skyr, 15 g' }))

  expect(screen.getByText('Cible atteinte')).toBeInTheDocument()
  expect(api.saveDay).toHaveBeenLastCalledWith(expect.objectContaining({ proteinG: 120, targetMet: true }))
})

test('un repas ajouté dans la feuille devient un bouton, enregistré au profil', async () => {
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Modifier les repas récurrents' }))
  const sheet = screen.getByRole('dialog', { name: 'Repas récurrents' })
  await user.type(within(sheet).getByLabelText('Nom du repas'), 'Poulet')
  await user.type(within(sheet).getByLabelText('Protéines (g)'), '35')
  await user.click(within(sheet).getByRole('button', { name: 'Ajouter ce repas' }))

  expect(api.saveQuickMeals).toHaveBeenCalledWith([
    { label: 'Shaker', grams: 25 },
    { label: 'Skyr', grams: 15 },
    { label: 'Poulet', grams: 35 },
  ])
  expect(screen.getByRole('button', { name: 'Poulet, 35 g' })).toBeInTheDocument()
})

// — Relecture du 05/12 : minuit passe, l'écran reste ouvert et suit le nouveau jour —

const nextMorning = new Date('2026-12-01T07:00:00Z') // mardi 1er décembre, 8 h à Paris

/** La journée du lendemain se lit lentement : elle n'arrive qu'à l'appel de la fonction rendue. */
function slowNextDay(): () => void {
  let release: () => void = () => {}
  api.fetchDay.mockImplementation(() => new Promise((resolve) => (release = () => resolve(null))))
  return () => release()
}

test('une photo confirmée à minuit, avant la lecture du jour, n’est ni perdue ni annoncée : elle s’ajoute ensuite', async () => {
  photo.shrinkPhoto.mockResolvedValue({ image: 'PHOTO-REDUITE', mediaType: 'image/jpeg' })
  photo.estimateMeal.mockResolvedValue({
    estimate: { dish: 'Poulet riz', items: [], lowG: 40, highG: 50, suggestedG: 40, unseen: '' },
  })
  const user = userEvent.setup()
  const { rerender } = render(<ProteinDetail date={date} backLabel="Aujourd’hui" onBack={onBack} />)
  await user.click(await screen.findByRole('button', { name: 'Photo d’un repas' }))
  const sheet = screen.getByRole('dialog', { name: 'Photo d’un repas' })
  await user.upload(within(sheet).getByLabelText('Photo du repas'), new File(['x'], 'repas.jpg', { type: 'image/jpeg' }))
  await user.click(within(sheet).getByRole('button', { name: 'Estimer' }))
  const add = await within(sheet).findByRole('button', { name: 'Ajouter 40 g' })

  const release = slowNextDay()
  rerender(<ProteinDetail date={nextMorning} backLabel="Aujourd’hui" onBack={onBack} />)
  await user.click(add)

  // Refusé : la feuille reste ouverte et le dit ; rien n'est enregistré.
  expect(screen.getByRole('dialog', { name: 'Photo d’un repas' })).toBeInTheDocument()
  expect(within(sheet).getByRole('alert')).toHaveTextContent('Repas non ajouté')
  expect(api.saveDay).not.toHaveBeenCalled()

  await act(async () => release())
  await screen.findByRole('button', { name: 'Skyr, 15 g' })
  expect(screen.queryByText(/Poulet riz ajouté/)).not.toBeInTheDocument()

  await user.click(within(sheet).getByRole('button', { name: 'Ajouter 40 g' }))

  expect(screen.queryByRole('dialog', { name: 'Photo d’un repas' })).not.toBeInTheDocument()
  expect(api.saveDay).toHaveBeenLastCalledWith(
    expect.objectContaining({ day: '2026-12-01', entries: [{ label: 'Poulet riz', grams: 40 }] }),
  )
  expect(screen.getByText('Poulet riz ajouté : 40 g')).toHaveAttribute('role', 'status')
})

test('la feuille des repas récurrents restée ouverte à minuit enregistre encore la liste, commune à tous les jours', async () => {
  const user = userEvent.setup()
  const { rerender } = render(<ProteinDetail date={date} backLabel="Aujourd’hui" onBack={onBack} />)
  await user.click(await screen.findByRole('button', { name: 'Modifier les repas récurrents' }))
  const sheet = screen.getByRole('dialog', { name: 'Repas récurrents' })

  slowNextDay()
  rerender(<ProteinDetail date={nextMorning} backLabel="Aujourd’hui" onBack={onBack} />)
  await user.type(within(sheet).getByLabelText('Nom du repas'), 'Poulet')
  await user.type(within(sheet).getByLabelText('Protéines (g)'), '35')
  await user.click(within(sheet).getByRole('button', { name: 'Ajouter ce repas' }))

  expect(api.saveQuickMeals).toHaveBeenCalledWith([
    { label: 'Shaker', grams: 25 },
    { label: 'Skyr', grams: 15 },
    { label: 'Poulet', grams: 35 },
  ])
  expect(within(sheet).getByText('Poulet')).toBeInTheDocument()
})
