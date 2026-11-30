import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  fetchMeasurements: vi.fn(),
  saveMeasurement: vi.fn(),
}))

vi.mock('../../../src/features/measurements/measurementsApi', () => api)

import { useMeasurements } from '../../../src/features/measurements/useMeasurements'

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

const entry = (weightKg: number, waistCm = 94) => ({ weightKg, waistCm, armCm: null, thighCm: null, chestCm: null })

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchMeasurements.mockResolvedValue([])
  api.saveMeasurement.mockResolvedValue(undefined)
})

async function ready() {
  const hook = renderHook(() => useMeasurements(date))
  await waitFor(() => expect(hook.result.current.loading).toBe(false))
  return hook
}

// Pesée hebdomadaire (choix de Brayan) : la dernière pesée, jamais une moyenne sur 7 jours.
test('la dernière pesée, sa date et les pesées de la courbe', async () => {
  api.fetchMeasurements.mockResolvedValue([
    measure('2026-11-01', 90),
    measure('2026-11-08', 89.4),
    measure('2026-11-15', 89),
  ])

  const { result } = await ready()

  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-15', value: 89 })
  expect(result.current.weighIns).toEqual([
    { day: '2026-11-01', value: 90 },
    { day: '2026-11-08', value: 89.4 },
    { day: '2026-11-15', value: 89 },
  ])
})

test('la mesure du jour remplace la précédente', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-11-15', 91), measure('2026-11-18', 92)])
  const { result } = await ready()

  await act(() => result.current.save(entry(90)))

  expect(result.current.measurements.filter((m) => m.measuredOn === '2026-11-18')).toEqual([
    measure('2026-11-18', 90, 94),
  ])
  expect(result.current.weighIns.map((point) => point.day)).toEqual(['2026-11-15', '2026-11-18'])
  expect(api.saveMeasurement).toHaveBeenCalledWith({
    measuredOn: '2026-11-18',
    weightKg: 90,
    waistCm: 94,
    armCm: null,
    thighCm: null,
    chestCm: null,
  })
})

test('les mesures optionnelles partent quand elles sont renseignées', async () => {
  const { result } = await ready()

  let saved = false
  await act(async () => {
    saved = await result.current.save({ ...entry(89), armCm: 36.5 })
  })

  expect(saved).toBe(true)
  expect(api.saveMeasurement).toHaveBeenCalledWith(expect.objectContaining({ armCm: 36.5, thighCm: null, chestCm: null }))
  expect(result.current.error).toBeNull()
})

test('la tendance en kg par semaine', async () => {
  api.fetchMeasurements.mockResolvedValue(
    Array.from({ length: 18 }, (_, i) => measure(`2026-11-${String(i + 1).padStart(2, '0')}`, 92 - i * 0.1)),
  )

  const { result } = await ready()

  // −0,1 kg par jour, mais le lissage sur 7 jours adoucit le début de la série ; arrondi au centième.
  expect(result.current.trendKgPerWeek).toBe(-0.6)
})

test('sous deux pesées dans la fenêtre, pas de tendance', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-10-01', 92), measure('2026-11-15', 89)])

  const { result } = await ready()

  expect(result.current.trendKgPerWeek).toBeNull()
})

test('le tour de taille : le dernier, et son écart sur 4 semaines', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-10-21', 90, 96), measure('2026-11-18', 89, 94)])

  const { result } = await ready()

  expect(result.current.waist).toEqual({ lastCm: 94, deltaCm4Weeks: -2 })
})

test('sans aucune mesure, rien n’est inventé', async () => {
  const { result } = await ready()

  expect(result.current.lastWeighIn).toBeNull()
  expect(result.current.trendKgPerWeek).toBeNull()
  expect(result.current.waist).toEqual({ lastCm: null, deltaCm4Weeks: null })
})

test('une erreur d’enregistrement est signalée, la mesure reste affichée', async () => {
  api.saveMeasurement.mockRejectedValue(new Error('Failed to fetch'))
  const { result } = await ready()

  let saved = true
  await act(async () => {
    saved = await result.current.save(entry(89))
  })

  expect(saved).toBe(false)
  expect(result.current.error).toBe(
    'La mesure n’a pas été enregistrée. Elle reste affichée ; réessayez quand le réseau revient.',
  )
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 89 })
})

test('un chargement raté est signalé', async () => {
  api.fetchMeasurements.mockRejectedValue(new Error('Failed to fetch'))

  const { result } = await ready()

  expect(result.current.error).toBe('Les mesures n’ont pas pu être chargées.')
})

test('une relecture après un chargement raté', async () => {
  api.fetchMeasurements.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  expect(result.current.error).toBe('Les mesures n’ont pas pu être chargées.')

  api.fetchMeasurements.mockResolvedValueOnce([measure('2026-11-15', 89)])
  act(() => result.current.reload())

  await waitFor(() => expect(result.current.lastWeighIn).toEqual({ day: '2026-11-15', value: 89 }))
  expect(result.current.error).toBeNull()
})
