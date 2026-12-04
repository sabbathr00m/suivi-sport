import { createContext } from 'react'
import type { SessionLog } from './types'

/**
 * Le journal de séance du jour, tenu par la coquille : Aujourd'hui, le contrôle de lancement et
 * le mode séance en partagent une seule copie. Sans fournisseur (un écran testé seul), ou pour un
 * autre jour, chaque appel de useSessionLog tient le sien.
 */
export const SessionLogContext = createContext<{ day: string; log: SessionLog } | null>(null)
