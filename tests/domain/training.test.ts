import { expect, test } from 'vitest'
import type { SessionRecord } from '../../src/lib/domain/signals'
import { loadPoints, sessionProgress, sessionsPerWeek, weekProgress } from '../../src/lib/domain/training'

// Première séance le lundi 30 novembre 2026 : objectif de 2 séances par semaine en semaines 1
// et 2, puis 3 (conception du 30/11, « séance suivante »).
const firstWeek: SessionRecord[] = [
  { day: '2026-11-30', programDayId: 'bas-a', status: 'done' },
  { day: '2026-12-02', programDayId: 'haut-a', status: 'partial' },
]

test('séances par semaine avec la montée en charge', () => {
  const weeks = sessionsPerWeek(firstWeek, [1, 2, 3, 4], '2026-12-03')
  expect(weeks).toHaveLength(8)
  expect(weeks.at(-1)).toEqual({ weekOf: '2026-11-30', done: 2, planned: 2 })
  // Avant la première séance, rien n'est prévu.
  expect(weeks[0]).toEqual({ weekOf: '2026-10-12', done: 0, planned: 0 })
})

test('séances par semaine : l’objectif passe à 3 en troisième semaine', () => {
  const sessions: SessionRecord[] = [
    ...firstWeek,
    { day: '2026-12-07', programDayId: 'bas-b', status: 'done' },
    { day: '2026-12-09', programDayId: 'haut-b', status: 'skipped' },
    { day: '2026-12-14', programDayId: 'bas-a', status: 'done' },
    { day: '2026-12-16', programDayId: 'haut-a', status: 'done' },
    // Hors programme : ne compte pas.
    { day: '2026-12-17', programDayId: null, status: 'done' },
  ]
  expect(sessionsPerWeek(sessions, [1, 2, 3, 4], '2026-12-17', 3)).toEqual([
    { weekOf: '2026-11-30', done: 2, planned: 2 },
    { weekOf: '2026-12-07', done: 1, planned: 2 },
    { weekOf: '2026-12-14', done: 2, planned: 3 },
  ])
})

test('charges d’un exercice en points du graphique', () => {
  expect(
    loadPoints([
      { day: '2026-11-02', load: 80, allRepsCompleted: true },
      { day: '2026-11-05', load: 82.5, allRepsCompleted: false },
    ]),
  ).toEqual([
    { day: '2026-11-02', value: 80 },
    { day: '2026-11-05', value: 82.5 },
  ])
})

const plan = [
  { exerciseId: 'a', targetSets: 2 },
  { exerciseId: 'b', targetSets: 3 },
]

test('avancement de la séance', () => {
  expect(sessionProgress(plan, [{ exerciseId: 'a' }, { exerciseId: 'a' }, { exerciseId: 'b' }])).toEqual({
    done: 1,
    total: 2,
    current: 'b',
    complete: false,
  })
})

test('avancement : rien de fait, puis tout', () => {
  expect(sessionProgress(plan, [])).toEqual({ done: 0, total: 2, current: 'a', complete: false })
  const all = [{ exerciseId: 'a' }, { exerciseId: 'a' }, { exerciseId: 'b' }, { exerciseId: 'b' }, { exerciseId: 'b' }]
  expect(sessionProgress(plan, all)).toEqual({ done: 2, total: 2, current: null, complete: true })
})

test('avancement : un exercice sauté reste l’exercice en cours', () => {
  const onlyB = [{ exerciseId: 'b' }, { exerciseId: 'b' }, { exerciseId: 'b' }]
  expect(sessionProgress(plan, onlyB)).toEqual({ done: 1, total: 2, current: 'a', complete: false })
})

const MONDAY_DONE: SessionRecord[] = [{ day: '2026-11-30', programDayId: 'bas-a', status: 'done' }]

test('la semaine montre ses 7 jours, cochés les jours de séance, sans jour manqué', () => {
  expect(weekProgress(MONDAY_DONE, [1, 2, 3, 4], '2026-12-01')).toEqual({
    days: [
      { weekday: 1, day: '2026-11-30', state: 'faite' },
      { weekday: 2, day: '2026-12-01', state: 'aujourdhui' },
      { weekday: 3, day: '2026-12-02', state: 'libre' },
      { weekday: 4, day: '2026-12-03', state: 'libre' },
      { weekday: 5, day: '2026-12-04', state: 'libre' },
      { weekday: 6, day: '2026-12-05', state: 'libre' },
      { weekday: 7, day: '2026-12-06', state: 'libre' },
    ],
    done: 1,
    planned: 2,
  })
})

test('la semaine : un jour passé sans séance reste libre, même déclaré manqué', () => {
  expect(weekProgress(MONDAY_DONE, [1, 2, 3, 4], '2026-12-03').days[1].state).toBe('libre')
  const skipped: SessionRecord[] = [...MONDAY_DONE, { day: '2026-12-02', programDayId: 'bas-b', status: 'skipped' }]
  expect(weekProgress(skipped, [1, 2, 3, 4], '2026-12-03').days[2].state).toBe('libre')
})

test('la semaine : avant toute séance, l’objectif est celui de la semaine 1', () => {
  const week = weekProgress([], [1, 2, 3, 4], '2026-12-02')
  expect(week.days).toHaveLength(7)
  expect(week.days[2]).toEqual({ weekday: 3, day: '2026-12-02', state: 'aujourdhui' })
  expect(week.done).toBe(0)
  expect(week.planned).toBe(2)
})

test('la semaine de la première séance attend 2 séances, même commencée un jeudi', () => {
  const thursday: SessionRecord[] = [{ day: '2026-12-03', programDayId: 'bas-a', status: 'done' }]
  expect(sessionsPerWeek(thursday, [1, 2, 3, 4], '2026-12-03', 1)).toEqual([
    { weekOf: '2026-11-30', done: 1, planned: 2 },
  ])
  expect(weekProgress(thursday, [1, 2, 3, 4], '2026-12-03').planned).toBe(2)
})
