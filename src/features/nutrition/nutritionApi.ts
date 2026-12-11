import type { Json } from '../../lib/database.types'
import { isMealTime } from '../../lib/domain/protein'
import { supabase } from '../../lib/supabase'

export type Meal = { label: string; grams: number }

/**
 * Saisie du jour : un repas et son heure de Paris « HH:MM », notée à l'ajout (heure des repas,
 * 11/12/2026). Absente des saisies plus anciennes et de celles réécrites par l'ancienne version.
 */
export type MealEntry = Meal & { time?: string }

export type NutritionProfile = { proteinTargetG: number; quickMeals: Meal[] }

export type NutritionDay = { entries: MealEntry[]; deviationDeclared: boolean }

export type SaveDayInput = NutritionDay & { day: string; proteinG: number; targetMet: boolean }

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
 * Lit les saisies d'une journée, comme `toMeals`, en gardant l'heure de chacune. Une heure mal formée
 * ne fait perdre que l'heure, jamais le repas ; un repas sans heure n'a pas de clé `time`.
 */
function toEntries(value: Json): MealEntry[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return []
    const { label, grams, time } = item
    if (typeof label !== 'string' || typeof grams !== 'number') return []
    return [isMealTime(time) ? { label, grams, time } : { label, grams }]
  })
}

export async function fetchProfile(): Promise<NutritionProfile> {
  const { data, error } = await supabase
    .from('profile')
    .select('protein_target_g, quick_meals')
    .single()
  if (error) throw error
  return { proteinTargetG: data.protein_target_g, quickMeals: toMeals(data.quick_meals) }
}

/** Journée déjà saisie pour ce jour calendaire (`yyyy-MM-dd`), ou `null`. */
export async function fetchDay(day: string): Promise<NutritionDay | null> {
  const { data, error } = await supabase
    .from('nutrition_days')
    .select('entries, deviation_declared')
    .eq('day', day)
    .maybeSingle()
  if (error) throw error
  return data && { entries: toEntries(data.entries), deviationDeclared: data.deviation_declared }
}

export type ProteinRecord = { day: string; proteinG: number; targetMet: boolean }

/** Protéines et cible de chaque journée saisie du `from` au `to` inclus. */
export async function fetchNutritionRange(from: string, to: string): Promise<ProteinRecord[]> {
  const { data, error } = await supabase
    .from('nutrition_days')
    .select('day, protein_g, target_met')
    .gte('day', from)
    .lte('day', to)
    .order('day')
  if (error) throw error
  return data.map((row) => ({ day: row.day, proteinG: row.protein_g, targetMet: row.target_met }))
}

/** Premier jour avec des protéines ou la cible atteinte ; `null` avant toute saisie. */
export async function fetchFirstNutritionDay(): Promise<string | null> {
  const { data, error } = await supabase
    .from('nutrition_days')
    .select('day')
    // Une journée vide (un écart déclaré sans rien saisir) n'est pas une saisie.
    .or('protein_g.gt.0,target_met.eq.true')
    .order('day')
    .limit(1)
  if (error) throw error
  return data[0]?.day ?? null
}

/** Écrit la journée entière : une ligne par jour, remplacée à chaque saisie. */
export async function saveDay(input: SaveDayInput): Promise<void> {
  const { error } = await supabase.from('nutrition_days').upsert(
    {
      day: input.day,
      entries: input.entries,
      protein_g: input.proteinG,
      target_met: input.targetMet,
      deviation_declared: input.deviationDeclared,
    },
    { onConflict: 'user_id,day' },
  )
  if (error) throw error
}

/** Marque la journée comme écart, sans toucher aux saisies déjà faites ce jour-là. */
export async function declareDeviation(day: string): Promise<void> {
  // L'upsert ne réécrit que les colonnes envoyées : les repas du jour restent en place.
  const { error } = await supabase
    .from('nutrition_days')
    .upsert({ day, deviation_declared: true }, { onConflict: 'user_id,day' })
  if (error) throw error
}

export async function saveQuickMeals(meals: Meal[]): Promise<void> {
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) throw new Error('Session expirée.')
  const { error } = await supabase
    .from('profile')
    .update({ quick_meals: meals, updated_at: new Date().toISOString() })
    .eq('user_id', auth.user.id)
  if (error) throw error
}
