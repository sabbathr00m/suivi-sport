import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../src/lib/database.types.js'

/** Assez de séries récentes pour retrouver la dernière séance de chaque exercice. */
const RECENT_SETS = 500

/**
 * Charge la plus lourde de la dernière séance de chaque exercice, parmi les séances datées
 * avant `before` (exclu). Un exercice sans série chargée n'a pas d'entrée.
 */
export async function lastLoads(
  db: SupabaseClient<Database>,
  exerciseIds: string[],
  before: string,
): Promise<Map<string, number>> {
  if (exerciseIds.length === 0) return new Map()
  const { data, error } = await db
    .from('session_sets')
    .select('exercise_id, load_kg, sessions!inner(session_date)')
    .in('exercise_id', exerciseIds)
    .lt('sessions.session_date', before)
    .not('load_kg', 'is', null)
    .order('performed_at', { ascending: false })
    .limit(RECENT_SETS)
  if (error) throw error

  const latest = new Map<string, { day: string; load: number }>()
  for (const row of data) {
    if (row.load_kg === null) continue
    const day = row.sessions.session_date
    const known = latest.get(row.exercise_id)
    if (!known || day > known.day) latest.set(row.exercise_id, { day, load: row.load_kg })
    else if (day === known.day && row.load_kg > known.load) known.load = row.load_kg
  }
  return new Map([...latest].map(([id, { load }]) => [id, load]))
}

/**
 * Charges possibles de l'haltère telles que la base les rend (`profile.dumbbell_loads`, programme
 * maison du 17/12/2026) : des nombres positifs, triés, sans doublon ; vide quand rien n'est lu.
 */
export function dumbbellLoadsOf(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  const loads = value.map(Number).filter((load) => Number.isFinite(load) && load > 0)
  return [...new Set(loads)].sort((a, b) => a - b)
}

/** Matériel de Brayan (`profile.available_equipment`) ; `null` quand il n'est pas renseigné : tout est permis. */
export function availableEquipmentOf(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : null
}
