import { expect, test } from 'vitest'
import { latestPerDay, movingAverage, trendPoints, weightTrend } from '../../src/lib/domain/weight'

test('movingAverage sur 3 jours de données et une fenêtre de 7 calcule sur les jours disponibles', () => {
  const result = movingAverage(
    [
      { day: '2026-11-16', value: 90 },
      { day: '2026-11-17', value: 89 },
      { day: '2026-11-18', value: 88 },
    ],
    7,
  )

  expect(result).toEqual([
    { day: '2026-11-16', value: 90 },
    { day: '2026-11-17', value: 89.5 },
    { day: '2026-11-18', value: 89 },
  ])
})

test('movingAverage ne renvoie jamais NaN sur une série non vide', () => {
  const result = movingAverage([{ day: '2026-11-16', value: 90 }], 7)

  expect(result).toHaveLength(1)
  expect(result.every((point) => Number.isFinite(point.value))).toBe(true)
})

test('movingAverage renvoie une série vide pour une entrée vide', () => {
  expect(movingAverage([], 7)).toEqual([])
})

test('deux valeurs au même jour : la dernière écrase la précédente', () => {
  const result = movingAverage(
    [
      { day: '2026-11-16', value: 95 },
      { day: '2026-11-16', value: 90 },
    ],
    7,
  )

  expect(result).toEqual([{ day: '2026-11-16', value: 90 }])
})

test('movingAverage ignore les jours sortis de la fenêtre', () => {
  const result = movingAverage(
    [
      { day: '2026-11-01', value: 100 },
      { day: '2026-11-08', value: 90 },
    ],
    7,
  )

  // Le 1er est à 7 jours du 8 : hors d'une fenêtre de 7 jours finissant le 8.
  expect(result[1]).toEqual({ day: '2026-11-08', value: 90 })
})

test('movingAverage trie les points par jour', () => {
  const result = movingAverage(
    [
      { day: '2026-11-17', value: 88 },
      { day: '2026-11-16', value: 90 },
    ],
    7,
  )

  expect(result.map((point) => point.day)).toEqual(['2026-11-16', '2026-11-17'])
})

test('weightTrend renvoie une pente négative sur une série décroissante', () => {
  // -0,1 kg par jour pendant 21 jours.
  const points = Array.from({ length: 21 }, (_, i) => ({
    day: `2026-11-${String(i + 1).padStart(2, '0')}`,
    value: 90 - i * 0.1,
  }))

  const slope = weightTrend(points, 3)

  expect(slope).toBeLessThan(0)
  expect(slope).toBeGreaterThan(-0.75)
  expect(slope).toBeLessThan(-0.5)
})

test('avec des pesées hebdomadaires, la tendance sur 3 semaines porte sur les 4 dernières', () => {
  const points = [
    { day: '2026-11-01', value: 96 },
    { day: '2026-11-08', value: 93 },
    { day: '2026-11-15', value: 91 },
    { day: '2026-11-22', value: 91 },
    { day: '2026-11-29', value: 91 },
  ]

  // Régression sur 93, 91, 91, 91 aux jours 0, 7, 14, 21 : −0,6 kg par semaine.
  // La pesée du 1er novembre, quatre semaines avant la dernière, n'y entre pas.
  expect(weightTrend(points, 3)).toBeCloseTo(-0.6, 6)
})

test('une pesée décalée de quelques jours reste dans la fenêtre de 3 semaines', () => {
  const points = [
    { day: '2026-11-06', value: 93 },
    { day: '2026-11-15', value: 91 },
    { day: '2026-11-22', value: 91 },
    { day: '2026-11-29', value: 91 },
  ]

  expect(trendPoints(points, 3).map((point) => point.day)).toEqual([
    '2026-11-06',
    '2026-11-15',
    '2026-11-22',
    '2026-11-29',
  ])
})

test('latestPerDay garde une valeur par jour, la dernière saisie, triée', () => {
  expect(
    latestPerDay([
      { day: '2026-11-22', value: 91 },
      { day: '2026-11-15', value: 95 },
      { day: '2026-11-15', value: 92 },
    ]),
  ).toEqual([
    { day: '2026-11-15', value: 92 },
    { day: '2026-11-22', value: 91 },
  ])
})

test('weightTrend vaut 0 quand il n y a pas assez de points', () => {
  expect(weightTrend([], 3)).toBe(0)
  expect(weightTrend([{ day: '2026-11-16', value: 90 }], 3)).toBe(0)
})
