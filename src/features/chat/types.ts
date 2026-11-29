export type ExerciseOption = {
  slug: string
  name: string
  muscleGroup: string
  equipment: string
}

/** Exercice depuis lequel le chat est ouvert, avec les remplaçants permis par le catalogue. */
export type ChatExercise = ExerciseOption & { alternatives: ExerciseOption[] }

/** D'où le chat est ouvert : la séance du jour, depuis un exercice ou non. */
export type ChatContext = {
  kind: 'session'
  /** Jour calendaire à Paris, `yyyy-MM-dd`. */
  day: string
  /** Jour de programme du jour, ou `null` un jour de repos. */
  programDayId: string | null
  sessionName: string | null
  exerciseId: string | null
}

export type ChatActionType = 'declare_deviation' | 'declare_missed_session'

export type ChatAction = {
  type: ChatActionType
  status: 'proposed' | 'saving' | 'done' | 'failed'
  /** Motif d'une séance manquée, tel que l'assistant l'a compris. */
  reason?: string | null
}

export type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  replacement?: ExerciseOption | null
  /** Déclaration proposée par l'assistant, enregistrée seulement après confirmation. */
  action?: ChatAction
}

export type ChatTurn = { role: 'user' | 'assistant'; content: string }

/** Corps envoyé à `/api/chat` : le contexte utile, jamais l'historique complet des données. */
export type ChatRequest = {
  message: string
  history: ChatTurn[]
  context: {
    kind: 'session'
    day: string
    sessionName: string | null
    exercise: ChatExercise | null
  }
}

/** Réponse de `/api/chat`, déjà passée par les garde-fous du serveur. */
export type ChatAnswer = {
  reply: string
  replacement: ExerciseOption | null
  action: 'none' | ChatActionType
  missedReason: string | null
}

export type ChatState = {
  /** Vrai tant que le contexte de l'exercice (ses remplaçants) se charge. */
  loading: boolean
  exercise: ChatExercise | null
  messages: ChatMessage[]
  /** Vrai pendant qu'une question attend sa réponse. */
  pending: boolean
  error: string | null
  send(text: string): Promise<void>
  confirm(messageId: string): Promise<void>
}
