import { expect, test } from 'vitest'
import { dailyProtein, isTargetMet } from '../../src/lib/domain/protein'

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
