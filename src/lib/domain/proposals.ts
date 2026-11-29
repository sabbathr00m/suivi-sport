// Extension explicite : ce module est aussi chargé par la fonction serveur, en ESM natif.
import { daysBetween } from './week.js'

/** Sortes de propositions du bilan (spec §10 : charge, volume, blocages ponctuels). */
export type ProposalKind = 'load' | 'volume' | 'protein_target' | 'exercise_swap'

export type ProposalStatus = 'pending' | 'accepted' | 'rejected'

/** Contenu d'une proposition : sur quoi elle porte, et le changement proposé. */
export type ProposalContent =
  | { kind: 'load'; target: string; change: { loadKg: number } }
  | { kind: 'volume'; target: string; change: { sets: number; reps: number } }
  | { kind: 'protein_target'; target: string; change: { grams: number } }
  | { kind: 'exercise_swap'; target: string; change: { replacementSlug: string } }

/** Ce qu'il faut savoir d'une proposition passée pour décider des suivantes. */
export type ProposalRecord = {
  kind: string
  target: string
  status: ProposalStatus
  /** Jour (Paris) où la proposition a été faite. */
  proposedOn: string
}

/**
 * Une proposition vaut une semaine : au-delà, ses chiffres sont périmés. Elle n'est plus
 * montrée ni applicable, et ne bloque plus le bilan suivant, qui repart de données à jour.
 */
export const PROPOSAL_VALIDITY_DAYS = 7

export function isExpired(proposedOn: string, today: string): boolean {
  return daysBetween(proposedOn, today) >= PROPOSAL_VALIDITY_DAYS
}

/** Spec §7.2 : trois refus de la même proposition, et l'app cesse de la formuler. */
export const REFUSALS_BEFORE_SILENCE = 3

/** Une « même proposition » : même sorte, même cible — quel que soit le chiffre proposé. */
export function proposalKey(kind: string, target: string): string {
  return `${kind}:${target}`
}

/** Paires (sorte, cible) refusées assez souvent pour ne plus jamais être proposées. */
export function silencedKeys(history: ProposalRecord[]): Set<string> {
  const refusals = new Map<string, number>()
  for (const record of history) {
    if (record.status !== 'rejected') continue
    const key = proposalKey(record.kind, record.target)
    refusals.set(key, (refusals.get(key) ?? 0) + 1)
  }
  return new Set([...refusals].filter(([, count]) => count >= REFUSALS_BEFORE_SILENCE).map(([key]) => key))
}

/**
 * Vrai si accepter la proposition crée une nouvelle version du programme. La cible de
 * protéines vit dans le profil : elle ne touche pas au programme.
 */
export function changesProgram(kind: ProposalKind): boolean {
  return kind !== 'protein_target'
}
