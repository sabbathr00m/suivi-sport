import { expect, test } from 'vitest'
import { roundTicks } from '../../../src/features/browse/period'

test('des graduations rondes, à l’intérieur du domaine de la courbe', () => {
  // Fréquence au repos réelle du 30 novembre : de 53 à 86 avec la marge.
  expect(roundTicks([53, 86])).toEqual([60, 70, 80])
  expect(roundTicks([20, 76])).toEqual([20, 40, 60])
  // Comme la maquette 14:739 : un pas de 2 sur une fréquence au repos stable.
  expect(roundTicks([53, 62])).toEqual([54, 56, 58, 60, 62])
  // VO2 max : quelques dixièmes d'écart.
  expect(roundTicks([36, 39])).toEqual([36, 37, 38, 39])
  expect(roundTicks([40, 42])).toEqual([40, 40.5, 41, 41.5, 42])
})

test('un domaine plat garde une graduation', () => {
  expect(roundTicks([56, 56])).toEqual([56])
})
