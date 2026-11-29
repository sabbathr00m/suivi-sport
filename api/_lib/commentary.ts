import { containsMedicalAdvice, mentionsCalories } from './guards.js'
import type { DiscardedProposal } from './reviewStore.js'

/** Le commentaire hebdomadaire tient en deux à quatre phrases courtes. */
export const COMMENTARY_MAX_SENTENCES = 4
export const COMMENTARY_MAX_LENGTH = 300

export type SentenceVerdict =
  | { ok: true }
  | {
      ok: false
      reason: 'too_long' | 'medical_advice' | 'calories' | 'no_figure'
    }

/** Une phrase du commentaire passe si elle est courte, ni médicale ni calorique, et chiffrée. */
export function checkSentence(sentence: string): SentenceVerdict {
  if (sentence.length > COMMENTARY_MAX_LENGTH) return { ok: false, reason: 'too_long' }
  if (containsMedicalAdvice(sentence)) return { ok: false, reason: 'medical_advice' }
  if (mentionsCalories(sentence)) return { ok: false, reason: 'calories' }
  if (!/\d/.test(sentence)) return { ok: false, reason: 'no_figure' }
  return { ok: true }
}

/** Garde au plus 4 phrases valides ; le reste part au journal, motif `commentary:<raison>` ou `commentary:over_limit`. */
export function keepCommentary(sentences: unknown): {
  kept: string[]
  discarded: DiscardedProposal[]
} {
  const kept: string[] = []
  const discarded: DiscardedProposal[] = []
  if (!Array.isArray(sentences)) return { kept, discarded }

  for (const sentence of sentences as unknown[]) {
    if (typeof sentence !== 'string') {
      discarded.push({ proposal: sentence, reason: 'commentary:invalid' })
      continue
    }
    const verdict = checkSentence(sentence)
    if (!verdict.ok) {
      discarded.push({
        proposal: sentence,
        reason: `commentary:${verdict.reason}`,
      })
    } else if (kept.length >= COMMENTARY_MAX_SENTENCES) {
      discarded.push({ proposal: sentence, reason: 'commentary:over_limit' })
    } else {
      kept.push(sentence)
    }
  }
  return { kept, discarded }
}
