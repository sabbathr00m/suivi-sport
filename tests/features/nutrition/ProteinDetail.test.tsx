import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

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

import { AskCoachContext } from '../../../src/features/chat/askCoachContext'
import { ExplainContext } from '../../../src/features/explain/explainContext'
import { createNutritionDays, NutritionDaysContext } from '../../../src/features/nutrition/nutritionDays'
import { COACH_QUESTION, ProteinDetail } from '../../../src/features/nutrition/ProteinDetail'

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

// — Heure des repas (11/12/2026) : chaque saisie montre son heure, qui se corrige dans une feuille —

afterEach(() => {
  vi.useRealTimers()
})

const TIMED = [
  { label: 'Poulet', grams: 40, time: '12:30' },
  { label: 'Omelette', grams: 25 },
  { label: 'Skyr', grams: 15, time: '08:15' },
]

/** Les boutons d'heure de « Saisies du jour », dans l'ordre de l'écran. */
function timeButtons(): (string | null)[] {
  const entries = screen.getByRole('region', { name: 'Saisies du jour' })
  return within(entries)
    .getAllByRole('button', { name: /l’heure/ })
    .map((button) => button.getAttribute('aria-label'))
}

test('les saisies du jour suivent l’heure des repas, celles sans heure en tête', async () => {
  api.fetchDay.mockResolvedValue({ entries: TIMED, deviationDeclared: false })
  await show()

  expect(timeButtons()).toEqual([
    'Indiquer l’heure : Omelette',
    'Changer l’heure : Skyr, 8\u00a0h\u00a015',
    'Changer l’heure : Poulet, 12\u00a0h\u00a030',
  ])
  expect(screen.getByRole('button', { name: 'Indiquer l’heure : Omelette' })).toHaveTextContent('--:--')
  expect(screen.getByRole('button', { name: 'Indiquer l’heure : Omelette' })).toHaveClass('btn-lien', 'saisies__heure')
  expect(screen.getByRole('button', { name: 'Changer l’heure : Skyr, 8\u00a0h\u00a015' })).toHaveTextContent('8 h 15')
})

test('retirer vise le repas choisi, pas son rang à l’écran', async () => {
  api.fetchDay.mockResolvedValue({ entries: TIMED, deviationDeclared: false })
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Retirer Skyr, 15 g' }))

  expect(api.saveDay).toHaveBeenLastCalledWith(expect.objectContaining({ entries: [TIMED[0], TIMED[1]], proteinG: 65 }))
})

test('l’heure d’un repas se change dans sa feuille, à sa place, et la liste se remet dans l’ordre', async () => {
  api.fetchDay.mockResolvedValue({ entries: TIMED, deviationDeclared: false })
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Changer l’heure : Skyr, 8\u00a0h\u00a015' }))
  const sheet = screen.getByRole('dialog', { name: 'Heure du repas' })
  const field = within(sheet).getByLabelText('Heure')
  await user.clear(field)
  await user.type(field, '13:15')
  await user.click(within(sheet).getByRole('button', { name: 'Enregistrer' }))

  expect(api.saveDay).toHaveBeenLastCalledWith(
    expect.objectContaining({ entries: [TIMED[0], TIMED[1], { label: 'Skyr', grams: 15, time: '13:15' }], proteinG: 80 }),
  )
  expect(screen.queryByRole('dialog', { name: 'Heure du repas' })).not.toBeInTheDocument()
  expect(screen.getByText('Heure enregistrée : Skyr, 13 h 15')).toHaveAttribute('role', 'status')
  expect(timeButtons()).toEqual([
    'Indiquer l’heure : Omelette',
    'Changer l’heure : Poulet, 12\u00a0h\u00a030',
    'Changer l’heure : Skyr, 13\u00a0h\u00a015',
  ])
})

test('un repas noté sans heure en reçoit une', async () => {
  api.fetchDay.mockResolvedValue({ entries: TIMED, deviationDeclared: false })
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Indiquer l’heure : Omelette' }))
  await user.type(within(screen.getByRole('dialog', { name: 'Heure du repas' })).getByLabelText('Heure'), '07:30')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect(api.saveDay).toHaveBeenLastCalledWith(
    expect.objectContaining({ entries: [TIMED[0], { label: 'Omelette', grams: 25, time: '07:30' }, TIMED[2]] }),
  )
  expect(timeButtons()[0]).toBe('Changer l’heure : Omelette, 7\u00a0h\u00a030')
})

test('minuit passé, la feuille d’heure restée ouverte se ferme sans rien enregistrer', async () => {
  api.fetchDay.mockResolvedValue({ entries: TIMED, deviationDeclared: false })
  const user = userEvent.setup()
  const { rerender } = render(<ProteinDetail date={date} backLabel="Aujourd’hui" onBack={onBack} />)
  await user.click(await screen.findByRole('button', { name: 'Changer l’heure : Skyr, 8\u00a0h\u00a015' }))
  expect(screen.getByRole('dialog', { name: 'Heure du repas' })).toBeInTheDocument()

  slowNextDay()
  rerender(<ProteinDetail date={nextMorning} backLabel="Aujourd’hui" onBack={onBack} />)

  expect(screen.queryByRole('dialog', { name: 'Heure du repas' })).not.toBeInTheDocument()
  expect(api.saveDay).not.toHaveBeenCalled()
})

test('une journée relue sans le repas ouvert ferme sa feuille : l’heure ne va jamais sur un autre repas', async () => {
  api.fetchDay.mockResolvedValue({ entries: TIMED, deviationDeclared: false })
  const days = createNutritionDays()
  const user = userEvent.setup()
  render(
    <NutritionDaysContext.Provider value={days}>
      <ProteinDetail date={date} backLabel="Aujourd’hui" onBack={onBack} />
    </NutritionDaysContext.Provider>,
  )
  await user.click(await screen.findByRole('button', { name: 'Changer l’heure : Skyr, 8\u00a0h\u00a015' }))

  // Le Skyr a été retiré ailleurs (sur l'ordinateur) : la journée relue ne l'a plus.
  api.fetchDay.mockResolvedValue({ entries: [TIMED[0], TIMED[1]], deviationDeclared: false })
  await act(async () => days.day('2026-11-30').read())

  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Heure du repas' })).not.toBeInTheDocument())
  expect(api.saveDay).not.toHaveBeenCalled()
})

test('un repas ajouté maintenant porte l’heure de Paris, et la liste la montre', async () => {
  // L'horloge seule est simulée : lundi 30 novembre, 13 h à Paris, le jour de l'écran.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(date)
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Skyr, 15 g' }))

  expect(api.saveDay).toHaveBeenLastCalledWith(
    expect.objectContaining({ entries: [...ENTRIES, { label: 'Skyr', grams: 15, time: '13:00' }] }),
  )
  expect(screen.getByRole('button', { name: 'Changer l’heure : Skyr, 13\u00a0h\u00a000' })).toHaveTextContent('13 h 00')
})

test('« Avis du coach » propose la question dans l’assistant, sans rien enregistrer, même avant le premier repas', async () => {
  api.fetchDay.mockResolvedValue(null)
  const ask = vi.fn()
  const user = userEvent.setup()
  render(
    <AskCoachContext.Provider value={ask}>
      <ProteinDetail date={date} backLabel="Aujourd’hui" onBack={onBack} />
    </AskCoachContext.Provider>,
  )

  await user.click(await screen.findByRole('button', { name: 'Avis du coach' }))

  expect(COACH_QUESTION).toBe('Que me conseillez-vous pour atteindre ma cible de protéines aujourd’hui ?')
  expect(ask).toHaveBeenCalledWith(COACH_QUESTION)
  expect(api.saveDay).not.toHaveBeenCalled()
})

test('écran seul, hors de l’app : pas de bouton « Avis du coach »', async () => {
  await show()

  expect(screen.queryByRole('button', { name: 'Avis du coach' })).not.toBeInTheDocument()
})

// Explication de chaque chiffre (item 8, 11/12/2026) : le coach reçoit déjà les protéines ; les « i »
// ne transmettent aucun chiffre. Celui de l'anneau est hors des chiffres masqués aux lecteurs d'écran.
test('dans l’app, l’anneau et les 7 derniers jours ont leur « i », sans chiffre transmis', async () => {
  const explain = vi.fn()
  const user = userEvent.setup()
  render(
    <ExplainContext.Provider value={explain}>
      <ProteinDetail date={date} backLabel="Aujourd’hui" onBack={onBack} />
    </ExplainContext.Provider>,
  )
  await screen.findByRole('button', { name: 'Skyr, 15 g' })

  const ring = within(screen.getByRole('region', { name: 'Protéines du jour' })).getByRole('button', {
    name: 'Comprendre : Protéines du jour',
  })
  expect(ring.closest('[aria-hidden="true"]')).toBeNull()
  await user.click(ring)
  const week = screen.getByRole('region', { name: '7 derniers jours' })
  expect(within(week).getByText('3 jours à la cible')).toBeInTheDocument()
  await user.click(within(week).getByRole('button', { name: 'Comprendre : Jours à la cible' }))

  expect(explain.mock.calls.map(([request]) => request)).toEqual([
    { topic: 'proteines-jour', shown: null },
    { topic: 'proteines-semaine', shown: null },
  ])
})
