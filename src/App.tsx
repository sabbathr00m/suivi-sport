import { useState } from 'react'
import { LoginPage } from './features/auth/LoginPage'
import { useSession } from './features/auth/useSession'
import { supabase } from './lib/supabase'

const TABS = [
  { id: 'session', label: 'Séance' },
  { id: 'nutrition', label: 'Protéines' },
  { id: 'measurements', label: 'Mesures' },
] as const

type TabId = (typeof TABS)[number]['id']

export default function App() {
  const { session, loading } = useSession()
  const [tab, setTab] = useState<TabId>('session')

  if (loading) return <main className="page page--centered" aria-busy="true" />
  if (!session) return <LoginPage />

  return (
    <div className="app">
      <div className="app__content">
        <main className="page">
          <p className="muted">Écran « {TABS.find((t) => t.id === tab)?.label} » à venir.</p>
          <button type="button" className="button button--ghost" onClick={() => supabase.auth.signOut()}>
            Se déconnecter
          </button>
        </main>
      </div>
      <nav className="tabbar" aria-label="Sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className="tabbar__item"
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  )
}
