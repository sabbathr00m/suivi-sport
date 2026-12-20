import { parseRoutine } from '../../lib/domain/routines'
import { nextProgramDay, type OrderedSession } from '../../lib/domain/schedule'
import { readDayChoice } from './dayChoice'
import { supabase } from '../../lib/supabase'
import { summarizeHistory, type ExerciseTargets, type LoadHistory, type PastSet } from './history'
import type { ProgramDay, ProgramExercise } from './types'

/** Un jour de la version active du programme, sans ses exercices. */
export type ProgramDaySummary = { id: string; weekday: number; name: string; exerciseCount: number }

/** Les jours de la version active du programme, avec leur nombre d'exercices. */
export async function fetchProgramDays(): Promise<ProgramDaySummary[]> {
  const { data, error } = await supabase
    .from('program_days')
    .select('id, weekday, name, program_versions!inner(is_active), program_exercises(id)')
    .eq('program_versions.is_active', true)
    .order('weekday')
  if (error) throw error
  return data.map((row) => ({
    id: row.id,
    weekday: row.weekday,
    name: row.name,
    exerciseCount: row.program_exercises.length,
  }))
}

/**
 * Toutes les séances, avec le rang de leur séance de programme (son `weekday`) : la montée en
 * charge se compte depuis la toute première, et le rang de la dernière décide de la suivante.
 */
export async function fetchSessions(): Promise<OrderedSession[]> {
  const { data, error } = await supabase
    .from('sessions')
    .select('session_date, program_day_id, status, program_days(weekday)')
    .order('session_date')
  if (error) throw error
  return data.map((row) => ({
    day: row.session_date,
    programDayId: row.program_day_id,
    status: row.status,
    programDayOrder: row.program_days?.weekday ?? null,
  }))
}

/** Jour de programme tel qu'il est en base, avant enrichissement par l'historique. */
export type ProgramDayBase = Omit<ProgramDay, 'exercises'> & {
  /** Instant (ISO) où la version du programme de ce jour a pris effet. */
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
  /** Heure d'enregistrement (ISO), quand la base la donne. */
  performedAt?: string
}

export type SaveSetInput = StoredSet & { day: string; programDayId: string }

/**
 * Jour de la version active du programme, désigné par son jour de semaine (1 = lundi) ou par son
 * identifiant, ou `null`. Par identifiant, `anyVersion` lit aussi un jour d'une version remplacée.
 */
async function readProgramDay(
  by: { weekday: number } | { id: string; anyVersion?: boolean },
): Promise<ProgramDayBase | null> {
  const query = supabase
    .from('program_days')
    .select(
      `id, name, weekday, warmup, cooldown,
       program_versions!inner(is_active, created_at),
       program_exercises(position, target_sets, target_reps_min, target_reps_max, note, target_load_kg,
         exercises(id, slug, name, unit, tracks_load, equipment))`,
    )
  const chosen = 'id' in by ? query.eq('id', by.id) : query.eq('weekday', by.weekday)
  const { data, error } = await ('id' in by && by.anyVersion ? chosen : chosen.eq('program_versions.is_active', true))
    .maybeSingle()
  if (error) throw error
  if (!data) return null

  return {
    id: data.id,
    name: data.name,
    weekday: data.weekday,
    // Un jour sans échauffement (le programme de la salle) ou mal écrit en base n'en montre aucun.
    warmup: parseRoutine(data.warmup),
    cooldown: parseRoutine(data.cooldown),
    versionCreatedAt: data.program_versions.created_at,
    exercises: data.program_exercises
      .map((row) => ({
        exerciseId: row.exercises.id,
        slug: row.exercises.slug,
        name: row.exercises.name,
        position: row.position,
        targetSets: row.target_sets,
        targetRepsMin: row.target_reps_min,
        targetReps: row.target_reps_max,
        unit: row.exercises.unit,
        tracksLoad: row.exercises.tracks_load,
        equipment: row.exercises.equipment,
        note: row.note,
        targetLoadKg: row.target_load_kg,
      }))
      .sort((a, b) => a.position - b.position),
  }
}

/**
 * Jour de la version active pour ce jour de semaine (1 = lundi), ou `null`. Ne sert plus qu'au
 * repli des anciennes séries en attente, écrites sans séance de programme.
 */
export function fetchProgramDay(weekday: number): Promise<ProgramDayBase | null> {
  return readProgramDay({ weekday })
}

/**
 * Jour de programme désigné par son identifiant, quelle que soit sa version, ou `null`. Une séance
 * écrite sous une version remplacée depuis (une proposition acceptée le jour même) se juge sur ses
 * propres séries prévues : une version ne change plus une fois remplacée.
 */
export function fetchProgramDayById(id: string): Promise<ProgramDayBase | null> {
  return readProgramDay({ id, anyVersion: true })
}

/**
 * Séance du jour `day` : celle commencée ce jour-là, sinon la suivante dans l'ordre du programme,
 * quel que soit le jour de la semaine (conception du 30/11, « séance suivante ») ; `null` sans programme.
 */
export async function fetchNextProgramDay(day: string): Promise<ProgramDayBase | null> {
  const [days, sessions, dumbbellLoads] = await Promise.all([fetchProgramDays(), fetchSessions(), fetchDumbbellLoads()])
  const chosen = await chooseProgramDay(day, days, sessions)
  // Les charges de l'haltère vont avec la séance : la charge proposée et le sélecteur en dépendent.
  return chosen && { ...chosen, dumbbellLoads }
}

async function chooseProgramDay(
  day: string,
  days: ProgramDaySummary[],
  sessions: OrderedSession[],
): Promise<ProgramDayBase | null> {
  // Commencée ce jour-là, la séance garde son propre jour de programme, même remplacé depuis par une
  // nouvelle version (une proposition acceptée le jour même, qui vaut pour la séance suivante) : le
  // jour de même rang de la version active a un autre identifiant, et les séries suivantes, les
  // corrections et les suppressions viseraient une autre séance en base.
  const started = sessions.find(
    (session) => session.day === day && session.programDayId !== null && session.status !== 'skipped',
  )
  const own = started?.programDayId ? await fetchProgramDayById(started.programDayId) : null
  if (own) return own
  const chosen = nextProgramDay(days, sessions, day, readDayChoice(day))
  return chosen ? readProgramDay({ id: chosen.id }) : null
}

/**
 * Charges possibles de l'haltère réglable (`profile.dumbbell_loads`), en ordre croissant ; vide sans
 * profil ou sans charges notées. Une lecture en échec échoue : sans elles, la charge proposée
 * sortirait de ce que l'haltère permet.
 */
export async function fetchDumbbellLoads(): Promise<number[]> {
  const { data, error } = await supabase.from('profile').select('dumbbell_loads').maybeSingle()
  if (error) throw error
  return [...(data?.dumbbell_loads ?? [])].map(Number).sort((a, b) => a - b)
}

/** Séries déjà enregistrées pour ce jour calendaire (`yyyy-MM-dd`). */
export async function fetchSetsOfDay(day: string): Promise<StoredSet[]> {
  const { data, error } = await supabase
    .from('session_sets')
    .select('exercise_id, set_number, load_kg, reps, performed_at, sessions!inner(session_date)')
    .eq('sessions.session_date', day)
    .order('performed_at')
  if (error) throw error

  return data.map((row) => ({
    exerciseId: row.exercise_id,
    setNumber: row.set_number,
    loadKg: row.load_kg,
    reps: row.reps,
    performedAt: row.performed_at,
  }))
}

export type SetSlot = { day: string; programDayId: string; exerciseId: string; setNumber: number }

/**
 * Supprime une série en base. L'écran ne propose que la dernière série d'un exercice ; son numéro
 * n'est repris par une nouvelle série qu'une fois cette suppression confirmée (contrôle du 03/12,
 * P4 et P5). Pendant qu'elle est en route, aucune série de ce jour ne doit partir : la séance restée
 * vide qu'elle supprime emporterait avec elle toute série arrivée entre-temps (J1).
 */
export async function deleteSet(input: SetSlot): Promise<void> {
  const session = await supabase
    .from('sessions')
    .select('id')
    .eq('session_date', input.day)
    .eq('program_day_id', input.programDayId)
    .limit(1)
    .maybeSingle()
  if (session.error) throw session.error
  // Pas de séance en base : la série n'y est pas non plus.
  if (!session.data) return

  const { error } = await supabase
    .from('session_sets')
    .delete()
    .eq('session_id', session.data.id)
    .eq('exercise_id', input.exerciseId)
    .eq('set_number', input.setNumber)
  if (error) throw error

  // Plus aucune série : la séance restée vide part aussi. Sinon elle compterait comme faite et
  // ferait avancer l'ordre du programme (revue du 30/11). Une séance déclarée manquée reste.
  const left = await supabase.from('session_sets').select('id').eq('session_id', session.data.id).limit(1)
  if (left.error) throw left.error
  if (left.data.length > 0) return
  const removed = await supabase.from('sessions').delete().eq('id', session.data.id).neq('status', 'skipped')
  if (removed.error) throw removed.error
  // La prochaine série crée une nouvelle séance, au lieu d'écrire dans celle-ci, qui n'existe plus (M3).
  forgetSession(input.day, input.programDayId, session.data.id)
}

/** Une suppression a rendu la séance incomplète : « terminée » repasse à « partielle ». */
export async function markSessionPartial(input: { day: string; programDayId: string }): Promise<void> {
  const { error } = await supabase
    .from('sessions')
    .update({ status: 'partial' })
    .eq('session_date', input.day)
    .eq('program_day_id', input.programDayId)
    .eq('status', 'done')
  if (error) throw error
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

  const [{ data, error }, lines] = await Promise.all([
    supabase
      .from('session_sets')
      // La version du programme de chaque séance : une charge fixée par une proposition vaut jusqu'à la
      // première séance de la nouvelle version, pas jusqu'à la fin de celle commencée avant (useSessionLog).
      .select(
        'exercise_id, load_kg, reps, performed_at, sessions!inner(session_date, program_day_id, program_days(program_versions(created_at)))',
      )
      .in('exercise_id', exerciseIds)
      .lt('sessions.session_date', day)
      .order('performed_at', { ascending: false })
      .limit(RECENT_SETS),
    // La cible de ces exercices dans chaque version du programme : une séance validée au maximum de
    // l'haltère le reste après une hausse de volume (relecture du 17/12/2026). Une ligne par version
    // et par exercice, une version toutes les deux semaines au plus : bien moins de 1 000 lignes.
    supabase
      .from('program_exercises')
      .select('program_day_id, exercise_id, target_sets, target_reps_max')
      .in('exercise_id', exerciseIds),
  ])
  if (error) throw error
  if (lines.error) throw lines.error
  const sessionTargets = new Map(
    lines.data.map((line) => [
      `${line.program_day_id}|${line.exercise_id}`,
      { targetSets: line.target_sets, targetReps: line.target_reps_max },
    ]),
  )

  return summarizeHistory(
    data.map((row) => {
      const dayId = row.sessions.program_day_id
      const sessionTarget = dayId ? sessionTargets.get(`${dayId}|${row.exercise_id}`) : undefined
      return {
        exerciseId: row.exercise_id,
        sessionDate: row.sessions.session_date,
        loadKg: row.load_kg,
        reps: row.reps,
        performedAt: row.performed_at,
        versionCreatedAt: row.sessions.program_days?.program_versions?.created_at,
        ...(sessionTarget ? { sessionTarget } : {}),
      }
    }),
    targets,
    // L'écran de séance tire du poids du corps la consigne « variante plus dure ».
    { includeBodyweight: true },
  )
}

/** PostgREST renvoie au plus 1000 lignes par réponse : l'historique se lit par pages. */
const HISTORY_PAGE_ROWS = 1000

export type TrainingHistory = {
  sets: PastSet[]
  /** Nom de chaque exercice travaillé. */
  names: Record<string, string>
  /** Matériel de chaque exercice : une charge aux haltères se lit « par haltère ». */
  equipment: Record<string, string>
}

/** Toutes les séries depuis `since` (détail Entraînement), avec le nom et le matériel de l'exercice. */
export async function fetchTrainingHistory(since: string): Promise<TrainingHistory> {
  const history: TrainingHistory = { sets: [], names: {}, equipment: {} }
  for (let from = 0; ; from += HISTORY_PAGE_ROWS) {
    const { data, error } = await supabase
      .from('session_sets')
      .select('exercise_id, load_kg, reps, performed_at, sessions!inner(session_date), exercises(name, equipment)')
      .gte('sessions.session_date', since)
      .order('performed_at')
      .order('id')
      .range(from, from + HISTORY_PAGE_ROWS - 1)
    if (error) throw error
    for (const row of data) {
      history.sets.push({
        exerciseId: row.exercise_id,
        sessionDate: row.sessions.session_date,
        loadKg: row.load_kg,
        reps: row.reps,
        performedAt: row.performed_at,
      })
      if (row.exercises) {
        history.names[row.exercise_id] = row.exercises.name
        history.equipment[row.exercise_id] = row.exercises.equipment
      }
    }
    if (data.length < HISTORY_PAGE_ROWS) return history
  }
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

const sessionKey = (day: string, programDayId: string) => `${day}|${programDayId}`

function sessionIdFor(day: string, programDayId: string): Promise<string> {
  const key = sessionKey(day, programDayId)
  let pending = sessionIds.get(key)
  if (!pending) {
    pending = findOrCreateSession(day, programDayId)
    sessionIds.set(key, pending)
    // Un échec ne doit pas rester en cache : le prochain essai repart de zéro.
    pending.catch(() => sessionIds.delete(key))
  }
  return pending
}

/** La séance `sessionId` a été supprimée : elle sort du cache si c'est elle qu'il garde. */
function forgetSession(day: string, programDayId: string, sessionId: string) {
  const key = sessionKey(day, programDayId)
  const cached = sessionIds.get(key)
  void cached?.then(
    (id) => {
      if (id === sessionId && sessionIds.get(key) === cached) sessionIds.delete(key)
    },
    () => {},
  )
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


/** Écrit une série. Rejouable sans doublon : même séance, même exercice, même numéro. */
export async function saveSet(input: SaveSetInput): Promise<void> {
  const session = sessionIdFor(input.day, input.programDayId)
  const sessionId = await session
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
  if (error) {
    // La séance a pu disparaître entre-temps (sa dernière série annulée ailleurs) : le prochain
    // essai la cherche à nouveau, au lieu d'échouer jusqu'à la relance de l'app (M3).
    const key = sessionKey(input.day, input.programDayId)
    if (sessionIds.get(key) === session) sessionIds.delete(key)
    throw error
  }
}
