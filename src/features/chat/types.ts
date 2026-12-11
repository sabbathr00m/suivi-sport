import type { ProposalKind } from '../../lib/domain/proposals'

export type ExerciseOption = {
  slug: string
  name: string
  muscleGroup: string
  equipment: string
}

/** Exercice depuis lequel le chat est ouvert, avec les remplaçants permis par le catalogue. */
export type ChatExercise = ExerciseOption & { alternatives: ExerciseOption[] }

/** D'où le chat est ouvert : la séance du jour (depuis un exercice ou non), ou une proposition du bilan. */
export type ChatContext =
  | {
      kind: 'session'
      /** Jour calendaire à Paris, `yyyy-MM-dd`. */
      day: string
      /** Séance commencée ce jour-là, sinon la suivante du programme ; `null` sans programme. */
      programDayId: string | null
      sessionName: string | null
      exerciseId: string | null
      /**
       * Question proposée dans le champ à l'ouverture (« Demander au coach », « Avis du coach »,
       * 11/12/2026) : jamais envoyée d'office, jamais transmise au serveur.
       */
      draft?: string
    }
  | {
      kind: 'proposal'
      proposalId: string
      proposalKind: ProposalKind
      /** Intitulé lisible : « Charge de travail · Presse à cuisses : 36 kg ». */
      title: string
      rationale: string
    }

/**
 * Seule déclaration restante : l'écart au repas. Les séances ne sont plus attachées à des jours
 * (séance suivante, 30/11/2026) : il n'y a plus de « séance du jour » à déclarer manquée.
 */
export type ChatActionType = 'declare_deviation'

export type ChatAction = {
  type: ChatActionType
  status: 'proposed' | 'saving' | 'done' | 'failed'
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
  context:
    | { kind: 'session'; day: string; sessionName: string | null; exercise: ChatExercise | null }
    | { kind: 'proposal'; proposal: { kind: ProposalKind; title: string; rationale: string } }
}

/** Réponse de `/api/chat`, déjà passée par les garde-fous du serveur. */
export type ChatAnswer = {
  reply: string
  replacement: ExerciseOption | null
  action: 'none' | ChatActionType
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
