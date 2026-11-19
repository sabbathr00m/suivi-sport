export type LoadHistoryEntry = { load: number; allRepsCompleted: boolean }

const SESSIONS_REQUIRED = 3

/**
 * Charge à proposer pour la prochaine séance, ou `null` si rien ne justifie d'augmenter.
 * `history` est chronologique (la séance la plus récente en dernier). On augmente quand
 * les trois dernières séances ont toutes leurs répétitions validées.
 */
export function nextLoad(history: LoadHistoryEntry[], increment: number): number | null {
  if (history.length < SESSIONS_REQUIRED) return null

  const recent = history.slice(-SESSIONS_REQUIRED)
  if (!recent.every((session) => session.allRepsCompleted)) return null

  return recent[recent.length - 1].load + increment
}
