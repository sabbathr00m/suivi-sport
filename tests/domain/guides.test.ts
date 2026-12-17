import { expect, test } from 'vitest'
import { GUIDES, guideFor } from '../../src/lib/domain/guides'

/** Photos livrées avec l'app, telles que la page les demande : `/guides/<fichier>`. */
const files = Object.keys(import.meta.glob('../../public/guides/*.webp')).map((path) => `/guides/${path.split('/').at(-1)}`)

test('chaque fiche a 3 ou 4 consignes : des phrases courtes, terminées par un point', () => {
  for (const guide of GUIDES) {
    expect(guide.cues.length, guide.key).toBeGreaterThanOrEqual(3)
    expect(guide.cues.length, guide.key).toBeLessThanOrEqual(4)
    for (const cue of guide.cues) {
      expect(cue, guide.key).toMatch(/^\S.*\.$/)
      expect(cue.length, cue).toBeLessThan(120)
    }
  }
})

test('une note sur la photo commence par « Sur la photo : » et finit par un point', () => {
  for (const guide of GUIDES.filter((candidate) => candidate.photoNote !== null)) {
    expect(guide.photoNote, guide.key).toMatch(/^Sur la photo : .+\.$/)
  }
})

test('clés et alias sont uniques entre toutes les fiches', () => {
  const names = GUIDES.flatMap((guide) => [guide.key, ...guide.aliases])

  expect(new Set(names).size).toBe(names.length)
})

test('une fiche se trouve par sa clé ou par l’ancien slug du catalogue', () => {
  expect(guideFor('squat-goblet')?.name).toBe('Goblet squat')
  expect(guideFor('goblet-squat')).toBe(guideFor('squat-goblet'))
  expect(guideFor('rowing-haltere-un-bras')?.key).toBe('rowing-un-bras')
  expect(guideFor('split-squat-bulgare')?.key).toBe('squat-bulgare')
  expect(guideFor('curl-marteau')?.key).toBe('curl-marteau-un-bras')
  expect(guideFor('sdt-roumain-halteres')?.key).toBe('sdt-roumain-haltere')
  expect(guideFor('fentes-arriere-halteres')?.key).toBe('fentes-arriere-goblet')
})

test.each([null, undefined, '', 'inconnu'])('sans fiche pour %s', (slug) => {
  expect(guideFor(slug)).toBeNull()
})

test('les deux photos de chaque fiche sont livrées avec l’app', () => {
  for (const guide of GUIDES) {
    expect(guide.photos).toEqual({ start: `/guides/${guide.key}-debut.webp`, end: `/guides/${guide.key}-fin.webp` })
    expect(files, guide.key).toContain(guide.photos.start)
    expect(files, guide.key).toContain(guide.photos.end)
  }
})

test('aucune photo livrée sans fiche', () => {
  const used = new Set(GUIDES.flatMap((guide) => [guide.photos.start, guide.photos.end]))

  expect(files.filter((file) => !used.has(file))).toEqual([])
})

test('les exercices du programme maison ont tous leur fiche', () => {
  const program = [
    'squat-goblet', 'fentes-arriere-goblet', 'pont-fessier-leste', 'mollets-une-jambe', 'gainage-planche',
    'pompes', 'rowing-un-bras', 'developpe-epaules-un-bras', 'elevation-laterale-un-bras', 'extension-triceps-deux-mains',
    'sdt-roumain-haltere', 'squat-bulgare', 'pont-fessier-une-jambe', 'gainage-lateral', 'releve-de-jambes',
    'developpe-sol-un-bras', 'pullover-sol', 'oiseau-un-bras', 'curl-un-bras',
  ]

  expect(program.filter((slug) => guideFor(slug) === null)).toEqual([])
})
