import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { HealthData } from '../../../src/features/health/healthApi'

const api = vi.hoisted(() => ({ fetchHealth: vi.fn() }))

vi.mock('../../../src/features/health/healthApi', () => api)

import { useHealth } from '../../../src/features/health/useHealth'

// Lundi 30 novembre 2026, 8 h à Paris.
const date = new Date('2026-11-30T07:00:00Z')

const data: HealthData = {
  daily: [{ day: '2026-11-30', metric: 'steps', value: 5250 }],
  nights: [],
  lastSyncAt: '2026-11-30T07:12:00.000Z',
  stepsReceivedAt: { '2026-11-30': '2026-11-30T07:12:00.000Z' },
}

beforeEach(() => {
  api.fetchHealth.mockReset()
})

test('useHealth lit les données du jour', async () => {
  api.fetchHealth.mockResolvedValue(data)

  const { result } = renderHook(() => useHealth(date))

  expect(result.current.loading).toBe(true)
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.data).toEqual(data)
  expect(result.current.error).toBe(false)
  expect(api.fetchHealth).toHaveBeenCalledWith('2026-11-30')
})

test('useHealth garde les données pendant la relecture', async () => {
  api.fetchHealth.mockResolvedValueOnce(data)
  const { result } = renderHook(() => useHealth(date))
  await waitFor(() => expect(result.current.data).not.toBeNull())

  api.fetchHealth.mockReturnValueOnce(new Promise(() => {}))
  act(() => result.current.reload())

  expect(result.current.loading).toBe(true)
  expect(result.current.data).toEqual(data)
  expect(api.fetchHealth).toHaveBeenCalledTimes(2)
})

test('useHealth signale une erreur de lecture', async () => {
  api.fetchHealth.mockRejectedValue(new Error('réseau'))

  const { result } = renderHook(() => useHealth(date))

  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.error).toBe(true)
  expect(result.current.data).toBeNull()
})

test('après une erreur, une relecture réussie efface l’erreur', async () => {
  api.fetchHealth.mockRejectedValueOnce(new Error('réseau'))
  const { result } = renderHook(() => useHealth(date))
  await waitFor(() => expect(result.current.error).toBe(true))

  api.fetchHealth.mockResolvedValueOnce(data)
  act(() => result.current.reload())

  await waitFor(() => expect(result.current.data).toEqual(data))
  expect(result.current.error).toBe(false)
})

test('useHealth relit au retour dans l’app', async () => {
  api.fetchHealth.mockResolvedValue(data)
  renderHook(() => useHealth(date))
  await waitFor(() => expect(api.fetchHealth).toHaveBeenCalledTimes(1))

  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })

  await waitFor(() => expect(api.fetchHealth).toHaveBeenCalledTimes(2))
  // La montre a pu envoyer pendant l'absence : pas de lecture partagée ici.
  expect(api.fetchHealth).toHaveBeenLastCalledWith('2026-11-30', { fresh: true })
})

test('la première lecture accepte une lecture partagée, la relecture demandée non', async () => {
  api.fetchHealth.mockResolvedValue(data)
  const { result } = renderHook(() => useHealth(date))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(api.fetchHealth).toHaveBeenLastCalledWith('2026-11-30')

  act(() => result.current.reload())

  await waitFor(() => expect(api.fetchHealth).toHaveBeenLastCalledWith('2026-11-30', { fresh: true }))
})

test('useHealth relit au changement de jour, pas avant', async () => {
  api.fetchHealth.mockResolvedValue(data)
  const { rerender } = renderHook(({ at }) => useHealth(at), { initialProps: { at: date } })
  await waitFor(() => expect(api.fetchHealth).toHaveBeenCalledTimes(1))

  // Même jour à Paris : rien à relire.
  rerender({ at: new Date('2026-11-30T20:00:00Z') })
  expect(api.fetchHealth).toHaveBeenCalledTimes(1)

  // Minuit passé à Paris.
  rerender({ at: new Date('2026-11-30T23:30:00Z') })
  await waitFor(() => expect(api.fetchHealth).toHaveBeenLastCalledWith('2026-12-01'))
})

test('caché (sous le mode séance, un détail ou un autre onglet), l’écran ne relit pas la montre au retour dans l’app', async () => {
  api.fetchHealth.mockResolvedValue(data)
  const { rerender } = renderHook(({ visible }) => useHealth(date, visible), { initialProps: { visible: false } })
  await waitFor(() => expect(api.fetchHealth).toHaveBeenCalledTimes(1))

  // L'iPhone déverrouillé entre deux séries : six mois de mesures à relire pour un écran caché.
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect(api.fetchHealth).toHaveBeenCalledTimes(1)

  // Affiché de nouveau : c'est l'écran qui relit à son retour ; ensuite, chaque retour dans l'app relit.
  rerender({ visible: true })
  expect(api.fetchHealth).toHaveBeenCalledTimes(1)
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await waitFor(() => expect(api.fetchHealth).toHaveBeenCalledTimes(2))
  expect(api.fetchHealth).toHaveBeenLastCalledWith('2026-11-30', { fresh: true })
})
