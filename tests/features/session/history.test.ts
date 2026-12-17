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
    { day: '2026-11-02', load: 37.5, allRepsCompleted: true, totalReps: 20 },
    { day: '2026-11-09', load: 42.5, allRepsCompleted: true, totalReps: 20 },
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

  expect(history.presse).toEqual([{ day: '2026-11-09', load: 40, allRepsCompleted: false, totalReps: 18 }])
})

test('une séance avec moins de séries que prévu ne compte pas comme validée', () => {
  const history = summarizeHistory(
    [{ exerciseId: 'presse', sessionDate: '2026-11-09', loadKg: 40, reps: 10 }],
    targets,
  )

  expect(history.presse).toEqual([{ day: '2026-11-09', load: 40, allRepsCompleted: false, totalReps: 10 }])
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

const plank = { planche: { targetSets: 3, targetReps: 45 } }
const plankSets = (seconds: number[]) =>
  seconds.map((reps) => ({ exerciseId: 'planche', sessionDate: '2026-12-14', loadKg: null, reps }))

test('au poids du corps, une séance sans aucune charge compte avec l’option, à charge nulle', () => {
  const history = summarizeHistory(plankSets([45, 45, 50]), plank, { includeBodyweight: true })

  expect(history.planche).toEqual([{ day: '2026-12-14', load: 0, allRepsCompleted: true, totalReps: 140 }])
})

test('au poids du corps, une série sous le haut de la fourchette : séance non validée', () => {
  const history = summarizeHistory(plankSets([45, 40, 45]), plank, { includeBodyweight: true })

  expect(history.planche).toEqual([{ day: '2026-12-14', load: 0, allRepsCompleted: false, totalReps: 130 }])
})

test('avec l’option, une séance chargée garde sa charge et ignore ses séries sans charge', () => {
  const history = summarizeHistory(
    [
      { exerciseId: 'presse', sessionDate: '2026-11-09', loadKg: 40, reps: 10 },
      { exerciseId: 'presse', sessionDate: '2026-11-09', loadKg: null, reps: 10 },
    ],
    targets,
    { includeBodyweight: true },
  )

  expect(history.presse).toEqual([{ day: '2026-11-09', load: 40, allRepsCompleted: false, totalReps: 10 }])
})

test('une séance porte aussi sa validation face à la cible de sa propre version, quand on la connaît', () => {
  const own = { targetSets: 2, targetReps: 8 }
  const history = summarizeHistory(
    [
      { exerciseId: 'presse', sessionDate: '2026-11-02', loadKg: 40, reps: 8, sessionTarget: own },
      { exerciseId: 'presse', sessionDate: '2026-11-02', loadKg: 40, reps: 8, sessionTarget: own },
      { exerciseId: 'presse', sessionDate: '2026-11-09', loadKg: 40, reps: 8 },
      { exerciseId: 'presse', sessionDate: '2026-11-09', loadKg: 40, reps: 8 },
    ],
    targets,
  )

  // Face à la cible d’aujourd’hui (2 × 10), aucune n’est validée ; face à la sienne (2 × 8), la
  // première l’est. Sans cible connue, rien n’est dit.
  expect(history.presse).toEqual([
    { day: '2026-11-02', load: 40, allRepsCompleted: false, validatedThen: true, totalReps: 16 },
    { day: '2026-11-09', load: 40, allRepsCompleted: false, totalReps: 16 },
  ])
})
