import type { LoadHistoryEntry } from '../../lib/domain/progression'

export type PastSet = {
  exerciseId: string
  sessionDate: string
  loadKg: number | null
  reps: number
  /** Heure d'enregistrement de la série (ISO), quand on la connaît. */
  performedAt?: string
  /** Instant (ISO) où la version du programme de sa séance a pris effet, quand on le connaît. */
  versionCreatedAt?: string
}

export type ExerciseTargets = Record<string, { targetSets: number; targetReps: number }>

export type LoadHistory = Record<string, LoadHistoryEntry[]>

/** L'instant le plus récent parmi ceux que portent les séries, s'il y en a. */
function latest(sets: PastSet[], pick: (set: PastSet) => string | undefined): string | undefined {
  const times = sets.flatMap((set) => {
    const time = pick(set)
    return time ? [time] : []
  })
  return times.length === 0 ? undefined : times.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a))
}

/** Heure de la dernière série de la séance, et version de son programme, si les séries les portent. */
function timesOf(sets: PastSet[]): { performedAt?: string; versionCreatedAt?: string } {
  const performedAt = latest(sets, (set) => set.performedAt)
  const versionCreatedAt = latest(sets, (set) => set.versionCreatedAt)
  return { ...(performedAt ? { performedAt } : {}), ...(versionCreatedAt ? { versionCreatedAt } : {}) }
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
        ...timesOf(sessionSets),
      },
    ]
  }
  return history
}
