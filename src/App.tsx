import { useState } from 'react'
import { LoginPage } from './features/auth/LoginPage'
import { useSession } from './features/auth/useSession'
import { MeasurementsPage } from './features/measurements/MeasurementsPage'
import { NutritionPage } from './features/nutrition/NutritionPage'
import { SessionPage } from './features/session/SessionPage'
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
  // Figée à l'ouverture : l'app se rouvre chaque jour, la date ne bouge pas en cours d'usage.
  const [today] = useState(() => new Date())

  if (loading) return <main className="page page--centered" aria-busy="true" />
  if (!session) return <LoginPage />

  return (
    <div className="app">
      <div className="app__content">
        {tab === 'session' && <SessionPage date={today} />}
        {tab === 'nutrition' && <NutritionPage date={today} />}
        {tab === 'measurements' && <MeasurementsPage date={today} />}
        <div className="page">
          <button type="button" className="button button--ghost" onClick={() => supabase.auth.signOut()}>
            Se déconnecter
          </button>
        </div>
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
