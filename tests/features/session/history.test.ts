import { expect, test } from 'vitest'
import { summarizeHistory } from '../../../src/features/session/history'

const targets = { presse: { targetSets: 2, targetReps: 10 } }

test('résume chaque séance passée par sa charge la plus lourde, en ordre chronologique', () => {
  const history = summarizeHistory(
    [
      { exerciseId: 'presse', sessionDate: '2026-11-09', loadKg: 40, reps: 10 },
      { exerciseId: 'presse', sessionDate: '2026-11-09', loadKg: 42.5, reps: 10 },
      { exerciseId: 'presse', sessionDate: '2026-11-02', loadKg: 37.5, reps: 10 },
      { exerciseId: 'presse', sessionDate: '2026-11-02', loadKg: 37.5, reps: 10 },
    ],
    targets,
  )

  expect(history.presse).toEqual([
    { day: '2026-11-02', load: 37.5, allRepsCompleted: true },
    { day: '2026-11-09', load: 42.5, allRepsCompleted: true },
  ])
})

test('une séance avec une série sous la cible ne compte pas comme validée', () => {
  const history = summarizeHistory(
    [
      { exerciseId: 'presse', sessionDate: '2026-11-09', loadKg: 40, reps: 10 },
      { exerciseId: 'presse', sessionDate: '2026-11-09', loadKg: 40, reps: 8 },
    ],
    targets,
  )

  expect(history.presse).toEqual([{ day: '2026-11-09', load: 40, allRepsCompleted: false }])
})

test('une séance avec moins de séries que prévu ne compte pas comme validée', () => {
  const history = summarizeHistory(
    [{ exerciseId: 'presse', sessionDate: '2026-11-09', loadKg: 40, reps: 10 }],
    targets,
  )

  expect(history.presse).toEqual([{ day: '2026-11-09', load: 40, allRepsCompleted: false }])
})

test('ignore les séries sans charge', () => {
  const history = summarizeHistory(
    [{ exerciseId: 'planche', sessionDate: '2026-11-09', loadKg: null, reps: 40 }],
    { planche: { targetSets: 3, targetReps: 40 } },
  )

  expect(history.planche).toBeUndefined()
})

test('chaque séance garde l heure de sa dernière série', () => {
  const history = summarizeHistory(
    [
      { exerciseId: 'presse', sessionDate: '2026-11-09', loadKg: 40, reps: 10, performedAt: '2026-11-09T18:25:00+00:00' },
      { exerciseId: 'presse', sessionDate: '2026-11-09', loadKg: 40, reps: 10, performedAt: '2026-11-09T18:10:00+00:00' },
    ],
    targets,
  )

  expect(history.presse[0].performedAt).toBe('2026-11-09T18:25:00+00:00')
})
