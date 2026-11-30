import { useCallback, useEffect, useState } from 'react'
import { parisDay } from '../../lib/domain/week'
import { fetchHealth, type HealthData } from './healthApi'

export type HealthState = {
  loading: boolean
  /** Vrai si la dernière lecture a échoué ; les données déjà affichées restent. */
  error: boolean
  data: HealthData | null
  reload(): void
}

/**
 * Données de la montre pour les vues. Relues au changement de jour et au retour dans l'app,
 * où un envoi de la montre a pu arriver entre-temps, sans effacer ce qui est affiché.
 */
export function useHealth(date: Date): HealthState {
  const today = parisDay(date)
  const [data, setData] = useState<HealthData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    // La première lecture peut être partagée avec les autres écrans ; une relecture demandée
    // (retour dans l'app, « Réessayer ») va chercher ce que la montre vient d'envoyer.
    const reading = attempt === 0 ? fetchHealth(today) : fetchHealth(today, { fresh: true })
    reading.then(
      (fresh) => {
        if (!active) return
        setData(fresh)
        setError(false)
        setLoading(false)
      },
      () => {
        if (!active) return
        setError(true)
        setLoading(false)
      },
    )
    return () => {
      active = false
    }
  }, [today, attempt])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setAttempt((count) => count + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])

  return { loading, error, data, reload }
}
