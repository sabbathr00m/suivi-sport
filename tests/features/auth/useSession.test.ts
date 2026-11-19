import { act, renderHook, waitFor } from '@testing-library/react'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'

type Listener = (event: AuthChangeEvent, session: Session | null) => void

// Faux client d'auth : on pilote la résolution de la session et les événements.
const auth = vi.hoisted(() => {
  const state = {
    listeners: [] as Listener[],
    resolveSession: (_: Session | null) => {},
    unsubscribe: vi.fn(),
  }
  return {
    state,
    getSession: vi.fn(
      () =>
        new Promise<{ data: { session: Session | null }; error: null }>((resolve) => {
          state.resolveSession = (session) => resolve({ data: { session }, error: null })
        }),
    ),
    onAuthStateChange: vi.fn((listener: Listener) => {
      state.listeners.push(listener)
      return { data: { subscription: { unsubscribe: state.unsubscribe } } }
    }),
  }
})

vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth } }))

import { useSession } from '../../../src/features/auth/useSession'

const fakeSession = { access_token: 'jeton', user: { id: 'u1' } } as unknown as Session

beforeEach(() => {
  auth.state.listeners = []
  auth.state.unsubscribe.mockClear()
})

test('useSession renvoie loading=true avant résolution', () => {
  const { result } = renderHook(() => useSession())

  expect(result.current).toEqual({ session: null, loading: true })
})

test('useSession expose la session une fois résolue', async () => {
  const { result } = renderHook(() => useSession())

  await act(async () => auth.state.resolveSession(fakeSession))

  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.session).toBe(fakeSession)
})

test('useSession repasse session à null après signOut', async () => {
  const { result } = renderHook(() => useSession())
  await act(async () => auth.state.resolveSession(fakeSession))
  await waitFor(() => expect(result.current.session).toBe(fakeSession))

  act(() => auth.state.listeners.forEach((listener) => listener('SIGNED_OUT', null)))

  expect(result.current).toEqual({ session: null, loading: false })
})

test('useSession se désabonne au démontage', () => {
  const { unmount } = renderHook(() => useSession())

  unmount()

  expect(auth.state.unsubscribe).toHaveBeenCalledTimes(1)
})
