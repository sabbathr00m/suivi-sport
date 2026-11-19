export type ProgramExercise = {
  exerciseId: string
  name: string
  position: number
  targetSets: number
  targetReps: number
  unit: 'reps' | 'seconds'
  /** Faux pour un exercice au poids du corps : pas de charge à saisir. */
  tracksLoad: boolean
  note: string | null
  /** Charge de la dernière séance, ou `null` si l'exercice n'a jamais été fait. */
  lastLoad: number | null
  /** Charge proposée par la règle de progression, ou `null`. */
  suggestedLoad: number | null
}

export type ProgramDay = {
  id: string
  name: string
  weekday: number
  exercises: ProgramExercise[]
}

export type SyncState = 'pending' | 'synced' | 'failed'

export type SessionSet = {
  /** Identifiant local, stable pendant toute la vie de la série à l'écran. */
  key: string
  exerciseId: string
  setNumber: number
  loadKg: number | null
  reps: number
  sync: SyncState
}

export type SetInput = {
  exerciseId: string
  loadKg: number | null
  reps: number
}

export type SessionLog = {
  loading: boolean
  /** Vrai si la lecture a échoué : à distinguer d'un jour sans séance (`day` nul). */
  error: boolean
  reload(): void
  day: ProgramDay | null
  sets: SessionSet[]
  logSet(input: SetInput): Promise<void>
  retryFailed(): Promise<void>
}
