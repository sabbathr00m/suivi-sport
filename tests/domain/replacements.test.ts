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

// Programme maison (lot 2, 17/12/2026) : les remplaçants ne sortent pas du matériel de Brayan.
const home: CatalogueExercise[] = [
  { slug: 'squat-goblet', name: 'Goblet squat', muscleGroup: 'Quadriceps', equipment: 'Haltère', alternativeSlugs: ['presse-cuisses', 'squat-bulgare', 'squat-poids-du-corps'] },
  { slug: 'presse-cuisses', name: 'Presse à cuisses', muscleGroup: 'Quadriceps', equipment: 'Machine', alternativeSlugs: [] },
  { slug: 'squat-bulgare', name: 'Squat bulgare', muscleGroup: 'Quadriceps', equipment: 'Haltère', alternativeSlugs: [] },
  { slug: 'squat-poids-du-corps', name: 'Squat au poids du corps', muscleGroup: 'Quadriceps', equipment: 'Poids du corps', alternativeSlugs: [] },
  { slug: 'extension-poulie', name: 'Extension à la poulie', muscleGroup: 'Quadriceps', equipment: 'Poulie', alternativeSlugs: [] },
  { slug: 'fentes-avant', name: 'Fentes avant', muscleGroup: 'Quadriceps', equipment: 'Haltère', alternativeSlugs: [] },
]

test('avec le matériel de Brayan, ni machine ni poulie ne sont proposées, alternatives comprises', () => {
  expect(
    replacementCandidates('squat-goblet', home, ['Haltère', 'Poids du corps']).map((candidate) => candidate.slug),
  ).toEqual(['squat-bulgare', 'squat-poids-du-corps', 'fentes-avant'])
})

test('sans liste de matériel, tout le catalogue reste permis, comme avant', () => {
  const all = ['presse-cuisses', 'squat-bulgare', 'squat-poids-du-corps', 'extension-poulie', 'fentes-avant']

  expect(replacementCandidates('squat-goblet', home).map((candidate) => candidate.slug)).toEqual(all)
  expect(replacementCandidates('squat-goblet', home, null).map((candidate) => candidate.slug)).toEqual(all)
})
