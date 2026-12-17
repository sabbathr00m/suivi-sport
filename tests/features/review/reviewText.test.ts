import { expect, test } from 'vitest'
import { proposalHeadline, proposalTitle, signalText } from '../../../src/features/review/reviewText'
import type { ProposalContent } from '../../../src/lib/domain/proposals'

test('l’assiduité parle de séances attendues, plus de jours prévus', () => {
  // Les séances se font n'importe quel jour (conception du 30/11) : seul compte leur nombre.
  expect(signalText({ kind: 'low_adherence', detail: { done: 5, planned: 8, rate: 0.625, windowDays: 14 } })).toBe(
    'Assiduité : 5 séances sur 8 attendues en 14 jours',
  )
})

test('une proposition de volume sur une fourchette montre la fourchette qui sera gardée', () => {
  const volume: ProposalContent = { kind: 'volume', target: 'squat-goblet', change: { sets: 4, reps: 15 } }
  const names = { 'squat-goblet': 'Goblet squat' }

  // 8-12 d'écart 4 : accept_proposal garde l'écart sous le nouveau haut.
  expect(proposalHeadline(volume, names, null, { 'squat-goblet': 4 })).toBe('Passer à 4 séries de 11 à 15')
  expect(proposalTitle(volume, names, { 'squat-goblet': 4 })).toBe('Volume · Goblet squat : 4 × 11-15')
  // Le bas ne descend pas sous 1.
  expect(proposalHeadline({ ...volume, change: { sets: 3, reps: 3 } }, names, null, { 'squat-goblet': 4 })).toBe(
    'Passer à 3 séries de 1 à 3',
  )
  // Sans fourchette (programme de la salle) ou sans écart connu : une seule valeur, comme avant.
  expect(proposalHeadline(volume, names, null, { 'squat-goblet': 0 })).toBe('Passer à 4 séries de 15')
  expect(proposalHeadline(volume, names, null)).toBe('Passer à 4 séries de 15')
  expect(proposalTitle(volume, names)).toBe('Volume · Goblet squat : 4 × 15')
})
