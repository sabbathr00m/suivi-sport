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
  /**
   * Cible de l'exercice dans la version du programme de sa séance, quand on la connaît : une
   * proposition de volume relève la cible d'aujourd'hui, pas celle des séances déjà faites.
   */
  sessionTarget?: { targetSets: number; targetReps: number }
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

export type SummaryOptions = {
  /**
   * Compte aussi une séance au poids du corps (aucune série chargée), à charge nulle : l'écran de
   * séance en tire la consigne « passez à la variante plus dure ». Sans elle (bilan, Parcourir),
   * une telle séance ne donne aucune entrée, comme avant le lot 2.
   */
  includeBodyweight?: boolean
}

/**
 * Résume les séries passées en une entrée par séance et par exercice, en ordre
 * chronologique. La charge retenue est la plus lourde de la séance ; la séance est
 * validée quand elle compte au moins les séries prévues, toutes à la cible de reps
 * (le haut de la fourchette) d'aujourd'hui ; `validatedThen` dit la même chose face à la cible de
 * sa propre version, quand les séries la portent. Une série sans charge ne compte pas dans une
 * séance chargée.
 */
export function summarizeHistory(sets: PastSet[], targets: ExerciseTargets, options: SummaryOptions = {}): LoadHistory {
  const bySession = new Map<string, PastSet[]>()
  for (const set of sets) {
    const key = `${set.exerciseId}|${set.sessionDate}`
    bySession.set(key, [...(bySession.get(key) ?? []), set])
  }

  const history: LoadHistory = {}
  const keys = [...bySession.keys()].sort((a, b) =>
    a.split('|')[1].localeCompare(b.split('|')[1]),
  )
  for (const key of keys) {
    const all = bySession.get(key)!
    const loaded = all.filter((set) => set.loadKg !== null)
    const sessionSets = loaded.length > 0 ? loaded : options.includeBodyweight ? all : []
    if (sessionSets.length === 0) continue
    const { exerciseId, sessionDate } = sessionSets[0]
    const target = targets[exerciseId]
    const allRepsCompleted =
      target !== undefined &&
      sessionSets.length >= target.targetSets &&
      sessionSets.every((set) => set.reps >= target.targetReps)
    // Face à la cible de sa propre version, quand on la connaît : « le maximum de l'haltère a été
    // validé » ne doit pas s'effacer parce qu'un bilan a relevé la cible depuis (relecture du 17/12).
    const own = sessionSets[0].sessionTarget
    const validatedThen =
      own === undefined
        ? undefined
        : sessionSets.length >= own.targetSets && sessionSets.every((set) => set.reps >= own.targetReps)

    history[exerciseId] = [
      ...(history[exerciseId] ?? []),
      {
        day: sessionDate,
        load: Math.max(...sessionSets.map((set) => set.loadKg ?? 0)),
        allRepsCompleted,
        ...(validatedThen === undefined ? {} : { validatedThen }),
        totalReps: sessionSets.reduce((total, set) => total + set.reps, 0),
        ...timesOf(sessionSets),
      },
    ]
  }
  return history
}
