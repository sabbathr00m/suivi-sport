import { expect, test } from 'vitest'
import { signalText } from '../../../src/features/review/reviewText'

test('l’assiduité parle de séances attendues, plus de jours prévus', () => {
  // Les séances se font n'importe quel jour (conception du 30/11) : seul compte leur nombre.
  expect(signalText({ kind: 'low_adherence', detail: { done: 5, planned: 8, rate: 0.625, windowDays: 14 } })).toBe(
    'Assiduité : 5 séances sur 8 attendues en 14 jours',
  )
})
