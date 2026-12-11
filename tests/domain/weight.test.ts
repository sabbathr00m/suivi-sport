import { expect, test } from 'vitest'
import {
  dailyWeighIns,
  latestPerDay,
  mergeByDay,
  morningWeighIns,
  movingAverage,
  trendPoints,
  weighInOf,
  weeklyPoints,
  weightTrend,
  type WeighInSource,
} from '../../src/lib/domain/weight'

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

// Pesées horodatées (11/12/2026). Décembre : heure d'hiver, Paris = UTC+1.
function weighIn(at: string, kg: number, source: WeighInSource = 'sante') {
  return weighInOf({ at, kg, source })
}

test('weighInOf normalise l instant et le range dans sa demi-journée de Paris', () => {
  expect(weighInOf({ at: '2026-12-11T07:02:13+01:00', kg: 84.2, source: 'sante' })).toEqual({
    at: '2026-12-11T06:02:13.000Z',
    kg: 84.2,
    source: 'sante',
    day: '2026-12-11',
    slot: 'matin',
  })
  // 11 h 30 à New York : 17 h 30 à Paris, donc le soir.
  expect(weighIn('2026-12-11T11:30:00-05:00', 85).slot).toBe('soir')
  // 0 h 30 à Paris : le jour de Paris, pas celui d'UTC.
  expect(weighIn('2026-12-10T23:30:00Z', 84).day).toBe('2026-12-11')
})

test('le matin s arrête à midi, heure de Paris, en hiver comme en été', () => {
  expect(weighIn('2026-12-11T10:59:59Z', 84).slot).toBe('matin')
  expect(weighIn('2026-12-11T11:00:00Z', 84).slot).toBe('soir')
  expect(weighIn('2026-07-01T09:59:59Z', 84).slot).toBe('matin')
  expect(weighIn('2026-07-01T10:00:00Z', 84).slot).toBe('soir')
})

test('le poids du matin est la première pesée de la balance avant midi, jour par jour', () => {
  const weighIns = [
    weighIn('2026-12-11T06:05:00Z', 84.2),
    weighIn('2026-12-11T06:40:00Z', 83.9),
    weighIn('2026-12-11T18:40:00Z', 85.1),
    weighIn('2026-12-10T06:10:00Z', 84.5),
  ]

  expect(dailyWeighIns(weighIns, 'matin')).toEqual([
    { day: '2026-12-10', value: 84.5 },
    { day: '2026-12-11', value: 84.2 },
  ])
})

test('le poids du soir est la première pesée de la balance à partir de midi', () => {
  const weighIns = [
    weighIn('2026-12-11T06:05:00Z', 84.2),
    weighIn('2026-12-11T18:40:00Z', 85.1),
    weighIn('2026-12-11T21:15:00Z', 84.8),
  ]

  expect(dailyWeighIns(weighIns, 'soir')).toEqual([{ day: '2026-12-11', value: 85.1 }])
})

test('une saisie à la main l emporte sur la balance dans sa demi-journée, la dernière faisant foi', () => {
  const weighIns = [
    weighIn('2026-12-11T06:05:00Z', 84.2),
    weighIn('2026-12-11T07:10:00Z', 84.6, 'manuel'),
    weighIn('2026-12-11T08:30:00Z', 84.4, 'manuel'),
    weighIn('2026-12-11T09:00:00Z', 83.8),
    // Une saisie de l'après-midi compte comme pesée du soir : le matin n'en dépend pas.
    weighIn('2026-12-11T14:00:00Z', 90, 'manuel'),
  ]

  expect(dailyWeighIns(weighIns, 'matin')).toEqual([{ day: '2026-12-11', value: 84.4 }])
  expect(dailyWeighIns(weighIns, 'soir')).toEqual([{ day: '2026-12-11', value: 90 }])
})

test('l ordre des pesées reçues ne change rien au résultat', () => {
  const weighIns = [
    weighIn('2026-12-11T06:05:00Z', 84.2),
    weighIn('2026-12-11T06:40:00Z', 83.9),
    weighIn('2026-12-10T07:10:00Z', 84.6, 'manuel'),
    weighIn('2026-12-10T08:30:00Z', 84.4, 'manuel'),
    weighIn('2026-12-10T06:00:00Z', 84.9),
  ]
  const expected = [
    { day: '2026-12-10', value: 84.4 },
    { day: '2026-12-11', value: 84.2 },
  ]

  expect(dailyWeighIns(weighIns, 'matin')).toEqual(expected)
  expect(dailyWeighIns([...weighIns].reverse(), 'matin')).toEqual(expected)
})

test('les anciennes pesées hebdomadaires comptent comme pesées du matin', () => {
  const weekly = [
    { day: '2026-11-30', value: 86 },
    { day: '2026-12-07', value: 85.5 },
    { day: '2026-12-10', value: 85 },
  ]
  const weighIns = [
    // Le même jour qu'une pesée hebdomadaire : la pesée horodatée l'emporte.
    weighIn('2026-12-07T06:30:00Z', 85.2),
    // Un soir seul ne remplace pas la pesée hebdomadaire du jour.
    weighIn('2026-12-10T19:00:00Z', 86.1),
    weighIn('2026-12-11T06:05:00Z', 84.2),
  ]

  expect(morningWeighIns(weighIns, weekly)).toEqual([
    { day: '2026-11-30', value: 86 },
    { day: '2026-12-07', value: 85.2 },
    { day: '2026-12-10', value: 85 },
    { day: '2026-12-11', value: 84.2 },
  ])
})

test('mergeByDay : la première série l emporte jour par jour, et un vide efface le jour', () => {
  const merged = mergeByDay(
    [
      { day: '2026-12-09', value: 92 },
      { day: '2026-12-02', value: null },
    ],
    [
      { day: '2026-12-02', value: 94 },
      { day: '2026-11-25', value: 95 },
      { day: '2026-12-09', value: 93 },
    ],
  )

  expect(merged).toEqual([
    { day: '2026-11-25', value: 95 },
    { day: '2026-12-09', value: 92 },
  ])
})

test('weeklyPoints : une pesée par semaine donne les pesées elles-mêmes, les dernières seulement', () => {
  const weekly = [
    { day: '2026-11-02', value: 85.4 },
    { day: '2026-11-09', value: 85 },
    // Un jour de retard : toujours une par semaine.
    { day: '2026-11-17', value: 84.6 },
    { day: '2026-11-24', value: 84.2 },
  ]

  expect(weeklyPoints(weekly, 8)).toEqual(weekly)
  expect(weeklyPoints(weekly, 2)).toEqual(weekly.slice(-2))
  expect(weeklyPoints([], 8)).toEqual([])
})

test('weeklyPoints : une pesée du matin par jour donne la moyenne de chaque semaine, la dernière en cours', () => {
  // Du lundi 16 au mercredi 25 novembre : 80 puis 82 en alternance la première semaine, 81 ensuite.
  const daily = Array.from({ length: 10 }, (_, index) => ({
    day: `2026-11-${String(16 + index).padStart(2, '0')}`,
    value: index < 7 ? (index % 2 === 0 ? 80 : 82) : 81,
  }))

  const points = weeklyPoints(daily, 8)

  expect(points.map((point) => point.day)).toEqual(['2026-11-22', '2026-11-25'])
  // Dimanche 22 : la moyenne du lundi au dimanche (4 × 80 + 3 × 82) / 7.
  expect(points[0].value).toBeCloseTo((4 * 80 + 3 * 82) / 7, 10)
  // Mercredi 25 : les 7 jours qui finissent ce jour-là, du jeudi 19 au mercredi 25.
  expect(points[1].value).toBeCloseTo((80 + 82 + 80 + 81 * 3 + 82) / 7, 10)
})

