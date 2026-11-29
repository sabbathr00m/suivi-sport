import { useEffect, useState } from 'react'
import { LoginPage } from './features/auth/LoginPage'
import { PasswordForm } from './features/auth/PasswordForm'
import { useSession } from './features/auth/useSession'
import { MeasurementsPage } from './features/measurements/MeasurementsPage'
import { NutritionPage } from './features/nutrition/NutritionPage'
import { WeeklyReviewPage } from './features/review/WeeklyReviewPage'
import { SessionPage } from './features/session/SessionPage'
import { parisDay } from './lib/domain/week'
import { supabase } from './lib/supabase'

const TABS = [
  { id: 'session', label: 'Séance' },
  { id: 'nutrition', label: 'Protéines' },
  { id: 'measurements', label: 'Mesures' },
  { id: 'review', label: 'Bilan' },
] as const

type TabId = (typeof TABS)[number]['id']

export default function App() {
  const { session, loading } = useSession()
  const [tab, setTab] = useState<TabId>('session')
  const [today, setToday] = useState(() => new Date())

  // Une app posée sur l'écran d'accueil est reprise sans rechargement : au retour,
  // si le jour a changé à Paris, on bascule sur la nouvelle date.
  useEffect(() => {
    function refresh() {
      if (document.visibilityState !== 'visible') return
      const now = new Date()
      setToday((previous) => (parisDay(previous) === parisDay(now) ? previous : now))
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  if (loading) return <main className="page page--centered" aria-busy="true" />
  if (!session) return <LoginPage />

  return (
    <div className="app">
      <div className="app__content">
        {tab === 'session' && <SessionPage date={today} />}
        {tab === 'nutrition' && <NutritionPage date={today} />}
        {tab === 'measurements' && <MeasurementsPage date={today} />}
        {tab === 'review' && <WeeklyReviewPage date={today} />}
        <div className="page">
          <details className="card">
            <summary>Mot de passe</summary>
            <div className="details__body">
              <PasswordForm email={session.user.email ?? ''} />
            </div>
          </details>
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
