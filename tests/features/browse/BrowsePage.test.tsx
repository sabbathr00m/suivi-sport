import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { DATE, lateWatch, silentWatch, TODAY, watchData } from './fixtures'

const hooks = vi.hoisted(() => ({
  useHealth: vi.fn(),
  useProgram: vi.fn(),
  useNutritionDay: vi.fn(),
  useMeasurements: vi.fn(),
}))

vi.mock('../../../src/features/health/useHealth', () => ({ useHealth: hooks.useHealth }))
vi.mock('../../../src/features/session/useProgram', () => ({ useProgram: hooks.useProgram }))
vi.mock('../../../src/features/nutrition/useNutritionDay', () => ({ useNutritionDay: hooks.useNutritionDay }))
vi.mock('../../../src/features/measurements/useMeasurements', () => ({ useMeasurements: hooks.useMeasurements }))

import { BrowsePage } from '../../../src/features/browse/BrowsePage'

const DAYS = [1, 2, 3, 4].map((weekday) => ({ id: `d${weekday}`, weekday, name: `Jour ${weekday}`, exerciseCount: 5 }))
// Programme commencé le 26 octobre ; semaine du 23 novembre : lundi, mercredi et jeudi faits, mardi manqué.
const SESSIONS = [
  { day: '2026-10-26', programDayId: 'd1', status: 'done' },
  { day: '2026-11-23', programDayId: 'd1', status: 'done' },
  { day: '2026-11-25', programDayId: 'd3', status: 'done' },
  { day: '2026-11-26', programDayId: 'd4', status: 'partial' },
]
const PROTEIN_WEEK = [125, 98, 130, 121, null, 140, 122].map((grams, index) => ({
  day: `2026-11-${23 + index}`,
  grams,
  met: grams !== null && grams >= 120,
}))

const onOpenDetail = vi.fn()
const onOpenProfile = vi.fn()

beforeEach(() => {
  Object.values(hooks).forEach((fn) => fn.mockReset())
  onOpenDetail.mockReset()
  onOpenProfile.mockReset()
  hooks.useHealth.mockReturnValue({ loading: false, error: false, data: watchData(), reload: vi.fn() })
  hooks.useProgram.mockReturnValue({ loading: false, error: false, days: DAYS, sessions: SESSIONS, reload: vi.fn() })
  hooks.useNutritionDay.mockReturnValue({ loading: false, loadFailed: false, target: 120, week: PROTEIN_WEEK })
  hooks.useMeasurements.mockReturnValue({
    loading: false,
    error: null,
    weighIns: [
      { day: '2026-11-09', value: 85 },
      { day: '2026-11-16', value: 84.6 },
      { day: '2026-11-23', value: 84.2 },
    ],
    lastWeighIn: { day: '2026-11-23', value: 84.2 },
    trendKgPerWeek: -0.4,
  })
})

const show = () => render(<BrowsePage date={DATE} onOpenDetail={onOpenDetail} onOpenProfile={onOpenProfile} />)

test('six tuiles dans l’ordre des couleurs', () => {
  show()

  expect(screen.getByRole('heading', { level: 1, name: 'Parcourir' })).toBeInTheDocument()
  expect(
    screen.getAllByRole('button', { name: /^Voir le détail/ }).map((button) => button.getAttribute('aria-label')),
  ).toEqual([
    'Voir le détail : Entraînement',
    'Voir le détail : Corps',
    'Voir le détail : Protéines',
    'Voir le détail : Sommeil',
    'Voir le détail : Activité',
    'Voir le détail : Cœur',
  ])
})

test('les chiffres des tuiles', () => {
  show()

  for (const text of [
    '3 sur 4',
    'séances cette semaine',
    '84,2 kg',
    '−0,4 kg par semaine',
    '5 sur 7',
    'jours à la cible de 120 g',
    '7 h 03',
    'moyenne des 7 nuits',
    '7 450',
    'pas par jour en moyenne',
    '57 bpm',
    'au repos, moyenne 7 jours',
  ]) {
    expect(screen.getByText(text)).toBeInTheDocument()
  }
  expect(screen.getByLabelText('Mardi, pas de séance')).toBeInTheDocument()
  // Un nombre et son unité ne se séparent jamais d'une ligne à l'autre.
  expect(document.body.textContent).toContain('120 g')
  expect(document.body.textContent).toContain('moyenne 7 jours')
})

test('chaque tuile et chaque mesure porte l’icône de sa catégorie sur une pastille', () => {
  show()

  expect(screen.getByRole('button', { name: 'Voir le détail : Sommeil' }).querySelector('.badge--sommeil')).not.toBeNull()
  expect(screen.getByRole('button', { name: /^Distance/ }).querySelector('.badge--activite')).not.toBeNull()
  expect(screen.getByRole('button', { name: /^VO2 max/ }).querySelector('.badge--coeur')).not.toBeNull()
})

test('des nuits manquent : la moyenne de sommeil dit sur combien de nuits elle porte', () => {
  const data = watchData()
  hooks.useHealth.mockReturnValue({
    loading: false,
    error: false,
    data: { ...data, nights: data.nights.filter((entry) => entry.night < '2026-11-28') },
    reload: vi.fn(),
  })

  show()

  expect(screen.getByText('6 h 57')).toBeInTheDocument()
  expect(screen.getByText('moyenne de 5 nuits sur 7')).toBeInTheDocument()
})

test('une seule nuit mesurée : la tuile le dit', () => {
  const data = watchData()
  hooks.useHealth.mockReturnValue({
    loading: false,
    error: false,
    data: { ...data, nights: data.nights.slice(-1) },
    reload: vi.fn(),
  })

  show()

  expect(screen.getByText('une seule nuit mesurée sur 7')).toBeInTheDocument()
})

test('la tuile Activité donne la moyenne de son détail : les jours finis des 7 derniers jours', () => {
  const data = watchData()
  hooks.useHealth.mockReturnValue({
    loading: false,
    error: false,
    // Une journée à 1 000 pas il y a huit jours : hors de la semaine du détail.
    data: { ...data, daily: data.daily.map((entry) => (entry.day === '2026-11-22' && entry.metric === 'steps' ? { ...entry, value: 1000 } : entry)) },
    reload: vi.fn(),
  })

  show()

  expect(screen.getByText('7 450')).toBeInTheDocument()
})

test('la montre n’a pas encore envoyé la journée : les autres mesures montrent la veille', () => {
  hooks.useHealth.mockReturnValue({ loading: false, error: false, data: lateWatch(), reload: vi.fn() })

  show()

  expect(screen.getByText('4,2 km hier')).toBeInTheDocument()
  expect(screen.getByText('22 min')).toBeInTheDocument()
  expect(screen.getByText('9 h')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Étages montés/ })).toHaveTextContent('6')
})

test('la tuile Sommeil ouvre son détail', async () => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('button', { name: 'Voir le détail : Sommeil' }))

  expect(onOpenDetail).toHaveBeenCalledWith('sommeil')
})

test('sans pesée, la tuile Corps le dit', () => {
  hooks.useMeasurements.mockReturnValue({ loading: false, error: null, weighIns: [], lastWeighIn: null, trendKgPerWeek: null })

  show()

  expect(screen.getByText('Pas encore de pesée')).toBeInTheDocument()
})

test('une pesée du matin par jour : la mini-courbe Corps trace une moyenne par semaine', () => {
  // Du lundi 16 au mercredi 25 novembre : deux semaines, donc deux points, pas dix.
  const daily = Array.from({ length: 10 }, (_, index) => ({
    day: `2026-11-${String(16 + index).padStart(2, '0')}`,
    value: 84 + (index % 2) * 0.8,
  }))
  hooks.useMeasurements.mockReturnValue({
    loading: false,
    error: null,
    weighIns: daily,
    lastWeighIn: daily.at(-1),
    trendKgPerWeek: null,
  })

  show()

  const curve = screen.getByRole('button', { name: 'Voir le détail : Corps' }).querySelector('.mini--courbe path')
  expect(curve?.getAttribute('d')?.match(/[ML]/g)).toEqual(['M', 'L'])
})

test('les autres mesures de la montre mènent à leur détail', async () => {
  const user = userEvent.setup()
  show()

  expect(screen.getByText('4,2 km aujourd’hui')).toBeInTheDocument()
  expect(screen.getByText('22 min')).toBeInTheDocument()
  expect(screen.getByText('9 h')).toBeInTheDocument()
  expect(screen.getByText('41,2 · +0,8 en 8 sem.')).toBeInTheDocument()
  expect(screen.getByText('44 ms')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: /^Distance/ }))
  expect(onOpenDetail).toHaveBeenLastCalledWith('activite')
  await user.click(screen.getByRole('button', { name: /^VO2 max/ }))
  expect(onOpenDetail).toHaveBeenLastCalledWith('coeur')
})

test('montre muette : des tirets, rien d’inventé', () => {
  hooks.useHealth.mockReturnValue({ loading: false, error: false, data: silentWatch(), reload: vi.fn() })

  show()

  expect(document.body.textContent).not.toMatch(/NaN|Infinity|undefined/)
  expect(screen.getAllByText('—').length).toBeGreaterThan(0)
  expect(screen.getByText('aucune nuit mesurée sur 7')).toBeInTheDocument()
})

test('le profil', async () => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('button', { name: 'Profil' }))

  expect(onOpenProfile).toHaveBeenCalled()
})

test('au premier chargement, la forme du contenu', () => {
  hooks.useHealth.mockReturnValue({ loading: true, error: false, data: null, reload: vi.fn() })

  show()

  expect(screen.getByRole('status')).toHaveTextContent('Chargement…')
})

test('de retour d’un détail, Parcourir relit ses sources', () => {
  const reloads = { health: vi.fn(), program: vi.fn(), nutrition: vi.fn(), measurements: vi.fn() }
  hooks.useHealth.mockReturnValue({ loading: false, error: false, data: watchData(), reload: reloads.health })
  hooks.useProgram.mockReturnValue({ loading: false, error: false, days: DAYS, sessions: SESSIONS, reload: reloads.program })
  hooks.useNutritionDay.mockReturnValue({
    loading: false,
    loadFailed: false,
    target: 120,
    week: PROTEIN_WEEK,
    retry: reloads.nutrition,
  })
  hooks.useMeasurements.mockReturnValue({
    loading: false,
    error: null,
    weighIns: [],
    lastWeighIn: null,
    trendKgPerWeek: null,
    reload: reloads.measurements,
  })
  const page = (visible: boolean) => (
    <BrowsePage date={DATE} onOpenDetail={onOpenDetail} onOpenProfile={onOpenProfile} visible={visible} />
  )

  const { rerender } = render(page(true))
  rerender(page(false))
  rerender(page(true))

  for (const reload of Object.values(reloads)) expect(reload).toHaveBeenCalledTimes(1)
})

test('caché (sous le mode séance, un détail ou un autre onglet), Parcourir ne relit pas la montre au retour dans l’app', () => {
  render(<BrowsePage date={DATE} onOpenDetail={onOpenDetail} onOpenProfile={onOpenProfile} visible={false} />)

  expect(hooks.useHealth).toHaveBeenLastCalledWith(DATE, false)
})

test('chaque mesure de la montre se lit en entier : son nom, puis sa valeur', () => {
  hooks.useHealth.mockReturnValue({ loading: false, error: false, data: lateWatch(), reload: vi.fn() })

  show()

  expect(screen.getByRole('button', { name: 'Distance, 4,2 km hier' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Variabilité cardiaque, 44 ms' })).toBeInTheDocument()
})

test('une mesure absente se lit « pas de mesure », pas un tiret', () => {
  hooks.useHealth.mockReturnValue({ loading: false, error: false, data: silentWatch(), reload: vi.fn() })

  show()

  expect(screen.getByRole('button', { name: 'Distance, pas de mesure' })).toBeInTheDocument()
})

test('une nuit ou un jour sans mesure laisse un vide dans la tuile, pas une colonne à zéro', () => {
  const data = watchData()
  hooks.useHealth.mockReturnValue({
    loading: false,
    error: false,
    // Deux nuits manquent, et la montre n'a pas encore envoyé les pas d'aujourd'hui.
    data: {
      ...data,
      nights: data.nights.filter((entry) => entry.night < '2026-11-28'),
      daily: data.daily.filter((entry) => !(entry.day === TODAY && entry.metric === 'steps')),
    },
    reload: vi.fn(),
  })

  show()

  const bars = (name: string) => screen.getByRole('button', { name: `Voir le détail : ${name}` }).querySelectorAll('rect')
  expect(bars('Sommeil')).toHaveLength(5)
  expect(bars('Activité')).toHaveLength(6)
  // Un jour sans saisie de protéines n'est pas un jour à 0 g.
  expect(bars('Protéines')).toHaveLength(6)
})

test('la tuile Entraînement compte les séances contre l’objectif, sur 7 jours, sans jour manqué', () => {
  show()

  const tile = screen.getByRole('button', { name: 'Voir le détail : Entraînement' })
  expect(tile.querySelectorAll('.semaine__jour')).toHaveLength(7)
  expect(screen.getByLabelText('Lundi, faite')).toBeInTheDocument()
  expect(screen.getByLabelText('Dimanche, aujourd’hui')).toBeInTheDocument()
  expect(screen.queryByLabelText(/manquée/)).not.toBeInTheDocument()
})

test('tant que la journée de repas n’est pas lue, la tuile Protéines ne compte rien', () => {
  // Après minuit, ou hors réseau : la journée n'est pas lue, sa cible est inconnue (0 g).
  hooks.useNutritionDay.mockReturnValue({
    loading: false,
    loadFailed: true,
    loaded: false,
    target: 0,
    week: PROTEIN_WEEK.map((day, index) => (index === 6 ? { day: day.day, grams: 0, met: true } : { ...day, grams: null, met: false })),
  })

  show()

  const tile = screen.getByRole('button', { name: 'Voir le détail : Protéines' })
  expect(tile).toHaveTextContent('—jours à la cible')
  expect(tile).not.toHaveTextContent(/sur 7|0\u00a0g/)
  expect(tile.querySelectorAll('rect')).toHaveLength(0)
})
