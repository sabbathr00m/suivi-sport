import { expect, test } from 'vitest'
import { reviewPeriod } from '../../src/lib/domain/weeklyReview'

test('le bilan porte sur les sept jours complets qui précèdent', () => {
  // Mercredi 23 décembre 2026.
  expect(reviewPeriod('2026-12-23')).toEqual({
    from: '2026-12-16',
    to: '2026-12-22',
    weekOf: '2026-12-21',
  })
})

test('un bilan par semaine : la clé est le lundi de la semaine en cours', () => {
  expect(reviewPeriod('2026-12-21').weekOf).toBe('2026-12-21')
  expect(reviewPeriod('2026-12-27').weekOf).toBe('2026-12-21')
  expect(reviewPeriod('2026-12-28').weekOf).toBe('2026-12-28')
})
