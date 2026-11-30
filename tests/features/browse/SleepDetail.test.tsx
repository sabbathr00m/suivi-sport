import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { DATE, night, silentWatch, watchData } from './fixtures'

const health = vi.hoisted(() => ({ useHealth: vi.fn() }))

vi.mock('../../../src/features/health/useHealth', () => health)

import { SleepDetail } from '../../../src/features/browse/SleepDetail'

const onBack = vi.fn()

beforeEach(() => {
  onBack.mockReset()
  health.useHealth.mockReturnValue({ loading: false, error: false, data: watchData(), reload: vi.fn() })
})

const show = () => render(<SleepDetail date={DATE} backLabel="Parcourir" onBack={onBack} />)

test('la moyenne par nuit en chiffre héros, et ses 7 colonnes', () => {
  show()

  expect(screen.getByRole('heading', { level: 1, name: 'Sommeil' })).toBeInTheDocument()
  expect(screen.getByText('Moyenne par nuit')).toBeInTheDocument()
  expect(screen.getByText('7 h 03')).toBeInTheDocument()
  expect(screen.getByText('du 23 au 29 novembre')).toBeInTheDocument()
  expect(document.querySelectorAll('[data-bar]')).toHaveLength(7)
  expect(screen.getByText('objectif 7 h')).toBeInTheDocument()
  expect(screen.getByText('nuit courte')).toBeInTheDocument()
})

test('sommeil : 30 colonnes sur un mois, des moyennes par semaine sur 6 mois', async () => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('radio', { name: '1 mois' }))
  expect(document.querySelectorAll('[data-bar]').length).toBeLessThanOrEqual(30)
  expect(screen.getByText('objectif 7 h')).toBeInTheDocument()

  await user.click(screen.getByRole('radio', { name: '6 mois' }))
  expect(document.querySelectorAll('[data-bar]').length).toBeLessThanOrEqual(27)
})

test('la phrase de synthèse', () => {
  show()

  expect(screen.getByRole('heading', { name: 'Au-dessus de votre objectif' })).toBeInTheDocument()
  expect(
    screen.getByText('Vous dormez en moyenne 7 h 03, au-dessus de l’objectif de 7 h. Une seule nuit sous 6 h, jeudi.'),
  ).toBeInTheDocument()
})

test('la nuit dernière, phase par phase, en durée et en part', () => {
  show()

  const lastNight = screen.getByRole('region', { name: 'Nuit dernière' })
  expect(within(lastNight).getByText('6 h 40 endormi')).toBeInTheDocument()
  const deep = within(lastNight).getByRole('row', { name: /Léger/ })
  expect(deep).toHaveTextContent('4 h 02')
  expect(deep).toHaveTextContent('61 %')
  expect(within(lastNight).getByRole('row', { name: /Éveil/ })).toHaveTextContent('3 %')
})

test('la nuit dernière n’est pas encore arrivée : la dernière nuit reçue, datée', () => {
  const data = watchData()
  health.useHealth.mockReturnValue({
    loading: false,
    error: false,
    data: { ...data, nights: data.nights.filter((entry) => entry.night < '2026-11-29') },
    reload: vi.fn(),
  })

  show()

  expect(screen.queryByRole('region', { name: 'Nuit dernière' })).not.toBeInTheDocument()
  const night = screen.getByRole('region', { name: 'Nuit du 27 au 28 novembre' })
  expect(within(night).getByText('7 h 55 endormi')).toBeInTheDocument()
})

test('sommeil : horaires moyens', () => {
  show()

  const times = screen.getByRole('region', { name: 'Horaires moyens' })
  expect(within(times).getByText('23:40')).toBeInTheDocument()
  expect(within(times).getByText('06:50')).toBeInTheDocument()
})

test('une nuit extrême : l’échelle la couvre', () => {
  const data = watchData()
  health.useHealth.mockReturnValue({
    loading: false,
    error: false,
    data: { ...data, nights: [...data.nights.slice(0, -1), night('2026-11-29', 11)] },
    reload: vi.fn(),
  })

  show()

  expect(screen.getByText('12 h')).toBeInTheDocument()
})

test('montre arrêtée depuis plus de 14 jours : état vide', () => {
  health.useHealth.mockReturnValue({ loading: false, error: false, data: silentWatch(), reload: vi.fn() })

  show()

  expect(screen.getByText('Pas de données de la montre sur cette période')).toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/NaN|Infinity/)
})

test('le retour porte le nom de la page précédente', async () => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('button', { name: 'Retour : Parcourir' }))

  expect(onBack).toHaveBeenCalled()
})

test('au premier chargement, la forme du contenu, pas un faux « pas de données »', () => {
  health.useHealth.mockReturnValue({ loading: true, error: false, data: null, reload: vi.fn() })

  show()

  expect(screen.getByRole('status')).toHaveTextContent('Chargement…')
  expect(screen.queryByText('Pas de données de la montre sur cette période')).not.toBeInTheDocument()
})

test('lecture en échec : le message et Réessayer, pas un faux « pas de données »', async () => {
  const user = userEvent.setup()
  const reload = vi.fn()
  health.useHealth.mockReturnValue({ loading: false, error: true, data: null, reload })

  show()

  expect(screen.getByRole('alert')).toHaveTextContent('Les données de la montre n’ont pas pu être lues.')
  expect(screen.queryByText('Pas de données de la montre sur cette période')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(reload).toHaveBeenCalled()
})
