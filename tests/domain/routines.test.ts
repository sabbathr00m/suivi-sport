import { expect, test } from 'vitest'
import { parseRoutine } from '../../src/lib/domain/routines'

const jumpingJacks = { label: 'Jumping jacks', dose: '1 min', guide: null }

test('un échauffement bien formé est lu tel quel', () => {
  const routine = {
    minutes: 5,
    steps: [jumpingJacks, { label: 'Squats au poids du corps', dose: '10', guide: 'squat-poids-du-corps' }],
  }

  expect(parseRoutine(routine)).toEqual(routine)
})

test.each([
  ['null', null],
  ['un objet vide', {}],
  ['aucune étape', { minutes: 5, steps: [] }],
  ['une chaîne', 'x'],
  ['une durée nulle', { minutes: 0, steps: [jumpingJacks] }],
  ['une durée négative', { minutes: -3, steps: [jumpingJacks] }],
  ['une durée non entière', { minutes: 4.5, steps: [jumpingJacks] }],
  ['une durée en texte', { minutes: '5', steps: [jumpingJacks] }],
  ['des étapes qui ne sont pas une liste', { minutes: 5, steps: jumpingJacks }],
  ['un tableau', [jumpingJacks]],
])('%s ne donne aucun échauffement', (_, value) => {
  expect(parseRoutine(value)).toBeNull()
})

test('une étape mal formée est écartée, les autres restent', () => {
  const routine = parseRoutine({
    minutes: 4,
    steps: [
      { dose: '10' },
      { label: 'Cercles de hanches', dose: '10 par sens', guide: 3 },
      { label: '   ', dose: '10' },
      'Chat-vache',
      null,
      { label: ' Chat-vache ', dose: '8', guide: 'chat-vache' },
    ],
  })

  expect(routine).toEqual({ minutes: 4, steps: [{ label: 'Chat-vache', dose: '8', guide: 'chat-vache' }] })
})

test('sans dose, la dose est vide ; sans fiche, la fiche est nulle', () => {
  expect(parseRoutine({ minutes: 4, steps: [{ label: 'Posture de l’enfant' }] })).toEqual({
    minutes: 4,
    steps: [{ label: 'Posture de l’enfant', dose: '', guide: null }],
  })
})

test('toutes les étapes mal formées : aucun échauffement', () => {
  expect(parseRoutine({ minutes: 5, steps: [{ dose: '1 min' }, { label: '' }] })).toBeNull()
})
