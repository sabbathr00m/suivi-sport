import { supabase } from '../../lib/supabase'
import { summarizeHistory, type ExerciseTargets, type LoadHistory } from './history'
import type { ProgramDay, ProgramExercise } from './types'

/** Jour de programme tel qu'il est en base, avant enrichissement par l'historique. */
export type ProgramDayBase = Omit<ProgramDay, 'exercises'> & {
  /** Instant (ISO) où la version active du programme a pris effet. */
  versionCreatedAt: string
  exercises: (Omit<ProgramExercise, 'lastLoad' | 'suggestedLoad'> & {
    /** Charge de départ fixée par une proposition acceptée, ou `null`. */
    targetLoadKg: number | null
  })[]
}

export type StoredSet = {
  exerciseId: string
  setNumber: number
  loadKg: number | null
  reps: number
}

export type SaveSetInput = StoredSet & { day: string; programDayId: string }

/** Jour de la version active du programme pour ce jour de semaine (1 = lundi), ou `null`. */
export async function fetchProgramDay(weekday: number): Promise<ProgramDayBase | null> {
  const { data, error } = await supabase
    .from('program_days')
    .select(
      `id, name, weekday,
       program_versions!inner(is_active, created_at),
       program_exercises(position, target_sets, target_reps_max, note, target_load_kg,
         exercises(id, name, unit, tracks_load))`,
    )
    .eq('weekday', weekday)
    .eq('program_versions.is_active', true)
    .maybeSingle()
  if (error) throw error
  if (!data) return null

  return {
    id: data.id,
    name: data.name,
    weekday: data.weekday,
    versionCreatedAt: data.program_versions.created_at,
    exercises: data.program_exercises
      .map((row) => ({
        exerciseId: row.exercises.id,
        name: row.exercises.name,
        position: row.position,
        targetSets: row.target_sets,
        targetReps: row.target_reps_max,
        unit: row.exercises.unit,
        tracksLoad: row.exercises.tracks_load,
        note: row.note,
        targetLoadKg: row.target_load_kg,
      }))
      .sort((a, b) => a.position - b.position),
  }
}

/** Séries déjà enregistrées pour ce jour calendaire (`yyyy-MM-dd`). */
export async function fetchSetsOfDay(day: string): Promise<StoredSet[]> {
  const { data, error } = await supabase
    .from('session_sets')
    .select('exercise_id, set_number, load_kg, reps, sessions!inner(session_date)')
    .eq('sessions.session_date', day)
    .order('performed_at')
  if (error) throw error

  return data.map((row) => ({
    exerciseId: row.exercise_id,
    setNumber: row.set_number,
    loadKg: row.load_kg,
    reps: row.reps,
  }))
}

/**
 * Séries lues au plus pour l'historique, les plus récentes d'abord : PostgREST coupe à 1000
 * lignes, et sans tri ce seraient les plus anciennes qui resteraient. Seule la dernière
 * séance de chaque exercice compte ; 500 séries en couvrent une vingtaine de semaines.
 */
const RECENT_SETS = 500

/** Historique des charges, par exercice, sur les séances antérieures à `day`. */
export async function fetchLoadHistory(targets: ExerciseTargets, day: string): Promise<LoadHistory> {
  const exerciseIds = Object.keys(targets)
  if (exerciseIds.length === 0) return {}

  const { data, error } = await supabase
    .from('session_sets')
    .select('exercise_id, load_kg, reps, performed_at, sessions!inner(session_date)')
    .in('exercise_id', exerciseIds)
    .lt('sessions.session_date', day)
    .order('performed_at', { ascending: false })
    .limit(RECENT_SETS)
  if (error) throw error

  return summarizeHistory(
    data.map((row) => ({
      exerciseId: row.exercise_id,
      sessionDate: row.sessions.session_date,
      loadKg: row.load_kg,
      reps: row.reps,
      performedAt: row.performed_at,
    })),
    targets,
  )
}

// Une seule création de séance par jour, même si deux séries partent coup sur coup.
const sessionIds = new Map<string, Promise<string>>()

async function findOrCreateSession(day: string, programDayId: string): Promise<string> {
  const existing = await supabase
    .from('sessions')
    .select('id, status')
    .eq('session_date', day)
    .eq('program_day_id', programDayId)
    .limit(1)
    .maybeSingle()
  if (existing.error) throw existing.error
  if (existing.data) {
    // Déclarée manquée, puis faite quand même : la séance redevient une séance en cours.
    if (existing.data.status === 'skipped') {
      const reopened = await supabase
        .from('sessions')
        .update({ status: 'partial', skip_reason: null })
        .eq('id', existing.data.id)
      if (reopened.error) throw reopened.error
    }
    return existing.data.id
  }

  const created = await supabase
    .from('sessions')
    .insert({ session_date: day, program_day_id: programDayId })
    .select('id')
    .single()
  if (created.error) throw created.error
  return created.data.id
}

function sessionIdFor(day: string, programDayId: string): Promise<string> {
  const key = `${day}|${programDayId}`
  let pending = sessionIds.get(key)
  if (!pending) {
    pending = findOrCreateSession(day, programDayId)
    sessionIds.set(key, pending)
    // Un échec ne doit pas rester en cache : le prochain essai repart de zéro.
    pending.catch(() => sessionIds.delete(key))
  }
  return pending
}

/** Toutes les séries prévues sont enregistrées : la séance passe au statut terminé. */
export async function markSessionDone(input: { day: string; programDayId: string }): Promise<void> {
  const { error } = await supabase
    .from('sessions')
    .update({ status: 'done' })
    .eq('session_date', input.day)
    .eq('program_day_id', input.programDayId)
  if (error) throw error
}

export type MissedSessionInput = { day: string; programDayId: string; reason: string | null }

/**
 * Marque la séance prévue ce jour-là comme manquée. Refusé si des séries y sont déjà
 * enregistrées : une séance commencée n'est pas une séance manquée.
 */
export async function declareMissedSession(input: MissedSessionInput): Promise<void> {
  const existing = await supabase
    .from('sessions')
    .select('id, session_sets(id)')
    .eq('session_date', input.day)
    .eq('program_day_id', input.programDayId)
    .limit(1)
    .maybeSingle()
  if (existing.error) throw existing.error

  if (existing.data) {
    if (existing.data.session_sets.length > 0) {
      throw new Error('Des séries sont déjà enregistrées pour cette séance.')
    }
    const { error } = await supabase
      .from('sessions')
      .update({ status: 'skipped', skip_reason: input.reason })
      .eq('id', existing.data.id)
    if (error) throw error
    return
  }

  const { error } = await supabase.from('sessions').insert({
    session_date: input.day,
    program_day_id: input.programDayId,
    status: 'skipped',
    skip_reason: input.reason,
  })
  if (error) throw error
}

/** Écrit une série. Rejouable sans doublon : même séance, même exercice, même numéro. */
export async function saveSet(input: SaveSetInput): Promise<void> {
  const sessionId = await sessionIdFor(input.day, input.programDayId)
  const { error } = await supabase.from('session_sets').upsert(
    {
      session_id: sessionId,
      exercise_id: input.exerciseId,
      set_number: input.setNumber,
      load_kg: input.loadKg,
      reps: input.reps,
    },
    { onConflict: 'session_id,exercise_id,set_number' },
  )
  if (error) throw error
}
