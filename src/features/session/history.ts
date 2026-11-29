import type { LoadHistoryEntry } from '../../lib/domain/progression'

export type PastSet = {
  exerciseId: string
  sessionDate: string
  loadKg: number | null
  reps: number
  /** Heure d'enregistrement de la série (ISO), quand on la connaît. */
  performedAt?: string
}

export type ExerciseTargets = Record<string, { targetSets: number; targetReps: number }>

export type LoadHistory = Record<string, LoadHistoryEntry[]>

/** Heure de la dernière série de la séance, si les séries la portent. */
function latestPerformedAt(sets: PastSet[]): { performedAt?: string } {
  const times = sets.flatMap((set) => (set.performedAt ? [set.performedAt] : []))
  if (times.length === 0) return {}
  return { performedAt: times.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a)) }
}

/**
 * Résume les séries passées en une entrée par séance et par exercice, en ordre
 * chronologique. La charge retenue est la plus lourde de la séance ; la séance est
 * validée quand elle compte au moins les séries prévues, toutes à la cible de reps.
 */
export function summarizeHistory(sets: PastSet[], targets: ExerciseTargets): LoadHistory {
  const bySession = new Map<string, PastSet[]>()
  for (const set of sets) {
    if (set.loadKg === null) continue
    const key = `${set.exerciseId}|${set.sessionDate}`
    bySession.set(key, [...(bySession.get(key) ?? []), set])
  }

  const history: LoadHistory = {}
  const keys = [...bySession.keys()].sort((a, b) =>
    a.split('|')[1].localeCompare(b.split('|')[1]),
  )
  for (const key of keys) {
    const sessionSets = bySession.get(key)!
    const { exerciseId, sessionDate } = sessionSets[0]
    const target = targets[exerciseId]
    const allRepsCompleted =
      target !== undefined &&
      sessionSets.length >= target.targetSets &&
      sessionSets.every((set) => set.reps >= target.targetReps)

    history[exerciseId] = [
      ...(history[exerciseId] ?? []),
      {
        day: sessionDate,
        load: Math.max(...sessionSets.map((set) => set.loadKg ?? 0)),
        allRepsCompleted,
        ...latestPerformedAt(sessionSets),
      },
    ]
  }
  return history
}
