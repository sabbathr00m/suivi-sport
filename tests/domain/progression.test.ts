import { expect, test } from 'vitest'
import { nextLoad } from '../../src/lib/domain/progression'

const done = (load: number) => ({ load, allRepsCompleted: true })
const missed = (load: number) => ({ load, allRepsCompleted: false })

test('nextLoad propose +2.5 après trois séances toutes reps validées', () => {
  expect(nextLoad([done(40), done(40), done(40)], 2.5)).toBe(42.5)
})

test('nextLoad renvoie null si la dernière séance est incomplète', () => {
  expect(nextLoad([done(40), done(40), missed(40)], 2.5)).toBeNull()
})

test('nextLoad renvoie null avec moins de trois séances d historique', () => {
  expect(nextLoad([done(40), done(40)], 2.5)).toBeNull()
})

test('nextLoad ne regarde que les trois dernières séances', () => {
  expect(nextLoad([missed(40), done(40), done(40), done(40)], 2.5)).toBe(42.5)
})

test('nextLoad renvoie null si une des trois dernières séances est incomplète', () => {
  expect(nextLoad([done(40), missed(40), done(40)], 2.5)).toBeNull()
})

test('nextLoad part de la charge de la dernière séance', () => {
  expect(nextLoad([done(37.5), done(40), done(40)], 2.5)).toBe(42.5)
})
