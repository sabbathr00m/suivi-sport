import { createContext } from 'react'

/**
 * Ouvre l'assistant de la journée avec une question proposée dans le champ, jamais envoyée
 * d'office (« Demander au coach » d'une explication, « Avis du coach » des repas, 11/12/2026).
 * Fourni par la coquille, donc aussi aux pages de détail ; `null` hors de l'app (écran testé seul).
 */
export const AskCoachContext = createContext<((draft: string) => void) | null>(null)
