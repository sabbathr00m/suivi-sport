import { expect, test } from 'vitest'
import {
  mondayOf,
  nextProgramDay,
  programWeekOf,
  weeklyTarget,
  weekTarget,
  type OrderedSession,
} from '../../src/lib/domain/schedule'

test('semaines du programme, comptées depuis le lundi de la première séance', () => {
  expect(programWeekOf('2026-11-30', '2026-12-08')).toBe(2)
  expect(programWeekOf('2026-11-30', '2026-12-17')).toBe(3)
  expect(programWeekOf('2026-11-30', '2026-12-29')).toBe(5)
  // Première séance un jeudi : sa semaine est la semaine 1, dès le lundi.
  expect(programWeekOf('2026-12-03', '2026-11-30')).toBe(1)
})

test('sans première séance, c’est la semaine 1', () => {
  expect(programWeekOf(null, '2026-12-29')).toBe(1)
})

test('le lundi de la semaine', () => {
  expect(mondayOf('2026-12-03')).toBe('2026-11-30')
  expect(mondayOf('2026-11-30')).toBe('2026-11-30')
  expect(mondayOf('2026-12-06')).toBe('2026-11-30')
})

// Séance suivante (conception du 30/11) : l'ordre du programme, n'importe quel jour.
const DAYS = [
  { id: 'd3', weekday: 3, name: 'Bas du corps B' },
  { id: 'd1', weekday: 1, name: 'Bas du corps A' },
  { id: 'd4', weekday: 4, name: 'Haut du corps B (tirage)' },
  { id: 'd2', weekday: 2, name: 'Haut du corps A (poussée)' },
]
const session = (
  day: string,
  programDayId: string,
  programDayOrder: number | null,
  status: OrderedSession['status'] = 'done',
): OrderedSession => ({ day, programDayId, status, programDayOrder })

test('sans séance, la suite est la première séance du programme', () => {
  expect(nextProgramDay(DAYS, [], '2026-12-01')?.id).toBe('d1')
})

test('après chaque séance, la suivante dans l’ordre, puis on recommence', () => {
  expect(nextProgramDay(DAYS, [session('2026-12-01', 'd1', 1)], '2026-12-02')?.id).toBe('d2')
  const two = [session('2026-12-01', 'd1', 1), session('2026-12-03', 'd2', 2, 'partial')]
  expect(nextProgramDay(DAYS, two, '2026-12-05')?.id).toBe('d3')
  expect(nextProgramDay(DAYS, [session('2026-12-07', 'd4', 4)], '2026-12-08')?.id).toBe('d1')
})

test('la dernière séance par la date décide, quel que soit l’ordre de la liste', () => {
  const unordered = [session('2026-12-03', 'd2', 2), session('2026-12-01', 'd1', 1)]
  expect(nextProgramDay(DAYS, unordered, '2026-12-05')?.id).toBe('d3')
})

test('une séance commencée aujourd’hui reste la séance du jour', () => {
  const sessions = [session('2026-12-01', 'd1', 1), session('2026-12-02', 'd2', 2, 'partial')]
  expect(nextProgramDay(DAYS, sessions, '2026-12-02')?.id).toBe('d2')
})

test('une séance déclarée manquée ne fait pas avancer l’ordre', () => {
  const sessions = [session('2026-12-01', 'd1', 1), session('2026-12-02', 'd2', 2, 'skipped')]
  expect(nextProgramDay(DAYS, sessions, '2026-12-03')?.id).toBe('d2')
  // Déclarée manquée aujourd'hui : la séance reste à faire.
  expect(nextProgramDay(DAYS, sessions, '2026-12-02')?.id).toBe('d2')
})

test('après un changement de version, l’ordre de l’ancienne séance décide de la suite', () => {
  // La séance du 1er pointe vers le bas du corps A d'une version remplacée depuis.
  expect(nextProgramDay(DAYS, [session('2026-12-01', 'old-d1', 1)], '2026-12-02')?.id).toBe('d2')
  // Commencée aujourd'hui sur l'ancienne version : la séance du même rang dans la version active.
  expect(nextProgramDay(DAYS, [session('2026-12-02', 'old-d3', 3, 'partial')], '2026-12-02')?.id).toBe('d3')
})

test('une séance au rang inconnu se retrouve par son identifiant', () => {
  expect(nextProgramDay(DAYS, [session('2026-12-01', 'd2', null)], '2026-12-02')?.id).toBe('d3')
})

test('programme vide : pas de séance suivante', () => {
  expect(nextProgramDay([], [session('2026-12-01', 'd1', 1)], '2026-12-02')).toBeNull()
})

test('objectif : 2 en semaines 1 et 2, 3 en semaines 3 et 4, puis le programme entier', () => {
  expect([1, 2, 3, 4, 5, 9].map((week) => weeklyTarget(week, 4))).toEqual([2, 2, 3, 3, 4, 4])
  // Jamais plus de séances que le programme n'en compte.
  expect(weeklyTarget(3, 2)).toBe(2)
  expect(weeklyTarget(1, 0)).toBe(0)
})

test('objectif d’une semaine donnée, compté depuis la semaine de la première séance', () => {
  // Première séance le mercredi 2 décembre : la semaine du 30 novembre est la semaine 1.
  expect(weekTarget('2026-12-02', 4, '2026-11-30', '2026-12-20')).toBe(2)
  expect(weekTarget('2026-12-02', 4, '2026-12-14', '2026-12-20')).toBe(3)
  expect(weekTarget('2026-12-02', 4, '2026-12-28', '2027-01-03')).toBe(4)
  // Une semaine finie avant la première séance n'a rien de prévu.
  expect(weekTarget('2026-12-02', 4, '2026-11-23', '2026-12-20')).toBe(0)
})

test('avant toute séance, la semaine en cours vaut la semaine 1, les autres rien', () => {
  expect(weekTarget(null, 4, '2026-11-30', '2026-12-01')).toBe(2)
  expect(weekTarget(null, 4, '2026-11-23', '2026-12-01')).toBe(0)
})

test('nextProgramDay : la séance choisie à la main passe avant la suivante, pas avant celle commencée', () => {
  const done = [session('2026-12-01', 'd1', 1)]
  expect(nextProgramDay(DAYS, done, '2026-12-02', 'd3')?.id).toBe('d3')
  expect(nextProgramDay(DAYS, done, '2026-12-02', 'inconnue')?.id).toBe('d2')
  // Commencée aujourd'hui, la séance en base fait foi ; le lendemain, la suivante repart d'elle.
  const started = [...done, session('2026-12-02', 'd3', 3, 'partial')]
  expect(nextProgramDay(DAYS, started, '2026-12-02', 'd2')?.id).toBe('d3')
  expect(nextProgramDay(DAYS, started, '2026-12-03')?.id).toBe('d4')
})
