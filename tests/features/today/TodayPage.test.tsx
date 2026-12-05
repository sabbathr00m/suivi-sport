import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const today = vi.hoisted(() => ({ useTodayModel: vi.fn() }))

vi.mock('../../../src/features/today/useTodayModel', () => today)
vi.mock('../../../src/features/today/TodayView', () => ({
  TodayView: ({
    actions,
  }: {
    actions: { openAssistant(): void; newMeasurement(): void; openQuickMeals(): void; openMealPhoto(): void }
  }) => (
    <div>
      <button type="button" onClick={actions.openAssistant}>
        Vue du jour
      </button>
      <button type="button" onClick={actions.newMeasurement}>
        Carte pesée
      </button>
      <button type="button" onClick={actions.openQuickMeals}>
        Créer mes repas
      </button>
      <button type="button" onClick={actions.openMealPhoto}>
        Carte protéines, photo
      </button>
    </div>
  ),
}))

// La photo d'un repas : réduction et estimation simulées, la feuille est la vraie.
const photo = vi.hoisted(() => ({ estimateMeal: vi.fn(), shrinkPhoto: vi.fn() }))
vi.mock('../../../src/features/nutrition/mealPhotoApi', () => ({ estimateMeal: photo.estimateMeal }))
vi.mock('../../../src/lib/photo/shrinkPhoto', () => ({ shrinkPhoto: photo.shrinkPhoto }))

import { TodayPage } from '../../../src/features/today/TodayPage'

// Lundi 30 novembre 2026, 8 h à Paris.
const date = new Date('2026-11-30T07:00:00Z')

const nav = {
  startSession: vi.fn(),
  openDetail: vi.fn(),
  openBilan: vi.fn(),
  openAssistant: vi.fn(),
  openProfile: vi.fn(),
}

beforeEach(() => {
  Object.values(nav).forEach((fn) => fn.mockReset())
})

/** Journée chargée, avec ce qu'il faut pour les feuilles « Nouvelle mesure » et « Repas récurrents ». */
const loaded = (extra: Record<string, unknown> = {}) => ({
  model: {},
  incomplete: false,
  retry: vi.fn(),
  // La journée est lue : repas et liste sont acceptés.
  addMeal: vi.fn(() => true),
  programDay: null,
  quickMeals: [],
  saveQuickMeals: vi.fn(() => true),
  saveMeasurement: vi.fn().mockResolvedValue(true),
  ...extra,
})

test('au premier chargement, la forme du contenu, jamais une page blanche', async () => {
  const user = userEvent.setup()
  today.useTodayModel.mockReturnValue({ model: null, incomplete: false, retry: vi.fn(), addMeal: vi.fn(), programDay: null })

  render(<TodayPage date={date} nav={nav} />)

  expect(screen.getByText('Lundi 30 novembre')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Chargement de la journée…')
  await user.click(screen.getByRole('button', { name: 'Profil' }))
  expect(nav.openProfile).toHaveBeenCalled()
})

test('l’assistant s’ouvre avec le contexte de la journée', async () => {
  const user = userEvent.setup()
  today.useTodayModel.mockReturnValue({
    model: {},
    incomplete: false,
    retry: vi.fn(),
    addMeal: vi.fn(),
    programDay: { id: 'd1', name: 'Bas du corps A' },
  })

  render(<TodayPage date={date} nav={nav} />)
  await user.click(screen.getByRole('button', { name: 'Vue du jour' }))

  expect(nav.openAssistant).toHaveBeenCalledWith({
    kind: 'session',
    day: '2026-11-30',
    programDayId: 'd1',
    sessionName: 'Bas du corps A',
    exerciseId: null,
  })
})

test('la carte pesée ouvre « Nouvelle mesure », enregistrée avec la journée', async () => {
  const user = userEvent.setup()
  const saveMeasurement = vi.fn().mockResolvedValue(true)
  today.useTodayModel.mockReturnValue(loaded({ saveMeasurement }))

  render(<TodayPage date={date} nav={nav} />)
  await user.click(screen.getByRole('button', { name: 'Carte pesée' }))
  await user.type(screen.getByLabelText('Poids (kg)'), '84')
  await user.type(screen.getByLabelText('Tour de taille (cm)'), '91,5')
  await user.click(screen.getByRole('button', { name: 'Enregistrer la mesure' }))

  expect(saveMeasurement).toHaveBeenCalledWith({ weightKg: 84, waistCm: 91.5, armCm: null, thighCm: null, chestCm: null })
  expect(await screen.findByText('Mesure enregistrée.')).toBeInTheDocument()
})

test('« Créer mes repas récurrents » ouvre la feuille des repas, enregistrée avec la journée', async () => {
  const user = userEvent.setup()
  const saveQuickMeals = vi.fn(() => true)
  today.useTodayModel.mockReturnValue(loaded({ saveQuickMeals }))

  render(<TodayPage date={date} nav={nav} />)
  await user.click(screen.getByRole('button', { name: 'Créer mes repas' }))
  await user.type(screen.getByLabelText('Nom du repas'), 'Skyr')
  await user.type(screen.getByLabelText('Protéines (g)'), '15')
  await user.click(screen.getByRole('button', { name: 'Ajouter ce repas' }))

  expect(screen.getByRole('dialog', { name: 'Repas récurrents' })).toBeInTheDocument()
  expect(saveQuickMeals).toHaveBeenCalledWith([{ label: 'Skyr', grams: 15 }])
})

test('la photo d’un repas s’ouvre depuis la carte Protéines, et le repas confirmé s’ajoute à la journée', async () => {
  const user = userEvent.setup()
  const addMeal = vi.fn(() => true)
  today.useTodayModel.mockReturnValue(loaded({ addMeal }))
  photo.shrinkPhoto.mockResolvedValue({ image: 'PHOTO-REDUITE', mediaType: 'image/jpeg' })
  photo.estimateMeal.mockResolvedValue({
    estimate: { dish: 'Croziflette', items: [], lowG: 28, highG: 38, suggestedG: 28, unseen: '' },
  })

  render(<TodayPage date={date} nav={nav} />)
  await user.click(screen.getByRole('button', { name: 'Carte protéines, photo' }))
  await user.upload(screen.getByLabelText('Photo du repas'), new File(['x'], 'repas.jpg', { type: 'image/jpeg' }))
  await user.click(screen.getByRole('button', { name: 'Estimer' }))
  await user.click(await screen.findByRole('button', { name: 'Ajouter 28 g' }))

  expect(addMeal).toHaveBeenCalledWith({ label: 'Croziflette', grams: 28 })
  expect(screen.queryByRole('dialog', { name: 'Photo d’un repas' })).not.toBeInTheDocument()
})

test('de retour d’un détail, la journée se relit', () => {
  const retry = vi.fn()
  today.useTodayModel.mockReturnValue(loaded({ retry }))

  const { rerender } = render(<TodayPage date={date} nav={nav} visible />)
  rerender(<TodayPage date={date} nav={nav} visible={false} />)
  expect(retry).not.toHaveBeenCalled()
  rerender(<TodayPage date={date} nav={nav} visible />)

  expect(retry).toHaveBeenCalledTimes(1)
})

test('cachée (sous le mode séance, un détail ou un autre onglet), la journée ne relit pas la montre au retour dans l’app', () => {
  today.useTodayModel.mockReturnValue(loaded())

  render(<TodayPage date={date} nav={nav} visible={false} />)

  expect(today.useTodayModel).toHaveBeenLastCalledWith(date, false)
})

test('un jour de repos, l’assistant reste accessible, sans séance en contexte', async () => {
  const user = userEvent.setup()
  today.useTodayModel.mockReturnValue(loaded({ programDay: null }))

  render(<TodayPage date={date} nav={nav} />)
  await user.click(screen.getByRole('button', { name: 'Vue du jour' }))

  expect(nav.openAssistant).toHaveBeenCalledWith({
    kind: 'session',
    day: '2026-11-30',
    programDayId: null,
    sessionName: null,
    exerciseId: null,
  })
})
