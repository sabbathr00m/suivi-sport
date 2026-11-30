import { expect, test } from 'vitest'
import { DEFAULT_ROUTE, parseHash, toHash, type Route } from '../../src/navigation/routes'

test.each<[Route, string]>([
  [{ tab: 'aujourdhui', detail: null, session: false }, '#aujourdhui'],
  [{ tab: 'parcourir', detail: 'sommeil', session: false }, '#parcourir/sommeil'],
  [{ tab: 'aujourdhui', detail: 'proteines', session: false }, '#aujourdhui/proteines'],
  [{ tab: 'bilan', detail: null, session: false }, '#bilan'],
  [{ tab: 'aujourdhui', detail: null, session: true }, '#seance'],
])('%o ↔ %s', (route, hash) => {
  expect(toHash(route)).toBe(hash)
  expect(parseHash(hash)).toEqual(route)
})

test('une adresse inconnue ou vide ramène à Aujourd’hui', () => {
  expect(parseHash('#nimporte/quoi')).toEqual(DEFAULT_ROUTE)
  expect(parseHash('#parcourir/inconnu')).toEqual(DEFAULT_ROUTE)
  expect(parseHash('')).toEqual(DEFAULT_ROUTE)
})
