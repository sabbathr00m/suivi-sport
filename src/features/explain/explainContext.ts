import { createContext } from 'react'
import type { StatTopic } from './explanations'

export type ExplainRequest = {
  topic: StatTopic
  /** Le chiffre tel qu'affiché, transmis au coach avec la question ; null sans valeur. */
  shown: string | null
}

/**
 * Ouvre l'explication d'un chiffre, tenue par la coquille (item 8, 11/12/2026). Sans fournisseur
 * (un écran testé seul), les boutons d'information ne s'affichent pas.
 */
export const ExplainContext = createContext<((request: ExplainRequest) => void) | null>(null)
