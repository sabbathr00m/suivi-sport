import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ChatContext } from '../../../src/features/chat/types'
import type { HealthData } from '../../../src/features/health/healthApi'
import { DATE, watchData } from '../browse/fixtures'

// Explication de chaque chiffre (item 8, 11/12/2026), dans la vraie coquille avec le vrai détail
// Cœur et la vraie feuille : le « i » ouvre l'explication au niveau de l'app, « Demander au coach »
// la ferme et ouvre l'assistant de la journée avec la question dans le champ. L'explication se ferme
// d'elle-même quand on quitte son écran (geste retour) ou son jour, et ne revient pas.

const stable = vi.hoisted(() => ({
  sessionLog: {
    loading: false,
    error: false,
    day: { id: 'd1', name: 'Bas du corps A', exercises: [] },
    sets: [],
    ended: false,
    lastSetAt: null,
  },
  health: { value: null as unknown as { loading: boolean; error: boolean; data: HealthData; reload(): void } },
}))

vi.mock('../../../src/features/auth/useSession', () => ({
  useSession: () => ({ session: { user: { id: 'u1', email: 'moi@example.com' } } as unknown as Session, loading: false }),
}))
vi.mock('../../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
vi.mock('../../../src/features/session/useSessionLog', () => ({ useSessionLog: () => stable.sessionLog }))
vi.mock('../../../src/features/session/SessionMode', () => ({ SessionMode: () => null }))
vi.mock('../../../src/features/health/useHealth', () => ({ useHealth: () => stable.health.value }))
// Aujourd'hui réduit à un vrai « i » : la coquille fournit l'explication à tous les onglets.
vi.mock('../../../src/features/today/TodayPage', async () => {
  const { ExplainButton } = await import('../../../src/features/explain/ExplainButton')
  return { TodayPage: () => <ExplainButton topic="pas" /> }
})
vi.mock('../../../src/features/browse/BrowsePage', () => ({
  BrowsePage: ({ onOpenDetail }: { onOpenDetail(detail: string): void }) => (
    <button type="button" onClick={() => onOpenDetail('coeur')}>
      Ouvrir Cœur
    </button>
  ),
}))
vi.mock('../../../src/features/review/ReviewPage', () => ({ ReviewPage: () => null }))
// L'assistant réduit à ce qu'il reçoit : son contexte, dont la question proposée.
vi.mock('../../../src/features/chat/ChatPanel', () => ({
  ChatPanel: ({ context, title }: { context: ChatContext; title: string }) => (
    <div role="dialog" aria-label={title} data-context={JSON.stringify(context)}>
      {context.kind === 'session' ? context.draft : null}
    </div>
  ),
}))

import App from '../../../src/App'

beforeEach(() => {
  window.history.replaceState(null, '', '#')
  document.body.style.overflow = ''
  stable.health.value = { loading: false, error: false, data: watchData(), reload: () => {} }
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(DATE)
})

afterEach(() => {
  vi.useRealTimers()
})

async function openHeart(user: ReturnType<typeof userEvent.setup>) {
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Parcourir' }))
  await user.click(screen.getByRole('button', { name: 'Ouvrir Cœur' }))
  await screen.findByRole('heading', { level: 1, name: 'Cœur' })
}

const assistantContext = () => JSON.parse(screen.getByRole('dialog', { name: 'Assistant' }).getAttribute('data-context') ?? 'null')

test('le « i » de la VO2 max ouvre son explication, puis « Demander au coach » ouvre l’assistant avec la question et le chiffre', async () => {
  const user = userEvent.setup()
  await openHeart(user)

  await user.click(screen.getByRole('button', { name: 'Comprendre : Forme cardio (VO2 max)' }))
  const sheet = screen.getByRole('dialog', { name: 'Forme cardio (VO2 max)' })
  expect(within(sheet).getByText('41,2 ml/kg/min, +0,8 en 8 semaines')).toBeInTheDocument()
  expect(sheet).toHaveFocus()
  expect(document.body.style.overflow).toBe('hidden')

  await user.click(within(sheet).getByRole('button', { name: 'Demander au coach' }))

  expect(screen.queryByRole('dialog', { name: 'Forme cardio (VO2 max)' })).not.toBeInTheDocument()
  expect(assistantContext()).toEqual({
    kind: 'session',
    day: '2026-11-29',
    programDayId: 'd1',
    sessionName: 'Bas du corps A',
    exerciseId: null,
    draft: 'Forme cardio (VO2 max) : 41,2\u00a0ml/kg/min, +0,8 en 8\u00a0semaines. Comment faire progresser ma VO2 max ?',
  })
  // L'explication fermée rend la page ; l'assistant simulé ici ne la fige pas.
  expect(document.body.style.overflow).toBe('')
})

test('un chiffre que le coach reçoit déjà : pas de sous-titre, la question seule', async () => {
  const user = userEvent.setup()
  await openHeart(user)

  await user.click(screen.getByRole('button', { name: 'Comprendre : Variabilité cardiaque' }))
  const sheet = screen.getByRole('dialog', { name: 'Variabilité cardiaque' })
  expect(sheet.querySelector('.feuille__sous-titre')).toBeNull()
  await user.click(within(sheet).getByRole('button', { name: 'Demander au coach' }))

  expect(assistantContext().draft).toBe('Quelles habitudes font remonter ma variabilité cardiaque ?')
})

test('le geste retour ferme l’explication avec Cœur ; le geste avant rouvre Cœur sans elle', async () => {
  const user = userEvent.setup()
  await openHeart(user)
  await user.click(screen.getByRole('button', { name: 'Comprendre : Fréquence au repos' }))
  expect(screen.getByRole('dialog', { name: 'Fréquence au repos' })).toBeInTheDocument()

  await act(async () => window.history.back())
  await waitFor(() => expect(screen.getByRole('button', { name: 'Ouvrir Cœur' })).toBeVisible())

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(document.body.style.overflow).toBe('')

  await act(async () => window.history.forward())
  await screen.findByRole('heading', { level: 1, name: 'Cœur' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(document.body.style.overflow).toBe('')
})

test('le « i » d’Aujourd’hui ouvre la même feuille ; un nouveau jour la ferme', async () => {
  const user = userEvent.setup()
  render(<App />)

  await user.click(screen.getByRole('button', { name: 'Comprendre : Pas' }))
  expect(screen.getByRole('dialog', { name: 'Pas' })).toBeInTheDocument()
  expect(document.body.style.overflow).toBe('hidden')

  // Retour dans l'app le lendemain, l'explication restée ouverte : elle disait la veille.
  vi.setSystemTime(new Date('2026-11-30T09:00:00Z'))
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })

  expect(screen.queryByRole('dialog', { name: 'Pas' })).not.toBeInTheDocument()
  expect(document.body.style.overflow).toBe('')
})
