import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  fetchMeasurements: vi.fn(),
  saveMeasurement: vi.fn(),
}))

vi.mock('../../../src/features/measurements/measurementsApi', () => api)

import { MeasurementsPage } from '../../../src/features/measurements/MeasurementsPage'
import { TrendChart } from '../../../src/features/measurements/TrendChart'

// Mercredi 18 novembre 2026, 8h à Paris.
const date = new Date('2026-11-18T07:00:00Z')

const measure = (measuredOn: string, weightKg: number, waistCm = 95) => ({
  measuredOn,
  weightKg,
  waistCm,
  armCm: null,
  thighCm: null,
  chestCm: null,
})

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchMeasurements.mockResolvedValue([])
  api.saveMeasurement.mockResolvedValue(undefined)
})

async function ready() {
  const user = userEvent.setup()
  render(<MeasurementsPage date={date} />)
  await screen.findByRole('button', { name: 'Enregistrer' })
  return user
}

/** Valeurs portées par les points de la courbe, telles qu'elles sont dessinées. */
const chartPoints = () =>
  [...screen.getByRole('img').querySelectorAll('circle title')].map((node) => node.textContent)

async function fill(user: ReturnType<typeof userEvent.setup>, label: string, value: string) {
  await user.type(screen.getByLabelText(label), value)
}

// Pesée hebdomadaire (choix de Brayan) : la « moyenne 7 jours » ne serait que le point brut.
test('affiche la dernière pesée et sa date, et la courbe des pesées', async () => {
  api.fetchMeasurements.mockResolvedValue([
    measure('2026-11-01', 90),
    measure('2026-11-08', 89.4),
    measure('2026-11-15', 89),
  ])

  await ready()

  expect(screen.getByLabelText('Dernière pesée')).toHaveTextContent('89 kg')
  expect(screen.getByText('Pesée du 15/11')).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'Poids, pesées hebdomadaires' })).toBeInTheDocument()
  expect(chartPoints()).toEqual(['01/11 : 90 kg', '08/11 : 89,4 kg', '15/11 : 89 kg'])
})

test('poids et tour de taille sont requis, les autres mesures optionnelles', async () => {
  const user = await ready()

  await fill(user, 'Poids (kg)', '89,4')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect(screen.getByRole('alert')).toHaveTextContent('tour de taille')
  expect(api.saveMeasurement).not.toHaveBeenCalled()

  await fill(user, 'Tour de taille (cm)', '94')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect(api.saveMeasurement).toHaveBeenCalledWith({
    measuredOn: '2026-11-18',
    weightKg: 89.4,
    waistCm: 94,
    armCm: null,
    thighCm: null,
    chestCm: null,
  })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('refuse un poids manquant ou non positif', async () => {
  const user = await ready()

  await fill(user, 'Poids (kg)', '0')
  await fill(user, 'Tour de taille (cm)', '94')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect(screen.getByRole('alert')).toHaveTextContent('poids')
  expect(api.saveMeasurement).not.toHaveBeenCalled()
})

test('enregistre les mesures optionnelles quand elles sont renseignées', async () => {
  const user = await ready()

  await fill(user, 'Poids (kg)', '89')
  await fill(user, 'Tour de taille (cm)', '94')
  await fill(user, 'Bras (cm)', '36,5')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect(api.saveMeasurement).toHaveBeenCalledWith(
    expect.objectContaining({ armCm: 36.5, thighCm: null, chestCm: null }),
  )
})

test('une deuxième saisie le même jour remplace la première', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-11-18', 92)])
  const user = await ready()
  expect(chartPoints()).toEqual(['18/11 : 92 kg'])

  await fill(user, 'Poids (kg)', '90')
  await fill(user, 'Tour de taille (cm)', '94')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  // Un seul point pour le 18, à la nouvelle valeur : ni deux points, ni une moyenne des deux.
  expect(chartPoints()).toEqual(['18/11 : 90 kg'])
})

test('moins de sept jours de données affiche quand même une courbe', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-11-17', 90), measure('2026-11-18', 89)])

  await ready()

  const chart = screen.getByRole('img')
  expect(chart.querySelector('polyline')).not.toBeNull()
  expect(chartPoints()).toHaveLength(2)
  expect(chartPoints().join(' ')).not.toContain('NaN')
})

test('sans aucune mesure, invite à saisir la première au lieu d une courbe', async () => {
  await ready()

  expect(screen.queryByRole('img')).not.toBeInTheDocument()
  expect(screen.getByText(/première mesure/)).toBeInTheDocument()
})

test('affiche la tendance en kg par semaine', async () => {
  api.fetchMeasurements.mockResolvedValue(
    Array.from({ length: 18 }, (_, i) =>
      measure(`2026-11-${String(i + 1).padStart(2, '0')}`, 92 - i * 0.1),
    ),
  )

  await ready()

  expect(screen.getByLabelText('Tendance')).toHaveTextContent(/^−0,\d+ kg \/ semaine$/)
})

test('une erreur d enregistrement est signalée', async () => {
  api.saveMeasurement.mockRejectedValue(new Error('Failed to fetch'))
  const user = await ready()

  await fill(user, 'Poids (kg)', '89')
  await fill(user, 'Tour de taille (cm)', '94')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('pas été enregistrée')
})

test('TrendChart dessine les points reçus tels quels, sans calcul', () => {
  render(
    <TrendChart
      label="Poids"
      unit="kg"
      points={[
        { day: '2026-11-17', value: 90 },
        { day: '2026-11-18', value: 80 },
      ]}
    />,
  )

  expect(screen.getByRole('img', { name: 'Poids' })).toBeInTheDocument()
  expect(chartPoints()).toEqual(['17/11 : 90 kg', '18/11 : 80 kg'])
})

test('TrendChart dessine un point unique sans ligne', () => {
  render(<TrendChart label="Poids" unit="kg" points={[{ day: '2026-11-18', value: 80 }]} />)

  expect(chartPoints()).toEqual(['18/11 : 80 kg'])
  expect(screen.getByRole('img').querySelector('polyline')).toBeNull()
})
