import { expect, test } from 'vitest'
import { replacementCandidates, type CatalogueExercise } from '../../src/lib/domain/replacements'

const exercise = (
  slug: string,
  muscleGroup: string,
  alternativeSlugs: string[] = [],
): CatalogueExercise => ({ slug, name: slug, muscleGroup, equipment: 'Machine', alternativeSlugs })

const catalogue = [
  exercise('presse-cuisses', 'Quadriceps', ['hack-squat', 'goblet-squat']),
  exercise('hack-squat', 'Quadriceps'),
  exercise('goblet-squat', 'Quadriceps'),
  exercise('leg-extension', 'Quadriceps', ['goblet-squat', 'split-squat-bulgare']),
  exercise('split-squat-bulgare', 'Quadriceps et fessiers'),
  exercise('curl-biceps-halteres', 'Biceps'),
  exercise('sdt-roumain-halteres', 'Ischio-jambiers', ['leg-curl-assis', 'hip-thrust-machine']),
  exercise('leg-curl-assis', 'Ischio-jambiers'),
  exercise('hip-thrust-machine', 'Fessiers'),
]

const slugs = (slug: string) => replacementCandidates(slug, catalogue).map((candidate) => candidate.slug)

test('les alternatives du catalogue viennent en premier, dans leur ordre', () => {
  expect(slugs('presse-cuisses').slice(0, 2)).toEqual(['hack-squat', 'goblet-squat'])
})

test('les autres exercices du même groupe musculaire complètent la liste, et eux seuls', () => {
  expect(slugs('presse-cuisses')).toEqual(['hack-squat', 'goblet-squat', 'leg-extension'])
})

test('une alternative du catalogue reste proposée même si son groupe est libellé autrement', () => {
  expect(slugs('sdt-roumain-halteres')).toEqual(['leg-curl-assis', 'hip-thrust-machine'])
})

test('l exercice lui-même et les doublons sont exclus', () => {
  expect(slugs('leg-extension')).toEqual([
    'goblet-squat',
    'split-squat-bulgare',
    'hack-squat',
    'presse-cuisses',
  ])
})

test('une alternative absente du catalogue est ignorée', () => {
  const withGhost = [exercise('rowing', 'Dos', ['fantome']), exercise('tirage', 'Dos')]

  expect(replacementCandidates('rowing', withGhost).map((candidate) => candidate.slug)).toEqual(['tirage'])
})

test('un exercice inconnu du catalogue n a aucun remplaçant', () => {
  expect(slugs('inconnu')).toEqual([])
})
