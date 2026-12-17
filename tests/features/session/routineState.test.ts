import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { readRoutineState, writeRoutineState } from '../../../src/features/session/routineState'

const empty = { warmup: { checked: [], done: false }, cooldown: { checked: [] } }

beforeEach(() => localStorage.clear())

afterEach(() => vi.restoreAllMocks())

test('les cases cochées du jour se relisent', () => {
  const state = { warmup: { checked: [0, 2], done: true }, cooldown: { checked: [1] } }

  writeRoutineState('2026-12-17', state)

  expect(readRoutineState('2026-12-17')).toEqual(state)
})

test('un jour sans rien de coché part de zéro', () => {
  expect(readRoutineState('2026-12-17')).toEqual(empty)
})

test('les cases d’un jour précédent sont effacées de l’appareil', () => {
  writeRoutineState('2026-12-17', { warmup: { checked: [0], done: false }, cooldown: { checked: [] } })

  writeRoutineState('2026-12-18', { warmup: { checked: [1], done: false }, cooldown: { checked: [] } })

  expect(localStorage.getItem('suivi-sport:routine:2026-12-17')).toBeNull()
  expect(readRoutineState('2026-12-17')).toEqual(empty)
  expect(readRoutineState('2026-12-18').warmup.checked).toEqual([1])
})

test.each(['{pas du json', '"texte"', 'null', '{"warmup":{"checked":"0"}}', '{"warmup":{"checked":[0,"1",-2,1.5]}}'])(
  'une valeur abîmée (%s) se lit sans rien de coché de travers',
  (stored) => {
    localStorage.setItem('suivi-sport:routine:2026-12-17', stored)

    const state = readRoutineState('2026-12-17')

    expect(state.warmup.done).toBe(false)
    expect(state.warmup.checked.every((index) => Number.isInteger(index) && index >= 0)).toBe(true)
    expect(state.cooldown.checked).toEqual([])
  },
)

test('sans stockage sur l’appareil (navigation privée), rien ne plante', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('SecurityError')
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError')
  })

  expect(() => writeRoutineState('2026-12-17', empty)).not.toThrow()
  expect(readRoutineState('2026-12-17')).toEqual(empty)
})
