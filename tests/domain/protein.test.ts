import { expect, test } from 'vitest'
import {
  dailyProtein,
  inMealOrder,
  isMealTime,
  isTargetMet,
  mealTimeFor,
  proteinWeek,
  sameEntry,
} from '../../src/lib/domain/protein'

test('dailyProtein additionne les entrées du jour', () => {
  expect(dailyProtein([{ grams: 30 }, { grams: 25 }, { grams: 40 }])).toBe(95)
})

test('dailyProtein vaut 0 sans entrée', () => {
  expect(dailyProtein([])).toBe(0)
})

test('isTargetMet est vrai à la cible exacte', () => {
  expect(isTargetMet(120, 120)).toBe(true)
})

test('isTargetMet est faux juste sous la cible', () => {
  expect(isTargetMet(119, 120)).toBe(false)
})

const records = [
  // Hors de la fenêtre : ne compte pas.
  { day: '2026-11-22', proteinG: 130, targetMet: true },
  { day: '2026-11-24', proteinG: 125, targetMet: true },
  { day: '2026-11-25', proteinG: 98, targetMet: false },
  // Rien de saisi ce jour-là.
  { day: '2026-11-26', proteinG: 0, targetMet: false },
  { day: '2026-11-27', proteinG: 121, targetMet: true },
  { day: '2026-11-29', proteinG: 140, targetMet: true },
  { day: '2026-11-30', proteinG: 64, targetMet: false },
]

test('protéines des 7 derniers jours, aujourd’hui en cours', () => {
  const week = proteinWeek(records, '2026-11-30')
  expect(week).toHaveLength(7)
  expect(week[0].day).toBe('2026-11-24')
  expect(week.at(-1)).toEqual({ day: '2026-11-30', grams: 64, met: false })
  expect(week.filter((d) => d.met)).toHaveLength(3)
  expect(week.find((d) => d.day === '2026-11-26')).toEqual({ day: '2026-11-26', grams: null, met: false })
  expect(week.find((d) => d.day === '2026-11-28')).toEqual({ day: '2026-11-28', grams: null, met: false })
})

// — Heure des repas (11/12/2026) —

test('une heure de repas s’écrit « HH:MM », de 00:00 à 23:59', () => {
  for (const time of ['00:00', '08:15', '23:59']) expect(isMealTime(time)).toBe(true)
  for (const value of ['24:00', '8:15', '12:60', '12:30:00', '', null, 815, undefined]) {
    expect(isMealTime(value)).toBe(false)
  }
})

test('un repas ajouté à la journée en cours prend l’heure de Paris, en hiver comme en été', () => {
  expect(mealTimeFor(new Date('2026-12-03T22:50:00Z'), '2026-12-03')).toBe('23:50')
  expect(mealTimeFor(new Date('2026-07-01T10:00:00Z'), '2026-07-01')).toBe('12:00')
})

test('un repas ajouté à une journée qui n’est plus celle de Paris ne prend aucune heure', () => {
  // Vendredi 0 h 10 à Paris : l'heure du vendredi serait fausse pour le jeudi resté affiché.
  expect(mealTimeFor(new Date('2026-12-03T23:10:00Z'), '2026-12-03')).toBeUndefined()
  expect(mealTimeFor(new Date('2026-12-03T23:10:00Z'), '2026-12-04')).toBe('00:10')
})

test('les saisies dans l’ordre de la journée : sans heure d’abord, puis par heure, chacune avec sa place', () => {
  const poulet = { label: 'Poulet', grams: 45, time: '12:30' }
  const omelette = { label: 'Omelette', grams: 25 }
  const skyr = { label: 'Skyr', grams: 20, time: '08:15' }
  const shaker = { label: 'Shaker', grams: 25 }
  const yaourt = { label: 'Yaourt', grams: 10, time: '12:30' }

  expect(inMealOrder([poulet, omelette, skyr, shaker, yaourt])).toEqual([
    { entry: omelette, index: 1 },
    { entry: shaker, index: 3 },
    { entry: skyr, index: 2 },
    { entry: poulet, index: 0 },
    { entry: yaourt, index: 4 },
  ])
})

test('la même saisie : même repas, mêmes grammes et même heure', () => {
  const skyr = { label: 'Skyr', grams: 20, time: '08:15' }

  expect(sameEntry({ ...skyr }, skyr)).toBe(true)
  expect(sameEntry({ label: 'Skyr', grams: 20 }, { label: 'Skyr', grams: 20 })).toBe(true)
  expect(sameEntry({ ...skyr, time: '09:00' }, skyr)).toBe(false)
  expect(sameEntry({ label: 'Skyr', grams: 20 }, skyr)).toBe(false)
  expect(sameEntry({ ...skyr, grams: 25 }, skyr)).toBe(false)
  expect(sameEntry({ ...skyr, label: 'Poulet' }, skyr)).toBe(false)
  expect(sameEntry(undefined, skyr)).toBe(false)
})
