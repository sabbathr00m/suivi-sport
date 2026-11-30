import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  fetchMeasurements: vi.fn(),
  saveMeasurement: vi.fn(),
}))

vi.mock('../../../src/features/measurements/measurementsApi', () => api)

import { BodyDetail } from '../../../src/features/measurements/BodyDetail'

// Lundi 30 novembre 2026, 8 h à Paris.
const date = new Date('2026-11-30T07:00:00Z')

const measure = (measuredOn: string, weightKg: number, waistCm: number, extra: Record<string, number> = {}) => ({
  measuredOn,
  weightKg,
  waistCm,
  armCm: null,
  thighCm: null,
  chestCm: null,
  ...extra,
})

// Pesées du lundi depuis septembre : 0,4 kg de moins par semaine en novembre (maquette 14:615).
const MEASURES = [
  measure('2026-09-07', 88.5, 96),
  measure('2026-10-05', 86.9, 95),
  measure('2026-10-26', 85.8, 93.5),
  measure('2026-11-02', 85.4, 93.5),
  measure('2026-11-09', 85, 93),
  measure('2026-11-16', 84.6, 92.5),
  measure('2026-11-23', 84.2, 92, { armCm: 36, thighCm: 58, chestCm: 104 }),
]

const onBack = vi.fn()

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  onBack.mockReset()
  api.fetchMeasurements.mockResolvedValue(MEASURES)
  api.saveMeasurement.mockResolvedValue(undefined)
})

async function show() {
  const user = userEvent.setup()
  render(<BodyDetail date={date} backLabel="Parcourir" onBack={onBack} />)
  await screen.findByRole('heading', { level: 1, name: 'Corps' })
  await screen.findByText('Dernière pesée')
  return user
}

test('corps : dernière pesée, date et tendance', async () => {
  await show()

  const weight = screen.getByRole('region', { name: 'Dernière pesée' })
  expect(within(weight).getByText('84,2')).toBeInTheDocument()
  expect(within(weight).getByText(/Pesée du 23\/11/)).toHaveTextContent('Pesée du 23/11 · −0,4 kg par semaine sur 3 semaines')
  expect(within(weight).getByRole('img', { name: /^Poids sur 3 mois/ })).toBeInTheDocument()
  // Une pesée par semaine : une seule courbe, qui relie les pesées par-dessus les jours sans mesure.
  expect(weight.querySelectorAll('path[data-segment]')).toHaveLength(1)
})

test('les périodes 3 mois, 6 mois et 1 an', async () => {
  const user = await show()

  expect(screen.getByRole('radio', { name: '3 mois' })).toBeChecked()
  await user.click(screen.getByRole('radio', { name: '1 an' }))

  expect(screen.getByRole('img', { name: /^Poids sur 1 an/ })).toBeInTheDocument()
})

test('tour de taille : dernière valeur et écart sur 4 semaines', async () => {
  await show()

  const waist = screen.getByRole('region', { name: 'Tour de taille' })
  // Une graduation de la courbe vaut aussi 92 : la valeur se lit par le résumé du graphique.
  expect(within(waist).getByRole('img', { name: 'Tour de taille sur 3 mois : 92 cm à la dernière mesure' })).toBeInTheDocument()
  expect(within(waist).getByText('−1,5 cm en 4 semaines')).toBeInTheDocument()
})

test('mensurations : les dernières valeurs et leur date', async () => {
  await show()

  const body = screen.getByRole('region', { name: 'Mensurations' })
  expect(within(body).getByText('le 23/11')).toBeInTheDocument()
  expect(within(body).getByRole('row', { name: /Bras/ })).toHaveTextContent('36 cm')
  expect(within(body).getByRole('row', { name: /Cuisse/ })).toHaveTextContent('58 cm')
  expect(within(body).getByRole('row', { name: /Poitrine/ })).toHaveTextContent('104 cm')
})

test('prochaine pesée : aujourd’hui, une semaine après la dernière', async () => {
  await show()

  expect(screen.getByText('Prochaine pesée : aujourd’hui')).toBeInTheDocument()
})

test('prochaine pesée à venir : son jour et sa date', async () => {
  api.fetchMeasurements.mockResolvedValue([...MEASURES.slice(0, -1), measure('2026-11-26', 84.2, 92)])

  await show()

  expect(screen.getByText('Prochaine pesée : jeudi 3 décembre')).toBeInTheDocument()
})

test('corps sans pesée', async () => {
  api.fetchMeasurements.mockResolvedValue([])
  render(<BodyDetail date={date} backLabel="Parcourir" onBack={onBack} />)

  expect(await screen.findByText('Pas encore de pesée')).toBeInTheDocument()
  expect(screen.getByText('Poids et tour de taille, une fois par semaine : la courbe et la tendance apparaîtront ici.')).toBeInTheDocument()
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
  // Rien à comparer : pas de choix de période (conception, §8.4).
  expect(screen.queryByRole('radiogroup', { name: 'Période' })).not.toBeInTheDocument()
  expect(screen.getByText('Prochaine pesée : aujourd’hui')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Nouvelle mesure' })).toBeInTheDocument()
})

test('Nouvelle mesure : la feuille enregistre, la pesée du jour s’affiche', async () => {
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Nouvelle mesure' }))
  const sheet = screen.getByRole('dialog', { name: 'Nouvelle mesure' })
  await user.type(within(sheet).getByLabelText('Poids (kg)'), '83,9')
  await user.type(within(sheet).getByLabelText('Tour de taille (cm)'), '91,5')
  await user.click(within(sheet).getByRole('button', { name: 'Enregistrer la mesure' }))

  expect(await within(sheet).findByRole('status')).toHaveTextContent('Mesure enregistrée.')
  expect(api.saveMeasurement).toHaveBeenCalledWith({
    measuredOn: '2026-11-30',
    weightKg: 83.9,
    waistCm: 91.5,
    armCm: null,
    thighCm: null,
    chestCm: null,
  })
  await user.click(within(sheet).getByRole('button', { name: 'Terminé' }))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Dernière pesée' })).getByText('83,9')).toBeInTheDocument()
  expect(screen.getByText('Prochaine pesée : lundi 7 décembre')).toBeInTheDocument()
})

test('chargement en échec : le message, puis Réessayer', async () => {
  api.fetchMeasurements.mockRejectedValueOnce(new Error('Failed to fetch'))
  const user = userEvent.setup()
  render(<BodyDetail date={date} backLabel="Parcourir" onBack={onBack} />)

  expect(await screen.findByRole('alert')).toHaveTextContent('Les mesures n’ont pas pu être chargées.')
  await user.click(screen.getByRole('button', { name: 'Réessayer' }))

  expect(await screen.findByText('Dernière pesée')).toBeInTheDocument()
})

test('deux pesées suffisent à une courbe', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-11-23', 84.2, 92), measure('2026-11-30', 84, 91.8)])

  await show()

  const weight = screen.getByRole('region', { name: 'Dernière pesée' })
  expect(within(weight).getByRole('img', { name: /^Poids sur 3 mois/ })).toBeInTheDocument()
  expect(weight.querySelectorAll('path[data-segment]')).toHaveLength(1)
  expect(weight.textContent).not.toContain('NaN')
})
