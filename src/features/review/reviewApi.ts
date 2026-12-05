import type { Json } from '../../lib/database.types'
import type { ProposalContent, ProposalRecord, ProposalStatus } from '../../lib/domain/proposals'
import type { Signal } from '../../lib/domain/signals'
import { HEALTH_METRICS, type HealthMetric } from '../../lib/domain/healthMetrics'
import { addDays } from '../../lib/domain/week'
import type { ReviewData, WeekStats } from '../../lib/domain/weeklyReview'
import { supabase } from '../../lib/supabase'
import { summarizeHistory } from '../session/history'

export type ReviewProposal = ProposalContent & {
  id: string
  rationale: string
  status: ProposalStatus
  /** Jour (Paris) où la proposition a été faite : elle vaut une semaine. */
  proposedOn: string
  /** Échec de la dernière décision, à afficher sur la proposition. */
  error?: string | null
  saving?: boolean
}

/**
 * Données lues pour le bilan : six semaines suffisent aux signaux (stagnation sur les
 * dernières séances, tendance sur 3 semaines, tour de taille sur 4). Les séances sont lues
 * en entier : la montée en charge part de la toute première.
 */
const LOOKBACK_DAYS = 42

/**
 * Données de la montre lues : neuf semaines, pour la référence des 28 jours qui précèdent la
 * période et la forme cardio d'il y a 8 semaines (à une semaine près).
 */
export const HEALTH_LOOKBACK_DAYS = 63

const isHealthMetric = (metric: string): metric is HealthMetric =>
  (HEALTH_METRICS as readonly string[]).includes(metric)

export async function fetchReviewData(
  today: string,
): Promise<{ data: ReviewData; names: Record<string, string> }> {
  const since = addDays(today, -LOOKBACK_DAYS)
  const healthSince = addDays(today, -HEALTH_LOOKBACK_DAYS)
  // Lues en même temps que le reste ; un échec ici fait échouer le bilan, comme les autres lectures.
  const healthReads = Promise.all([
    supabase.from('health_daily').select('day, metric, value').gte('day', healthSince),
    supabase.from('health_sleep').select('night, asleep_h').gte('night', healthSince),
    supabase
      .from('health_workouts')
      .select('kind, started_at, duration_s')
      .gte('started_at', `${healthSince}T00:00:00Z`),
    // Une synchronisation vide (aucun jour reçu) ne prouve pas que la montre a parlé.
    supabase
      .from('health_syncs')
      .select('received_at')
      .gt('days', 0)
      .order('received_at', { ascending: false })
      .limit(1),
  ])
  const [profile, program, sessions, sets, nutrition, measurements, catalogue] = await Promise.all([
    supabase.from('profile').select('protein_target_g').single(),
    supabase
      .from('program_days')
      .select(
        `weekday, program_versions!inner(is_active),
         program_exercises(target_sets, target_reps_max, exercises(id, slug, name, tracks_load))`,
      )
      .eq('program_versions.is_active', true),
    supabase.from('sessions').select('session_date, program_day_id, status'),
    supabase
      .from('session_sets')
      .select('exercise_id, load_kg, reps, sessions!inner(session_date)')
      .gte('sessions.session_date', since)
      .lt('sessions.session_date', today)
      // PostgREST coupe à 1000 lignes : si la fenêtre en compte plus, ce sont les séries les
      // plus anciennes qui tombent, et les signaux ne lisent que les dernières séances.
      .order('performed_at', { ascending: false }),
    supabase
      .from('nutrition_days')
      .select('day, protein_g, target_met, deviation_declared')
      .gte('day', since),
    supabase.from('measurements').select('measured_on, weight_kg, waist_cm').gte('measured_on', since),
    supabase.from('exercises').select('slug, name'),
  ])
  if (profile.error) throw profile.error
  if (program.error) throw program.error
  if (sessions.error) throw sessions.error
  if (sets.error) throw sets.error
  if (nutrition.error) throw nutrition.error
  if (measurements.error) throw measurements.error
  if (catalogue.error) throw catalogue.error
  const [daily, sleep, workouts, syncs] = await healthReads
  if (daily.error) throw daily.error
  if (sleep.error) throw sleep.error
  if (workouts.error) throw workouts.error
  if (syncs.error) throw syncs.error

  const programExercises = program.data.flatMap((day) => day.program_exercises)
  const targets = Object.fromEntries(
    programExercises.map((row) => [
      row.exercises.id,
      { targetSets: row.target_sets, targetReps: row.target_reps_max },
    ]),
  )
  const history = summarizeHistory(
    sets.data.map((row) => ({
      exerciseId: row.exercise_id,
      sessionDate: row.sessions.session_date,
      loadKg: row.load_kg,
      reps: row.reps,
    })),
    targets,
  )

  const data: ReviewData = {
    today,
    programWeekdays: [...new Set(program.data.map((day) => day.weekday))],
    proteinTargetG: profile.data.protein_target_g,
    sessions: sessions.data.map((row) => ({
      day: row.session_date,
      programDayId: row.program_day_id,
      status: row.status,
    })),
    exercises: programExercises
      .filter((row) => row.exercises.tracks_load)
      .map((row) => ({
        slug: row.exercises.slug,
        name: row.exercises.name,
        entries: history[row.exercises.id] ?? [],
      })),
    nutrition: nutrition.data.map((row) => ({
      day: row.day,
      proteinG: row.protein_g,
      targetMet: row.target_met,
      deviationDeclared: row.deviation_declared,
    })),
    weighIns: measurements.data.map((row) => ({ day: row.measured_on, value: row.weight_kg })),
    waists: measurements.data.map((row) => ({ day: row.measured_on, value: row.waist_cm })),
    health: {
      daily: daily.data.flatMap((row) =>
        isHealthMetric(row.metric) ? [{ day: row.day, metric: row.metric, value: row.value }] : [],
      ),
      nights: sleep.data.map((row) => ({ night: row.night, asleepH: row.asleep_h })),
      workouts: workouts.data.map((row) => ({
        kind: row.kind,
        startedAt: row.started_at,
        durationS: row.duration_s,
      })),
      lastSyncAt: syncs.data[0] ? new Date(syncs.data[0].received_at).toISOString() : null,
    },
  }
  const names = Object.fromEntries(catalogue.data.map((row) => [row.slug, row.name]))
  return { data, names }
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Relit une proposition stockée ; une ligne de forme inattendue est ignorée. */
function toProposal(row: {
  id: string
  type: string
  content: Json
  reasoning: string
  status: ProposalStatus
  proposed_on: string
}): ReviewProposal | null {
  const content = row.content
  if (content === null || typeof content !== 'object' || Array.isArray(content)) return null
  const target = content.target
  const change = content.change
  if (typeof target !== 'string' || change === null || typeof change !== 'object' || Array.isArray(change)) {
    return null
  }
  const base = {
    id: row.id,
    target,
    rationale: row.reasoning,
    status: row.status,
    proposedOn: row.proposed_on,
  }
  switch (row.type) {
    case 'load':
      return isNumber(change.loadKg) ? { ...base, kind: 'load', change: { loadKg: change.loadKg } } : null
    case 'volume':
      return isNumber(change.sets) && isNumber(change.reps)
        ? { ...base, kind: 'volume', change: { sets: change.sets, reps: change.reps } }
        : null
    case 'protein_target':
      return isNumber(change.grams)
        ? { ...base, kind: 'protein_target', change: { grams: change.grams } }
        : null
    case 'exercise_swap':
      return typeof change.replacementSlug === 'string'
        ? { ...base, kind: 'exercise_swap', change: { replacementSlug: change.replacementSlug } }
        : null
    default:
      return null
  }
}

/** Propositions en attente, et l'historique complet pour compter les refus. */
export async function fetchProposals(): Promise<{
  pending: ReviewProposal[]
  history: ProposalRecord[]
}> {
  const { data, error } = await supabase
    .from('proposals')
    .select('id, type, content, reasoning, status, proposed_on')
    .order('created_at')
  if (error) throw error

  const proposals = data.flatMap((row) => toProposal(row) ?? [])
  return {
    pending: proposals.filter((proposal) => proposal.status === 'pending'),
    history: proposals.map(({ kind, target, status, proposedOn }) => ({ kind, target, status, proposedOn })),
  }
}

/** Le bilan de la semaine (clé : son lundi) s'il a déjà été établi, avec son commentaire. */
export async function fetchReview(weekOf: string): Promise<{ commentary: string[] } | null> {
  const { data, error } = await supabase
    .from('weekly_reviews')
    .select('commentary')
    .eq('week_of', weekOf)
    .maybeSingle()
  if (error) throw error
  if (data === null) return null
  const commentary = data.commentary
  return {
    commentary: Array.isArray(commentary) ? commentary.filter((line) => typeof line === 'string') : [],
  }
}

type ReviewReply = {
  proposals: ReviewProposal[]
  commentary: string[]
  /** Premier jour de la période lue : la réponse ne vaut que pour elle. */
  from: string
}

// Une seule demande à la fois par période : un écran remonté deux fois ne paie pas deux bilans,
// et la nouvelle semaine ne reprend pas l'analyse de la précédente encore en route.
const inFlight = new Map<string, Promise<ReviewReply>>()

/** Demande le bilan de la semaine au serveur, qui interroge le modèle au plus une fois. */
export function requestReview(body: {
  signals: Signal[]
  summary: WeekStats
}): Promise<ReviewReply> {
  const { from } = body.summary
  const pending = inFlight.get(from)
  if (pending) return pending
  // L'analyse d'une autre période encore en route (celle de la semaine passée, au changement de
  // semaine) : celle-ci part après elle, pour que le serveur voie ses propositions et n'enregistre
  // pas deux fois la même. Son échec ne compte pas ici.
  const earlier = Promise.allSettled([...inFlight.values()])
  const reply = (async () => {
    await earlier
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    if (!token) throw new Error('Session expirée.')

    const response = await fetch('/api/review', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`Bilan indisponible (${response.status}).`)
    const result = (await response.json()) as { proposals: ReviewProposal[]; commentary?: string[] }
    return {
      from,
      commentary: result.commentary ?? [],
      proposals: result.proposals.map(({ id, kind, target, change, rationale, status, proposedOn }) => ({
        id,
        kind,
        target,
        change,
        rationale,
        status,
        proposedOn,
      })) as ReviewProposal[],
    }
  })().finally(() => {
    inFlight.delete(from)
  })
  inFlight.set(from, reply)
  return reply
}

/**
 * Accepte une proposition. Le versionnement se fait en base, d'un bloc : nouvelle version
 * du programme et ancienne version gardée intacte, ou rien du tout.
 */
export async function acceptProposal(id: string): Promise<void> {
  const { error } = await supabase.rpc('accept_proposal', { p_proposal_id: id })
  if (error) {
    // Les refus de la base (garde-fous) ont un message en français ; le reste est un incident.
    throw new Error(
      error.code === 'P0001'
        ? error.message
        : 'La décision n’a pas été enregistrée. Vérifiez le réseau, puis réessayez.',
    )
  }
}

/** Refuse une proposition : le programme ne bouge pas, le refus est compté. */
export async function refuseProposal(id: string): Promise<void> {
  const { error } = await supabase
    .from('proposals')
    .update({ status: 'rejected', decided_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'pending')
  if (error) throw new Error('La décision n’a pas été enregistrée. Vérifiez le réseau, puis réessayez.')
}
