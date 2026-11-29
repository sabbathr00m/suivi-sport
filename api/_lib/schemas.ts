import { z } from 'zod'
import type { Signal } from '../../src/lib/domain/signals.js'
import type { WeekStats } from '../../src/lib/domain/weeklyReview.js'

/**
 * Longueur maximale d'un raisonnement : large devant les deux à quatre phrases demandées,
 * pour qu'un modèle bavard ne fasse pas perdre la semaine (décision de Brayan, 29/11/2026).
 * Le chat « En discuter » accepte la même borne.
 */
export const MAX_RATIONALE_LENGTH = 2000

const slug = z.string().min(1).max(80)
const rationale = z.string().trim().min(1).max(MAX_RATIONALE_LENGTH)
const day = z.iso.date()

/**
 * Une proposition du bilan (spec §7.1) : `{ kind, target, change, rationale }`. Les bornes
 * ici ne sont que de la vraisemblance ; les règles métier sont dans `applyGuards`.
 * Pas de sorte « calories » : une proposition sur l'apport énergétique n'a pas de forme valide.
 */
export const ProposalSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('load'),
    target: slug,
    change: z.object({ loadKg: z.number().positive().max(500) }),
    rationale,
  }),
  z.object({
    kind: z.literal('volume'),
    target: slug,
    change: z.object({ sets: z.int().min(1).max(10), reps: z.int().min(1).max(300) }),
    rationale,
  }),
  z.object({
    kind: z.literal('protein_target'),
    target: z.literal('protein'),
    change: z.object({ grams: z.int().min(1).max(1000) }),
    rationale,
  }),
  z.object({
    kind: z.literal('exercise_swap'),
    target: slug,
    change: z.object({ replacementSlug: slug }),
    rationale,
  }),
])

export type Proposal = z.infer<typeof ProposalSchema>

/** Propositions retenues au plus par bilan : le prompt en demande trois, le code y veille. */
export const MAX_PROPOSALS = 3

/** Sortie attendue du modèle : quelques propositions, ou aucune. */
export const ReviewOutputSchema = z.object({ proposals: z.array(ProposalSchema).max(MAX_PROPOSALS) })

const count = z.int().min(0).max(100)

const SignalSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('stagnation'),
    detail: z.object({
      slug,
      exercise: z.string().max(120),
      loadKg: z.number().min(0).max(1000),
      sessions: count,
      since: day,
    }),
  }),
  z.object({
    kind: z.literal('protein_deficit'),
    detail: z.object({
      missedDays: count,
      loggedDays: count,
      windowDays: count,
      averageProteinG: z.number().min(0).max(1000),
      targetG: z.number().min(0).max(1000),
    }),
  }),
  z.object({
    kind: z.literal('low_adherence'),
    detail: z.object({ done: count, planned: count, rate: z.number().min(0).max(1), windowDays: count }),
  }),
  z.object({
    kind: z.literal('weight_plateau'),
    detail: z.object({
      slopeKgPerWeek: z.number().min(-50).max(50),
      weighIns: count,
      from: day,
      to: day,
    }),
  }),
])

const WeekStatsSchema = z.object({
  from: day,
  to: day,
  sessions: z.object({ done: count, planned: count }),
  protein: z.object({ daysMet: count, daysLogged: count, targetG: z.number().min(0).max(1000) }),
  weight: z.object({
    averageKg: z.number().positive().max(500).nullable(),
    trendKgPerWeek: z.number().min(-50).max(50).nullable(),
  }),
  waist: z.object({
    lastCm: z.number().positive().max(300).nullable(),
    deltaCm4Weeks: z.number().min(-300).max(300).nullable(),
  }),
})

/** Corps de `/api/review` : les signaux déjà calculés et les chiffres de la semaine, rien d'autre. */
export const ReviewRequestSchema = z.object({
  signals: z.array(SignalSchema).max(30),
  summary: WeekStatsSchema,
}) satisfies z.ZodType<{ signals: Signal[]; summary: WeekStats }>
