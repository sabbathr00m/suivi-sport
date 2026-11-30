import type { ReactNode } from 'react'
import { SecondaryButton } from '../../ui/Button'
import { Skeleton } from '../../ui/Skeleton'
import type { HealthData } from '../health/healthApi'

type Props = {
  health: { loading: boolean; error: boolean; data: HealthData | null; reload(): void }
  children: ReactNode
}

/**
 * Lecture de la montre d'un détail : la forme du contenu au premier chargement, l'échec avec
 * « Réessayer » ; jamais un faux « pas de données » tant que rien n'est lu (conception, §8.1).
 */
export function WatchGate({ health, children }: Props) {
  if (health.data === null && health.loading) {
    return (
      <div className="carte" aria-busy="true">
        <p className="visually-hidden" role="status">
          Chargement…
        </p>
        <Skeleton lines={4} />
      </div>
    )
  }
  if (health.data === null && health.error) {
    return (
      <div className="carte detail__vide">
        <p role="alert">Les données de la montre n’ont pas pu être lues.</p>
        <SecondaryButton onClick={health.reload}>Réessayer</SecondaryButton>
      </div>
    )
  }
  return <>{children}</>
}
