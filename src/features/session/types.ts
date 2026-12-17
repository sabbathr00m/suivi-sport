import type { Routine } from '../../lib/domain/routines'

/**
 * Consigne de progression sous l'exercice : `'dumbbell-max'`, la dernière séance est à la charge la
 * plus lourde de l'haltère, déjà validée une fois (`suggestLoad`) ; `'bodyweight-top'`, un exercice au poids du corps validé en
 * haut de la fourchette à la dernière séance.
 */
export type ProgressionCue = 'dumbbell-max' | 'bodyweight-top'

export type ProgramExercise = {
  exerciseId: string
  /** Identifiant lisible du catalogue (`squat-goblet`) : il relie l'exercice à sa fiche du mouvement. */
  slug?: string
  name: string
  position: number
  targetSets: number
  /** Haut de la fourchette de répétitions (ou de secondes) : la cible qui valide une série. */
  targetReps: number
  /** Bas de la fourchette ; absent, ou égal à `targetReps`, il n'y a pas de fourchette. */
  targetRepsMin?: number
  unit: 'reps' | 'seconds'
  /** Faux pour un exercice au poids du corps : pas de charge à saisir. */
  tracksLoad: boolean
  /** Matériel du catalogue ; aux haltères, la charge notée est celle d'un seul haltère. */
  equipment: string
  note: string | null
  /** Charge de la dernière séance, ou `null` si l'exercice n'a jamais été fait. */
  lastLoad: number | null
  /** Charge proposée par la règle de progression, ou `null`. */
  suggestedLoad: number | null
  /** Consigne quand la charge ne peut plus monter, ou `null` (absente : aucune). */
  progressionCue?: ProgressionCue | null
}

export type ProgramDay = {
  id: string
  name: string
  weekday: number
  exercises: ProgramExercise[]
  /** Échauffement à cocher avant la première série ; `null` ou absent : aucun (programme de la salle). */
  warmup?: Routine | null
  /** Retour au calme à cocher après la dernière série ; `null` ou absent : aucun. */
  cooldown?: Routine | null
  /** Charges possibles de l'haltère réglable (kg, croissantes) ; vide ou absent : pas connues. */
  dumbbellLoads?: number[]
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
  /**
   * La série existe en base (lue au chargement, ou écrite une fois avec succès), même si sa
   * dernière correction a échoué : la supprimer doit aussi la supprimer en base.
   */
  inDatabase?: boolean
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
  /** Corrige une série : elle est réécrite sous le même numéro. */
  updateSet(key: string, change: { loadKg: number | null; reps: number }): Promise<void>
  /** Supprime la dernière série de l'exercice ; son numéro n'est repris qu'une fois sa suppression confirmée par la base. */
  deleteLastSet(exerciseId: string): Promise<void>
  /** Échec de la dernière suppression d'une série déjà en base : elle revient à l'écran. */
  deleteError: string | null
  /** Séance arrêtée avant la fin, notée sur l'appareil pour la journée. */
  ended: boolean
  endSession(): void
  /** Heure (ISO) de la dernière série : celle de la base, ou celle d'une série tout juste validée. */
  lastSetAt: string | null
  /** Séries de jours précédents restées sur l'appareil, pas encore en base. */
  queuedElsewhere: number
  /**
   * Nombre d'envois de séries d'un jour précédent qui ont abouti : les séances en base ont changé,
   * Aujourd'hui les relit (la séance suivante en dépend).
   */
  earlierSent: number
}
