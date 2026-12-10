export type LoadHistoryEntry = {
  /** Jour de la séance, `yyyy-MM-dd`. */
  day: string
  load: number
  allRepsCompleted: boolean
  /** Heure de la dernière série de la séance (ISO), quand on la connaît. */
  performedAt?: string
  /** Instant (ISO) où la version du programme de la séance a pris effet, quand on le connaît. */
  versionCreatedAt?: string
}

/**
 * Charge à proposer pour la prochaine séance, ou `null` si rien ne justifie d'augmenter.
 * `history` est chronologique (la séance la plus récente en dernier). Règle du programme
 * (docs/programme-muscu-4j.md), retenue par Brayan le 29 novembre 2026 : dès que toutes
 * les séries de la dernière séance passent, +`increment` la séance suivante.
 */
export function nextLoad(history: LoadHistoryEntry[], increment: number): number | null {
  const last = history.at(-1)
  if (!last || !last.allRepsCompleted) return null
  return last.load + increment
}

/** Pas de charge du programme : +2,5 kg dès que toutes les séries passent. */
export const LOAD_INCREMENT_KG = 2.5

/**
 * Pas d'un haltère. Celui de la salle de Brayan n'est pas encore connu : 2,5 kg par défaut,
 * dans une constante à part pour le changer sans toucher aux machines.
 */
export const DUMBBELL_INCREMENT_KG = 2.5

/** Pas des exercices en durée, en secondes. */
export const SECONDS_STEP = 5

/** Matériel du catalogue dont la charge notée est celle d'un seul haltère. */
export const DUMBBELL_EQUIPMENT = 'Haltères'

/** Pas de charge d'un exercice selon son matériel. */
export function loadStep(equipment: string): number {
  return equipment === DUMBBELL_EQUIPMENT ? DUMBBELL_INCREMENT_KG : LOAD_INCREMENT_KG
}
