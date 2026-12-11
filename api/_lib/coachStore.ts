import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../src/lib/database.types.js'
import { isMealTime } from '../../src/lib/domain/protein.js'
import { isExpired } from '../../src/lib/domain/proposals.js'
import { addDays, parisDay } from '../../src/lib/domain/week.js'
import { COACH_WINDOW_DAYS, type CoachSnapshot, type Meal, type PendingProposal } from './coachContext.js'
import { lastLoads } from './loads.js'
import { ProposalSchema } from './schemas.js'

/** Ce que le coach lit en base pour répondre : jamais ce que le client affirme. */
export interface CoachStore {
  loadSnapshot(today: string): Promise<CoachSnapshot>
}

/** Pesées hebdomadaires : six, soit un mois et demi de tendance. */
const MEASUREMENTS = 6
/** Séances récentes : deux semaines au rythme visé. */
const SESSIONS = 8
const WATCH_METRICS = ['steps', 'resting_hr', 'hrv'] as const

/** Lit une liste de repas stockée en JSON, en écartant tout ce qui n'en a pas la forme. */
function toMeals(value: Json): Meal[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return []
    const { label, grams } = item
    return typeof label === 'string' && typeof grams === 'number' ? [{ label, grams }] : []
  })
}

/**
 * Lit les saisies d'une journée comme `toMeals`, avec leur heure « HH:MM » quand elle est bien
 * formée ; une heure mal formée est écartée, jamais le repas (heure des repas, 11/12/2026).
 */
function toEntries(value: Json): CoachSnapshot['nutrition'][number]['entries'] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return []
    const { label, grams, time } = item
    if (typeof label !== 'string' || typeof grams !== 'number') return []
    return [isMealTime(time) ? { label, grams, time } : { label, grams }]
  })
}

function contentOf(content: Json): { target?: unknown; change?: unknown } {
  return content !== null && typeof content === 'object' && !Array.isArray(content) ? content : {}
}

/** Accès à la base sur un client déjà construit : celui de l'appelant, ou celui d'un test. */
export function coachStoreFrom(db: SupabaseClient<Database>): CoachStore {
  return {
    async loadSnapshot(today) {
      const from = addDays(today, -COACH_WINDOW_DAYS)
      const [profile, nutrition, measurements, sessions, firstSession, days, health, sleep, review, proposals, sets] =
        await Promise.all([
          db.from('profile').select('height_cm, protein_target_g, weekly_loss_target_kg, quick_meals').single(),
          db
            .from('nutrition_days')
            .select('day, protein_g, target_met, deviation_declared, entries')
            .gte('day', from)
            .lte('day', today)
            .order('day'),
          db
            .from('measurements')
            .select('measured_on, weight_kg, waist_cm')
            .lte('measured_on', today)
            .order('measured_on', { ascending: false })
            .limit(MEASUREMENTS),
          db
            .from('sessions')
            .select('session_date, status, program_days(name)')
            .not('program_day_id', 'is', null)
            .lte('session_date', today)
            .order('session_date', { ascending: false })
            .limit(SESSIONS),
          // La première séance de programme : elle fixe la semaine du programme, donc l'objectif.
          db
            .from('sessions')
            .select('session_date')
            .not('program_day_id', 'is', null)
            .order('session_date')
            .limit(1)
            .maybeSingle(),
          db
            .from('program_days')
            .select(
              'name, weekday, program_versions!inner(created_at, is_active), program_exercises(position, target_sets, target_reps_min, target_reps_max, exercise_id, exercises(name, tracks_load, unit))',
            )
            .eq('program_versions.is_active', true)
            .order('weekday'),
          // La montre n'envoie que des journées finies : les 7 jours d'avant aujourd'hui.
          db
            .from('health_daily')
            .select('day, metric, value')
            .in('metric', [...WATCH_METRICS])
            .gte('day', from)
            .lt('day', today)
            .order('day'),
          // Une nuit est datée du matin du réveil : les 7 dernières, celle de cette nuit comprise.
          db
            .from('health_sleep')
            .select('night, asleep_h')
            .gt('night', from)
            .lte('night', today)
            .order('night'),
          db
            .from('weekly_reviews')
            .select('week_of, commentary')
            .order('week_of', { ascending: false })
            .limit(1)
            .maybeSingle(),
          db.from('proposals').select('type, content, reasoning, proposed_on').eq('status', 'pending'),
          db
            .from('session_sets')
            .select('exercise_id, load_kg, reps, performed_at, sessions!inner(session_date), exercises(name, unit)')
            .eq('sessions.session_date', today)
            .order('performed_at'),
        ])
      for (const result of [profile, nutrition, measurements, sessions, firstSession, days, health, sleep, review, proposals, sets]) {
        if (result.error) throw result.error
      }
      if (!profile.data) throw new Error('Profil introuvable.')

      const programDays = [...(days.data ?? [])].sort((a, b) => a.weekday - b.weekday)
      const exerciseIds = [
        ...new Set(programDays.flatMap((day) => day.program_exercises.map((exercise) => exercise.exercise_id))),
      ]
      // Séance du jour comprise : en séance, la dernière charge est celle qu'il vient de soulever.
      const loads = await lastLoads(db, exerciseIds, addDays(today, 1))

      const todaySets: CoachSnapshot['todaySets'] = []
      for (const row of sets.data ?? []) {
        if (!row.exercises) continue
        let entry = todaySets.find((candidate) => candidate.exercise === row.exercises?.name)
        if (!entry) {
          entry = { exercise: row.exercises.name, unit: row.exercises.unit, sets: [] }
          todaySets.push(entry)
        }
        entry.sets.push({ loadKg: row.load_kg, reps: row.reps })
      }

      const watchValues = (metric: (typeof WATCH_METRICS)[number]) =>
        (health.data ?? []).filter((row) => row.metric === metric).map((row) => row.value)

      const pendingProposals = (proposals.data ?? []).flatMap((row): PendingProposal[] => {
        if (isExpired(row.proposed_on, today)) return []
        const { target, change } = contentOf(row.content)
        const parsed = ProposalSchema.safeParse({ kind: row.type, target, change, rationale: row.reasoning })
        if (!parsed.success) return []
        const { rationale: _rationale, ...pending } = parsed.data
        return [pending]
      })

      return {
        today,
        profile: {
          heightCm: profile.data.height_cm,
          proteinTargetG: profile.data.protein_target_g,
          weeklyLossTargetKg: profile.data.weekly_loss_target_kg,
          quickMeals: toMeals(profile.data.quick_meals),
        },
        nutrition: (nutrition.data ?? []).map((row) => ({
          day: row.day,
          proteinG: row.protein_g,
          targetMet: row.target_met,
          deviation: row.deviation_declared,
          entries: toEntries(row.entries),
        })),
        measurements: (measurements.data ?? []).map((row) => ({
          day: row.measured_on,
          weightKg: row.weight_kg,
          waistCm: row.waist_cm,
        })),
        sessions: (sessions.data ?? []).map((row) => ({
          day: row.session_date,
          name: row.program_days?.name ?? null,
          status: row.status,
        })),
        firstSessionDay: firstSession.data?.session_date ?? null,
        todaySets,
        program:
          programDays.length === 0
            ? null
            : {
                since: parisDay(new Date(programDays[0].program_versions.created_at)),
                days: programDays.map((day) => ({
                  name: day.name,
                  exercises: [...day.program_exercises]
                    .sort((a, b) => a.position - b.position)
                    .flatMap((exercise) =>
                      exercise.exercises
                        ? [
                            {
                              name: exercise.exercises.name,
                              sets: exercise.target_sets,
                              repsMin: exercise.target_reps_min,
                              repsMax: exercise.target_reps_max,
                              unit: exercise.exercises.unit,
                              tracksLoad: exercise.exercises.tracks_load,
                              lastLoadKg: loads.get(exercise.exercise_id) ?? null,
                            },
                          ]
                        : [],
                    ),
                })),
              },
        watch: {
          steps: watchValues('steps'),
          restingHr: watchValues('resting_hr'),
          hrv: watchValues('hrv'),
          sleepHours: (sleep.data ?? []).map((row) => row.asleep_h),
        },
        lastReview: review.data
          ? {
              weekOf: review.data.week_of,
              commentary: Array.isArray(review.data.commentary)
                ? review.data.commentary.filter((item): item is string => typeof item === 'string')
                : [],
            }
          : null,
        pendingProposals,
      }
    },
  }
}

/** Accès à la base au nom de l'appelant : son jeton, donc la RLS, s'appliquent à tout. */
export function supabaseCoachStore(token: string): CoachStore {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) {
    throw new Error('VITE_SUPABASE_URL ou VITE_SUPABASE_ANON_KEY manquante côté serveur.')
  }
  return coachStoreFrom(
    createClient<Database>(url, key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  )
}
