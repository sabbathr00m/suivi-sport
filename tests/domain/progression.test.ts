import { expect, test } from 'vitest'
import {
  DUMBBELL_INCREMENT_KG,
  LOAD_INCREMENT_KG,
  loadStep,
  nextLoad,
  SECONDS_STEP,
} from '../../src/lib/domain/progression'

let day = 0
const session = (load: number, allRepsCompleted: boolean) => ({
  day: `2026-11-${String(++day).padStart(2, '0')}`,
  load,
  allRepsCompleted,
})
const done = (load: number) => session(load, true)
const missed = (load: number) => session(load, false)

// Règle du programme, retenue par Brayan : +2,5 kg dès que toutes les séries passent.
test('nextLoad propose +2,5 kg dès que la dernière séance est validée', () => {
  expect(nextLoad([done(40)], 2.5)).toBe(42.5)
})

test('nextLoad renvoie null si la dernière séance est incomplète', () => {
  expect(nextLoad([done(40), done(40), missed(40)], 2.5)).toBeNull()
})

test('nextLoad renvoie null sans historique', () => {
  expect(nextLoad([], 2.5)).toBeNull()
})

test('nextLoad ne regarde que la dernière séance', () => {
  expect(nextLoad([missed(40), missed(40), done(40)], 2.5)).toBe(42.5)
})

test('nextLoad part de la charge de la dernière séance, même juste après une hausse', () => {
  expect(nextLoad([done(37.5), done(40)], 2.5)).toBe(42.5)
})

// Pas de l'haltère inconnu (salle de Brayan) : 2,5 kg par défaut, dans une constante à part.
test('pas de charge des haltères', () => {
  expect(LOAD_INCREMENT_KG).toBe(2.5)
  expect(DUMBBELL_INCREMENT_KG).toBe(2.5)
  expect(loadStep('Haltères')).toBe(DUMBBELL_INCREMENT_KG)
  expect(loadStep('Machine')).toBe(LOAD_INCREMENT_KG)
})

test('les exercices en durée avancent de 5 secondes', () => {
  expect(SECONDS_STEP).toBe(5)
})
