import { act, render, screen } from '@testing-library/react'
import type { Session } from '@supabase/supabase-js'
import { afterEach, expect, test, vi } from 'vitest'

vi.mock('../../../src/features/auth/useSession', () => ({
  useSession: () => ({ session: { user: { id: 'u1' } } as unknown as Session, loading: false }),
}))
vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
vi.mock('../../../src/features/session/SessionMode', () => ({ SessionMode: () => null }))
vi.mock('../../../src/features/session/useSessionLog', () => ({
  useSessionLog: () => ({ loading: false, error: false, day: null, sets: [], ended: false, lastSetAt: null }),
}))
vi.mock('../../../src/features/today/TodayPage', () => ({
  TodayPage: ({ date }: { date: Date }) => <p>Séance du {date.toISOString()}</p>,
}))
vi.mock('../../../src/features/measurements/BodyDetail', () => ({ BodyDetail: () => null }))
vi.mock('../../../src/features/browse/BrowsePage', () => ({ BrowsePage: () => null }))
vi.mock('../../../src/features/review/ReviewPage', () => ({ ReviewPage: () => null }))

import App from '../../../src/App'

afterEach(() => {
  vi.useRealTimers()
})

function comeBackToApp() {
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

test('au retour dans l app un autre jour, la date du jour est mise à jour', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-16T18:00:00Z')) // lundi 19h à Paris
  render(<App />)
  expect(screen.getByText('Séance du 2026-11-16T18:00:00.000Z')).toBeInTheDocument()

  vi.setSystemTime(new Date('2026-11-17T17:30:00Z')) // mardi 18h30 à Paris
  comeBackToApp()

  expect(screen.getByText('Séance du 2026-11-17T17:30:00.000Z')).toBeInTheDocument()
})

test('au retour dans l app le même jour, la date ne change pas', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-16T18:00:00Z'))
  render(<App />)

  vi.setSystemTime(new Date('2026-11-16T19:00:00Z'))
  comeBackToApp()

  expect(screen.getByText('Séance du 2026-11-16T18:00:00.000Z')).toBeInTheDocument()
})
