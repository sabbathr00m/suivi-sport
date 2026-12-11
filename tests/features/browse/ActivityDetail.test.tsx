import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { DATE, lateWatch, silentWatch, TODAY, watchData } from './fixtures'

const health = vi.hoisted(() => ({ useHealth: vi.fn() }))

vi.mock('../../../src/features/health/useHealth', () => health)

import { ActivityDetail } from '../../../src/features/browse/ActivityDetail'
import { ExplainContext } from '../../../src/features/explain/explainContext'

beforeEach(() => {
  health.useHealth.mockReturnValue({ loading: false, error: false, data: watchData(), reload: vi.fn() })
})

const show = () => render(<ActivityDetail date={DATE} backLabel="Parcourir" onBack={vi.fn()} />)

test('les pas par jour en moyenne, avec la ligne de l’objectif', () => {
  show()

  expect(screen.getByRole('heading', { level: 1, name: 'Activité' })).toBeInTheDocument()
  expect(screen.getByText('Pas par jour en moyenne')).toBeInTheDocument()
  expect(screen.getByText('7 450')).toBeInTheDocument()
  expect(document.querySelectorAll('[data-bar]')).toHaveLength(7)
  expect(screen.getByText('objectif 8 000')).toBeInTheDocument()
})

test('activité : tuiles du jour, sans interprétation', () => {
  show()

  const tiles = screen.getByRole('region', { name: 'Aujourd’hui' })
  expect(within(tiles).getByText('Distance')).toBeInTheDocument()
  expect(within(tiles).getByText('4,2')).toBeInTheDocument()
  expect(within(tiles).getByText('km')).toBeInTheDocument()
  expect(within(tiles).getByText('Minutes d’exercice')).toBeInTheDocument()
  expect(within(tiles).getByText('22')).toBeInTheDocument()
  expect(within(tiles).getByText('Heures debout')).toBeInTheDocument()
  expect(within(tiles).getByText('9')).toBeInTheDocument()
  expect(within(tiles).getByText('Étages')).toBeInTheDocument()
  expect(within(tiles).getByText('6')).toBeInTheDocument()
})

test('la montre n’a pas encore envoyé la journée : les tuiles montrent la veille, nommée', () => {
  health.useHealth.mockReturnValue({ loading: false, error: false, data: lateWatch(), reload: vi.fn() })

  show()

  const tiles = screen.getByRole('region', { name: 'Hier' })
  expect(within(tiles).getByText('4,2')).toBeInTheDocument()
  expect(within(tiles).getByText('22')).toBeInTheDocument()
  expect(within(tiles).getByText('9')).toBeInTheDocument()
  expect(within(tiles).getByText('6')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Aujourd’hui' })).not.toBeInTheDocument()
})

test('valeurs extrêmes : l’échelle couvre la plus grande', () => {
  const data = watchData()
  health.useHealth.mockReturnValue({
    loading: false,
    error: false,
    data: { ...data, daily: [...data.daily, { day: '2026-11-27', metric: 'steps' as const, value: 25000 }] },
    reload: vi.fn(),
  })

  show()

  expect(screen.getByText('25 000')).toBeInTheDocument()
})

test('montre arrêtée depuis plus de 14 jours : état vide', () => {
  health.useHealth.mockReturnValue({ loading: false, error: false, data: silentWatch(), reload: vi.fn() })

  show()

  expect(screen.getByText('Pas de données de la montre sur cette période')).toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/NaN|Infinity/)
})

test('une mesure du jour absente reste un tiret', () => {
  const data = watchData()
  health.useHealth.mockReturnValue({
    loading: false,
    error: false,
    data: { ...data, daily: data.daily.filter((entry) => !(entry.day === TODAY && entry.metric === 'flights')) },
    reload: vi.fn(),
  })

  show()

  expect(within(screen.getByRole('region', { name: 'Aujourd’hui' })).getByText('—')).toBeInTheDocument()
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

// Explication de chaque chiffre (item 8, 11/12/2026). Le coach reçoit déjà les pas : la moyenne ne
// transmet rien. Il ne reçoit ni la distance, ni les minutes d'exercice, ni les heures debout, ni
// les étages : leur « i » transmet le chiffre affiché et sa journée, rien quand il manque.
function showInApp() {
  const explain = vi.fn()
  render(
    <ExplainContext.Provider value={explain}>
      <ActivityDetail date={DATE} backLabel="Parcourir" onBack={vi.fn()} />
    </ExplainContext.Provider>,
  )
  return explain
}

const TILES = [
  ['Distance', 'Comprendre : Distance'],
  ['Minutes d’exercice', 'Comprendre : Minutes d’exercice'],
  ['Heures debout', 'Comprendre : Heures debout'],
  ['Étages', 'Comprendre : Étages montés'],
] as const

test('dans l’app : la moyenne des pas et chaque tuile du jour ont leur « i »', async () => {
  const user = userEvent.setup()
  const explain = showInApp()

  await user.click(screen.getByRole('button', { name: 'Comprendre : Pas' }))
  for (const [tile, button] of TILES) {
    await user.click(within(screen.getByRole('group', { name: tile })).getByRole('button', { name: button }))
  }

  expect(explain.mock.calls.map(([request]) => request)).toEqual([
    { topic: 'pas', shown: null },
    { topic: 'distance', shown: '4,2 km aujourd’hui' },
    { topic: 'minutes-exercice', shown: '22 min aujourd’hui' },
    { topic: 'heures-debout', shown: '9 h aujourd’hui' },
    { topic: 'etages', shown: '6 aujourd’hui' },
  ])
})

test('les tuiles de la veille la nomment ; une mesure absente ne transmet rien', async () => {
  const user = userEvent.setup()
  health.useHealth.mockReturnValue({ loading: false, error: false, data: lateWatch(), reload: vi.fn() })
  const late = showInApp()

  await user.click(screen.getByRole('button', { name: 'Comprendre : Distance' }))
  expect(late).toHaveBeenLastCalledWith({ topic: 'distance', shown: '4,2 km hier' })

  cleanup()
  const data = watchData()
  health.useHealth.mockReturnValue({
    loading: false,
    error: false,
    data: { ...data, daily: data.daily.filter((entry) => !(entry.day === TODAY && entry.metric === 'flights')) },
    reload: vi.fn(),
  })
  const missing = showInApp()

  await user.click(screen.getByRole('button', { name: 'Comprendre : Étages montés' }))
  expect(missing).toHaveBeenLastCalledWith({ topic: 'etages', shown: null })
})
