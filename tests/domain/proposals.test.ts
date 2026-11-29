import { expect, test } from 'vitest'
import {
  changesProgram,
  isExpired,
  proposalKey,
  silencedKeys,
  type ProposalRecord,
} from '../../src/lib/domain/proposals'

const record = (
  status: ProposalRecord['status'],
  kind = 'load',
  target = 'presse-cuisses',
): ProposalRecord => ({ kind, target, status, proposedOn: '2026-12-21' })

test('une paire sorte et cible refusée trois fois n est plus jamais proposée', () => {
  const history = [record('rejected'), record('rejected'), record('rejected')]

  expect(silencedKeys(history)).toEqual(new Set([proposalKey('load', 'presse-cuisses')]))
})

test('deux refus ne suffisent pas', () => {
  expect(silencedKeys([record('rejected'), record('rejected')]).size).toBe(0)
})

test('les refus se comptent sur la paire, pas sur une même proposition', () => {
  const history = [
    record('rejected'),
    record('rejected', 'volume'),
    record('rejected', 'load', 'leg-curl-allonge'),
    record('rejected'),
  ]

  expect(silencedKeys(history).size).toBe(0)
})

test('une proposition acceptée ou en attente ne compte pas comme un refus', () => {
  const history = [record('rejected'), record('accepted'), record('pending'), record('rejected')]

  expect(silencedKeys(history).size).toBe(0)
})

test('charge, volume et remplacement changent le programme ; la cible protéines non', () => {
  expect(changesProgram('load')).toBe(true)
  expect(changesProgram('volume')).toBe(true)
  expect(changesProgram('exercise_swap')).toBe(true)
  expect(changesProgram('protein_target')).toBe(false)
})

test('une proposition vaut une semaine : au septième jour, elle a expiré', () => {
  expect(isExpired('2026-12-14', '2026-12-20')).toBe(false)
  expect(isExpired('2026-12-14', '2026-12-21')).toBe(true)
})
