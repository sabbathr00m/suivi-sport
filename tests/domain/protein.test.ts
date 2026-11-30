import { expect, test } from 'vitest'
import { dailyProtein, isTargetMet, proteinWeek } from '../../src/lib/domain/protein'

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
