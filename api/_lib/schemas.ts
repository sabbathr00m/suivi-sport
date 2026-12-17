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

/** Sortie attendue du modèle : un commentaire de quelques phrases, puis des propositions ou aucune. */
export const ReviewOutputSchema = z.object({
  commentary: z.array(z.string()),
  proposals: z.array(ProposalSchema).max(MAX_PROPOSALS),
})

const count = z.int().min(0).max(100)

// Bornes de vraisemblance des mesures de la montre.
const weekDays = z.int().min(0).max(7)
const steps = z.number().min(0).max(100_000)
const hours = z.number().min(0).max(24)
const bpm = z.number().min(20).max(250)
const ms = z.number().min(0).max(500)

const HealthStatsSchema = z.object({
  steps: z.object({
    averagePerDay: steps.nullable(),
    daysMeasured: weekDays,
    daysAtTarget: weekDays,
    target: steps,
  }),
  sleep: z.object({ averageHours: hours.nullable(), nightsMeasured: weekDays, shortNights: weekDays }),
  restingHr: z.object({ averageBpm: bpm.nullable(), daysMeasured: weekDays, baselineBpm: bpm.nullable() }),
  hrv: z.object({ averageMs: ms.nullable(), daysMeasured: weekDays, baselineMs: ms.nullable() }),
  vo2max: z.object({
    last: z.number().min(5).max(100).nullable(),
    delta8Weeks: z.number().min(-95).max(95).nullable(),
  }),
  workouts: z
    .array(
      z.object({
        kind: z.string().min(1).max(80),
        count: z.int().min(0).max(100),
        minutes: z.int().min(0).max(10_080),
      }),
    )
    .max(20),
  missingDays: weekDays,
  lastSyncAt: z.iso.datetime({ offset: true }).nullable(),
})

const SignalSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('stagnation'),
    detail: z.object({
      slug,
      exercise: z.string().max(120),
      loadKg: z.number().min(0).max(1000),
      sessions: count,
      since: day,
      atDumbbellMax: z.boolean().optional(),
    }),
  }),
  z.object({
    kind: z.literal('dumbbell_max'),
    detail: z.object({
      slug,
      exercise: z.string().max(120),
      loadKg: z.number().min(0).max(1000),
      validatedSessions: count,
      totalReps: z.int().min(0).max(10_000).optional(),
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
  z.object({
    kind: z.literal('low_steps'),
    detail: z.object({ averagePerDay: steps, daysMeasured: weekDays, target: steps }),
  }),
  z.object({
    kind: z.literal('short_sleep'),
    detail: z.object({ averageHours: hours, nightsMeasured: weekDays, shortNights: weekDays }),
  }),
  z.object({
    kind: z.literal('resting_hr_up'),
    detail: z.object({ averageBpm: bpm, baselineBpm: bpm }),
  }),
  z.object({
    kind: z.literal('hrv_down'),
    detail: z.object({ averageMs: ms, baselineMs: ms }),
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
  // Un client resté sur l'ancienne version n'envoie pas `health` : absent, il vaut null.
  health: HealthStatsSchema.nullable().default(null),
})

/** Corps de `/api/review` : les signaux déjà calculés et les chiffres de la semaine, rien d'autre. */
export const ReviewRequestSchema = z.object({
  signals: z.array(SignalSchema).max(30),
  summary: WeekStatsSchema,
}) satisfies z.ZodType<{ signals: Signal[]; summary: WeekStats }>
