import { expect, test } from 'vitest'
import { loadUnit, repsRange, targetSentence, targetShort } from '../../../src/features/session/exerciseText'
import type { ProgramExercise } from '../../../src/features/session/types'

const exercise = (overrides: Partial<ProgramExercise>): ProgramExercise => ({
  exerciseId: 'ex',
  name: 'Exercice',
  position: 1,
  targetSets: 4,
  targetReps: 10,
  unit: 'reps',
  tracksLoad: true,
  equipment: 'Machine',
  note: null,
  lastLoad: null,
  suggestedLoad: null,
  ...overrides,
})

test('une fourchette de répétitions se lit « 8 à 12 »', () => {
  expect(targetSentence(exercise({ targetSets: 4, targetRepsMin: 8, targetReps: 12 }))).toBe(
    '4 séries de 8 à 12 répétitions',
  )
  expect(targetSentence(exercise({ targetSets: 3, targetRepsMin: 8, targetReps: 12, note: 'Par jambe' }))).toBe(
    '3 séries de 8 à 12 répétitions par jambe',
  )
  expect(
    targetSentence(exercise({ targetSets: 3, targetRepsMin: 30, targetReps: 45, unit: 'seconds', tracksLoad: false })),
  ).toBe('3 séries de 30 à 45 s')
})

test('sans fourchette, la cible se lit comme avant', () => {
  expect(targetSentence(exercise({ targetSets: 4, targetReps: 10 }))).toBe('4 séries de 10 répétitions')
  expect(targetSentence(exercise({ targetSets: 4, targetRepsMin: 10, targetReps: 10 }))).toBe('4 séries de 10 répétitions')
  expect(targetShort(exercise({ targetSets: 4, targetReps: 10 }))).toBe('4 × 10')
})

test('forme courte d’une fourchette', () => {
  expect(targetShort(exercise({ targetSets: 4, targetRepsMin: 8, targetReps: 12 }))).toBe('4 × 8-12')
  expect(targetShort(exercise({ targetSets: 3, targetRepsMin: 30, targetReps: 45, unit: 'seconds' }))).toBe('3 × 30-45 s')
})

test('repsRange avec le séparateur demandé', () => {
  expect(repsRange({ targetRepsMin: 8, targetReps: 12 }, '-')).toBe('8-12')
  expect(repsRange({ targetRepsMin: 8, targetReps: 12 }, ' à ')).toBe('8 à 12')
  expect(repsRange({ targetReps: 12 }, '-')).toBe('12')
  // Un bas de fourchette au-dessus du haut (donnée incohérente) ne s'affiche pas.
  expect(repsRange({ targetRepsMin: 14, targetReps: 12 }, '-')).toBe('12')
})

test('la charge d’un haltère unique se note en kilos, celle d’une paire par haltère', () => {
  expect(loadUnit(exercise({ equipment: 'Haltère' }))).toBe('kg')
  expect(loadUnit(exercise({ equipment: 'Haltères' }))).toBe('kg par haltère')
})
