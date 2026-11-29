export type LoadHistoryEntry = {
  /** Jour de la séance, `yyyy-MM-dd`. */
  day: string
  load: number
  allRepsCompleted: boolean
  /** Heure de la dernière série de la séance (ISO), quand on la connaît. */
  performedAt?: string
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
