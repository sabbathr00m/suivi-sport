import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json, ProposalStatus } from '../../src/lib/database.types.js'
import type { ProposalRecord } from '../../src/lib/domain/proposals.js'
import type { Signal } from '../../src/lib/domain/signals.js'
import { parisDay } from '../../src/lib/domain/week.js'
import type { WeekStats } from '../../src/lib/domain/weeklyReview.js'
import type { GuardContext, ProgramExerciseInfo } from './guards.js'
import { availableEquipmentOf, dumbbellLoadsOf, lastLoads } from './loads.js'
import { ProposalSchema, type Proposal } from './schemas.js'

export type ReviewRecord = { id: string; weekOf: string; createdAt: string; commentary: string[] }

export type StoredProposal = Proposal & {
  id: string
  status: ProposalStatus
  reviewId: string | null
  proposedOn: string
}

/** Proposition écartée par le schéma ou un garde-fou, gardée pour ajuster les prompts. */
export type DiscardedProposal = { proposal: unknown; reason: string }

export type NewReview = {
  weekOf: string
  signals: Signal[]
  summary: WeekStats
  commentary: string[]
  discarded: DiscardedProposal[]
  model: string
  inputTokens: number
  outputTokens: number
}

export type ReviewContext = { guard: GuardContext; history: ProposalRecord[] }

/** Tout ce que `/api/review` lit et écrit en base. */
export interface ReviewStore {
  findReview(weekOf: string): Promise<ReviewRecord | null>
  proposalsOf(reviewId: string): Promise<StoredProposal[]>
  loadContext(today: string): Promise<ReviewContext>
  /** `null` si un bilan existe déjà pour cette semaine (deux appels simultanés). */
  saveReview(review: NewReview): Promise<ReviewRecord | null>
  /** Annule un bilan dont les propositions n'ont pas pu être enregistrées. */
  deleteReview(reviewId: string): Promise<void>
  insertProposals(reviewId: string, proposals: Proposal[]): Promise<StoredProposal[]>
}

const UNIQUE_VIOLATION = '23505'
const PROPOSAL_COLUMNS = 'id, type, content, reasoning, status, review_id, proposed_on'

type ProposalRow = Pick<
  Database['public']['Tables']['proposals']['Row'],
  'id' | 'type' | 'content' | 'reasoning' | 'status' | 'review_id' | 'proposed_on'
>

/** Relit le commentaire stocké : seules les chaînes sont gardées. */
function commentaryOf(value: Json): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function contentOf(content: Json): { target?: unknown; change?: unknown } {
  return content !== null && typeof content === 'object' && !Array.isArray(content) ? content : {}
}

/** Relit une proposition stockée ; une ligne qui ne respecte plus le schéma est ignorée. */
function toStoredProposal(row: ProposalRow): StoredProposal[] {
  const { target, change } = contentOf(row.content)
  const parsed = ProposalSchema.safeParse({ kind: row.type, target, change, rationale: row.reasoning })
  if (!parsed.success) return []
  return [
    { ...parsed.data, id: row.id, status: row.status, reviewId: row.review_id, proposedOn: row.proposed_on },
  ]
}

/** Accès à la base au nom de l'appelant : son jeton, donc la RLS, s'appliquent à tout. */
export function supabaseReviewStore(token: string): ReviewStore {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) {
    throw new Error('VITE_SUPABASE_URL ou VITE_SUPABASE_ANON_KEY manquante côté serveur.')
  }
  return reviewStoreFrom(
    createClient<Database>(url, key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  )
}

/** Accès à la base sur un client déjà construit : celui de l'appelant, ou celui d'un test. */
export function reviewStoreFrom(db: SupabaseClient<Database>): ReviewStore {
  return {
    async findReview(weekOf) {
      const { data, error } = await db
        .from('weekly_reviews')
        .select('id, week_of, created_at, commentary')
        .eq('week_of', weekOf)
        .maybeSingle()
      if (error) throw error
      return (
        data && {
          id: data.id,
          weekOf: data.week_of,
          createdAt: data.created_at,
          commentary: commentaryOf(data.commentary),
        }
      )
    },

    async proposalsOf(reviewId) {
      const { data, error } = await db
        .from('proposals')
        .select(PROPOSAL_COLUMNS)
        .eq('review_id', reviewId)
        .order('created_at')
      if (error) throw error
      return data.flatMap(toStoredProposal)
    },

    async loadContext(today) {
      const [version, catalogue, firstSession, profile, proposals] = await Promise.all([
        db.from('program_versions').select('id, created_at').eq('is_active', true).single(),
        db
          .from('exercises')
          .select('id, slug, name, muscle_group, equipment, alternative_slugs, tracks_load, unit'),
        db
          .from('sessions')
          .select('session_date')
          .not('program_day_id', 'is', null)
          .order('session_date')
          .limit(1)
          .maybeSingle(),
        // Le matériel de Brayan et les charges de son haltère (programme maison, 17/12/2026).
        db.from('profile').select('protein_target_g, dumbbell_loads, available_equipment').single(),
        db.from('proposals').select('type, content, status, proposed_on'),
      ])
      for (const result of [version, catalogue, firstSession, profile, proposals]) {
        if (result.error) throw result.error
      }
      if (!version.data || !catalogue.data || !profile.data || !proposals.data) {
        throw new Error('Données du programme introuvables.')
      }

      const days = await db
        .from('program_days')
        .select('program_exercises(exercise_id, target_sets, target_reps_min, target_reps_max, note)')
        .eq('program_version_id', version.data.id)
      if (days.error) throw days.error
      const rows = days.data.flatMap((day) => day.program_exercises)

      const byId = new Map(catalogue.data.map((exercise) => [exercise.id, exercise]))
      // Les séances d'avant aujourd'hui : celle du jour, peut-être en cours, ne compte pas.
      const loads = await lastLoads(db, [...new Set(rows.map((row) => row.exercise_id))], today)
      const program: ProgramExerciseInfo[] = rows.flatMap((row) => {
        const exercise = byId.get(row.exercise_id)
        if (!exercise) return []
        return [
          {
            slug: exercise.slug,
            name: exercise.name,
            muscleGroup: exercise.muscle_group,
            equipment: exercise.equipment,
            tracksLoad: exercise.tracks_load,
            unit: exercise.unit,
            targetSets: row.target_sets,
            targetReps: row.target_reps_max,
            targetRepsMin: row.target_reps_min,
            lastLoadKg: loads.get(row.exercise_id) ?? null,
            note: row.note,
          },
        ]
      })

      return {
        guard: {
          today,
          programSince: parisDay(new Date(version.data.created_at)),
          firstSessionDay: firstSession.data?.session_date ?? null,
          proteinTargetG: profile.data.protein_target_g,
          program,
          catalogue: catalogue.data.map((exercise) => ({
            slug: exercise.slug,
            name: exercise.name,
            muscleGroup: exercise.muscle_group,
            equipment: exercise.equipment,
            alternativeSlugs: exercise.alternative_slugs,
          })),
          dumbbellLoads: dumbbellLoadsOf(profile.data.dumbbell_loads),
          availableEquipment: availableEquipmentOf(profile.data.available_equipment),
        },
        history: proposals.data.map((row) => ({
          kind: row.type,
          target: String(contentOf(row.content).target ?? ''),
          status: row.status,
          proposedOn: row.proposed_on,
        })),
      }
    },

    async saveReview(review) {
      const { data, error } = await db
        .from('weekly_reviews')
        .insert({
          week_of: review.weekOf,
          signals: review.signals as unknown as Json,
          summary: review.summary as unknown as Json,
          commentary: review.commentary,
          discarded: review.discarded as unknown as Json,
          model: review.model,
          input_tokens: review.inputTokens,
          output_tokens: review.outputTokens,
        })
        .select('id, week_of, created_at, commentary')
        .single()
      if (error) {
        if (error.code === UNIQUE_VIOLATION) return null
        throw error
      }
      return {
        id: data.id,
        weekOf: data.week_of,
        createdAt: data.created_at,
        commentary: commentaryOf(data.commentary),
      }
    },

    async deleteReview(reviewId) {
      const { error } = await db.from('weekly_reviews').delete().eq('id', reviewId)
      if (error) throw error
    },

    async insertProposals(reviewId, accepted) {
      const proposedOn = parisDay(new Date())
      const { data, error } = await db
        .from('proposals')
        .insert(
          accepted.map((proposal) => ({
            proposed_on: proposedOn,
            type: proposal.kind,
            content: { target: proposal.target, change: proposal.change },
            reasoning: proposal.rationale,
            review_id: reviewId,
          })),
        )
        .select(PROPOSAL_COLUMNS)
      if (error) throw error
      return data.flatMap(toStoredProposal)
    },
  }
}
