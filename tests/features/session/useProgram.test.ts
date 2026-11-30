import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({ fetchProgramDays: vi.fn(), fetchSessions: vi.fn() }))

vi.mock('../../../src/features/session/sessionApi', () => api)

import { useProgram } from '../../../src/features/session/useProgram'

const days = [{ id: 'd1', weekday: 1, name: 'Bas du corps A', exerciseCount: 5 }]
const sessions = [{ day: '2026-11-30', programDayId: 'd1', status: 'done' as const }]

beforeEach(() => {
  api.fetchProgramDays.mockReset().mockResolvedValue(days)
  api.fetchSessions.mockReset().mockResolvedValue(sessions)
})

test('useProgram lit les jours du programme et toutes les séances', async () => {
  const { result } = renderHook(() => useProgram())

  expect(result.current.loading).toBe(true)
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current).toMatchObject({ error: false, days, sessions })
})

test('une lecture ratée est signalée', async () => {
  api.fetchSessions.mockRejectedValue(new Error('Failed to fetch'))

  const { result } = renderHook(() => useProgram())

  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.error).toBe(true)
})

test('la relecture garde les données affichées', async () => {
  const { result } = renderHook(() => useProgram())
  await waitFor(() => expect(result.current.loading).toBe(false))

  api.fetchSessions.mockReturnValueOnce(new Promise(() => {}))
  act(() => result.current.reload())

  expect(result.current.days).toEqual(days)
  expect(result.current.sessions).toEqual(sessions)
})
