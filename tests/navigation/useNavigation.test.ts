import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { useNavigation } from '../../src/navigation/useNavigation'

beforeEach(() => {
  window.history.replaceState(null, '', '#')
})

test('ouvrir un détail ajoute une entrée, revenir la retire', async () => {
  const { result } = renderHook(() => useNavigation())

  act(() => result.current.openTab('parcourir'))
  act(() => result.current.openDetail('sommeil'))
  expect(window.location.hash).toBe('#parcourir/sommeil')
  expect(result.current.route).toEqual({ tab: 'parcourir', detail: 'sommeil', session: false })

  act(() => result.current.back())
  await waitFor(() => expect(result.current.route).toEqual({ tab: 'parcourir', detail: null, session: false }))
  expect(window.location.hash).toBe('#parcourir')
})

test('changer d’onglet ne crée pas d’entrée d’historique', () => {
  const { result } = renderHook(() => useNavigation())
  const before = window.history.length

  act(() => result.current.openTab('bilan'))

  expect(window.history.length).toBe(before)
  expect(result.current.route.tab).toBe('bilan')
})

test('le mode séance s’ouvre au-dessus d’Aujourd’hui', () => {
  const { result } = renderHook(() => useNavigation())

  act(() => result.current.openSession())

  expect(window.location.hash).toBe('#seance')
  expect(result.current.route).toEqual({ tab: 'aujourdhui', detail: null, session: true })
})

test('après un rechargement sur un détail, revenir ramène à la racine de l’onglet', () => {
  window.history.replaceState(null, '', '#parcourir/coeur')
  const { result } = renderHook(() => useNavigation())
  expect(result.current.route.detail).toBe('coeur')

  act(() => result.current.back())

  expect(result.current.route).toEqual({ tab: 'parcourir', detail: null, session: false })
})
