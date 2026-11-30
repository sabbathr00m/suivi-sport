import { expect, test } from 'vitest'
import { inkOn } from '../../src/charts/color'
import { linear } from '../../src/charts/scale'

test('échelle linéaire, y compris inversée', () => {
  const y = linear([0, 100], [120, 0])
  expect(y(0)).toBe(120)
  expect(y(100)).toBe(0)
  expect(y(50)).toBe(60)
})

test('un domaine plat renvoie le milieu, jamais NaN', () => {
  expect(linear([5, 5], [0, 100])(5)).toBe(50)
})

test('encre lisible sur la couleur d’un bloc', () => {
  // Léger et profond (sombres) portent du blanc ; paradoxal et éveil (clairs), du presque-noir.
  expect(inkOn('#5856D6')).toBe('clair')
  expect(inkOn('#2e2c8c')).toBe('clair')
  expect(inkOn('#9C9AF2')).toBe('sombre')
  expect(inkOn('rgb(174, 174, 178)')).toBe('sombre')
  expect(inkOn('#fff')).toBe('sombre')
})

test('une couleur illisible garde l’encre blanche', () => {
  expect(inkOn('')).toBe('clair')
  expect(inkOn('var(--inconnue)')).toBe('clair')
})
